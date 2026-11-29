import { describe, expect, it } from 'vitest';
import {
  applyDashboardView,
  DASHBOARD_PAGE_SIZE,
  formatAge,
  formatDeadline,
  isHandledByUgc,
  type DashboardComplaint,
  type DashboardFilters,
} from './dashboardView';

const noFilters: DashboardFilters = {
  status: '',
  category: '',
  urgency: '',
  overdueOnly: false,
};

/** A full (non-redacted) complaint as the university viewer receives it. */
const full = (overrides: Partial<DashboardComplaint>): DashboardComplaint => ({
  id: 'c-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  category: 'verbal',
  supportCount: 0,
  status: 'not_started',
  urgency: 'normal',
  ownerRole: 'university',
  escalated: false,
  deadlineAt: '2026-01-08T00:00:00.000Z',
  ...overrides,
});

/** A redacted staff-involved row: no ownerRole, urgency, deadline or flags. */
const redacted = (overrides: Partial<DashboardComplaint>): DashboardComplaint => ({
  id: 'c-staff',
  createdAt: '2026-01-02T00:00:00.000Z',
  category: 'sexual',
  supportCount: 4,
  status: 'not_started',
  ...overrides,
});

describe('complaints dashboard view (M066)', () => {
  it('lists every complaint with no filters, newest first', () => {
    const view = applyDashboardView(
      [full({ id: 'a', createdAt: '2026-01-01T00:00:00.000Z' }), redacted({})],
      noFilters,
      'newest',
      1,
    );
    expect(view.rows.map((row) => row.id)).toEqual(['c-staff', 'a']);
    expect(view.total).toBe(2);
    expect(view.pageCount).toBe(1);
  });

  it('combines status, category and urgency filters', () => {
    const complaints = [
      full({
        id: 'match',
        status: 'pending_investigation',
        category: 'cyber',
        urgency: 'urgent',
      }),
      full({ id: 'wrong-status', category: 'cyber', urgency: 'urgent' }),
      full({
        id: 'wrong-category',
        status: 'pending_investigation',
        urgency: 'urgent',
      }),
      full({
        id: 'wrong-urgency',
        status: 'pending_investigation',
        category: 'cyber',
      }),
    ];
    const view = applyDashboardView(
      complaints,
      {
        status: 'pending_investigation',
        category: 'cyber',
        urgency: 'urgent',
        overdueOnly: false,
      },
      'newest',
      1,
    );
    expect(view.rows.map((row) => row.id)).toEqual(['match']);
  });

  it('shows only escalated complaints when overdueOnly is set', () => {
    const complaints = [
      full({ id: 'escalated', escalated: true }),
      full({ id: 'plain' }),
      redacted({ id: 'ugc-row' }),
    ];
    const view = applyDashboardView(
      complaints,
      { ...noFilters, overdueOnly: true },
      'newest',
      1,
    );
    expect(view.rows.map((row) => row.id)).toEqual(['escalated']);
  });

  it('excludes redacted rows from the urgency filter but keeps them otherwise', () => {
    const complaints = [full({ id: 'urgent-row', urgency: 'urgent' }), redacted({})];
    const urgent = applyDashboardView(
      complaints,
      { ...noFilters, urgency: 'urgent' },
      'newest',
      1,
    );
    expect(urgent.rows.map((row) => row.id)).toEqual(['urgent-row']);

    const all = applyDashboardView(complaints, noFilters, 'newest', 1);
    expect(all.rows).toHaveLength(2);
  });

  it('sorts by oldest, most supported and closest deadline', () => {
    const complaints = [
      full({
        id: 'old-supported',
        createdAt: '2026-01-01T00:00:00.000Z',
        supportCount: 9,
        deadlineAt: '2026-01-20T00:00:00.000Z',
      }),
      full({
        id: 'new-plain',
        createdAt: '2026-02-01T00:00:00.000Z',
        supportCount: 1,
        deadlineAt: '2026-02-08T00:00:00.000Z',
      }),
      full({
        id: 'middle-tight',
        createdAt: '2026-01-15T00:00:00.000Z',
        supportCount: 5,
        deadlineAt: '2026-01-16T00:00:00.000Z',
      }),
    ];

    expect(
      applyDashboardView(complaints, noFilters, 'oldest', 1).rows.map(
        (row) => row.id,
      ),
    ).toEqual(['old-supported', 'middle-tight', 'new-plain']);

    expect(
      applyDashboardView(complaints, noFilters, 'supported', 1).rows.map(
        (row) => row.id,
      ),
    ).toEqual(['old-supported', 'middle-tight', 'new-plain']);

    expect(
      applyDashboardView(complaints, noFilters, 'deadline', 1).rows.map(
        (row) => row.id,
      ),
    ).toEqual(['middle-tight', 'old-supported', 'new-plain']);
  });

  it('sorts redacted rows last under the deadline sort', () => {
    const view = applyDashboardView(
      [redacted({}), full({ id: 'has-deadline' })],
      noFilters,
      'deadline',
      1,
    );
    expect(view.rows.map((row) => row.id)).toEqual(['has-deadline', 'c-staff']);
  });

  it('paginates at the fixed page size and combines with a filter', () => {
    const base = Date.parse('2026-01-01T00:00:00.000Z');
    const complaints = Array.from({ length: 60 }, (_, index) =>
      full({
        id: `c-${String(index).padStart(2, '0')}`,
        createdAt: new Date(base + index * 3_600_000).toISOString(),
      }),
    );
    expect(DASHBOARD_PAGE_SIZE).toBe(25);

    const all = applyDashboardView(complaints, noFilters, 'newest', 3);
    expect(all.total).toBe(60);
    expect(all.pageCount).toBe(3);
    expect(all.rows).toHaveLength(10);
    expect(all.rows[0]?.id).toBe('c-09');

    const filtered = applyDashboardView(
      complaints.slice(0, 30),
      { ...noFilters, category: 'verbal' },
      'oldest',
      2,
    );
    expect(filtered.total).toBe(30);
    expect(filtered.rows[0]?.id).toBe('c-25');
    expect(filtered.rows).toHaveLength(5);
  });

  it('clamps an out-of-range page back to the last page', () => {
    const complaints = [full({ id: 'only' })];
    const view = applyDashboardView(complaints, noFilters, 'newest', 5);
    expect(view.page).toBe(1);
    expect(view.rows.map((row) => row.id)).toEqual(['only']);
  });

  it('recognises redacted and UGC-owned rows as handled by the UGC', () => {
    expect(isHandledByUgc(redacted({}))).toBe(true);
    expect(isHandledByUgc(full({ ownerRole: 'ugc' }))).toBe(true);
    expect(isHandledByUgc(full({}))).toBe(false);
  });

  it('formats age and deadline countdowns', () => {
    const now = Date.parse('2026-01-04T12:00:00.000Z');
    expect(formatAge('2026-01-04T10:00:00.000Z', now)).toBe('2h ago');
    expect(formatAge('2026-01-01T00:00:00.000Z', now)).toBe('3d ago');

    expect(
      formatDeadline('2026-01-08T00:00:00.000Z', 'not_started', now),
    ).toBe('3d 12h left');
    expect(formatDeadline('2026-01-01T00:00:00.000Z', 'not_started', now)).toBe(
      'Past due',
    );
    expect(
      formatDeadline('2026-01-01T00:00:00.000Z', 'finished', now),
    ).toBe('—');
    expect(formatDeadline(undefined, 'not_started', now)).toBe('—');
  });
});
