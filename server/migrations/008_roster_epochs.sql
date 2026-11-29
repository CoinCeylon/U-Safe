-- Academic-year rollover (M070): keep old roots through a short grace window
-- while building a separate, empty tree for continuing students.

ALTER TABLE roster
  ADD COLUMN eligible INTEGER NOT NULL DEFAULT 1 CHECK (eligible IN (0, 1));

CREATE TABLE ml_epochs (
  university_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  grace_until TEXT,
  is_current INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0, 1)),
  PRIMARY KEY (university_id, epoch),
  FOREIGN KEY (university_id) REFERENCES universities (id)
);

CREATE UNIQUE INDEX ml_epochs_one_current
  ON ml_epochs (university_id) WHERE is_current = 1;

INSERT INTO ml_epochs (university_id, epoch, created_at, grace_until, is_current)
SELECT u.id,
       1,
       COALESCE(
         (SELECT MIN(created_at) FROM ml_roots WHERE university_id = u.id),
         datetime('now')
       ),
       NULL,
       1
FROM universities AS u;

ALTER TABLE ml_leaves RENAME TO ml_leaves_before_epochs;
CREATE TABLE ml_leaves (
  university_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  leaf_index INTEGER NOT NULL,
  commitment TEXT NOT NULL,
  PRIMARY KEY (university_id, epoch, leaf_index),
  UNIQUE (university_id, epoch, commitment),
  FOREIGN KEY (university_id, epoch)
    REFERENCES ml_epochs (university_id, epoch)
);
INSERT INTO ml_leaves (university_id, epoch, leaf_index, commitment)
SELECT university_id, 1, leaf_index, commitment FROM ml_leaves_before_epochs;
DROP TABLE ml_leaves_before_epochs;

ALTER TABLE ml_roots RENAME TO ml_roots_before_epochs;
CREATE TABLE ml_roots (
  university_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  root TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (university_id, epoch, root),
  FOREIGN KEY (university_id, epoch)
    REFERENCES ml_epochs (university_id, epoch)
);
INSERT INTO ml_roots (university_id, epoch, root, created_at)
SELECT university_id, 1, root, created_at FROM ml_roots_before_epochs;
DROP TABLE ml_roots_before_epochs;

CREATE INDEX ml_roots_by_epoch_created
  ON ml_roots (university_id, epoch, created_at DESC);
