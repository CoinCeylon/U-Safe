// Fast-forward the 14-day grace window for a university's previous Merkle
// epochs. Human test 6 uses this to prove that a student who was left out of
// the continuing roster can no longer file or support after rollover.
//
// Usage:
//   npm run try:expire-grace            # defaults to moratuwa
//   npm run try:expire-grace -- colombo

import Database from 'better-sqlite3';
import { resolve } from 'node:path';
import '../server/src/env.js';

const baseDir = process.env.INIT_CWD ?? process.cwd();
const configuredDatabasePath = [
  process.env.DATABASE_PATH,
  process.env.DB_PATH,
].find(
  (value): value is string => typeof value === 'string' && value.trim() !== '',
)?.trim();
const databasePath =
  configuredDatabasePath === undefined
    ? resolve(baseDir, 'server/data/usafe.db')
    : resolve(baseDir, configuredDatabasePath);
const universityId = process.argv[2] ?? 'moratuwa';

const db = new Database(databasePath);
try {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `UPDATE ml_epochs
       SET grace_until = ?
       WHERE university_id = ? AND is_current = 0
         AND (grace_until IS NULL OR grace_until > ?)`,
    )
    .run(now, universityId, now);

  const current = db
    .prepare(
      `SELECT epoch FROM ml_epochs
       WHERE university_id = ? AND is_current = 1`,
    )
    .get(universityId) as { epoch: number } | undefined;

  if (current === undefined) {
    console.error(`No Merkle epoch found for university ${universityId}.`);
    process.exitCode = 1;
  } else {
    console.log(
      `Expired ${result.changes} previous grace window(s) for ${universityId}; current epoch is ${current.epoch}.`,
    );
  }
} finally {
  db.close();
}
