// Shared LedgerAdapter contract-test context (M108).
//
// Builds a fresh SQLite database with the mock-ledger schema and seeds one
// university, so the generic `ledger.contract.test.ts` suite can run against
// the mock adapter. The Midnight adapter uses its own context factory.

import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { LedgerAdapter } from '../ledger.js';
import { MockLedger } from '../mock.js';

export interface LedgerContractContext {
  ledger: LedgerAdapter;
  universityId: string;
  cleanup: () => void;
}

const SCHEMA = `
  CREATE TABLE universities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    domain TEXT NOT NULL,
    enrollment_ceiling INTEGER NOT NULL DEFAULT 0,
    public_key_jwk TEXT,
    community_key_wrapped_for_ugc TEXT,
    status TEXT NOT NULL DEFAULT 'active'
  );
  CREATE TABLE ml_epochs (
    university_id TEXT NOT NULL,
    epoch INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    grace_until TEXT,
    is_current INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (university_id, epoch),
    FOREIGN KEY (university_id) REFERENCES universities (id)
  );
  CREATE UNIQUE INDEX ml_epochs_one_current
    ON ml_epochs (university_id) WHERE is_current = 1;
  CREATE TABLE ml_leaves (
    university_id TEXT NOT NULL,
    epoch INTEGER NOT NULL,
    leaf_index INTEGER NOT NULL,
    commitment TEXT NOT NULL,
    PRIMARY KEY (university_id, epoch, leaf_index),
    UNIQUE (university_id, epoch, commitment),
    FOREIGN KEY (university_id, epoch) REFERENCES ml_epochs (university_id, epoch)
  );
  CREATE TABLE ml_roots (
    university_id TEXT NOT NULL,
    epoch INTEGER NOT NULL,
    root TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (university_id, epoch, root),
    FOREIGN KEY (university_id, epoch) REFERENCES ml_epochs (university_id, epoch)
  );
  CREATE TABLE ml_nullifiers (
    kind TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (kind, value)
  );
  CREATE TABLE ml_complaints (
    id TEXT PRIMARY KEY,
    university_id TEXT NOT NULL,
    category TEXT NOT NULL,
    urgency TEXT NOT NULL,
    staff_involved INTEGER NOT NULL DEFAULT 0,
    owner_role TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_locator TEXT,
    created_at TEXT NOT NULL,
    deadline_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'not_started',
    escalated INTEGER NOT NULL DEFAULT 0,
    reopened INTEGER NOT NULL DEFAULT 0,
    support_count INTEGER NOT NULL DEFAULT 0,
    outcome_hash TEXT,
    outcome_locator TEXT,
    outcome_locator_ugc TEXT,
    last_updated_at TEXT NOT NULL,
    FOREIGN KEY (university_id) REFERENCES universities (id)
  );
  CREATE TABLE ml_history (
    complaint_id TEXT NOT NULL,
    status TEXT NOT NULL,
    at TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    note_hash TEXT,
    FOREIGN KEY (complaint_id) REFERENCES ml_complaints (id)
  );
  CREATE TABLE ml_notes (
    complaint_id TEXT NOT NULL,
    sealed_blob_hash TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (complaint_id) REFERENCES ml_complaints (id)
  );
  CREATE TABLE ml_complaint_sequence (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    next_value INTEGER NOT NULL
  );
  INSERT INTO ml_complaint_sequence (id, next_value) VALUES (1, 1);
`;

export function createMockLedgerContext(): LedgerContractContext {
  const dir = mkdtempSync(join(tmpdir(), 'usafe-contract-'));
  const db = new Database(join(dir, 'usafe.db'));
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  const universityId = 'uni-contract';
  db.prepare(
    'INSERT INTO universities (id, name, domain, enrollment_ceiling) VALUES (?, ?, ?, ?)',
  ).run(universityId, 'Contract University', 'contract.ac.lk', 100);
  const ledger = new MockLedger(db);
  return {
    ledger,
    universityId,
    cleanup: () => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
