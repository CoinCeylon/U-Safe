-- M114: extend anchors for deadline lifecycle and add deadline UTxO tracking.
-- SQLite cannot alter a CHECK constraint, so rebuild anchors while keeping all
-- rows and the unique (kind, ref_hash) index.

CREATE TABLE anchors_new (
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

INSERT INTO anchors_new (id, kind, ref_hash, tx_hash, status, attempts, last_error, next_attempt_at, created_at)
SELECT id, kind, ref_hash, tx_hash, status, attempts, last_error, next_attempt_at, created_at
FROM anchors;

DROP TABLE anchors;
ALTER TABLE anchors_new RENAME TO anchors;

CREATE UNIQUE INDEX IF NOT EXISTS anchors_kind_ref_hash_unique
  ON anchors (kind, ref_hash);

-- Deadline UTxO tracking. Hashes/identifiers only (no plaintext, no emails).
-- ref_hash is the complaint reference hash (same value used as the deadline
-- anchor ref). deadline_ms is the public deadline instant (POSIX ms).
-- closer_key_hash is the sponsor/closer public key hash (28 bytes hex).
CREATE TABLE IF NOT EXISTS deadline_utxos (
  ref_hash TEXT PRIMARY KEY,
  deadline_ms INTEGER NOT NULL,
  closer_key_hash TEXT NOT NULL,
  tx_hash TEXT,
  output_index INTEGER,
  state TEXT NOT NULL DEFAULT 'pending_lock'
    CHECK (state IN ('pending_lock', 'locked', 'overdue', 'closed', 'failed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
