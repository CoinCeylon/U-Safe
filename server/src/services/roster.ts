import { createHash } from 'node:crypto';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { getUniversity } from './universities.js';

export interface RosterImportResult {
  accepted: number;
  rejected: number;
  errors: Array<{ row: number; reason: string }>;
}

export interface RosterStats {
  rosterCount: number;
  enrolledCount: number;
  notEnrolledCount: number;
  enrollmentCeiling: number;
}

export interface ContinuingRosterResult extends RosterImportResult {
  /** Internal database ids; never sent to the registrar UI. */
  rosterIds: number[];
}

export type ReissueFailure =
  | 'not_found'
  | 'not_eligible'
  | 'not_enrolled'
  | 'already_reissued';

export class RosterReissueError extends Error {
  constructor(readonly reason: ReissueFailure) {
    super('could not allow re-enrollment for this roster entry');
    this.name = 'RosterReissueError';
  }
}

const emailSchema = z.string().email();

export const emailHash = (salt: string, email: string): string =>
  createHash('sha256').update(salt + email.toLowerCase()).digest('hex');

/** Returns aggregate roster counts only; individual enrollment state is never exposed. */
export const getRosterStats = (
  db: Database.Database,
  universityId: string,
): RosterStats | null => {
  const university = getUniversity(db, universityId);
  if (university === null) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT COUNT(*) AS roster_count,
              COALESCE(SUM(CASE WHEN enrolled_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS enrolled_count
       FROM roster WHERE university_id = ? AND eligible = 1`,
    )
    .get(universityId) as { roster_count: number; enrolled_count: number };
  const rosterCount = Number(row.roster_count);
  const enrolledCount = Number(row.enrolled_count);

  return {
    rosterCount,
    enrolledCount,
    notEnrolledCount: Math.max(0, rosterCount - enrolledCount),
    enrollmentCeiling: university.enrollment_ceiling,
  };
};

export const importRoster = (
  db: Database.Database,
  universityId: string,
  csvText: string,
  salt: string,
): RosterImportResult => {
  const university = getUniversity(db, universityId);
  if (university === null) {
    throw new Error('university not found');
  }

  const rawLines = csvText.split(/\r?\n/);
  const numbered = rawLines
    .map((line, idx) => ({ line, no: idx + 1 }))
    .filter((entry) => entry.line.trim() !== '');

  let dataRows = numbered;
  if (dataRows.length > 0 && dataRows[0]?.line.toLowerCase().includes('email') === true) {
    dataRows = dataRows.slice(1);
  }

  const errors: Array<{ row: number; reason: string }> = [];
  let accepted = 0;
  const seen = new Set<string>();

  const existingRows = db
    .prepare('SELECT email_hash, eligible FROM roster WHERE university_id = ?')
    .all(university.id) as Array<{ email_hash: string; eligible: number }>;
  const existing = new Map(existingRows.map((r) => [r.email_hash, r.eligible === 1]));

  for (const { line, no } of dataRows) {
    const parts = line.split(',');
    if (parts.length < 2) {
      errors.push({ row: no, reason: 'expected email,index_number' });
      continue;
    }
    const emailRaw = parts[0];
    if (emailRaw === undefined) {
      errors.push({ row: no, reason: 'expected email,index_number' });
      continue;
    }
    const email = emailRaw.trim().toLowerCase();
    // index_number is intentionally not stored

    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      errors.push({ row: no, reason: 'invalid email' });
      continue;
    }

    const domain = email.split('@')[1] ?? '';
    if (domain !== university.domain) {
      errors.push({ row: no, reason: 'domain mismatch' });
      continue;
    }

    const hash = emailHash(salt, email);
    if (seen.has(hash) || existing.get(hash) === true) {
      errors.push({ row: no, reason: 'duplicate' });
      continue;
    }

    if (existing.has(hash)) {
      db.prepare(
        'UPDATE roster SET eligible = 1, enrolled_at = NULL WHERE university_id = ? AND email_hash = ?',
      ).run(university.id, hash);
    } else {
      db.prepare('INSERT INTO roster (university_id, email_hash) VALUES (?, ?)').run(
        university.id,
        hash,
      );
    }
    seen.add(hash);
    existing.set(hash, true);
    accepted += 1;
  }

  return { accepted, rejected: errors.length, errors };
};

/**
 * Validates the continuing-student CSV against hashed roster entries without
 * returning an email, email hash, or individual enrollment state.
 */
export const findContinuingRoster = (
  db: Database.Database,
  universityId: string,
  csvText: string,
  salt: string,
): ContinuingRosterResult => {
  const university = getUniversity(db, universityId);
  if (university === null) {
    throw new Error('university not found');
  }

  const rawLines = csvText.split(/\r?\n/);
  let numbered = rawLines
    .map((line, idx) => ({ line, row: idx + 1 }))
    .filter((entry) => entry.line.trim() !== '');
  if (numbered[0]?.line.toLowerCase().includes('email') === true) {
    numbered = numbered.slice(1);
  }

  const errors: Array<{ row: number; reason: string }> = [];
  const rosterIds: number[] = [];
  const seen = new Set<string>();
  const findRow = db.prepare(
    'SELECT id FROM roster WHERE university_id = ? AND email_hash = ?',
  );

  for (const { line, row } of numbered) {
    const parts = line.split(',');
    const emailRaw = parts[0];
    if (parts.length < 2 || emailRaw === undefined) {
      errors.push({ row, reason: 'expected email,index_number' });
      continue;
    }
    const email = emailRaw.trim().toLowerCase();
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      errors.push({ row, reason: 'invalid email' });
      continue;
    }
    if ((email.split('@')[1] ?? '') !== university.domain) {
      errors.push({ row, reason: 'domain mismatch' });
      continue;
    }
    const hash = emailHash(salt, email);
    if (seen.has(hash)) {
      errors.push({ row, reason: 'duplicate' });
      continue;
    }
    const rosterRow = findRow.get(universityId, hash) as { id: number } | undefined;
    if (rosterRow === undefined) {
      errors.push({ row, reason: 'not in roster' });
      continue;
    }
    seen.add(hash);
    rosterIds.push(Number(rosterRow.id));
  }

  return {
    accepted: rosterIds.length,
    rejected: errors.length,
    errors,
    rosterIds,
  };
};

/**
 * Clears a current roster entry's enrollment flag for wallet recovery. The
 * email is hashed for lookup, and a UTC Jan/July semester window limits use.
 */
export const allowRosterReenrollment = (
  db: Database.Database,
  universityId: string,
  email: string,
  salt: string,
  now: Date = new Date(),
): void => {
  const startMonth = now.getUTCMonth() < 6 ? 0 : 6;
  const semesterStart = new Date(
    Date.UTC(now.getUTCFullYear(), startMonth, 1),
  ).toISOString();
  const reissuedAt = now.toISOString();
  const hash = emailHash(salt, email.trim());

  const transaction = db.transaction(() => {
    const row = db
      .prepare(
        `SELECT id, eligible, enrolled_at, reissued_at
         FROM roster WHERE university_id = ? AND email_hash = ?`,
      )
      .get(universityId, hash) as
      | {
          id: number;
          eligible: number;
          enrolled_at: string | null;
          reissued_at: string | null;
        }
      | undefined;
    if (row === undefined) {
      throw new RosterReissueError('not_found');
    }
    if (
      row.reissued_at !== null &&
      Date.parse(row.reissued_at) >= Date.parse(semesterStart)
    ) {
      throw new RosterReissueError('already_reissued');
    }
    if (row.eligible !== 1) {
      throw new RosterReissueError('not_eligible');
    }
    if (row.enrolled_at === null) {
      throw new RosterReissueError('not_enrolled');
    }

    const updated = db
      .prepare(
        `UPDATE roster SET enrolled_at = NULL, reissued_at = ?
         WHERE id = ? AND eligible = 1 AND enrolled_at IS NOT NULL
           AND (reissued_at IS NULL OR reissued_at < ?)`,
      )
      .run(reissuedAt, row.id, semesterStart);
    if (updated.changes !== 1) {
      throw new RosterReissueError('already_reissued');
    }
  });
  transaction();
};
