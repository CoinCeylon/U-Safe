import { describe, expect, it } from 'vitest';
import {
  applyUgcComplaintsView,
  formatAge,
  isPinned,
  pinBadges,
  supportThresholdMarker,
  UGC_COMPLAINTS_PAGE_SIZE,
  type UgcComplaint,
  type UgcComplaintFilters,
  type UgcSort,
} from './complaintsView';

const complaint = (
  overrides: Partial<UgcComplaint> = {},
): UgcComplaint => ({
  id: 'c-1',
  universityId: 'uni-1',
  category: 'verbal',
  urgency: 'normal',
  ownerRole: 'university',
  status: 'not_started',
  escalated: false,
  reopened: false,
  supportCount: 0,
  createdAt: '2026-03-01T00:00:00.000Z',
  deadlineAt: '2026-03-08T00:00:00.000Z',
  ...overrides,
});

const noFilters: UgcComplaintFilters = {
  university: '',
  status: '',
  category: '',
  urgency: '',
  escalatedOnly: false,
  ugcOwnedOnly: false,
  minSupport: 0,
};

/** A dataset where one plain complaint is older than every pinned one. */
const dataset: UgcComplaint[] = [
  complaint({ id: 'plain-new', createdAt: '2026-03-10T00:00:00.000Z' }),
  complaint({
    id: 'plain-old',
    createdAt: '2026-03-02T00:00:00.000Z',
    supportCount: 12,
  }),
  complaint({
    id: 'escalated',
    escalated: true,
    createdAt: '2026-03-04T00:00:00.000Z',
  }),
  complaint({
    id: 'urgent',
    urgency: 'urgent',
    createdAt: '2026-03-06T00:00:00.000Z',
  }),
  complaint({
    id: 'ugc-owned',
    ownerRole: 'ugc',
    createdAt: '2026-03-08T00:00:00.000Z',
  }),
  complaint({
    id: 'all-flags',
    escalated: true,
    urgency: 'urgent',
    ownerRole: 'ugc',
    createdAt: '2026-03-01T00:00:00.000Z',
  }),
];

describe('UGC all-complaints view (M077)', () => {
  it('pins escalated, urgent and UGC-owned complaints at the top', () => {
    const view = applyUgcComplaintsView(dataset, noFilters, 'newest', 1);
    expect(view.rows.map((row) => row.id).slice(0, 4)).toEqual([
      'ugc-owned',
      'urgent',
      'escalated',
      'all-flags',
    ]);
    // The newest plain complaint follows the pins.
    expect(view.rows[4]!.id).toBe('plain-new');
    expect(view.rows[5]!.id).toBe('plain-old');
    expect(view.total).toBe(6);
  });

  it('keeps pins on top under every sort order', () => {
    for (const sort of ['newest', 'oldest', 'supported', 'deadline'] as UgcSort[]) {
      const view = applyUgcComplaintsView(dataset, noFilters, sort, 1);
      const ids = view.rows.map((row) => row.id);
      // The three pinned complaints always occupy the first three rows
      // (all-flags, which is all three at once, is one of them).
      const pinnedIds = new Set(['all-flags', 'ugc-owned', 'urgent', 'escalated']);
      for (let index = 0; index < 3; index += 1) {
        expect(pinnedIds.has(ids[index]!)).toBe(true);
      }
      // And the plain complaints stay after them.
      expect(ids.indexOf('plain-new')).toBeGreaterThan(2);
      expect(ids.indexOf('plain-old')).toBeGreaterThan(2);
    }

    // Sorting still orders rows inside each group.
    const oldest = applyUgcComplaintsView(dataset, noFilters, 'oldest', 1);
    const pinnedOrder = oldest.rows.slice(0, 4).map((row) => row.id);
    expect(pinnedOrder).toEqual(['all-flags', 'escalated', 'urgent', 'ugc-owned']);
    const supported = applyUgcComplaintsView(dataset, noFilters, 'supported', 1);
    expect(supported.rows[supported.rows.length - 1]!.id).toBe('plain-new');
    expect(supported.rows[4]!.id).toBe('plain-old');
  });

  it('filters by every dimension', () => {
    const rows = (filters: Partial<UgcComplaintFilters>): string[] =>
      applyUgcComplaintsView(
        [
          ...dataset,
          complaint({
            id: 'other-uni',
            universityId: 'uni-2',
            category: 'cyber',
            status: 'finished',
            supportCount: 4,
          }),
        ],
        { ...noFilters, ...filters },
        'newest',
        1,
      ).rows.map((row) => row.id);

    expect(rows({ university: 'uni-2' })).toEqual(['other-uni']);
    expect(rows({ status: 'finished' })).toEqual(['other-uni']);
    expect(rows({ category: 'cyber' })).toEqual(['other-uni']);
    expect(rows({ urgency: 'urgent' })).toEqual(['urgent', 'all-flags']);
    expect(rows({ escalatedOnly: true })).toEqual(['escalated', 'all-flags']);
    expect(rows({ ugcOwnedOnly: true })).toEqual(['ugc-owned', 'all-flags']);
    expect(rows({ minSupport: 10 })).toEqual(['plain-old']);
    expect(rows({ minSupport: 1 })).toEqual(['plain-old', 'other-uni']);
    // Filters combine.
    expect(
      rows({ ugcOwnedOnly: true, urgency: 'urgent' }),
    ).toEqual(['all-flags']);
  });

  it('paginates at 25 rows and clamps the page when filters empty out', () => {
    const many: UgcComplaint[] = Array.from({ length: 30 }, (_, index) =>
      complaint({
        id: `c-${index}`,
        createdAt: `2026-03-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
      }),
    );
    const firstPage = applyUgcComplaintsView(many, noFilters, 'newest', 1);
    expect(firstPage.pageCount).toBe(2);
    expect(firstPage.rows).toHaveLength(25);
    const secondPage = applyUgcComplaintsView(many, noFilters, 'newest', 2);
    expect(secondPage.rows).toHaveLength(5);

    // Jumping past the last page with a filter that empties the result
    // clamps back to page 1 instead of showing an empty slice.
    const clamped = applyUgcComplaintsView(
      many,
      { ...noFilters, category: 'cyber' },
      'newest',
      2,
    );
    expect(clamped.page).toBe(1);
    expect(clamped.rows).toHaveLength(0);
    expect(UGC_COMPLAINTS_PAGE_SIZE).toBe(25);
  });

  it('marks pinned rows with clear badges', () => {
    expect(isPinned(complaint())).toBe(false);
    expect(isPinned(complaint({ escalated: true }))).toBe(true);
    expect(isPinned(complaint({ urgency: 'urgent' }))).toBe(true);
    expect(isPinned(complaint({ ownerRole: 'ugc' }))).toBe(true);

    expect(pinBadges(complaint())).toEqual([]);
    expect(pinBadges(complaint({ escalated: true }))).toEqual([
      { label: 'Escalated', variant: 'danger' },
    ]);
    expect(pinBadges(complaint({ urgency: 'urgent' }))).toEqual([
      { label: 'Urgent', variant: 'warning' },
    ]);
    expect(pinBadges(complaint({ ownerRole: 'ugc' }))).toEqual([
      { label: 'UGC-owned', variant: 'primary' },
    ]);
    expect(pinBadges(complaint({ escalated: true, urgency: 'urgent', ownerRole: 'ugc' }))).toEqual([
      { label: 'Escalated', variant: 'danger' },
      { label: 'Urgent', variant: 'warning' },
      { label: 'UGC-owned', variant: 'primary' },
    ]);
  });

  it('marks the support threshold in the support column', () => {
    expect(supportThresholdMarker(9, 10)).toBeNull();
    expect(supportThresholdMarker(10, 10)).toBe('Reached 10');
    expect(supportThresholdMarker(11, 10)).toBe('Reached 10');
    expect(supportThresholdMarker(0, 3)).toBeNull();
    expect(supportThresholdMarker(3, 3)).toBe('Reached 3');
  });

  it('formats complaint ages', () => {
    const now = Date.parse('2026-03-02T00:00:00.000Z');
    expect(formatAge('2026-03-02T00:00:00.000Z', now)).toBe('just now');
    expect(formatAge('2026-03-01T22:00:00.000Z', now)).toBe('2h ago');
    expect(formatAge('2026-02-27T00:00:00.000Z', now)).toBe('3d ago');
  });
});
