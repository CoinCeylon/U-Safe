import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../server/src/db/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tsxBin = join(root, 'node_modules', '.bin', 'tsx');
const migrationsDir = join(root, 'server', 'migrations');

const runReconcile = (env: NodeJS.ProcessEnv) =>
  spawnSync(tsxBin, ['scripts/reconcile.ts'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', ...env },
    timeout: 30_000,
  });

describe('npm run reconcile', () => {
  it('reports that anchoring is not configured and exits 0', () => {
    const result = runReconcile({
      DATABASE_PATH: ':memory:',
      SPONSOR_MNEMONIC: '',
    });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(
      'Cardano anchoring is not configured; nothing to reconcile',
    );
  });

  it('still reports missing anchors when a sponsor is configured', () => {
    const dir = mkdtempSync(join(tmpdir(), 'usafe-reconcile-'));
    const dbPath = join(dir, 'reconcile.db');
    const db = openDatabase(dbPath, migrationsDir);
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO universities (id, name, domain, enrollment_ceiling, status)
       VALUES ('u-reconcile', 'University', 'reconcile.edu', 1000, 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO ml_complaints (
         id, university_id, category, urgency, staff_involved, owner_role,
         payload_hash, payload_locator, created_at, deadline_at, status,
         escalated, reopened, support_count, outcome_hash, last_updated_at
       ) VALUES (?, 'u-reconcile', 'verbal', 'normal', 0, 'university',
         ?, NULL, ?, ?, 'not_started', 0, 0, 0, NULL, ?)`,
    ).run('c-reconcile', 'ab'.repeat(32), now, now, now);
    db.close();

    try {
      const result = runReconcile({
        DATABASE_PATH: dbPath,
        SPONSOR_MNEMONIC: 'test sponsor mnemonic',
      });

      expect(result.status).toBe(1);
      expect(result.stdout).toContain('missing=1');
      expect(result.stdout).toContain(
        '- [missing] filing c-reconcile: no filing anchor row for complaint',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
