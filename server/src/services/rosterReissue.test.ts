import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '../db/migrate.js';
import {
  allowRosterReenrollment,
  emailHash,
  RosterReissueError,
} from './roster.js';

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));
const salt = 'reissue-test-salt';
const email = 'student@one.edu';

describe('wallet-loss roster re-issue (M071)', () => {
  let db: Database.Database;
  const hash = emailHash(salt, email);

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities (id, name, domain, enrollment_ceiling)
       VALUES ('uni-1', 'University One', 'one.edu', 100)`,
    ).run();
    db.prepare(
      `INSERT INTO roster (university_id, email_hash, enrolled_at)
       VALUES ('uni-1', ?, '2026-03-01T00:00:00.000Z')`,
    ).run(hash);
  });

  afterEach(() => {
    db.close();
  });

  it('clears enrollment and refuses a second re-issue in the same semester', () => {
    allowRosterReenrollment(
      db,
      'uni-1',
      email,
      salt,
      new Date('2026-04-15T12:00:00.000Z'),
    );

    const row = db
      .prepare('SELECT enrolled_at, reissued_at FROM roster WHERE email_hash = ?')
      .get(hash) as { enrolled_at: string | null; reissued_at: string | null };
    expect(row.enrolled_at).toBeNull();
    expect(row.reissued_at).toBe('2026-04-15T12:00:00.000Z');

    expect(() =>
      allowRosterReenrollment(
        db,
        'uni-1',
        email,
        salt,
        new Date('2026-06-30T23:59:59.000Z'),
      ),
    ).toThrowError(RosterReissueError);
  });

  it('allows a new re-issue in the next UTC semester', () => {
    allowRosterReenrollment(
      db,
      'uni-1',
      email,
      salt,
      new Date('2026-06-30T23:59:59.000Z'),
    );
    db.prepare('UPDATE roster SET enrolled_at = ? WHERE email_hash = ?').run(
      '2026-07-01T00:00:00.000Z',
      hash,
    );

    allowRosterReenrollment(
      db,
      'uni-1',
      email,
      salt,
      new Date('2026-07-01T00:00:00.000Z'),
    );
    const row = db
      .prepare('SELECT enrolled_at, reissued_at FROM roster WHERE email_hash = ?')
      .get(hash) as { enrolled_at: string | null; reissued_at: string | null };
    expect(row.enrolled_at).toBeNull();
    expect(row.reissued_at).toBe('2026-07-01T00:00:00.000Z');
  });

  it('does not permit re-issue for inactive or already-unenrolled entries', () => {
    db.prepare('UPDATE roster SET eligible = 0 WHERE email_hash = ?').run(hash);
    expect(() =>
      allowRosterReenrollment(
        db,
        'uni-1',
        email,
        salt,
        new Date('2026-04-15T12:00:00.000Z'),
      ),
    ).toThrowError(RosterReissueError);

    db.prepare('UPDATE roster SET eligible = 1, enrolled_at = NULL WHERE email_hash = ?')
      .run(hash);
    expect(() =>
      allowRosterReenrollment(
        db,
        'uni-1',
        email,
        salt,
        new Date('2026-04-15T12:00:00.000Z'),
      ),
    ).toThrowError(RosterReissueError);
  });
});
