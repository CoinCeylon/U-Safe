-- M117: real UGC multi-signature approvals.
-- Adds expiry and tx-signature tracking for the two-phase flow:
-- (a) CIP-8 signData approvals, (b) CIP-30 signTx partial co-signatures.

ALTER TABLE ugc_actions ADD COLUMN expires_at TEXT;
ALTER TABLE ugc_actions ADD COLUMN unsigned_tx TEXT;
ALTER TABLE ugc_actions ADD COLUMN tx_hash TEXT;

CREATE TABLE IF NOT EXISTS ugc_tx_signatures (
  action_id TEXT NOT NULL,
  officer_id INTEGER NOT NULL,
  witness_set TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  PRIMARY KEY (action_id, officer_id),
  FOREIGN KEY (action_id) REFERENCES ugc_actions (id),
  FOREIGN KEY (officer_id) REFERENCES staff (id)
);
