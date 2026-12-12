-- Anchor records (M093).
-- Hashes only: kind is 'filing' or 'status', ref_hash is a 64-hex hash.
-- Exponential backoff is stored in next_attempt_at; created_at is epoch ms.
CREATE TABLE IF NOT EXISTS anchors (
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

CREATE UNIQUE INDEX IF NOT EXISTS anchors_kind_ref_hash_unique
  ON anchors (kind, ref_hash);
