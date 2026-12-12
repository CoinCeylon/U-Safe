import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAnchorRepository } from './anchors.js';
import type { AnchorRepository } from './anchors.js';
import { createAnchorHooks } from './anchorHooks.js';
import { createDeadlineUtxoRepository } from './deadlineUtxos.js';
import { filingAnchorHash, statusAnchorHash } from './anchorHash.js';

const SCHEMA = `
CREATE TABLE anchors (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('filing', 'status', 'deadline_lock', 'deadline_overdue', 'deadline_close')),
  ref_hash TEXT NOT NULL,
  tx_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'confirmed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX anchors_kind_ref_hash_unique ON anchors (kind, ref_hash);

CREATE TABLE deadline_utxos (
  ref_hash TEXT PRIMARY KEY,
  deadline_ms INTEGER NOT NULL,
  closer_key_hash TEXT NOT NULL,
  tx_hash TEXT,
  output_index INTEGER,
  state TEXT NOT NULL DEFAULT 'pending_lock',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

describe('anchorHooks (M114)', () => {
  let db: Database.Database;
  let repo: ReturnType<typeof createAnchorRepository>;
  let deadlineUtxos: ReturnType<typeof createDeadlineUtxoRepository>;

  beforeEach(() => {
    db = new Database(':memory:');
    db.exec(SCHEMA);
    repo = createAnchorRepository(db, () => 1_000);
    deadlineUtxos = createDeadlineUtxoRepository(db, () => 1_000);
  });

  afterEach(() => {
    db.close();
  });

  it('filing enqueues filing + deadline_lock and stores deadline utxo', async () => {
    const hooks = createAnchorHooks(repo, {
      closerKeyHash: '33'.repeat(28),
      deadlineUtxos,
    });
    await hooks.onComplaintFiled({
      complaintId: 'C-1',
      payloadHash: 'ab'.repeat(32),
      deadlineAt: '2026-01-01T00:00:00.000Z',
    });

    const rows = db
      .prepare('SELECT kind, ref_hash, next_attempt_at FROM anchors ORDER BY id')
      .all() as Array<{ kind: string; ref_hash: string; next_attempt_at: number | null }>;
    expect(rows.map((r) => r.kind)).toEqual(['filing', 'deadline_lock']);

    const expectedRef = await filingAnchorHash('C-1', 'ab'.repeat(32));
    expect(rows.every((r) => r.ref_hash === expectedRef)).toBe(true);

    const utxo = deadlineUtxos.get(expectedRef);
    expect(utxo?.state).toBe('pending_lock');
    expect(utxo?.deadline_ms).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
    expect(utxo?.closer_key_hash).toBe('33'.repeat(28));
  });

  it('each status change enqueues one anchor', async () => {
    const hooks = createAnchorHooks(repo);
    await hooks.onStatusChanged({ complaintId: 'C-1', status: 'pending_investigation', historyIndex: 1 });
    await hooks.onStatusChanged({ complaintId: 'C-1', status: 'finished', historyIndex: 2 });
    const rows = db.prepare('SELECT kind, ref_hash FROM anchors ORDER BY id').all() as Array<{ kind: string; ref_hash: string }>;
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.kind === 'status')).toBe(true);
    expect(rows[0]?.ref_hash).not.toBe(rows[1]?.ref_hash);
    expect(rows[0]?.ref_hash).toBe(await statusAnchorHash('C-1', 'pending_investigation', 1));
    expect(rows[1]?.ref_hash).toBe(await statusAnchorHash('C-1', 'finished', 2));
  });

  it('escalation enqueues overdue due at deadline time', async () => {
    const hooks = createAnchorHooks(repo);
    await hooks.onEscalated({
      complaintId: 'C-1',
      payloadHash: 'ab'.repeat(32),
      deadlineAt: '2026-01-01T00:00:00.000Z',
    });
    const row = db.prepare('SELECT kind, ref_hash, next_attempt_at FROM anchors').get() as
      | { kind: string; ref_hash: string; next_attempt_at: number | null }
      | undefined;
    expect(row?.kind).toBe('deadline_overdue');
    expect(row?.ref_hash).toBe(await filingAnchorHash('C-1', 'ab'.repeat(32)));
    expect(row?.next_attempt_at).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
  });

  it('finished enqueues close', async () => {
    const hooks = createAnchorHooks(repo);
    await hooks.onFinished({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32) });
    const row = db.prepare('SELECT kind, ref_hash FROM anchors').get() as { kind: string; ref_hash: string } | undefined;
    expect(row?.kind).toBe('deadline_close');
    expect(row?.ref_hash).toBe(await filingAnchorHash('C-1', 'ab'.repeat(32)));
  });

  it('replaying an event does not duplicate anchors', async () => {
    const hooks = createAnchorHooks(repo, { closerKeyHash: '33'.repeat(28), deadlineUtxos });
    const input = { complaintId: 'C-1', payloadHash: 'ab'.repeat(32), deadlineAt: '2026-01-01T00:00:00.000Z' };
    await hooks.onComplaintFiled(input);
    await hooks.onComplaintFiled(input);
    await hooks.onEscalated(input);
    await hooks.onEscalated(input);
    await hooks.onFinished({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32) });
    await hooks.onFinished({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32) });

    const rows = db.prepare('SELECT kind FROM anchors ORDER BY id').all() as Array<{ kind: string }>;
    expect(rows.map((r) => r.kind)).toEqual(['filing', 'deadline_lock', 'deadline_overdue', 'deadline_close']);
  });

  it('a throwing queue never breaks the hook call', async () => {
    const throwingRepo: AnchorRepository = {
      enqueueAnchor() {
        throw new Error('db down');
      },
      takeDue() { return []; },
      listSubmitted() { return []; },
      markSubmitted() {},
      markConfirmed() {},
      markRetry() {},
      markFailed() {},
    };
    const hooks = createAnchorHooks(throwingRepo, {
      closerKeyHash: '33'.repeat(28),
      deadlineUtxos,
    });
    await expect(
      hooks.onComplaintFiled({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32), deadlineAt: '2026-01-01T00:00:00.000Z' }),
    ).resolves.toBeUndefined();
    await expect(
      hooks.onEscalated({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32), deadlineAt: '2026-01-01T00:00:00.000Z' }),
    ).resolves.toBeUndefined();
    await expect(
      hooks.onFinished({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32) }),
    ).resolves.toBeUndefined();
  });

  it('ANCHOR_HOOKS off switch disables enqueueing', async () => {
    const hooks = createAnchorHooks(repo, { enabled: false, closerKeyHash: '33'.repeat(28), deadlineUtxos });
    await hooks.onComplaintFiled({ complaintId: 'C-1', payloadHash: 'ab'.repeat(32), deadlineAt: '2026-01-01T00:00:00.000Z' });
    const count = (db.prepare('SELECT COUNT(*) as c FROM anchors').get() as { c: number }).c;
    expect(count).toBe(0);
  });

  it('migration 015 keeps existing anchor rows and allows deadline kinds', () => {
    const mdb = new Database(':memory:');
    mdb.exec(`
      CREATE TABLE anchors (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('filing', 'status')),
        ref_hash TEXT NOT NULL,
        tx_hash TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'confirmed', 'failed')),
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        next_attempt_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX anchors_kind_ref_hash_unique ON anchors (kind, ref_hash);
      INSERT INTO anchors (kind, ref_hash, tx_hash, status, attempts, last_error, next_attempt_at, created_at)
      VALUES ('filing', '1111111111111111111111111111111111111111111111111111111111111111', 'tx-old', 'confirmed', 1, NULL, NULL, 100);
    `);

    const sql = readFileSync(resolve(process.cwd(), 'server/migrations/015_anchor_deadline_kinds.sql'), 'utf8');
    mdb.exec(sql);

    const rows = mdb.prepare('SELECT kind, ref_hash, tx_hash, status FROM anchors ORDER BY id').all() as Array<{kind:string;ref_hash:string;tx_hash:string;status:string}>;
    expect(rows).toEqual([{ kind: 'filing', ref_hash: '1111111111111111111111111111111111111111111111111111111111111111', tx_hash: 'tx-old', status: 'confirmed' }]);

    // New kinds are accepted.
    mdb.prepare(`INSERT INTO anchors (kind, ref_hash, status, created_at) VALUES ('deadline_lock', '2222222222222222222222222222222222222222222222222222222222222222', 'pending', 200)`).run();
    mdb.prepare(`INSERT INTO anchors (kind, ref_hash, status, created_at) VALUES ('deadline_overdue', '3333333333333333333333333333333333333333333333333333333333333333', 'pending', 201)`).run();
    mdb.prepare(`INSERT INTO anchors (kind, ref_hash, status, created_at) VALUES ('deadline_close', '4444444444444444444444444444444444444444444444444444444444444444', 'pending', 202)`).run();
    const count = (mdb.prepare('SELECT COUNT(*) as c FROM anchors').get() as {c:number}).c;
    expect(count).toBe(4);

    // deadline_utxos table exists.
    mdb.prepare(`INSERT INTO deadline_utxos (ref_hash, deadline_ms, closer_key_hash, state, created_at, updated_at)
      VALUES ('2222222222222222222222222222222222222222222222222222222222222222', 1700000000000, '33333333333333333333333333333333333333333333333333333333', 'pending_lock', 1, 1)`).run();
    const utxo = mdb.prepare('SELECT ref_hash, state FROM deadline_utxos').get() as {ref_hash:string;state:string};
    expect(utxo).toEqual({ ref_hash: '2222222222222222222222222222222222222222222222222222222222222222', state: 'pending_lock' });
    mdb.close();
  });
});
