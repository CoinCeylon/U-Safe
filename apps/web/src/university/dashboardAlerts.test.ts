import { describe, expect, it } from 'vitest';
import {
  dashboardAlertsBetweenSnapshots,
  dashboardAlertForEvent,
  type DashboardEvent,
} from './dashboardAlerts';
import type { DashboardComplaint } from './dashboardView';

const complaint = (
  id: string,
  overrides: Partial<DashboardComplaint> = {},
): DashboardComplaint => ({
  id,
  category: 'verbal',
  createdAt: '2026-01-01T00:00:00.000Z',
  supportCount: 0,
  status: 'not_started',
  ownerRole: 'university',
  escalated: false,
  ...overrides,
});

describe('university dashboard event alerts (M072)', () => {
  it('alerts for a newly visible complaint only once', () => {
    const event: DashboardEvent = { type: 'complaint.created', id: 'c-new' };
    expect(dashboardAlertForEvent(event, [], [complaint('c-new')])).toBe(
      'new_complaint',
    );
    expect(
      dashboardAlertForEvent(event, [complaint('c-new')], [complaint('c-new')]),
    ).toBeNull();
    expect(dashboardAlertForEvent(event, [], [complaint('other-university')])).toBe(
      null,
    );
  });

  it('alerts when a visible complaint newly becomes overdue', () => {
    const event: DashboardEvent = { type: 'complaint.escalated', id: 'c-1' };
    expect(
      dashboardAlertForEvent(
        event,
        [complaint('c-1')],
        [complaint('c-1', { escalated: true })],
      ),
    ).toBe('overdue');
    expect(
      dashboardAlertForEvent(
        event,
        [complaint('c-1', { escalated: true })],
        [complaint('c-1', { escalated: true })],
      ),
    ).toBeNull();
  });

  it('does not notify for unrelated complaint events', () => {
    expect(
      dashboardAlertForEvent(
        { type: 'complaint.supported', id: 'c-1' },
        [complaint('c-1')],
        [complaint('c-1', { supportCount: 1 })],
      ),
    ).toBeNull();
  });

  it('detects new and overdue rows after reconnect without repeating existing alerts', () => {
    expect(
      dashboardAlertsBetweenSnapshots(
        [complaint('c-existing')],
        [
          complaint('c-existing', { escalated: true }),
          complaint('c-new'),
        ],
      ),
    ).toEqual(['overdue', 'new_complaint']);
    expect(
      dashboardAlertsBetweenSnapshots(
        [complaint('c-existing', { escalated: true })],
        [complaint('c-existing', { escalated: true })],
      ),
    ).toEqual([]);
  });
});
