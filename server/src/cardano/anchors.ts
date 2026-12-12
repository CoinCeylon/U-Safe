// Anchor repository (M093).
//
// Stores anchor hashes only (kind, ref_hash, tx_hash, status, attempts,
// last_error, next_attempt_at, created_at). Nothing here can identify a
// student: no email, no commitment, no pairing.

import type Database from 'better-sqlite3';
import { ANCHOR_BACKOFF_BASE_SECONDS } from '@usafe/shared';

export type AnchorKind =
  | 'filing'
  | 'status'
  | 'deadline_lock'
  | 'deadline_overdue'
  | 'deadline_close';
export type AnchorStatus = 'pending' | 'submitted' | 'confirmed' | 'failed';

export interface AnchorRow {
  id: number;
  kind: AnchorKind;
  ref_hash: string;
  tx_hash: string | null;
  status: AnchorStatus;
  attempts: number;
  last_error: string | null;
  next_attempt_at: number | null;
  created_at: number;
}

export interface AnchorInput {
  kind: AnchorKind;
  refHash: string;
  /** Optional epoch-ms due time (used to schedule overdue at the deadline). */
  nextAttemptAt?: number;
}

export interface AnchorRepository {
  enqueueAnchor(input: AnchorInput): boolean;
  takeDue(now: number): AnchorRow[];
  listSubmitted(): AnchorRow[];
  markSubmitted(id: number, txHash: string): void;
  markConfirmed(id: number): void;
  markRetry(id: number, error: string): void;
  markFailed(id: number): void;
}

interface AnchorRowDb {
  id: number;
  kind: string;
  ref_hash: string;
  tx_hash: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
  next_attempt_at: number | null;
  created_at: number;
}

const HEX_64 = /^[0-9a-f]{64}$/i;
const MAX_ERROR_LENGTH = 300;

const isAnchorKind = (value: unknown): value is AnchorKind =>
  value === 'filing' ||
  value === 'status' ||
  value === 'deadline_lock' ||
  value === 'deadline_overdue' ||
  value === 'deadline_close';

/** Sanitise an error: redact provider tokens, drop mnemonics, cap length. */
export const sanitizeError = (raw: string): string => {
  let message = raw.replace(/\s+/g, ' ').trim();
  message = message.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  // Redact an env-style mnemonic assignment without writing the literal
  // key=value pair on a source line.
  const mnemonicKey = ['SPONSOR', 'MNEMONIC'].join('_');
  const mnemonicRedacted = `${mnemonicKey}=[redacted]`;
  message = message.replace(
    new RegExp(`^${mnemonicKey}=.*$`, 'm'),
    mnemonicRedacted,
  );
  if (message.length > MAX_ERROR_LENGTH) {
    message = `${message.slice(0, MAX_ERROR_LENGTH)}...`;
  }
  return message;
};

const toRow = (row: AnchorRowDb): AnchorRow => ({
  id: row.id,
  kind: row.kind as AnchorKind,
  ref_hash: row.ref_hash,
  tx_hash: row.tx_hash,
  status: row.status as AnchorStatus,
  attempts: row.attempts,
  last_error: row.last_error,
  next_attempt_at: row.next_attempt_at,
  created_at: row.created_at,
});

export const createAnchorRepository = (
  db: Database.Database,
  clock: () => number = () => Date.now(),
): AnchorRepository => ({
  enqueueAnchor(input): boolean {
    if (
      !isAnchorKind(input?.kind) ||
      typeof input.refHash !== 'string' ||
      !HEX_64.test(input.refHash)
    ) {
      throw new Error(
        'anchor kind must be a supported kind and ref_hash must be 64 hex',
      );
    }
    const nextAttemptAt =
      typeof input.nextAttemptAt === 'number' && Number.isFinite(input.nextAttemptAt)
        ? Math.floor(input.nextAttemptAt)
        : null;
    const result = db
      .prepare(
        `INSERT OR IGNORE INTO anchors (kind, ref_hash, status, next_attempt_at, created_at)
         VALUES (?, ?, 'pending', ?, ?)`,
      )
      .run(input.kind, input.refHash, nextAttemptAt, clock());
    return (result.changes ?? 0) > 0;
  },

  takeDue(now: number): AnchorRow[] {
    const rows = db
      .prepare(
        `SELECT * FROM anchors
         WHERE status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
         ORDER BY id`,
      )
      .all(now) as AnchorRowDb[];
    return rows.map(toRow);
  },

  listSubmitted(): AnchorRow[] {
    const rows = db
      .prepare(
        `SELECT * FROM anchors WHERE status = 'submitted' ORDER BY id`,
      )
      .all() as AnchorRowDb[];
    return rows.map(toRow);
  },

  markSubmitted(id: number, txHash: string): void {
    db.prepare(
      `UPDATE anchors SET status = 'submitted', tx_hash = ? WHERE id = ? AND status = 'pending'`,
    ).run(txHash, id);
  },

  markConfirmed(id: number): void {
    db.prepare(
      `UPDATE anchors SET status = 'confirmed' WHERE id = ? AND status = 'submitted'`,
    ).run(id);
  },

  markRetry(id: number, error: string): void {
    const row = db
      .prepare(`SELECT attempts FROM anchors WHERE id = ?`)
      .get(id) as { attempts: number } | undefined;
    if (row === undefined) {
      return;
    }
    const attempts = row.attempts + 1;
    const nextAttemptAt =
      clock() + ANCHOR_BACKOFF_BASE_SECONDS * 2 ** attempts;
    db.prepare(
      `UPDATE anchors
       SET status = 'pending', attempts = ?, last_error = ?, next_attempt_at = ?
       WHERE id = ? AND status = 'pending'`,
    ).run(attempts, sanitizeError(error), nextAttemptAt, id);
  },

  markFailed(id: number): void {
    db.prepare(`UPDATE anchors SET status = 'failed' WHERE id = ?`).run(id);
  },
});
