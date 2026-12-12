import type { DashboardComplaint } from './dashboardView';

export interface DashboardEvent {
  type: string;
  id: string;
}

export type DashboardAlert = 'new_complaint' | 'overdue';

/** Returns an alert only when the event belongs to this university dashboard. */
export const dashboardAlertForEvent = (
  event: DashboardEvent,
  previous: readonly DashboardComplaint[],
  current: readonly DashboardComplaint[],
): DashboardAlert | null => {
  const before = previous.find((complaint) => complaint.id === event.id);
  const after = current.find((complaint) => complaint.id === event.id);
  if (after === undefined) {
    return null;
  }
  if (event.type === 'complaint.created' && before === undefined) {
    return 'new_complaint';
  }
  if (
    event.type === 'complaint.escalated' &&
    before?.escalated !== true &&
    after.escalated === true
  ) {
    return 'overdue';
  }
  return null;
};

/** Finds alerts missed while the event stream was temporarily disconnected. */
export const dashboardAlertsBetweenSnapshots = (
  previous: readonly DashboardComplaint[],
  current: readonly DashboardComplaint[],
): DashboardAlert[] => {
  const alerts: DashboardAlert[] = [];
  for (const complaint of current) {
    const before = previous.find((item) => item.id === complaint.id);
    if (before === undefined) {
      alerts.push('new_complaint');
    } else if (before.escalated !== true && complaint.escalated === true) {
      alerts.push('overdue');
    }
  }
  return alerts;
};
