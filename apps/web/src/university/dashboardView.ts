// Pure view logic for the university complaints dashboard (M066).
//
// The server list endpoint (`GET /api/complaints` with a staff token) already
// returns every complaint of the viewer's university, so filtering, sorting and
// pagination happen in the browser. Staff-involved complaints come back
// redacted: they carry only id, createdAt, category, supportCount and status,
// and no ownerRole field — that missing field marks them as "Handled by the
// UGC".

export interface DashboardComplaint {
  id: string;
  createdAt: string;
  category: string;
  supportCount: number;
  status: string;
  /** Present only on non-redacted rows. */
  urgency?: string;
  ownerRole?: string;
  escalated?: boolean;
  reopened?: boolean;
  deadlineAt?: string;
}

export interface DashboardFilters {
  /** '' means all statuses. */
  status: string;
  /** '' means all categories. */
  category: string;
  /** '' means both urgencies; excludes redacted rows, whose urgency is unknown. */
  urgency: string;
  /** Show only escalated (overdue) complaints. */
  overdueOnly: boolean;
}

export type DashboardSort = "newest" | "oldest" | "supported" | "deadline";

export const DASHBOARD_PAGE_SIZE = 25;

export interface DashboardView {
  rows: DashboardComplaint[];
  total: number;
  pageCount: number;
  page: number;
}

/** True when the university cannot see the payload because the UGC owns it. */
export const isHandledByUgc = (complaint: DashboardComplaint): boolean =>
  complaint.ownerRole === undefined || complaint.ownerRole === "ugc";

const timeOf = (iso: string): number => new Date(iso).getTime();

/**
 * Combines the filters, applies one sort order and slices out one page.
 * The page number is clamped so an emptied filter result falls back to
 * page 1 instead of showing an empty slice.
 */
export const applyDashboardView = (
  complaints: readonly DashboardComplaint[],
  filters: DashboardFilters,
  sort: DashboardSort,
  page: number,
  pageSize: number = DASHBOARD_PAGE_SIZE,
): DashboardView => {
  const filtered = complaints.filter((complaint) => {
    if (filters.status !== "" && complaint.status !== filters.status) {
      return false;
    }
    if (filters.category !== "" && complaint.category !== filters.category) {
      return false;
    }
    // Redacted rows have no urgency or escalation data, so the urgency and
    // overdue filters exclude them rather than guess.
    if (filters.urgency !== "" && complaint.urgency !== filters.urgency) {
      return false;
    }
    if (filters.overdueOnly && complaint.escalated !== true) {
      return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sort === "oldest") {
      return timeOf(a.createdAt) - timeOf(b.createdAt);
    }
    if (sort === "supported") {
      return (
        b.supportCount - a.supportCount ||
        timeOf(b.createdAt) - timeOf(a.createdAt)
      );
    }
    if (sort === "deadline") {
      // Redacted rows have no deadline and sort last.
      if (a.deadlineAt === undefined) {
        return 1;
      }
      if (b.deadlineAt === undefined) {
        return -1;
      }
      return timeOf(a.deadlineAt) - timeOf(b.deadlineAt);
    }
    return timeOf(b.createdAt) - timeOf(a.createdAt);
  });

  const total = sorted.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    rows: sorted.slice(start, start + pageSize),
    total,
    pageCount,
    page: safePage,
  };
};

/** Age of a complaint, for example "3d ago" or "2h ago". */
export const formatAge = (createdAt: string, now: number): string => {
  const diffMs = Math.max(0, now - timeOf(createdAt));
  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (days < 1) {
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    return hours === 0 ? "just now" : `${hours}h ago`;
  }
  return `${days}d ago`;
};

/**
 * Deadline countdown for the table: "6d 4h left", "Past due", or "—" when the
 * complaint is finished or the row is redacted (UGC-handled).
 */
export const formatDeadline = (
  deadlineAt: string | undefined,
  status: string,
  now: number,
): string => {
  if (deadlineAt === undefined || status === "finished") {
    return "—";
  }
  const diffMs = timeOf(deadlineAt) - now;
  if (diffMs <= 0) {
    return "Past due";
  }
  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  return days === 0 ? `${hours}h left` : `${days}d ${hours}h left`;
};
