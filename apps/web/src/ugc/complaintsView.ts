// Pure view logic for the UGC all-complaints list (M077).
//
// The server list endpoint (`GET /api/complaints` with a UGC staff token)
// already returns every complaint of every university as a full record (no
// redaction for the UGC role), so filtering, sorting, pinning and
// pagination happen in the browser, mirroring the university dashboard
// (M066). Escalated, urgent and UGC-owned complaints are pinned at the top
// of the list under every sort order, each with a clear badge.

export interface UgcComplaint {
  id: string;
  universityId: string;
  category: string;
  urgency: string;
  ownerRole: string;
  status: string;
  escalated: boolean;
  reopened: boolean;
  supportCount: number;
  createdAt: string;
  deadlineAt: string;
}

export interface UgcComplaintFilters {
  /** '' means all universities. */
  university: string;
  /** '' means all statuses. */
  status: string;
  /** '' means all categories. */
  category: string;
  /** '' means both urgencies. */
  urgency: string;
  /** Show only escalated complaints. */
  escalatedOnly: boolean;
  /** Show only complaints owned by the UGC (staff-involved). */
  ugcOwnedOnly: boolean;
  /** 0 means no minimum support count. */
  minSupport: number;
}

export type UgcSort = "newest" | "oldest" | "supported" | "deadline";

export const UGC_COMPLAINTS_PAGE_SIZE = 25;

export interface UgcComplaintsView {
  rows: UgcComplaint[];
  total: number;
  pageCount: number;
  page: number;
}

export interface PinBadgeDescriptor {
  label: string;
  variant: "neutral" | "primary" | "success" | "warning" | "danger";
}

/** The badges that mark a pinned row, in display order. */
export const pinBadges = (complaint: UgcComplaint): PinBadgeDescriptor[] => {
  const badges: PinBadgeDescriptor[] = [];
  if (complaint.escalated) {
    badges.push({ label: "Escalated", variant: "danger" });
  }
  if (complaint.urgency === "urgent") {
    badges.push({ label: "Urgent", variant: "warning" });
  }
  if (complaint.ownerRole === "ugc") {
    badges.push({ label: "UGC-owned", variant: "primary" });
  }
  if (complaint.reopened) {
    badges.push({ label: "Reopened", variant: "warning" });
  }
  return badges;
};

/** True when a complaint needs UGC attention at a glance. */
export const isPinned = (complaint: UgcComplaint): boolean =>
  complaint.escalated ||
  complaint.urgency === "urgent" ||
  complaint.ownerRole === "ugc" ||
  complaint.reopened;

/**
 * Support count threshold marker for the support column. Returns the badge
 * label when the count has reached the UGC alert threshold, else null.
 * (M118 turns this marker into a real alert.)
 */
export const supportThresholdMarker = (
  supportCount: number,
  threshold: number,
): string | null => (supportCount >= threshold ? `Reached ${threshold}` : null);

const timeOf = (iso: string): number => new Date(iso).getTime();

/**
 * Combines the filters, applies one sort order, keeps pinned complaints on
 * top under every sort, and slices out one page. The page number is clamped
 * so an emptied filter result falls back to page 1.
 */
export const applyUgcComplaintsView = (
  complaints: readonly UgcComplaint[],
  filters: UgcComplaintFilters,
  sort: UgcSort,
  page: number,
  pageSize: number = UGC_COMPLAINTS_PAGE_SIZE,
): UgcComplaintsView => {
  const filtered = complaints.filter((complaint) => {
    if (
      filters.university !== "" &&
      complaint.universityId !== filters.university
    ) {
      return false;
    }
    if (filters.status !== "" && complaint.status !== filters.status) {
      return false;
    }
    if (filters.category !== "" && complaint.category !== filters.category) {
      return false;
    }
    if (filters.urgency !== "" && complaint.urgency !== filters.urgency) {
      return false;
    }
    if (filters.escalatedOnly && !complaint.escalated) {
      return false;
    }
    if (filters.ugcOwnedOnly && complaint.ownerRole !== "ugc") {
      return false;
    }
    if (filters.minSupport > 0 && complaint.supportCount < filters.minSupport) {
      return false;
    }
    return true;
  });

  const comparator = (a: UgcComplaint, b: UgcComplaint): number => {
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
      return timeOf(a.deadlineAt) - timeOf(b.deadlineAt);
    }
    return timeOf(b.createdAt) - timeOf(a.createdAt);
  };

  // Pins stay at the top under sorting: each group is sorted by the chosen
  // order, then the pinned group is placed before the rest.
  const sorted = [...filtered].sort(comparator);
  const pinned = sorted.filter(isPinned);
  const rest = sorted.filter((complaint) => !isPinned(complaint));
  const ordered = [...pinned, ...rest];

  const total = ordered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    rows: ordered.slice(start, start + pageSize),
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
