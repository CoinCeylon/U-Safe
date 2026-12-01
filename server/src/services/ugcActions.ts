// UGC multi-signature actions (M074).
//
// A UGC officer proposes a university action; the action only executes after
// UGC_ACTION_APPROVALS_REQUIRED distinct officers approve. In mock mode an
// approval signature is an HMAC-SHA256 over the action and the approving
// officer, keyed with a server-only secret. It is a deliberate stand-in for the
// real CIP-30 wallet signature that M117 will verify against each officer's
// registered key hash. The server never stores a private key.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type Database from 'better-sqlite3';
import { UGC_ACTION_APPROVALS_REQUIRED } from '@usafe/shared';
import { z } from 'zod';
import type { StaffAccount } from './staffAuth.js';
import { createUniversity, getUniversity } from './universities.js';

export const UGC_ACTION_KINDS = [
  'register_university',
  'suspend_university',
  'set_ceiling',
] as const;

export type UgcActionKind = (typeof UGC_ACTION_KINDS)[number];
export type UgcActionStatus = 'pending' | 'approved' | 'rejected';

export type UgcActionFailure =
  | 'not_found'
  | 'invalid_payload'
  | 'duplicate_domain'
  | 'university_not_found';

export class UgcActionError extends Error {
  constructor(
    readonly reason: UgcActionFailure,
    message?: string,
  ) {
    super(message ?? reason);
    this.name = 'UgcActionError';
  }
}

const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/,
    'invalid email domain',
  );

const ceilingSchema = z.number().int().positive().max(1_000_000);

const registerUniversityPayloadSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    domain: domainSchema,
    enrollmentCeiling: ceilingSchema,
    registrarEmail: z.string().trim().email(),
  })
  .strict();

const suspendUniversityPayloadSchema = z
  .object({ universityId: z.string().trim().min(1) })
  .strict();

const setCeilingPayloadSchema = z
  .object({
    universityId: z.string().trim().min(1),
    enrollmentCeiling: ceilingSchema,
  })
  .strict();

export type RegisterUniversityPayload = z.infer<
  typeof registerUniversityPayloadSchema
>;
export type SuspendUniversityPayload = z.infer<
  typeof suspendUniversityPayloadSchema
>;
export type SetCeilingPayload = z.infer<typeof setCeilingPayloadSchema>;

const parsePayload = (
  kind: UgcActionKind,
  payload: unknown,
): Record<string, unknown> => {
  let parsed: Record<string, unknown>;
  try {
    switch (kind) {
      case 'register_university':
        parsed = registerUniversityPayloadSchema.parse(payload);
        break;
      case 'suspend_university':
        parsed = suspendUniversityPayloadSchema.parse(payload);
        break;
      case 'set_ceiling':
        parsed = setCeilingPayloadSchema.parse(payload);
        break;
    }
  } catch {
    throw new UgcActionError('invalid_payload', 'invalid action payload');
  }
  return parsed;
};

export interface UgcActionApproval {
  officerId: number;
  displayName: string | null;
  signedAt: string;
}

export interface UgcAction {
  id: string;
  kind: UgcActionKind;
  payload: Record<string, unknown>;
  status: UgcActionStatus;
  proposedBy: { id: number; displayName: string | null };
  createdAt: string;
  decidedAt: string | null;
  result: Record<string, unknown> | null;
  approvals: UgcActionApproval[];
  approvalsRequired: number;
}

interface ActionRow {
  id: string;
  kind: string;
  payload_json: string;
  status: string;
  proposed_by: number;
  proposer_name: string | null;
  created_at: string;
  decided_at: string | null;
  result_json: string | null;
}

const asKind = (value: string): UgcActionKind =>
  value === 'register_university' ||
  value === 'suspend_university' ||
  value === 'set_ceiling'
    ? value
    : 'register_university';

const asStatus = (value: string): UgcActionStatus =>
  value === 'approved' || value === 'rejected' ? value : 'pending';

const parseJsonRecord = (value: string | null): Record<string, unknown> | null => {
  if (value === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const rowToAction = (db: Database.Database, row: ActionRow): UgcAction => {
  const approvals = db
    .prepare(
      `SELECT a.officer_id, a.signed_at, s.display_name
       FROM ugc_approvals a JOIN staff s ON s.id = a.officer_id
       WHERE a.action_id = ?
       ORDER BY a.signed_at ASC, a.officer_id ASC`,
    )
    .all(row.id) as Array<{
    officer_id: number;
    signed_at: string;
    display_name: string | null;
  }>;

  return {
    id: row.id,
    kind: asKind(row.kind),
    payload: parseJsonRecord(row.payload_json) ?? {},
    status: asStatus(row.status),
    proposedBy: {
      id: Number(row.proposed_by),
      displayName: row.proposer_name,
    },
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    result: parseJsonRecord(row.result_json),
    approvals: approvals.map((approval) => ({
      officerId: Number(approval.officer_id),
      displayName: approval.display_name,
      signedAt: approval.signed_at,
    })),
    approvalsRequired: UGC_ACTION_APPROVALS_REQUIRED,
  };
};

const ACTION_SELECT = `
  SELECT a.id, a.kind, a.payload_json, a.status, a.proposed_by,
         a.created_at, a.decided_at, a.result_json,
         s.display_name AS proposer_name
  FROM ugc_actions a JOIN staff s ON s.id = a.proposed_by
`;

export const getUgcAction = (
  db: Database.Database,
  actionId: string,
): UgcAction | null => {
  const row = db
    .prepare(`${ACTION_SELECT} WHERE a.id = ?`)
    .get(actionId) as ActionRow | undefined;
  return row === undefined ? null : rowToAction(db, row);
};

export const listUgcActions = (db: Database.Database): UgcAction[] => {
  const rows = db
    .prepare(`${ACTION_SELECT} ORDER BY a.created_at DESC, a.rowid DESC`)
    .all() as ActionRow[];
  return rows.map((row) => rowToAction(db, row));
};

/**
 * Mock-mode approval signature. Binding the officer id means two officers can
 * never share a signature, and binding the stored payload means a changed
 * payload invalidates every approval.
 */
export const mockApprovalSignature = (
  secret: string,
  action: { id: string; kind: string; payloadJson: string },
  officerId: number,
): string =>
  createHmac('sha256', secret)
    .update(
      [
        'ugc-action-v1',
        action.id,
        action.kind,
        action.payloadJson,
        String(officerId),
      ].join('|'),
    )
    .digest('hex');

const signaturesMatch = (expected: string, stored: string): boolean => {
  const expectedBytes = Buffer.from(expected, 'hex');
  const storedBytes = Buffer.from(stored, 'hex');
  return (
    expectedBytes.length > 0 &&
    expectedBytes.length === storedBytes.length &&
    timingSafeEqual(expectedBytes, storedBytes)
  );
};

const universityIdBase = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'university';

const uniqueUniversityId = (db: Database.Database, name: string): string => {
  const base = universityIdBase(name);
  let id = base;
  let suffix = 2;
  while (getUniversity(db, id) !== null) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  return id;
};

const executeAction = (
  db: Database.Database,
  kind: UgcActionKind,
  payload: Record<string, unknown>,
): Record<string, unknown> => {
  switch (kind) {
    case 'register_university': {
      const registration = registerUniversityPayloadSchema.parse(payload);
      const university = createUniversity(db, {
        id: uniqueUniversityId(db, registration.name),
        name: registration.name,
        domain: registration.domain,
        enrollment_ceiling: registration.enrollmentCeiling,
        status: 'active',
      });
      // The registrar email is a staff contact address from the approved
      // proposal; it is not a student identifier and is never paired with a
      // commitment or complaint.
      return { universityId: university.id, status: university.status };
    }
    case 'suspend_university': {
      const suspension = suspendUniversityPayloadSchema.parse(payload);
      const updated = db
        .prepare(`UPDATE universities SET status = 'suspended' WHERE id = ?`)
        .run(suspension.universityId);
      if (updated.changes !== 1) {
        throw new UgcActionError('university_not_found', 'university not found');
      }
      return { universityId: suspension.universityId, status: 'suspended' };
    }
    case 'set_ceiling': {
      const ceiling = setCeilingPayloadSchema.parse(payload);
      const updated = db
        .prepare('UPDATE universities SET enrollment_ceiling = ? WHERE id = ?')
        .run(ceiling.enrollmentCeiling, ceiling.universityId);
      if (updated.changes !== 1) {
        throw new UgcActionError('university_not_found', 'university not found');
      }
      return {
        universityId: ceiling.universityId,
        enrollmentCeiling: ceiling.enrollmentCeiling,
      };
    }
  }
};

export const proposeUgcAction = (
  db: Database.Database,
  input: {
    kind: UgcActionKind;
    payload: unknown;
    officer: StaffAccount;
    signatureSecret: string;
    now?: Date;
  },
): UgcAction => {
  const payload = parsePayload(input.kind, input.payload);

  if (input.kind === 'register_university') {
    const domain = registerUniversityPayloadSchema.parse(payload).domain;
    const existing = db
      .prepare('SELECT id FROM universities WHERE domain = ?')
      .get(domain) as { id: string } | undefined;
    if (existing !== undefined) {
      throw new UgcActionError(
        'duplicate_domain',
        'this email domain is already registered',
      );
    }
  } else {
    const universityId = String(payload.universityId);
    if (getUniversity(db, universityId) === null) {
      throw new UgcActionError('university_not_found', 'university not found');
    }
  }

  const id = randomBytes(12).toString('hex');
  const payloadJson = JSON.stringify(payload);
  const createdAt = (input.now ?? new Date()).toISOString();
  // Proposing is the proposer's signature: the action starts with one of the
  // required distinct approvals, so one more officer can execute it. This is
  // the Human test 7 flow (officer 1 proposes, officer 2 approves) and still
  // means no single officer can register or suspend a university alone.
  const transaction = db.transaction((): void => {
    db.prepare(
      `INSERT INTO ugc_actions
         (id, kind, payload_json, status, proposed_by, created_at)
       VALUES (?, ?, ?, 'pending', ?, ?)`,
    ).run(id, input.kind, payloadJson, input.officer.id, createdAt);
    db.prepare(
      `INSERT INTO ugc_approvals (action_id, officer_id, signature, signed_at)
       VALUES (?, ?, ?, ?)`,
    ).run(
      id,
      input.officer.id,
      mockApprovalSignature(
        input.signatureSecret,
        { id, kind: input.kind, payloadJson },
        input.officer.id,
      ),
      createdAt,
    );
  });
  transaction();

  const action = getUgcAction(db, id);
  if (action === null) {
    throw new Error('failed to create UGC action');
  }
  return action;
};

const countValidApprovals = (
  db: Database.Database,
  action: { id: string; kind: string; payloadJson: string },
  secret: string,
): number => {
  const rows = db
    .prepare('SELECT officer_id, signature FROM ugc_approvals WHERE action_id = ?')
    .all(action.id) as Array<{ officer_id: number; signature: string }>;
  let valid = 0;
  for (const row of rows) {
    const expected = mockApprovalSignature(secret, action, Number(row.officer_id));
    if (signaturesMatch(expected, row.signature)) {
      valid += 1;
    }
  }
  return valid;
};

/**
 * Records one officer's approval. Approving twice with the same officer does
 * not add a second signature. Once enough distinct valid signatures exist the
 * action executes in the same transaction, so it can never execute twice.
 */
export const approveUgcAction = (
  db: Database.Database,
  input: {
    actionId: string;
    officer: StaffAccount;
    signatureSecret: string;
    now?: Date;
  },
): UgcAction => {
  const now = input.now ?? new Date();
  const transaction = db.transaction((): void => {
    const row = db
      .prepare(
        `SELECT id, kind, payload_json, status FROM ugc_actions WHERE id = ?`,
      )
      .get(input.actionId) as
      | { id: string; kind: string; payload_json: string; status: string }
      | undefined;
    if (row === undefined) {
      throw new UgcActionError('not_found', 'action not found');
    }
    if (row.status !== 'pending') {
      return;
    }

    // A repeated approval by the same officer is ignored by the primary key,
    // so only distinct officers ever count.
    db.prepare(
      `INSERT OR IGNORE INTO ugc_approvals
         (action_id, officer_id, signature, signed_at)
       VALUES (?, ?, ?, ?)`,
    ).run(
      row.id,
      input.officer.id,
      mockApprovalSignature(
        input.signatureSecret,
        { id: row.id, kind: row.kind, payloadJson: row.payload_json },
        input.officer.id,
      ),
      now.toISOString(),
    );
    const approvals = countValidApprovals(
      db,
      { id: row.id, kind: row.kind, payloadJson: row.payload_json },
      input.signatureSecret,
    );
    if (approvals < UGC_ACTION_APPROVALS_REQUIRED) {
      return;
    }

    const payload = parsePayload(asKind(row.kind), JSON.parse(row.payload_json));
    const result = executeAction(db, asKind(row.kind), payload);
    db.prepare(
      `UPDATE ugc_actions
       SET status = 'approved', decided_at = ?, result_json = ?
       WHERE id = ? AND status = 'pending'`,
    ).run(now.toISOString(), JSON.stringify(result), row.id);
  });
  transaction();

  const action = getUgcAction(db, input.actionId);
  if (action === null) {
    throw new UgcActionError('not_found', 'action not found');
  }
  return action;
};

/**
 * Any UGC officer may reject a pending proposal. A rejection is final and does
 * not need a second signature: approval is the controlled action, while a
 * rejection only prevents it. The rejecting officer's id is recorded in
 * `result_json`; no university or ceiling change is executed.
 */
export const rejectUgcAction = (
  db: Database.Database,
  input: {
    actionId: string;
    officer: StaffAccount;
    now?: Date;
  },
): UgcAction => {
  const now = input.now ?? new Date();
  const transaction = db.transaction((): void => {
    const row = db
      .prepare('SELECT status FROM ugc_actions WHERE id = ?')
      .get(input.actionId) as { status: string } | undefined;
    if (row === undefined) {
      throw new UgcActionError('not_found', 'action not found');
    }
    if (row.status !== 'pending') {
      return;
    }
    db.prepare(
      `UPDATE ugc_actions
       SET status = 'rejected', decided_at = ?, result_json = ?
       WHERE id = ? AND status = 'pending'`,
    ).run(
      now.toISOString(),
      JSON.stringify({ rejectedBy: input.officer.id }),
      input.actionId,
    );
  });
  transaction();

  const action = getUgcAction(db, input.actionId);
  if (action === null) {
    throw new UgcActionError('not_found', 'action not found');
  }
  return action;
};

