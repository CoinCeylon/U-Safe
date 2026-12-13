// All-complaints list for the UGC portal (M077).
//
// Loads every complaint across all universities once (the UGC staff token
// makes GET /api/complaints return the full, unredacted set), plus the
// public university list for names and the university filter. Filtering,
// sorting, pinning and 25-row pagination happen in the browser (see
// complaintsView.ts). No decryption key is needed for this list: it shows
// only record fields, never complaint text.

import { SUPPORT_ALERT_THRESHOLD } from '@usafe/shared';
import { badge, statusBadge } from '../ui/badge';
import { button } from '../ui/button';
import { emptyState } from '../ui/emptyState';
import { input } from '../ui/input';
import { select } from '../ui/select';
import type { StaffSession } from '../university/auth';
import {
  applyUgcComplaintsView,
  formatAge,
  pinBadges,
  supportThresholdMarker,
  type UgcComplaint,
  type UgcComplaintFilters,
  type UgcSort,
} from './complaintsView';

interface UniversityRow {
  id: string;
  name: string;
}

interface ListResponse {
  complaints?: UgcComplaint[];
}

const isUgcComplaint = (value: unknown): value is UgcComplaint =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as UgcComplaint).id === 'string' &&
  typeof (value as UgcComplaint).universityId === 'string' &&
  typeof (value as UgcComplaint).category === 'string' &&
  typeof (value as UgcComplaint).urgency === 'string' &&
  typeof (value as UgcComplaint).ownerRole === 'string' &&
  typeof (value as UgcComplaint).status === 'string' &&
  typeof (value as UgcComplaint).escalated === 'boolean' &&
  typeof (value as UgcComplaint).reopened === 'boolean' &&
  typeof (value as UgcComplaint).supportCount === 'number' &&
  typeof (value as UgcComplaint).createdAt === 'string' &&
  typeof (value as UgcComplaint).deadlineAt === 'string';

const isUniversityRow = (value: unknown): value is UniversityRow =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as UniversityRow).id === 'string' &&
  typeof (value as UniversityRow).name === 'string';

const titleCase = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1).replace('_', ' ');

const filterSelect = (
  label: string,
  pairs: readonly (readonly [string, string])[],
): HTMLDivElement =>
  select({
    id: `ugc-complaints-${label.toLowerCase().replaceAll(' ', '-')}`,
    label,
    options: pairs.map(([value, optionLabel]) => ({
      value,
      label: optionLabel,
    })),
    value: pairs[0]?.[0] ?? '',
  });

export const renderUgcComplaints = async (
  outlet: HTMLElement,
  session: StaffSession,
): Promise<void> => {
  const section = document.createElement('section');
  section.className = 'flex w-full flex-col gap-4';

  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'All complaints';

  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'Every complaint from every registered university. Escalated, urgent and UGC-owned cases stay pinned at the top.';

  const loading = document.createElement('p');
  loading.className = 'text-sm text-slate-600';
  loading.setAttribute('aria-live', 'polite');
  loading.textContent = 'Loading complaints…';

  section.append(heading, intro, loading);
  outlet.replaceChildren(section);

  let complaints: UgcComplaint[];
  let universities: UniversityRow[];
  try {
    const [complaintsResponse, universitiesResponse] = await Promise.all([
      fetch('/api/complaints', {
        headers: { authorization: `Bearer ${session.token}` },
      }),
      fetch('/api/universities'),
    ]);
    if (complaintsResponse.status === 401) {
      throw new Error('Your session expired. Please sign in again.');
    }
    if (!complaintsResponse.ok) {
      throw new Error(
        `Could not load complaints (status ${complaintsResponse.status}).`,
      );
    }
    const payload = (await complaintsResponse.json()) as ListResponse;
    complaints = (payload.complaints ?? []).filter(isUgcComplaint);

    if (!universitiesResponse.ok) {
      throw new Error(
        `Could not load universities (status ${universitiesResponse.status}).`,
      );
    }
    const universityPayload: unknown = await universitiesResponse.json();
    universities = Array.isArray(universityPayload)
      ? universityPayload.filter(isUniversityRow)
      : [];
  } catch (error) {
    loading.textContent =
      error instanceof Error
        ? error.message
        : 'The complaint list could not be loaded. Check your connection.';
    return;
  }

  const universityNames = new Map(
    universities.map((university) => [university.id, university.name]),
  );
  const universityName = (id: string): string =>
    universityNames.get(id) ?? id;

  const filters: UgcComplaintFilters = {
    university: '',
    status: '',
    category: '',
    urgency: '',
    escalatedOnly: false,
    ugcOwnedOnly: false,
    minSupport: 0,
  };
  let sort: UgcSort = 'newest';
  let page = 1;

  const universityFilter = select({
    id: 'ugc-complaints-university',
    label: 'University',
    options: [
      { value: '', label: 'All universities' },
      ...universities.map((university) => ({
        value: university.id,
        label: university.name,
      })),
    ],
  });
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
  const escalatedFilter = filterSelect('Escalated', [
    ['', 'All complaints'],
    ['escalated', 'Escalated only'],
  ]);
  const ugcOwnedFilter = filterSelect('UGC-owned', [
    ['', 'All complaints'],
    ['ugc', 'UGC-owned only'],
  ]);
  const minSupportField = input({
    id: 'ugc-complaints-min-support',
    label: 'Minimum supporters',
    type: 'number',
    placeholder: '0',
    value: '0',
  });
  const minSupportControl =
    minSupportField.querySelector<HTMLInputElement>('input');
  if (minSupportControl !== null) {
    minSupportControl.min = '0';
    minSupportControl.max = '1000000';
    minSupportControl.step = '1';
  }
  const sortSelect = filterSelect('Sort', [
    ['newest', 'Newest first'],
    ['oldest', 'Oldest first'],
    ['supported', 'Most supported'],
    ['deadline', 'Closest deadline'],
  ]);

  const controls = document.createElement('div');
  controls.className =
    'grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-4';
  controls.append(
    universityFilter,
    statusFilter,
    categoryFilter,
    urgencyFilter,
    escalatedFilter,
    ugcOwnedFilter,
    minSupportField,
    sortSelect,
  );

  const tableWrap = document.createElement('div');
  tableWrap.className = 'overflow-x-auto rounded-lg border border-slate-200';

  const pager = document.createElement('div');
  pager.className = 'flex items-center justify-between gap-2';

  section.append(controls, tableWrap, pager);
  loading.remove();

  const rerender = (): void => {
    const view = applyUgcComplaintsView(complaints, filters, sort, page);
    page = view.page;
    renderTable(tableWrap, view.rows, universityName);
    renderPager(pager, view, (delta) => {
      page += delta;
      rerender();
    });
  };

  const onFilterChange = (apply: () => void): void => {
    apply();
    page = 1;
    rerender();
  };

  universityFilter.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      filters.university = (event.target as HTMLSelectElement).value;
    });
  });
  statusFilter.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      filters.status = (event.target as HTMLSelectElement).value;
    });
  });
  categoryFilter.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      filters.category = (event.target as HTMLSelectElement).value;
    });
  });
  urgencyFilter.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      filters.urgency = (event.target as HTMLSelectElement).value;
    });
  });
  escalatedFilter.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      filters.escalatedOnly =
        (event.target as HTMLSelectElement).value === 'escalated';
    });
  });
  ugcOwnedFilter.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      filters.ugcOwnedOnly =
        (event.target as HTMLSelectElement).value === 'ugc';
    });
  });
  sortSelect.querySelector('select')!.addEventListener('change', (event) => {
    onFilterChange(() => {
      sort = (event.target as HTMLSelectElement).value as UgcSort;
    });
  });
  minSupportControl?.addEventListener('change', () => {
    onFilterChange(() => {
      const parsed = Number(minSupportControl.value);
      filters.minSupport =
        Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
    });
  });

  rerender();
};

const renderTable = (
  wrap: HTMLElement,
  rows: readonly UgcComplaint[],
  universityName: (id: string) => string,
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
    'University',
    'Category',
    'Urgency',
    'Status',
    'Supporters',
    'Age',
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
  body.className = 'divide-y divide-slate-200 bg-surface text-slate-700';

  for (const complaint of rows) {
    const row = document.createElement('tr');

    const idCell = document.createElement('td');
    idCell.className = 'whitespace-nowrap px-3 py-2 font-medium text-slate-900';
    // The M078 detail page opens both normal and UGC-owned complaints.
    const link = document.createElement('a');
    link.href = `#/complaints/${encodeURIComponent(complaint.id)}`;
    link.className = 'text-primary underline';
    link.textContent = complaint.id;
    idCell.append(link);
    row.append(idCell);

    const textCell = (value: string): HTMLTableCellElement => {
      const cell = document.createElement('td');
      cell.className = 'whitespace-nowrap px-3 py-2';
      cell.textContent = value;
      return cell;
    };

    row.append(textCell(universityName(complaint.universityId)));
    row.append(textCell(titleCase(complaint.category)));

    const urgencyCell = document.createElement('td');
    urgencyCell.className = 'whitespace-nowrap px-3 py-2';
    urgencyCell.append(
      badge(
        complaint.urgency,
        complaint.urgency === 'urgent' ? 'danger' : 'neutral',
      ),
    );
    row.append(urgencyCell);

    const statusCell = document.createElement('td');
    statusCell.className = 'whitespace-nowrap px-3 py-2';
    statusCell.append(
      statusBadge(
        complaint.status as Parameters<typeof statusBadge>[0],
      ),
    );
    row.append(statusCell);

    const supportCell = document.createElement('td');
    supportCell.className = 'whitespace-nowrap px-3 py-2';
    const countText = document.createElement('span');
    countText.className = 'mr-1';
    countText.textContent = String(complaint.supportCount);
    supportCell.append(countText);
    const marker = supportThresholdMarker(
      complaint.supportCount,
      SUPPORT_ALERT_THRESHOLD,
    );
    if (marker !== null) {
      supportCell.append(badge(marker, 'warning'));
    }
    row.append(supportCell);

    row.append(textCell(formatAge(complaint.createdAt, now)));

    const flagsCell = document.createElement('td');
    flagsCell.className = 'flex flex-wrap gap-1 whitespace-nowrap px-3 py-2';
    for (const descriptor of pinBadges(complaint)) {
      flagsCell.append(badge(descriptor.label, descriptor.variant));
    }
    row.append(flagsCell);

    body.append(row);
  }

  table.append(head, body);
  wrap.replaceChildren(table);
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
