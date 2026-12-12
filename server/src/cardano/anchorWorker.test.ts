// Anchor worker tests (M093), including the Done-when sequence: a fake
// submit fails twice then succeeds, confirmations go 0, 1, then 2, and a
// permanently failing anchor ends failed.

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ANCHOR_MAX_ATTEMPTS } from '@usafe/shared';
import { createAnchorRepository } from './anchors.js';
import {
  createAnchorWorker,
  type AnchorWorkerDeps,
} from './anchorWorker.js';

const REF_HASH = 'aa'.repeat(32);

interface Harness {
  db: Database.Database;
  worker: ReturnType<typeof createAnchorWorker>;
  advance: (ms: number) => void;
}

const createDb = (): Database.Database => {
  const db = new Database(':memory:');
  db.exec(
    `CREATE TABLE anchors (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL,
      ref_hash TEXT NOT NULL,
      tx_hash TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_attempt_at INTEGER,
      created_at INTEGER NOT NULL
    );`,
  );
  return db;
};

const setup = (): Harness => {
  const db = createDb();
  let now = 1_000_000;
  const repo = createAnchorRepository(db, () => now);
  repo.enqueueAnchor({ kind: 'filing', refHash: REF_HASH });

  let submitCalls = 0;
  const confirmationQueue = [0, 1, 2];
  const deps: AnchorWorkerDeps = {
    repo,
    build: (kind, refHash) => Promise.resolve(`tx-for-${refHash}`),
    submit: (tx) => {
      submitCalls += 1;
      if (submitCalls < 3) {
        return Promise.reject(new Error('submit failed'));
      }
      return Promise.resolve(`txhash-${tx}`);
    },
    getConfirmations: () => Promise.resolve(confirmationQueue.shift() ?? 0),
    clock: () => now,
  };
  const worker = createAnchorWorker(deps);
  return {
    db,
    worker,
    advance: (ms: number) => {
      now += ms;
    },
  };
};

describe('anchor worker (M093)', () => {
  let harness: Harness | undefined;

  beforeEach(() => {
    harness = undefined;
  });

  afterEach(() => {
    harness?.db.close();
  });

  it('retries a failing submit, then confirms after 2 confirmations', async () => {
    harness = setup();
    // Attempt 1 fails.
    await harness.worker.tick();
    // Advance past the backoff (base 60s, so 240s is enough) and fail again.
    harness.advance(10_000_000);
    await harness.worker.tick();
    // Advance past the next backoff; the third attempt succeeds.
    harness.advance(10_000_000);
    await harness.worker.tick();
    // Confirmations 0, 1, then 2.
    await harness.worker.tick();
    await harness.worker.tick();
    await harness.worker.tick();

    const row = (
      harness.db
        .prepare('SELECT * FROM anchors ORDER BY id')
        .get() as { status: string; tx_hash: string | null }
    );
    expect(row.status).toBe('confirmed');
    expect(row.tx_hash).toBe(`txhash-tx-for-${REF_HASH}`);
  });

  it('marks a permanently failing anchor failed after max attempts', async () => {
    const db = createDb();
    let now = 1_000_000;
    const repo = createAnchorRepository(db, () => now);
    repo.enqueueAnchor({ kind: 'status', refHash: REF_HASH });
    const deps = {
      repo,
      build: () => Promise.resolve('tx'),
      submit: (): Promise<string> => Promise.reject(new Error('submit failed')),
      getConfirmations: (): Promise<number> => Promise.resolve(0),
      clock: () => now,
    };
    const worker = createAnchorWorker(deps);
    // Three failed attempts (one tick per backoff window).
    for (let i = 0; i < ANCHOR_MAX_ATTEMPTS; i += 1) {
      await worker.tick();
      now += 10_000_000;
    }
    // The next due tick sees attempts >= max and marks failed.
    await worker.tick();
    const row = db
      .prepare('SELECT status FROM anchors ORDER BY id')
      .get() as { status: string };
    expect(row.status).toBe('failed');
    db.close();
  });
});
