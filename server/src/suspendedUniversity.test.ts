import { MockLedger } from '@usafe/chain';
import {
  DOMAIN_TAG_COMMITMENT,
  hash,
  proveMembershipMock,
} from '@usafe/crypto';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { Config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { emailHash } from './services/roster.js';
import { TicketService } from './services/tickets.js';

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

describe('suspended universities (M075)', () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let ledger: MockLedger;

  beforeEach(async () => {
    db = new Database(':memory:');
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 100, 'active')`,
    ).run();
    ledger = new MockLedger(db);
    app = await buildApp(config, db, undefined, ledger, undefined, ledger);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it('refuses a new enrollment while suspended and burns no ticket', async () => {
    const email = 'student@one.edu';
    db.prepare(
      'INSERT INTO roster (university_id, email_hash) VALUES (?, ?)',
    ).run('uni-1', emailHash(config.EMAIL_HASH_SALT, email));
    const tickets = new TicketService(db, config.EMAIL_HASH_SALT);
    const issued = tickets.issue(email);
    expect(issued).not.toBeNull();

    db.prepare(`UPDATE universities SET status = 'suspended' WHERE id = 'uni-1'`)
      .run();

    const response = await app!.inject({
      method: 'POST',
      url: '/api/enroll',
      payload: { ticket: issued?.ticket, commitment: 'b'.repeat(64) },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: string }>()).toEqual({
      error: 'university is suspended',
    });

    expect(
      db
        .prepare('SELECT enrolled_at FROM roster WHERE university_id = ?')
        .get('uni-1'),
    ).toEqual({ enrolled_at: null });
    expect(
      db
        .prepare('SELECT used FROM tickets WHERE id = ?')
        .get(issued?.ticket ?? ''),
    ).toEqual({ used: 0 });
    expect(
      db
        .prepare('SELECT COUNT(*) AS count FROM ml_leaves WHERE university_id = ?')
        .get('uni-1'),
    ).toEqual({ count: 0 });
  });

  it('refuses a new complaint while suspended', async () => {
    const secret = randomBytes(32);
    const commitment = Buffer.from(
      await hash(DOMAIN_TAG_COMMITMENT, secret),
    ).toString('hex');
    await ledger.enrollCommitment({ universityId: 'uni-1', commitment });
    const leaves = await ledger.getLeaves({ universityId: 'uni-1' });
    const yearMonth = new Date().toISOString().slice(0, 7);
    const proof = await proveMembershipMock(
      secret,
      leaves.commitments,
      0,
      `file|${yearMonth}|0`,
    );
    proof.universityId = 'uni-1';

    db.prepare(`UPDATE universities SET status = 'suspended' WHERE id = 'uni-1'`)
      .run();

    const filed = await app!.inject({
      method: 'POST',
      url: '/api/complaints',
      payload: {
        universityId: 'uni-1',
        category: 'verbal',
        urgency: 'normal',
        staffInvolved: false,
        payloadHash: 'a'.repeat(64),
        payloadLocator: null,
        proof,
      },
    });
    expect(filed.statusCode).toBe(400);
    expect(filed.json<{ error: string }>()).toEqual({
      error: 'university is suspended',
    });
    expect(
      db
        .prepare('SELECT COUNT(*) AS count FROM ml_complaints')
        .get(),
    ).toEqual({ count: 0 });
  });
});
