// Deadline UTxO tracking (M114).
//
// Stores only hashes/identifiers and public timing/state needed to build the
// deadline lifecycle transactions. No plaintext, no emails, no student data.

import type Database from 'better-sqlite3';

export type DeadlineState =
  | 'pending_lock'
  | 'locked'
  | 'overdue'
  | 'closed'
  | 'failed';

export interface DeadlineUtxoRow {
  ref_hash: string;
  deadline_ms: number;
  closer_key_hash: string;
  tx_hash: string | null;
  output_index: number | null;
  state: DeadlineState;
  created_at: number;
  updated_at: number;
}

const HEX_64 = /^[0-9a-f]{64}$/i;
const HEX_56 = /^[0-9a-f]{56}$/i;

const assertRefHash = (value: string): string => {
  if (typeof value !== 'string' || !HEX_64.test(value)) {
    throw new Error('ref_hash must be 64 hex');
  }
  return value.toLowerCase();
};

const assertCloser = (value: string): string => {
  if (typeof value !== 'string' || !HEX_56.test(value)) {
    throw new Error('closer_key_hash must be 56 hex');
  }
  return value.toLowerCase();
};

export interface DeadlineUtxoRepository {
  upsertPendingLock(input: {
    refHash: string;
    deadlineMs: number;
    closerKeyHash: string;
  }): void;
  get(refHash: string): DeadlineUtxoRow | null;
  markLocked(refHash: string, txHash: string, outputIndex: number | null): void;
  markOverdue(refHash: string, txHash: string, outputIndex: number | null): void;
  markClosed(refHash: string, txHash: string): void;
  markFailed(refHash: string): void;
}

export const createDeadlineUtxoRepository = (
  db: Database.Database,
  clock: () => number = () => Date.now(),
): DeadlineUtxoRepository => ({
  upsertPendingLock(input): void {
    const refHash = assertRefHash(input.refHash);
    const closer = assertCloser(input.closerKeyHash);
    if (!Number.isFinite(input.deadlineMs) || input.deadlineMs <= 0) {
      throw new Error('deadline_ms must be a positive number');
    }
    const now = clock();
    db.prepare(
      `INSERT INTO deadline_utxos (ref_hash, deadline_ms, closer_key_hash, state, created_at, updated_at)
       VALUES (?, ?, ?, 'pending_lock', ?, ?)
       ON CONFLICT(ref_hash) DO UPDATE SET
         deadline_ms = excluded.deadline_ms,
         closer_key_hash = excluded.closer_key_hash,
         updated_at = excluded.updated_at`,
    ).run(refHash, Math.floor(input.deadlineMs), closer, now, now);
  },

  get(refHash: string): DeadlineUtxoRow | null {
    const row = db
      .prepare('SELECT * FROM deadline_utxos WHERE ref_hash = ?')
      .get(assertRefHash(refHash)) as DeadlineUtxoRow | undefined;
    return row ?? null;
  },

  markLocked(refHash: string, txHash: string, outputIndex: number | null): void {
    db.prepare(
      `UPDATE deadline_utxos
       SET state = 'locked', tx_hash = ?, output_index = ?, updated_at = ?
       WHERE ref_hash = ?`,
    ).run(txHash, outputIndex, clock(), assertRefHash(refHash));
  },

  markOverdue(refHash: string, txHash: string, outputIndex: number | null): void {
    db.prepare(
      `UPDATE deadline_utxos
       SET state = 'overdue', tx_hash = ?, output_index = ?, updated_at = ?
       WHERE ref_hash = ?`,
    ).run(txHash, outputIndex, clock(), assertRefHash(refHash));
  },

  markClosed(refHash: string, txHash: string): void {
    db.prepare(
      `UPDATE deadline_utxos
       SET state = 'closed', tx_hash = ?, updated_at = ?
       WHERE ref_hash = ?`,
    ).run(txHash, clock(), assertRefHash(refHash));
  },

  markFailed(refHash: string): void {
    db.prepare(
      `UPDATE deadline_utxos SET state = 'failed', updated_at = ? WHERE ref_hash = ?`,
    ).run(clock(), assertRefHash(refHash));
  },
});
