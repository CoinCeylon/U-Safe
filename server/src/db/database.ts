import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runMigrations } from './migrate.js';

export const openDatabase = (dbPath: string, migrationsDir: string): Database.Database => {
  // better-sqlite3 understands ':memory:' as a private in-memory database, but
  // resolve(':memory:') would turn it into a real file under the current
  // directory. Pass the special name through unchanged and skip mkdir.
  const isInMemory = dbPath === ':memory:';
  if (!isInMemory) {
    mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  }
  const db = new Database(isInMemory ? dbPath : resolve(dbPath));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db, resolve(migrationsDir));
  return db;
};