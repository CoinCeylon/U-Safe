// Anchor repository tests (M093).

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAnchorRepository } from './anchors.js';

const REF_HASH = 'ab'.repeat(32);

interface AnchorRow {
  id: number;
  status: string;
  attempts: number;
  last_error: string | null;
  next_attempt_at: number | null;
  tx_hash: string | null;
}

const SCHEMA = `
CREATE TABLE anchors (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  ref_hash TEXT NOT NULL,
  tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX anchors_kind_ref_hash_unique ON anchors (kind, ref_hash);
`;

const allRows = (db: Database.Database): AnchorRow[] =>
  db.prepare('SELECT * FROM anchors ORDER BY id').all() as AnchorRow[];

describe('anchor repository (M093)', () => {
  let db: Database.Database;
  let repo: ReturnType<typeof createAnchorRepository>;

  beforeEach(() => {
    db = new Database(':memory:');
    db.exec(SCHEMA);
    repo = createAnchorRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  it('accepts a filing anchor and ignores duplicates', () => {
    expect(repo.enqueueAnchor({ kind: 'filing', refHash: REF_HASH })).toBe(true);
    expect(repo.enqueueAnchor({ kind: 'filing', refHash: REF_HASH })).toBe(false);
  });

  it('rejects an invalid kind or ref hash', () => {
    expect(() =>
      repo.enqueueAnchor({ kind: 'other' as never, refHash: REF_HASH }),
    ).toThrow();
    expect(() => repo.enqueueAnchor({ kind: 'filing', refHash: 'zz' })).toThrow();
  });

  it('takeDue returns only due pending rows', () => {
    repo.enqueueAnchor({ kind: 'filing', refHash: REF_HASH });
    const due = repo.takeDue(Date.now());
    expect(due).toHaveLength(1);
    expect(due[0]?.ref_hash).toBe(REF_HASH);
  });

  it('markSubmitted stores the tx hash and markConfirmed confirms', () => {
    repo.enqueueAnchor({ kind: 'filing', refHash: REF_HASH });
    const [anchor] = repo.takeDue(Date.now());
    if (!anchor) throw new Error('missing');
    repo.markSubmitted(anchor.id, 'txhash1');
    const submitted = repo.listSubmitted();
    expect(submitted).toHaveLength(1);
    expect(submitted[0]?.tx_hash).toBe('txhash1');
    expect(submitted[0]?.status).toBe('submitted');
    repo.markConfirmed(submitted[0]!.id);
    expect(allRows(db).find((row) => row.id === anchor.id)?.status).toBe(
      'confirmed',
    );
  });

  it('markRetry increments attempts, sanitises the error and schedules backoff', () => {
    repo.enqueueAnchor({ kind: 'status', refHash: REF_HASH });
    const [anchor] = repo.takeDue(Date.now());
    if (!anchor) throw new Error('missing');
    repo.markRetry(anchor.id, 'submit failed Bearer secret-token');
    // Not due again yet (backoff is in the future).
    expect(repo.takeDue(Date.now())).toHaveLength(0);
    const row = allRows(db).find((item) => item.id === anchor.id);
    expect(row?.attempts).toBe(1);
    expect(row?.last_error).toBe('submit failed Bearer [redacted]');
    expect(row?.status).toBe('pending');
    expect(row?.next_attempt_at).not.toBeNull();
  });

  it('markFailed marks a row failed', () => {
    repo.enqueueAnchor({ kind: 'filing', refHash: REF_HASH });
    const [anchor] = repo.takeDue(Date.now());
    if (!anchor) throw new Error('missing');
    repo.markFailed(anchor.id);
    expect(allRows(db).find((row) => row.id === anchor.id)?.status).toBe('failed');
  });
});
