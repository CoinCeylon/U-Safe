import type {
  DEFAULT_CATEGORIES,
  DEFAULT_STATUSES,
  DEFAULT_URGENCIES,
} from "./constants";

export type Category = (typeof DEFAULT_CATEGORIES)[number];
export type Urgency = (typeof DEFAULT_URGENCIES)[number];
export type Status = (typeof DEFAULT_STATUSES)[number];

export type OwnerRole = "university" | "ugc";
export type ComplaintViewerRole = "student" | "university" | "ugc";
export type UniversityStatus = "active" | "suspended";
export type HistoryActorRole = "student" | "university" | "ugc" | "system";

export interface ComplaintRecord {
  id: string;
  universityId: string;
  category: Category;
  urgency: Urgency;
  staffInvolved: boolean;
  ownerRole: OwnerRole;
  payloadHash: string;
  /**
   * SHA-256 hash of the sealed payload blob document — the locator under
   * which the sealed payload is fetched from the blob store. Null when no
   * payload was uploaded (mock-mode records created before the submission
   * pipeline). Redacted (staff-involved) records never carry this field.
   */
  payloadLocator: string | null;
  /**
   * Blob locator of the sealed outcome message (latest recorded note).
   * Present once the complaint was moved to finished with an uploaded
   * outcome blob; null otherwise.
   */
  outcomeLocator: string | null;
  /**
   * Blob locator of the UGC-only sealed outcome message for staff-involved
   * complaints (M080). Sealed with the UGC-only key so the UGC can read it;
   * the university never sees this text for staff-involved complaints.
   */
  outcomeLocatorUgc: string | null;
  createdAt: string;
  deadlineAt: string;
  status: Status;
  escalated: boolean;
  reopened: boolean;
  supportCount: number;
  outcomeHash: string | null;
  lastUpdatedAt: string;
}

export interface RedactedComplaintRecord {
  id: string;
  createdAt: string;
  category: Category;
  supportCount: number;
  status: Status;
}

export type ComplaintListItem = ComplaintRecord | RedactedComplaintRecord;

export interface UniversityRecord {
  id: string;
  name: string;
  domain: string;
  enrollmentCeiling: number;
  status: UniversityStatus;
}

export interface HistoryEntry {
  complaintId: string;
  status: Status;
  at: string;
  actorRole: HistoryActorRole;
  noteHash: string | null;
}
