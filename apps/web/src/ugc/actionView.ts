// Pure formatting helpers for the UGC actions view (M075). Keeping these out
// of the DOM code makes the approval progress and status labels testable in
// Node, where the web workspace's unit tests run.

import type { BadgeVariant } from '../ui/badge';

export interface UgcActionApprovalView {
  officerId: number;
  displayName: string | null;
  signedAt: string;
}

export interface UgcActionView {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  status: string;
  proposedBy: { id: number; displayName: string | null };
  createdAt: string;
  decidedAt: string | null;
  expiresAt?: string | null;
  result: Record<string, unknown> | null;
  approvals: UgcActionApprovalView[];
  approvalsRequired: number;
}

const KIND_LABELS: Record<string, string> = {
  register_university: 'Register university',
  suspend_university: 'Suspend university',
  set_ceiling: 'Change enrollment ceiling',
};

export const actionKindLabel = (kind: string): string =>
  KIND_LABELS[kind] ?? kind;

const payloadString = (
  payload: Record<string, unknown>,
  key: string,
): string => (typeof payload[key] === 'string' ? payload[key] : '');

export const actionSubject = (action: UgcActionView): string => {
  switch (action.kind) {
    case 'register_university': {
      const name = payloadString(action.payload, 'name') || 'New university';
      const domain = payloadString(action.payload, 'domain');
      return domain === '' ? name : `${name} (${domain})`;
    }
    case 'suspend_university':
      return payloadString(action.payload, 'universityId') || 'Unknown university';
    case 'set_ceiling': {
      const universityId =
        payloadString(action.payload, 'universityId') || 'Unknown university';
      const ceiling = action.payload.enrollmentCeiling;
      return typeof ceiling === 'number'
        ? `${universityId} (ceiling ${ceiling})`
        : universityId;
    }
    default:
      return action.id;
  }
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const actionStatusLabel = (status: string): string =>
  STATUS_LABELS[status] ?? status;

const STATUS_VARIANTS: Record<string, BadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export const actionStatusVariant = (status: string): BadgeVariant =>
  STATUS_VARIANTS[status] ?? 'neutral';

export const approvalProgress = (action: UgcActionView): string => {
  const approved = Math.min(action.approvals.length, action.approvalsRequired);
  return `${approved} of ${action.approvalsRequired} officers approved`;
};

export const approvalNames = (action: UgcActionView): string[] =>
  action.approvals.map(
    (approval) => approval.displayName ?? `Officer ${approval.officerId}`,
  );

export const universityStatusVariant = (status: string): BadgeVariant => {
  if (status === 'active') {
    return 'success';
  }
  if (status === 'suspended') {
    return 'danger';
  }
  return 'neutral';
};

export const universityStatusLabel = (status: string): string =>
  status === 'active' || status === 'suspended'
    ? status.charAt(0).toUpperCase() + status.slice(1)
    : status;
