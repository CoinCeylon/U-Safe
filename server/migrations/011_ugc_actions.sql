-- UGC multi-signature actions (M074).
--
-- An action is proposed by one UGC officer and only executes after enough
-- distinct officers approve it. In mock mode each approval stores an HMAC
-- signature over the action; M117 replaces it with a real wallet signature.

CREATE TABLE IF NOT EXISTS ugc_actions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  proposed_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  result_json TEXT,
  FOREIGN KEY (proposed_by) REFERENCES staff (id)
);

CREATE TABLE IF NOT EXISTS ugc_approvals (
  action_id TEXT NOT NULL,
  officer_id INTEGER NOT NULL,
  signature TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  PRIMARY KEY (action_id, officer_id),
  FOREIGN KEY (action_id) REFERENCES ugc_actions (id),
  FOREIGN KEY (officer_id) REFERENCES staff (id)
);

CREATE INDEX IF NOT EXISTS idx_ugc_approvals_action
  ON ugc_approvals (action_id);
