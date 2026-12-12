// UGC multi-signature actions (M117).
//
// Approval phase: each officer signs a canonical action message
// (kind, canonical payload hash, expiry) with CIP-8 signData. The server
// verifies the signature with Mesh checkSignature and checks the signer's
// payment key hash is one of the registered officer key hashes.
// Transaction phase: after two distinct valid approvals the action becomes
// awaiting_tx_signatures (real mode) or executes immediately (mock mode). The
// server never stores officer private keys.

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { checkSignature, resolvePaymentKeyHash } from '@meshsdk/core';
import { addVKeyWitnessSetToTransaction } from '@meshsdk/core-cst';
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
export type UgcActionStatus =
  | 'pending'
  | 'awaiting_tx_signatures'
  | 'approved'
  | 'rejected';

export type UgcActionFailure =
  | 'not_found'
  | 'invalid_payload'
  | 'duplicate_domain'
  | 'university_not_found'
  | 'invalid_signature'
  | 'not_officer'
  | 'expired'
  | 'replay';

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

export type RegisterUniversityPayload = z.infer<typeof registerUniversityPayloadSchema>;
export type SuspendUniversityPayload = z.infer<typeof suspendUniversityPayloadSchema>;
export type SetCeilingPayload = z.infer<typeof setCeilingPayloadSchema>;

export interface ApprovalSignature {
  /** COSE_Sign1 signature hex. */
  signature: string;
  /** COSE_Key hex. */
  key: string;
}

const parsePayload = (kind: UgcActionKind, payload: unknown): Record<string, unknown> => {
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
  expiresAt: string | null;
  result: Record<string, unknown> | null;
  approvals: UgcActionApproval[];
  approvalsRequired: number;
  unsignedTx: string | null;
  txHash: string | null;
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
  expires_at: string | null;
  result_json: string | null;
  unsigned_tx: string | null;
  tx_hash: string | null;
}

const asKind = (value: string): UgcActionKind =>
  value === 'register_university' || value === 'suspend_university' || value === 'set_ceiling'
    ? value
    : 'register_university';

const asStatus = (value: string): UgcActionStatus =>
  value === 'approved' || value === 'rejected' || value === 'awaiting_tx_signatures'
    ? value
    : 'pending';

const parseJsonRecord = (value: string | null): Record<string, unknown> | null => {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export const canonicalPayloadHash = (payload: Record<string, unknown>): string =>
  createHash('sha256').update(JSON.stringify(payload)).digest('hex');

/** Canonical message signed by officers (phase a). */
export const canonicalApprovalMessage = (input: {
  kind: UgcActionKind;
  payloadHash: string;
  expiresAt: string;
}): string => `usafe:ugc-action:v1|${input.kind}|${input.payloadHash}|${input.expiresAt}`;

const loadAllowedOfficerKeyHashes = (db: Database.Database): Set<string> => {
  const allowed = new Set<string>();
  // Primary source: deployments/preprod.json ugcMultisig.keyHashes.
  try {
    const deploymentPath = path.resolve(process.cwd(), 'deployments/preprod.json');
    if (existsSync(deploymentPath)) {
      const parsed = JSON.parse(readFileSync(deploymentPath, 'utf8')) as {
        ugcMultisig?: { keyHashes?: unknown };
      };
      const hashes = parsed.ugcMultisig?.keyHashes;
      if (Array.isArray(hashes)) {
        for (const h of hashes) {
          if (typeof h === 'string' && /^[0-9a-f]{56}$/i.test(h)) allowed.add(h.toLowerCase());
        }
      }
    }
  } catch {
    // ignore; fallback below
  }
  // Dev/test fallback: derive from registered UGC officer staff addresses.
  if (allowed.size === 0) {
    const rows = db
      .prepare(`SELECT address FROM staff WHERE role IN ('ugc', 'ugc_officer') AND address IS NOT NULL AND address <> ''`)
      .all() as Array<{ address: string }>;
    for (const row of rows) {
      try {
        const hash = resolvePaymentKeyHash(row.address);
        if (typeof hash === 'string' && hash.length > 0) allowed.add(hash.toLowerCase());
      } catch {
        // ignore non-cardano/dev addresses
      }
    }
  }
  return allowed;
};

const rowToAction = (db: Database.Database, row: ActionRow): UgcAction => {
  const approvals = db
    .prepare(
      `SELECT a.officer_id, a.signed_at, s.display_name
       FROM ugc_approvals a JOIN staff s ON s.id = a.officer_id
       WHERE a.action_id = ?
       ORDER BY a.signed_at ASC, a.officer_id ASC`,
    )
    .all(row.id) as Array<{ officer_id: number; signed_at: string; display_name: string | null }>;

  return {
    id: row.id,
    kind: asKind(row.kind),
    payload: parseJsonRecord(row.payload_json) ?? {},
    status: asStatus(row.status),
    proposedBy: { id: Number(row.proposed_by), displayName: row.proposer_name },
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    expiresAt: row.expires_at,
    result: parseJsonRecord(row.result_json),
    approvals: approvals.map((a) => ({
      officerId: Number(a.officer_id),
      displayName: a.display_name,
      signedAt: a.signed_at,
    })),
    approvalsRequired: UGC_ACTION_APPROVALS_REQUIRED,
    unsignedTx: row.unsigned_tx ?? null,
    txHash: row.tx_hash ?? null,
  };
};

const ACTION_SELECT = `
  SELECT a.id, a.kind, a.payload_json, a.status, a.proposed_by,
         a.created_at, a.decided_at, a.expires_at, a.result_json,
         a.unsigned_tx, a.tx_hash,
         s.display_name AS proposer_name
  FROM ugc_actions a JOIN staff s ON s.id = a.proposed_by
`;

export const getUgcAction = (db: Database.Database, actionId: string): UgcAction | null => {
  const row = db.prepare(`${ACTION_SELECT} WHERE a.id = ?`).get(actionId) as ActionRow | undefined;
  return row === undefined ? null : rowToAction(db, row);
};

export const listUgcActions = (db: Database.Database): UgcAction[] => {
  const rows = db.prepare(`${ACTION_SELECT} ORDER BY a.created_at DESC, a.rowid DESC`).all() as ActionRow[];
  return rows.map((row) => rowToAction(db, row));
};

const universityIdBase = (name: string): string =>
  name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'university';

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

const executeAction = (db: Database.Database, kind: UgcActionKind, payload: Record<string, unknown>): Record<string, unknown> => {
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
      return { universityId: university.id, status: university.status };
    }
    case 'suspend_university': {
      const suspension = suspendUniversityPayloadSchema.parse(payload);
      const updated = db.prepare(`UPDATE universities SET status = 'suspended' WHERE id = ?`).run(suspension.universityId);
      if (updated.changes !== 1) throw new UgcActionError('university_not_found', 'university not found');
      return { universityId: suspension.universityId, status: 'suspended' };
    }
    case 'set_ceiling': {
      const ceiling = setCeilingPayloadSchema.parse(payload);
      const updated = db.prepare('UPDATE universities SET enrollment_ceiling = ? WHERE id = ?').run(ceiling.enrollmentCeiling, ceiling.universityId);
      if (updated.changes !== 1) throw new UgcActionError('university_not_found', 'university not found');
      return { universityId: ceiling.universityId, enrollmentCeiling: ceiling.enrollmentCeiling };
    }
  }
};

export const isUgcOfficer = (staff: StaffAccount): boolean =>
  staff.role === 'ugc' || staff.role === 'ugc_officer';

const verifyOfficerApproval = async (
  db: Database.Database,
  officer: StaffAccount,
  message: string,
  signature: ApprovalSignature,
): Promise<void> => {
  if (!isUgcOfficer(officer)) throw new UgcActionError('not_officer', 'only a UGC officer may sign this action');
  if (typeof signature?.signature !== 'string' || typeof signature?.key !== 'string' || !signature.signature || !signature.key) {
    throw new UgcActionError('invalid_signature', 'missing approval signature');
  }
  let valid = false;
  try {
    valid = await checkSignature(message, { key: signature.key, signature: signature.signature }, officer.address);
  } catch {
    valid = false;
  }
  if (!valid) throw new UgcActionError('invalid_signature', 'invalid approval signature');

  const allowed = loadAllowedOfficerKeyHashes(db);
  let signerHash = '';
  try {
    signerHash = resolvePaymentKeyHash(officer.address).toLowerCase();
  } catch {
    signerHash = '';
  }
  if (!signerHash || (allowed.size > 0 && !allowed.has(signerHash))) {
    throw new UgcActionError('not_officer', 'officer key is not registered for UGC approvals');
  }
};

const defaultExpiry = (now: Date): string =>
  new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

export interface ProposeUgcActionInput {
  kind: UgcActionKind;
  payload: unknown;
  officer: StaffAccount;
  /** CIP-8 signData signature over the canonical approval message. */
  approvalSignature: ApprovalSignature;
  /** Optional expiry override (ISO). */
  expiresAt?: string;
  now?: Date;
  /** Mock-mode execution seam. Defaults to true when mode is mock-like. */
  executeOnThreshold?: boolean;
}

export const proposeUgcAction = async (
  db: Database.Database,
  input: ProposeUgcActionInput,
): Promise<UgcAction> => {
  const payload = parsePayload(input.kind, input.payload);
  if (input.kind === 'register_university') {
    const domain = registerUniversityPayloadSchema.parse(payload).domain;
    const existing = db.prepare('SELECT id FROM universities WHERE domain = ?').get(domain) as { id: string } | undefined;
    if (existing !== undefined) throw new UgcActionError('duplicate_domain', 'this email domain is already registered');
  } else {
    const universityId = String(payload.universityId);
    if (getUniversity(db, universityId) === null) throw new UgcActionError('university_not_found', 'university not found');
  }

  const now = input.now ?? new Date();
  const expiresAt = input.expiresAt ?? defaultExpiry(now);
  if (Date.parse(expiresAt) <= now.getTime()) throw new UgcActionError('expired', 'action is expired');
  const payloadHash = canonicalPayloadHash(payload);
  const message = canonicalApprovalMessage({ kind: input.kind, payloadHash, expiresAt });
  await verifyOfficerApproval(db, input.officer, message, input.approvalSignature);

  const id = randomBytes(12).toString('hex');
  const payloadJson = JSON.stringify(payload);
  const createdAt = now.toISOString();
  const signatureJson = JSON.stringify({
    key: input.approvalSignature.key,
    signature: input.approvalSignature.signature,
    message,
  });

  const transaction = db.transaction((): void => {
    db.prepare(
      `INSERT INTO ugc_actions (id, kind, payload_json, status, proposed_by, created_at, expires_at)
       VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
    ).run(id, input.kind, payloadJson, input.officer.id, createdAt, expiresAt);
    db.prepare(
      `INSERT INTO ugc_approvals (action_id, officer_id, signature, signed_at)
       VALUES (?, ?, ?, ?)`,
    ).run(id, input.officer.id, signatureJson, createdAt);
  });
  transaction();

  const action = getUgcAction(db, id);
  if (action === null) throw new Error('failed to create UGC action');
  return action;
};

const countDistinctApprovals = (db: Database.Database, actionId: string): number => {
  const row = db.prepare('SELECT COUNT(*) as c FROM ugc_approvals WHERE action_id = ?').get(actionId) as { c: number };
  return Number(row.c);
};

export interface ApproveUgcActionInput {
  actionId: string;
  officer: StaffAccount;
  approvalSignature: ApprovalSignature;
  now?: Date;
  /** When true (mock mode), execute once threshold is met. */
  executeOnThreshold?: boolean;
  /** Real-mode hook to build unsigned tx when threshold is met. */
  buildUnsignedTx?: (action: UgcAction) => Promise<string | null>;
}

export const approveUgcAction = async (
  db: Database.Database,
  input: ApproveUgcActionInput,
): Promise<UgcAction> => {
  const now = input.now ?? new Date();
  const row = db.prepare(`${ACTION_SELECT} WHERE a.id = ?`).get(input.actionId) as ActionRow | undefined;
  if (row === undefined) throw new UgcActionError('not_found', 'action not found');
  if (row.status !== 'pending') {
    return rowToAction(db, row);
  }
  if (row.expires_at && Date.parse(row.expires_at) <= now.getTime()) {
    throw new UgcActionError('expired', 'action is expired');
  }

  const payload = parseJsonRecord(row.payload_json) ?? {};
  const payloadHash = canonicalPayloadHash(payload);
  const message = canonicalApprovalMessage({
    kind: asKind(row.kind),
    payloadHash,
    expiresAt: row.expires_at ?? '',
  });
  await verifyOfficerApproval(db, input.officer, message, input.approvalSignature);

  // Replay/duplicate: same officer cannot approve twice.
  const existing = db
    .prepare('SELECT 1 FROM ugc_approvals WHERE action_id = ? AND officer_id = ?')
    .get(row.id, input.officer.id);
  if (existing) {
    // Idempotent no-op for same officer; does not add a second approval.
    return getUgcAction(db, row.id) as UgcAction;
  }

  const signatureJson = JSON.stringify({
    key: input.approvalSignature.key,
    signature: input.approvalSignature.signature,
    message,
  });
  db.prepare(
    `INSERT INTO ugc_approvals (action_id, officer_id, signature, signed_at)
     VALUES (?, ?, ?, ?)`,
  ).run(row.id, input.officer.id, signatureJson, now.toISOString());

  const approvals = countDistinctApprovals(db, row.id);
  if (approvals >= UGC_ACTION_APPROVALS_REQUIRED) {
    if (input.executeOnThreshold !== false) {
      // Mock mode / local execution path.
      const result = executeAction(db, asKind(row.kind), payload);
      db.prepare(
        `UPDATE ugc_actions SET status = 'approved', decided_at = ?, result_json = ? WHERE id = ? AND status = 'pending'`,
      ).run(now.toISOString(), JSON.stringify(result), row.id);
    } else {
      const unsignedTx = input.buildUnsignedTx ? await input.buildUnsignedTx(rowToAction(db, row)) : null;
      db.prepare(
        `UPDATE ugc_actions SET status = 'awaiting_tx_signatures', unsigned_tx = ? WHERE id = ? AND status = 'pending'`,
      ).run(unsignedTx, row.id);
    }
  }

  const action = getUgcAction(db, input.actionId);
  if (action === null) throw new UgcActionError('not_found', 'action not found');
  return action;
};

export interface SubmitUgcTxSignaturesInput {
  actionId: string;
  officer: StaffAccount;
  /** CIP-30 signTx partial witness set (hex). */
  witnessSet: string;
  now?: Date;
  /** Merge sponsor + officer witness sets and submit; returns tx hash. */
  mergeAndSubmit?: (action: UgcAction, witnessSets: string[]) => Promise<string>;
  /** Optional post-submit Midnight/mock ledger hook. */
  onSubmitted?: (action: UgcAction, txHash: string) => Promise<void> | void;
}

export const submitUgcTxSignature = async (
  db: Database.Database,
  input: SubmitUgcTxSignaturesInput,
): Promise<UgcAction> => {
  const now = input.now ?? new Date();
  const row = db.prepare(`${ACTION_SELECT} WHERE a.id = ?`).get(input.actionId) as ActionRow | undefined;
  if (row === undefined) throw new UgcActionError('not_found', 'action not found');
  if (row.status !== 'awaiting_tx_signatures') return rowToAction(db, row);
  if (!isUgcOfficer(input.officer)) throw new UgcActionError('not_officer', 'only a UGC officer may sign this action');
  if (typeof input.witnessSet !== 'string' || input.witnessSet.trim() === '') {
    throw new UgcActionError('invalid_signature', 'missing tx witness set');
  }

  // Only officers who approved phase (a) may co-sign tx.
  const approved = db
    .prepare('SELECT 1 FROM ugc_approvals WHERE action_id = ? AND officer_id = ?')
    .get(row.id, input.officer.id);
  if (!approved) throw new UgcActionError('not_officer', 'officer did not approve this action');

  // Structural validation: witness must merge into the stored unsigned tx.
  if (row.unsigned_tx) {
    const txHex = row.unsigned_tx;
    const wsHex = input.witnessSet;
    const isHex = (v: string) => /^[0-9a-f]+$/i.test(v) && v.length % 2 === 0;
    if (isHex(txHex)) {
      if (!isHex(wsHex)) throw new UgcActionError('invalid_signature', 'invalid tx witness set');
      try {
        addVKeyWitnessSetToTransaction(txHex, wsHex);
      } catch {
        throw new UgcActionError('invalid_signature', 'invalid tx witness set');
      }
    }
  }

  db.prepare(
    `INSERT OR IGNORE INTO ugc_tx_signatures (action_id, officer_id, witness_set, signed_at)
     VALUES (?, ?, ?, ?)`,
  ).run(row.id, input.officer.id, input.witnessSet, now.toISOString());

  const sigRows = db.prepare('SELECT witness_set FROM ugc_tx_signatures WHERE action_id = ? ORDER BY officer_id').all(row.id) as Array<{ witness_set: string }>;
  if (sigRows.length >= UGC_ACTION_APPROVALS_REQUIRED && input.mergeAndSubmit) {
    const action = rowToAction(db, row);
    const txHash = await input.mergeAndSubmit(action, sigRows.map((s) => s.witness_set));
    db.prepare(`UPDATE ugc_actions SET status = 'approved', decided_at = ?, tx_hash = ? WHERE id = ? AND status = 'awaiting_tx_signatures'`)
      .run(now.toISOString(), txHash, row.id);
    const finalAction = getUgcAction(db, row.id);
    if (finalAction && input.onSubmitted) await input.onSubmitted(finalAction, txHash);
    return finalAction ?? rowToAction(db, row);
  }

  return getUgcAction(db, row.id) as UgcAction;
};

export const rejectUgcAction = (
  db: Database.Database,
  input: { actionId: string; officer: StaffAccount; now?: Date },
): UgcAction => {
  const now = input.now ?? new Date();
  const transaction = db.transaction((): void => {
    const row = db.prepare('SELECT status FROM ugc_actions WHERE id = ?').get(input.actionId) as { status: string } | undefined;
    if (row === undefined) throw new UgcActionError('not_found', 'action not found');
    if (row.status !== 'pending' && row.status !== 'awaiting_tx_signatures') return;
    db.prepare(`UPDATE ugc_actions SET status = 'rejected', decided_at = ?, result_json = ? WHERE id = ? AND status IN ('pending','awaiting_tx_signatures')`)
      .run(now.toISOString(), JSON.stringify({ rejectedBy: input.officer.id }), input.actionId);
  });
  transaction();
  const action = getUgcAction(db, input.actionId);
  if (action === null) throw new UgcActionError('not_found', 'action not found');
  return action;
};
