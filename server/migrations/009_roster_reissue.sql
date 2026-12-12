-- Wallet-loss re-issue limit (M071): the timestamp is attached to the hashed
-- roster entry and never stores or returns the student's email.

ALTER TABLE roster ADD COLUMN reissued_at TEXT;
