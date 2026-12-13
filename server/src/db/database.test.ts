import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './database.js';

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));

describe('openDatabase', () => {
  it("does not create a file named ':memory:' in the working directory", () => {
    const originalCwd = process.cwd();
    const workDir = mkdtempSync(join(tmpdir(), 'usafe-memory-'));
    process.chdir(workDir);
    try {
      const db = openDatabase(':memory:', migrationsDir);
      db.close();
      expect(readdirSync(workDir)).toEqual([]);
    } finally {
      process.chdir(originalCwd);
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it('creates the parent directory and database file for a normal path', () => {
    const workDir = mkdtempSync(join(tmpdir(), 'usafe-db-'));
    try {
      const dbPath = join(workDir, 'nested', 'usafe.db');
      const db = openDatabase(dbPath, migrationsDir);
      db.close();
      expect(existsSync(dbPath)).toBe(true);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
