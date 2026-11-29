// Complaints dashboard page for university staff (M066).
//
// Loads every complaint of the signed-in university once, then combines
// filters, sorting and 25-row pagination in the browser (see dashboardView.ts).
// Staff-involved complaints arrive redacted from the server: their rows show
// "Handled by the UGC" and carry no link to a detail page.

import { badge, statusBadge } from '../ui/badge';
import { button } from '../ui/button';
import { select } from '../ui/select';
import { emptyState } from '../ui/emptyState';
import type { StaffSession } from './auth';
import {
  applyDashboardView,
  formatAge,
  formatDeadline,
  isHandledByUgc,
  type DashboardComplaint,
  type DashboardFilters,
  type DashboardSort,
} from './dashboardView';

interface ListResponse {
  complaints?: DashboardComplaint[];
}

export const renderDashboard = async (
  outlet: HTMLElement,
  session: StaffSession,
): Promise<void> => {
  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'Complaints';
  outlet.replaceChildren(heading);

  let complaints: DashboardComplaint[];
  try {
    const response = await fetch('/api/complaints', {
      headers: { authorization: `Bearer ${session.token}` },
    });
    if (response.status === 401) {
      throw new Error('Your session expired. Please sign in again.');
    }
    if (!response.ok) {
      throw new Error(`Could not load complaints (status ${response.status}).`);
    }
    const payload = (await response.json()) as ListResponse;
    complaints = payload.complaints ?? [];
  } catch (error) {
    const message = document.createElement('p');
    message.className = 'text-sm text-danger';
    message.textContent =
      error instanceof Error
        ? error.message
        : 'Could not load complaints. Please try again.';
    outlet.append(message);
    return;
  }

  const filters: DashboardFilters = {
    status: '',
    category: '',
    urgency: '',
    overdueOnly: false,
  };
  let sort: DashboardSort = 'newest';
  let page = 1;

  const statusFilter = filterSelect('Status', [
    ['', 'All statuses'],
    ['not_started', 'Not started'],
    ['pending_investigation', 'Pending investigation'],
    ['finished', 'Finished'],
  ]);
  const categoryFilter = filterSelect('Category', [
    ['', 'All categories'],
    ['verbal', 'Verbal'],
    ['physical', 'Physical'],
    ['sexual', 'Sexual'],
    ['cyber', 'Cyber'],
    ['financial', 'Financial'],
    ['other', 'Other'],
  ]);
  const urgencyFilter = filterSelect('Urgency', [
    ['', 'All urgencies'],
    ['normal', 'Normal'],
    ['urgent', 'Urgent'],
  ]);
  const overdueFilter = filterSelect('Overdue', [
    ['', 'All complaints'],
    ['overdue', 'Overdue only'],
  ]);
  const sortSelect = filterSelect('Sort', [
    ['newest', 'Newest first'],
    ['oldest', 'Oldest first'],
    ['supported', 'Most supported'],
    ['deadline', 'Closest deadline'],
  ]);

  const controls = document.createElement('div');
  controls.className = 'grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5';
  controls.append(
    statusFilter,
    categoryFilter,
    urgencyFilter,
    overdueFilter,
    sortSelect,
  );

  const tableWrap = document.createElement('div');
  tableWrap.className = 'overflow-x-auto rounded-lg border border-slate-200';

  const pager = document.createElement('div');
  pager.className = 'flex items-center justify-between gap-2';

  outlet.append(controls, tableWrap, pager);

  const rerender = (): void => {
    const view = applyDashboardView(complaints, filters, sort, page);
    page = view.page;
    renderTable(tableWrap, view.rows);
    renderPager(pager, view, (delta) => {
      page += delta;
      rerender();
    });
  };

  for (const wrapper of [statusFilter, categoryFilter, urgencyFilter]) {
    wrapper
      .querySelector('select')!
      .addEventListener('change', (event) => {
        const value = (event.target as HTMLSelectElement).value;
        if (wrapper === statusFilter) {
          filters.status = value;
        } else if (wrapper === categoryFilter) {
          filters.category = value;
        } else {
          filters.urgency = value;
        }
        page = 1;
        rerender();
      });
  }

  overdueFilter.querySelector('select')!.addEventListener('change', (event) => {
    filters.overdueOnly =
      (event.target as HTMLSelectElement).value === 'overdue';
    page = 1;
    rerender();
  });

  sortSelect.querySelector('select')!.addEventListener('change', (event) => {
    sort = (event.target as HTMLSelectElement).value as DashboardSort;
    page = 1;
    rerender();
  });

  rerender();
};

const filterSelect = (
  label: string,
  pairs: readonly (readonly [string, string])[],
): HTMLDivElement =>
  select({
    id: `dashboard-${label.toLowerCase()}`,
    label,
    options: pairs.map(([value, optionLabel]) => ({
      value,
      label: optionLabel,
    })),
    value: pairs[0]?.[0] ?? '',
  });

const renderTable = (
  wrap: HTMLElement,
  rows: readonly DashboardComplaint[],
): void => {
  if (rows.length === 0) {
    wrap.replaceChildren(
      emptyState(
        'No complaints match',
        'No complaints match these filters. Clear a filter to see more.',
      ),
    );
    return;
  }

  const now = Date.now();
  const table = document.createElement('table');
  table.className =
    'min-w-full divide-y divide-slate-200 text-left text-sm';

  const head = document.createElement('thead');
  head.className = 'bg-slate-50 text-xs uppercase tracking-wide text-slate-600';
  const headRow = document.createElement('tr');
  for (const label of [
    'ID',
    'Category',
    'Urgency',
    'Status',
    'Supports',
    'Age',
    'Deadline',
    'Flags',
  ]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.className = 'whitespace-nowrap px-3 py-2 font-semibold';
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);

  const body = document.createElement('tbody');
  body.className = 'divide-y divide-slate-100 bg-white text-slate-700';

  for (const complaint of rows) {
    body.append(renderRow(complaint, now));
  }

  table.append(head, body);
  wrap.replaceChildren(table);
};

const renderRow = (
  complaint: DashboardComplaint,
  now: number,
): HTMLTableRowElement => {
  const row = document.createElement('tr');
  const ugcHandled = isHandledByUgc(complaint);

  const cells: Node[] = [];

  const idCell = document.createElement('td');
  idCell.className = 'whitespace-nowrap px-3 py-2 font-medium text-slate-900';
  if (ugcHandled) {
    idCell.textContent = complaint.id;
  } else {
    const link = document.createElement('a');
    link.href = `#/complaints/${encodeURIComponent(complaint.id)}`;
    link.className = 'text-primary underline';
    link.textContent = complaint.id;
    idCell.append(link);
  }
  cells.push(idCell);

  const textCell = (value: string): HTMLTableCellElement => {
    const cell = document.createElement('td');
    cell.className = 'whitespace-nowrap px-3 py-2';
    cell.textContent = value;
    return cell;
  };

  cells.push(textCell(titleCase(complaint.category)));

  const urgencyCell = document.createElement('td');
  urgencyCell.className = 'whitespace-nowrap px-3 py-2';
  if (complaint.urgency === undefined) {
    urgencyCell.textContent = '—';
  } else {
    urgencyCell.append(
      badge(
        complaint.urgency,
        complaint.urgency === 'urgent' ? 'danger' : 'neutral',
      ),
    );
  }
  cells.push(urgencyCell);

  const statusCell = document.createElement('td');
  statusCell.className = 'whitespace-nowrap px-3 py-2';
  statusCell.append(
    statusBadge(
      complaint.status as Parameters<typeof statusBadge>[0],
    ),
  );
  cells.push(statusCell);

  cells.push(textCell(String(complaint.supportCount)));
  cells.push(textCell(formatAge(complaint.createdAt, now)));
  cells.push(
    textCell(formatDeadline(complaint.deadlineAt, complaint.status, now)),
  );

  const flagsCell = document.createElement('td');
  flagsCell.className = 'flex flex-wrap gap-1 whitespace-nowrap px-3 py-2';
  if (ugcHandled) {
    flagsCell.append(badge('Handled by the UGC', 'neutral'));
  }
  if (complaint.escalated === true) {
    flagsCell.append(badge('Overdue', 'danger'));
  }
  cells.push(flagsCell);

  row.append(...cells);
  return row;
};

const renderPager = (
  pager: HTMLElement,
  view: { total: number; pageCount: number; page: number },
  onPage: (delta: number) => void,
): void => {
  pager.replaceChildren();

  const info = document.createElement('p');
  info.className = 'text-sm text-slate-600';
  info.textContent =
    view.total === 0
      ? 'No complaints.'
      : `${view.total} ${view.total === 1 ? 'complaint' : 'complaints'} — page ${view.page} of ${view.pageCount}`;
  pager.append(info);

  if (view.pageCount <= 1) {
    return;
  }
  const buttons = document.createElement('div');
  buttons.className = 'flex gap-2';
  buttons.append(
    button({
      label: 'Previous',
      variant: 'secondary',
      disabled: view.page <= 1,
      onClick: () => {
        onPage(-1);
      },
    }),
    button({
      label: 'Next',
      variant: 'secondary',
      disabled: view.page >= view.pageCount,
      onClick: () => {
        onPage(1);
      },
    }),
  );
  pager.append(buttons);
};

const titleCase = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1).replace('_', ' ');
