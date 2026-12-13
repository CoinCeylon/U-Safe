import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { Config } from '../config.js';
import { runMigrations } from '../db/migrate.js';
import { issueSession } from '../services/staffAuth.js';
import type { SponsorService } from './sponsor.js';

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));

const config: Config = {
  NODE_ENV: 'test',
  PORT: 3000,
  HOST: '127.0.0.1',
  CHAIN_MODE: 'mock',
  WEB_ORIGIN: 'http://localhost:5173',
  DATABASE_PATH: ':memory:',
  EMAIL_HASH_SALT: 'test-salt',
  COMMUNITY_DELIVERY_SECRET: 'delivery-secret',
  MAIL_MODE: 'dev',
  SMTP_HOST: '',
  SMTP_PORT: 587,
  SMTP_USER: '',
  SMTP_PASS: '',
  MAIL_FROM: 'noreply@usafe.local',
};

const sponsor: SponsorService = {
  address: 'addr_test1fake',
  getBalance: () => Promise.resolve('0'),
  signTx: (tx) => Promise.resolve(tx),
  submit: () => Promise.resolve('hash'),
  getUtxos: () => Promise.resolve([]),
  getConfirmations: () => Promise.resolve(0),
};

interface ReconcileBody {
  anchoringConfigured: boolean;
  ok: boolean;
  issues: Array<{
    kind: string;
    anchorKind: string;
    complaintId: string;
  }>;
}

const insertComplaint = (db: Database.Database): void => {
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
};

describe('GET /api/admin/reconcile', () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let adminToken: string;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db, migrationsDir);
    const adminId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES (NULL, 'admin', 'admin-1', NULL)`,
      )
      .run().lastInsertRowid;
    adminToken = issueSession(db, Number(adminId));
    insertComplaint(db);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it('returns an empty problem list when anchoring is not configured', async () => {
    app = await buildApp(config, db);
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/reconcile',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ok: true,
      anchoringConfigured: false,
      issues: [],
      summary: { missing: 0, delayed: 0, mismatching: 0, total: 0 },
    });
  });

  it('keeps reporting missing anchors when anchoring is configured', async () => {
    app = await buildApp(
      config,
      db,
      undefined,
      undefined,
      undefined,
      undefined,
      sponsor,
    );
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/reconcile',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<ReconcileBody>();
    expect(body.anchoringConfigured).toBe(true);
    expect(body.ok).toBe(false);
    expect(body.issues).toHaveLength(1);
    expect(body.issues[0]).toMatchObject({
      kind: 'missing',
      anchorKind: 'filing',
      complaintId: 'c-reconcile',
    });
  });
});
