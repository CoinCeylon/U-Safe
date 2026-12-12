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

describe('UGC-wrapped community key route (M078)', () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let officerToken: string;
  let adminToken: string;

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
       VALUES ('uni-2', 'University Two', 'two.edu', 100, 'active')`,
    ).run();

    const officerId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk, display_name)
         VALUES (NULL, 'ugc_officer', 'ugc-officer-1', NULL, 'Officer One')`,
      )
      .run().lastInsertRowid;
    officerToken = issueSession(db, Number(officerId));
    const adminId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'admin', 'admin-1', NULL)`,
      )
      .run().lastInsertRowid;
    adminToken = issueSession(db, Number(adminId));

    app = await buildApp(config, db);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it('serves the wrapped community key to a UGC officer', async () => {
    db.prepare(
      `UPDATE universities SET community_key_wrapped_for_ugc = ?
       WHERE id = 'uni-1'`,
    ).run('wrapped-community-key-base64');

    const response = await app!.inject({
      method: 'GET',
      url: '/api/ugc/universities/uni-1/community-key',
      headers: { authorization: `Bearer ${officerToken}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ wrappedForUgc: string }>()).toEqual({
      wrappedForUgc: 'wrapped-community-key-base64',
    });
  });

  it('returns 404 when the university or its community key is missing', async () => {
    const missingUniversity = await app!.inject({
      method: 'GET',
      url: '/api/ugc/universities/no-such/community-key',
      headers: { authorization: `Bearer ${officerToken}` },
    });
    expect(missingUniversity.statusCode).toBe(404);
    expect(missingUniversity.json<{ error: string }>().error).toBe('not found');

    const noKey = await app!.inject({
      method: 'GET',
      url: '/api/ugc/universities/uni-2/community-key',
      headers: { authorization: `Bearer ${officerToken}` },
    });
    expect(noKey.statusCode).toBe(404);
    expect(noKey.json<{ error: string }>().error).toBe(
      'no community key has been created for this university',
    );
  });

  it('refuses unauthenticated callers and university staff', async () => {
    const anonymous = await app!.inject({
      method: 'GET',
      url: '/api/ugc/universities/uni-1/community-key',
    });
    expect(anonymous.statusCode).toBe(401);

    // Even the university's own admin cannot read the UGC-wrapped copy.
    const admin = await app!.inject({
      method: 'GET',
      url: '/api/ugc/universities/uni-1/community-key',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(admin.statusCode).toBe(403);
  });
});
