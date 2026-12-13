// UGC national summary dashboard (M076).
//
// Shows aggregate figures across every registered university, one summary row
// per university, and two hand-written SVG charts (see charts.ts). Everything
// on this screen is aggregate data; no complaint content is fetched here, so
// the shared UGC decryption key is not required.

import { badge } from '../ui/badge';
import { card } from '../ui/card';
import { emptyState } from '../ui/emptyState';
import type { StaffSession } from '../university/auth';
import { barChartSvg, stackedBarSvg } from './charts';

interface UniversityRow {
  universityId: string;
  name: string;
  status: string;
  complaints: number;
  pendingInvestigation: number;
  finished: number;
  overdue: number;
  supportersTotal: number;
}

export interface NationalSummary {
  totalComplaints: number;
  activeUniversities: number;
  statusCounts: {
    notStarted: number;
    pendingInvestigation: number;
    finished: number;
  };
  averageTimeToFirstActionSeconds: number | null;
  overdue: number;
  staffInvolved: number;
  byCategory: Record<string, number | null>;
  universities: UniversityRow[];
}

export const STATUS_COLORS = {
  notStarted: '#fabd2f',
  pendingInvestigation: '#83a598',
  finished: '#b8bb26',
} as const;

export const STATUS_LABELS = {
  notStarted: 'Not started',
  pendingInvestigation: 'Pending investigation',
  finished: 'Finished',
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const isUniversityRow = (value: unknown): value is UniversityRow =>
  isRecord(value) &&
  typeof value.universityId === 'string' &&
  typeof value.name === 'string' &&
  typeof value.status === 'string' &&
  isCount(value.complaints) &&
  isCount(value.pendingInvestigation) &&
  isCount(value.finished) &&
  isCount(value.overdue) &&
  isCount(value.supportersTotal);

export const isNationalSummary = (value: unknown): value is NationalSummary =>
  isRecord(value) &&
  isCount(value.totalComplaints) &&
  isCount(value.activeUniversities) &&
  isRecord(value.statusCounts) &&
  isCount(value.statusCounts.notStarted) &&
  isCount(value.statusCounts.pendingInvestigation) &&
  isCount(value.statusCounts.finished) &&
  (value.averageTimeToFirstActionSeconds === null ||
    (typeof value.averageTimeToFirstActionSeconds === 'number' &&
      value.averageTimeToFirstActionSeconds >= 0)) &&
  isCount(value.overdue) &&
  isCount(value.staffInvolved) &&
  isRecord(value.byCategory) &&
  Array.isArray(value.universities) &&
  value.universities.every(isUniversityRow);

/** "2 days", "5 hours", "45 minutes" — or a placeholder before any action. */
export const formatAverageFirstAction = (
  seconds: number | null,
): string => {
  if (seconds === null) {
    return 'No staff action yet';
  }
  if (seconds < 60 * 60) {
    return `${Math.max(1, Math.round(seconds / 60))} minutes`;
  }
  if (seconds < 24 * 60 * 60) {
    return `${(seconds / (60 * 60)).toFixed(1)} hours`;
  }
  return `${(seconds / (24 * 60 * 60)).toFixed(1)} days`;
};

/** Small-group protection label: null means "fewer than the minimum group". */
export const protectedCountLabel = (count: number | null): string =>
  count === null ? 'fewer than 5' : String(count);

const statCard = (label: string, value: string): HTMLDivElement => {
  const element = document.createElement('div');
  element.className =
    'rounded-lg border border-slate-200 bg-surface px-3 py-2 shadow-sm';
  const valueElement = document.createElement('p');
  valueElement.className = 'text-xl font-semibold text-slate-900';
  valueElement.textContent = value;
  const labelElement = document.createElement('p');
  labelElement.className = 'text-xs text-slate-600';
  labelElement.textContent = label;
  element.append(valueElement, labelElement);
  return element;
};

const categoryChips = (byCategory: Record<string, number | null>): HTMLElement => {
  const wrap = document.createElement('div');
  wrap.className = 'flex flex-wrap gap-2';
  const categories = Object.keys(byCategory);
  if (categories.length === 0) {
    const note = document.createElement('p');
    note.className = 'text-sm text-slate-500';
    note.textContent = 'No complaints have been filed yet.';
    wrap.append(note);
    return wrap;
  }
  for (const category of categories) {
    const chip = document.createElement('span');
    chip.className =
      'inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700';
    const label = document.createElement('span');
    label.className = 'font-medium';
    label.textContent = category.replaceAll('_', ' ');
    const count = document.createElement('span');
    count.textContent = protectedCountLabel(byCategory[category] ?? null);
    chip.append(label, count);
    wrap.append(chip);
  }
  const note = document.createElement('p');
  note.className = 'w-full text-xs text-slate-500';
  note.textContent =
    'Groups with fewer than 5 complaints are shown as "fewer than 5" to protect anonymity.';
  wrap.append(note);
  return wrap;
};

const statusRow = (summary: NationalSummary): HTMLElement => {
  const row = document.createElement('div');
  row.className = 'flex flex-wrap items-center gap-3';
  const entries: Array<[keyof typeof STATUS_LABELS, number]> = [
    ['notStarted', summary.statusCounts.notStarted],
    ['pendingInvestigation', summary.statusCounts.pendingInvestigation],
    ['finished', summary.statusCounts.finished],
  ];
  for (const [key, count] of entries) {
    const item = document.createElement('span');
    item.className = 'inline-flex items-center gap-1';
    const swatch = document.createElement('span');
    swatch.className = 'inline-block h-2 w-2 rounded-full';
    swatch.style.backgroundColor = STATUS_COLORS[key];
    const text = document.createElement('span');
    text.className = 'text-sm text-slate-700';
    text.textContent = `${STATUS_LABELS[key]}: ${count}`;
    item.append(swatch, text);
    row.append(item);
  }
  return row;
};

const universityTable = (universities: UniversityRow[]): HTMLElement => {
  if (universities.length === 0) {
    return emptyState(
      'No universities',
      'Register a university to see it here.',
    );
  }

  const scroll = document.createElement('div');
  scroll.className = 'overflow-x-auto';
  const table = document.createElement('table');
  table.className =
    'min-w-full divide-y divide-slate-200 text-left text-sm whitespace-nowrap';
  const head = document.createElement('thead');
  head.className = 'bg-slate-50 text-xs uppercase tracking-wide text-slate-600';
  const headRow = document.createElement('tr');
  const columns = [
    'University',
    'Status',
    'Complaints',
    'Pending',
    'Finished',
    'Overdue',
    'Supporters',
  ];
  for (const label of columns) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.className = 'px-3 py-2 font-semibold';
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);

  const body = document.createElement('tbody');
  body.className = 'divide-y divide-slate-200 bg-surface text-slate-700';
  for (const university of universities) {
    const row = document.createElement('tr');
    const name = document.createElement('td');
    name.className = 'px-3 py-2 font-medium text-slate-900';
    name.textContent = university.name;
    const status = document.createElement('td');
    status.className = 'px-3 py-2';
    status.append(
      badge(
        university.status === 'suspended' ? 'Suspended' : 'Active',
        university.status === 'suspended' ? 'danger' : 'success',
      ),
    );
    const cells = [
      university.complaints,
      university.pendingInvestigation,
      university.finished,
      university.overdue,
      university.supportersTotal,
    ];
    row.append(name, status);
    for (const value of cells) {
      const cell = document.createElement('td');
      cell.className = 'px-3 py-2';
      cell.textContent = String(value);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  scroll.append(table);
  return scroll;
};

const chartHost = (svg: string): HTMLDivElement => {
  const host = document.createElement('div');
  host.className = 'w-full';
  host.innerHTML = svg;
  return host;
};

export const renderUgcSummary = async (
  outlet: HTMLElement,
  session: StaffSession,
): Promise<void> => {
  const section = document.createElement('section');
  section.className = 'mx-auto flex w-full max-w-4xl flex-col gap-4';

  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'National summary';

  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'Aggregate figures across every registered university. Small category groups are hidden to protect student anonymity.';

  const loading = document.createElement('p');
  loading.className = 'text-sm text-slate-600';
  loading.setAttribute('aria-live', 'polite');
  loading.textContent = 'Loading the national summary…';

  section.append(heading, intro, loading);
  outlet.replaceChildren(section);

  let summary: NationalSummary;
  try {
    const response = await fetch('/api/ugc/summary', {
      headers: { authorization: `Bearer ${session.token}` },
    });
    if (!response.ok) {
      throw new Error(`summary ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (!isNationalSummary(payload)) {
      throw new Error('summary malformed');
    }
    summary = payload;
  } catch {
    loading.textContent =
      'The national summary could not be loaded. Check your connection.';
    return;
  }

  const stats = document.createElement('div');
  stats.className = 'grid grid-cols-2 gap-3 sm:grid-cols-3';
  stats.append(
    statCard('Total complaints', String(summary.totalComplaints)),
    statCard('Active universities', String(summary.activeUniversities)),
    statCard('Overdue', String(summary.overdue)),
    statCard('Staff-involved', String(summary.staffInvolved)),
    statCard(
      'Average time to first action',
      formatAverageFirstAction(summary.averageTimeToFirstActionSeconds),
    ),
    statCard(
      'Pending investigation',
      String(summary.statusCounts.pendingInvestigation),
    ),
  );

  const perUniversityChart =
    summary.universities.length === 0
      ? emptyState('No universities yet', 'Nothing to chart.')
      : chartHost(
          barChartSvg(
            summary.universities.map((university) => ({
              label: university.name,
              value: university.complaints,
            })),
          ),
        );

  const statusTotal =
    summary.statusCounts.notStarted +
    summary.statusCounts.pendingInvestigation +
    summary.statusCounts.finished;
  const statusChart =
    statusTotal === 0
      ? emptyState('No complaints yet', 'Nothing to chart.')
      : chartHost(
          stackedBarSvg([
            {
              label: STATUS_LABELS.notStarted,
              value: summary.statusCounts.notStarted,
              color: STATUS_COLORS.notStarted,
            },
            {
              label: STATUS_LABELS.pendingInvestigation,
              value: summary.statusCounts.pendingInvestigation,
              color: STATUS_COLORS.pendingInvestigation,
            },
            {
              label: STATUS_LABELS.finished,
              value: summary.statusCounts.finished,
              color: STATUS_COLORS.finished,
            },
          ]),
        );

  const statusCard = card('Complaints by status');
  statusCard.append(statusRow(summary), statusChart);

  section.append(
    stats,
    statusCard,
    card('Complaints per university', perUniversityChart),
    card('Complaints by category', categoryChips(summary.byCategory)),
    card('Universities', universityTable(summary.universities)),
  );
  loading.remove();
};
