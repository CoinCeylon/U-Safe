import { MockLedger } from '@usafe/chain';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { Config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { issueSession } from './services/staffAuth.js';

const migrationsDir = fileURLToPath(new URL('../migrations', import.meta.url));

const config: Config = {
  NODE_ENV: 'test',
  PORT: 3000,
  HOST: '127.0.0.1',
  CHAIN_MODE: 'mock',
  WEB_ORIGIN: 'http://localhost:5173',
  DATABASE_PATH: ':memory:',
  EMAIL_HASH_SALT: 'test-salt',
  COMMUNITY_DELIVERY_SECRET: 'delivery-secret',
  UGC_ACTION_SECRET: 'ugc-action-test-secret',
  MAIL_MODE: 'dev',
  SMTP_HOST: '',
  SMTP_PORT: 587,
  SMTP_USER: '',
  SMTP_PASS: '',
  MAIL_FROM: 'noreply@usafe.local',
};

interface SummaryPayload {
  totalComplaints: number;
  activeUniversities: number;
  statusCounts: {
    notStarted: number;
    pendingInvestigation: number;
    finished: number;
  };
  averageTimeToFirstActionSeconds: number | null;
  overdue: number;
  staffInvolved: number;
  universities: Array<{
    universityId: string;
    name: string;
    status: string;
    complaints: number;
    pendingInvestigation: number;
    finished: number;
    overdue: number;
    supportersTotal: number;
  }>;
}

describe('national summary route (M076)', () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let officerToken: string;
  let registrarToken: string;

  beforeEach(async () => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 100, 'active')`,
    ).run();
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-2', 'University Two', 'two.edu', 100, 'suspended')`,
    ).run();

    const officerId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk, display_name)
         VALUES (NULL, 'ugc_officer', 'ugc-officer-1', NULL, 'Officer One')`,
      )
      .run().lastInsertRowid;
    officerToken = issueSession(db, Number(officerId));
    const registrarId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'registrar', 'registrar-1', NULL)`,
      )
      .run().lastInsertRowid;
    registrarToken = issueSession(db, Number(registrarId));

    const ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, ledger, undefined, ledger);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it('serves figures that match the database to a UGC officer', async () => {
    const past = '2026-01-01T00:00:00.000Z';
    const future = '2027-01-01T00:00:00.000Z';
    db.prepare(
      `INSERT INTO ml_complaints (
         id, university_id, category, urgency, staff_involved, owner_role,
         payload_hash, payload_locator, created_at, deadline_at, status,
         escalated, reopened, support_count, outcome_hash, last_updated_at
       ) VALUES
         ('c-1', 'uni-1', 'verbal', 'normal', 0, 'university', 'h-1', NULL,
          '2026-02-01T00:00:00.000Z', ?, 'pending_investigation',
          0, 0, 3, NULL, '2026-02-01T00:00:00.000Z'),
         ('c-2', 'uni-1', 'cyber', 'urgent', 1, 'ugc', 'h-2', NULL,
          '2026-02-02T00:00:00.000Z', ?, 'not_started',
          0, 0, 0, NULL, '2026-02-02T00:00:00.000Z'),
         ('c-3', 'uni-2', 'physical', 'normal', 0, 'university', 'h-3', NULL,
          '2026-02-03T00:00:00.000Z', ?, 'finished',
          0, 0, 5, 'outcome-hash', '2026-02-03T00:00:00.000Z')`,
    ).run(future, past, future);

    db.prepare(
      `INSERT INTO ml_history (complaint_id, status, at, actor_role, note_hash)
       VALUES
         ('c-1', 'not_started', '2026-02-01T00:00:00.000Z', 'student', NULL),
         ('c-1', 'pending_investigation', '2026-02-01T12:00:00.000Z', 'university', NULL)`,
    ).run();

    const response = await app!.inject({
      method: 'GET',
      url: '/api/ugc/summary',
      headers: { authorization: `Bearer ${officerToken}` },
    });
    expect(response.statusCode).toBe(200);
    const summary = response.json<SummaryPayload>();

    expect(summary.totalComplaints).toBe(3);
    expect(summary.activeUniversities).toBe(1);
    expect(summary.statusCounts).toEqual({
      notStarted: 1,
      pendingInvestigation: 1,
      finished: 1,
    });
    // c-1 was acted on 12 hours after filing; it is the only actioned one.
    expect(summary.averageTimeToFirstActionSeconds).toBe(43200);
    // c-2 is not started with a past deadline; c-3 is finished so its
    // deadline is ignored.
    expect(summary.overdue).toBe(1);
    expect(summary.staffInvolved).toBe(1);
    expect(summary.universities).toEqual([
      {
        universityId: 'uni-1',
        name: 'University One',
        status: 'active',
        complaints: 2,
        pendingInvestigation: 1,
        finished: 0,
        overdue: 1,
        supportersTotal: 3,
      },
      {
        universityId: 'uni-2',
        name: 'University Two',
        status: 'suspended',
        complaints: 1,
        pendingInvestigation: 0,
        finished: 1,
        overdue: 0,
        supportersTotal: 5,
      },
    ]);
  });

  it('refuses unauthenticated callers and university staff', async () => {
    const anonymous = await app!.inject({
      method: 'GET',
      url: '/api/ugc/summary',
    });
    expect(anonymous.statusCode).toBe(401);

    const registrar = await app!.inject({
      method: 'GET',
      url: '/api/ugc/summary',
      headers: { authorization: `Bearer ${registrarToken}` },
    });
    expect(registrar.statusCode).toBe(403);
  });
});
