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

interface CreatedAction {
  id: string;
  status: string;
  approvals: Array<{ officerId: number }>;
  result: Record<string, unknown> | null;
}

describe('UGC multi-signature actions (M074)', () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let officerTokens: string[];

  const approve = async (
    actionId: string,
    token: string,
  ): Promise<{ statusCode: number; action: CreatedAction }> => {
    const response = await app!.inject({
      method: 'POST',
      url: `/api/ugc/actions/${actionId}/approve`,
      headers: { authorization: `Bearer ${token}` },
    });
    return {
      statusCode: response.statusCode,
      action: response.json<CreatedAction>(),
    };
  };

  const propose = async (
    payload: Record<string, unknown>,
    token: string,
  ): Promise<{ statusCode: number; action: CreatedAction }> => {
    const response = await app!.inject({
      method: 'POST',
      url: '/api/ugc/actions',
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    return {
      statusCode: response.statusCode,
      action: response.json<CreatedAction>(),
    };
  };

  beforeEach(async () => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities
         (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 100, 'active')`,
    ).run();

    officerTokens = [];
    for (let index = 1; index <= 3; index += 1) {
      const staffId = db
        .prepare(
          `INSERT INTO staff (university_id, role, address, public_key_jwk, display_name)
           VALUES (NULL, 'ugc_officer', ?, NULL, ?)`,
        )
        .run(`ugc-officer-${index}`, `UGC Officer ${index}`).lastInsertRowid;
      officerTokens.push(issueSession(db, Number(staffId)));
    }
    const registrarId = db
      .prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
         VALUES ('uni-1', 'registrar', 'registrar-1', NULL)`,
      )
      .run().lastInsertRowid;
    officerTokens.push(issueSession(db, Number(registrarId)));

    app = await buildApp(config, db);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it('registers a university only after a second distinct officer approves', async () => {
    const created = await propose(
      {
        kind: 'register_university',
        payload: {
          name: 'New University',
          domain: 'new.edu',
          enrollmentCeiling: 250,
          registrarEmail: 'registrar@new.edu',
        },
      },
      officerTokens[0]!,
    );
    expect(created.statusCode).toBe(201);
    expect(created.action.status).toBe('pending');
    expect(created.action.approvals).toHaveLength(1);
    expect(created.action.approvals[0]?.officerId).toBe(
      Number(
        (
          db
            .prepare('SELECT id FROM staff WHERE address = ?')
            .get('ugc-officer-1') as { id: number }
        ).id,
      ),
    );

    const first = await approve(created.action.id, officerTokens[0]!);
    expect(first.statusCode).toBe(200);
    expect(first.action.status).toBe('pending');
    expect(first.action.approvals).toHaveLength(1);

    // The same officer approving twice adds no second signature.
    const repeated = await approve(created.action.id, officerTokens[0]!);
    expect(repeated.statusCode).toBe(200);
    expect(repeated.action.status).toBe('pending');
    expect(repeated.action.approvals).toHaveLength(1);

    const second = await approve(created.action.id, officerTokens[1]!);
    expect(second.statusCode).toBe(200);
    expect(second.action.status).toBe('approved');
    expect(second.action.approvals).toHaveLength(2);
    expect(second.action.result).toMatchObject({
      universityId: 'new-university',
      status: 'active',
    });

    const university = db
      .prepare(
        'SELECT name, domain, enrollment_ceiling, status FROM universities WHERE id = ?',
      )
      .get('new-university');
    expect(university).toEqual({
      name: 'New University',
      domain: 'new.edu',
      enrollment_ceiling: 250,
      status: 'active',
    });

    const listed = await app!.inject({
      method: 'GET',
      url: '/api/universities',
    });
    expect(listed.json<Array<{ id: string; status: string }>>()).toContainEqual({
      id: 'new-university',
      name: 'New University',
      status: 'active',
    });

    const signatures = db
      .prepare(
        'SELECT officer_id, signature FROM ugc_approvals WHERE action_id = ? ORDER BY officer_id',
      )
      .all(created.action.id) as Array<{
      officer_id: number;
      signature: string;
    }>;
    expect(signatures).toHaveLength(2);
    expect(new Set(signatures.map((row) => row.signature)).size).toBe(2);
    for (const row of signatures) {
      expect(row.signature).toMatch(/^[0-9a-f]{64}$/);
    }

    const all = await app!.inject({
      method: 'GET',
      url: '/api/ugc/actions',
      headers: { authorization: `Bearer ${officerTokens[0]!}` },
    });
    expect(all.statusCode).toBe(200);
    expect(all.json<CreatedAction[]>()).toMatchObject([
      { id: created.action.id, status: 'approved', approvals: [{}, {}] },
    ]);
  });

  it('executes suspension and ceiling changes after two approvals', async () => {
    const suspension = await propose(
      { kind: 'suspend_university', payload: { universityId: 'uni-1' } },
      officerTokens[0]!,
    );
    expect(suspension.statusCode).toBe(201);
    await approve(suspension.action.id, officerTokens[0]!);
    const suspended = await approve(suspension.action.id, officerTokens[2]!);
    expect(suspended.action.status).toBe('approved');
    expect(
      db
        .prepare('SELECT status FROM universities WHERE id = ?')
        .get('uni-1'),
    ).toEqual({ status: 'suspended' });

    const ceiling = await propose(
      {
        kind: 'set_ceiling',
        payload: { universityId: 'uni-1', enrollmentCeiling: 500 },
      },
      officerTokens[1]!,
    );
    expect(ceiling.statusCode).toBe(201);
    await approve(ceiling.action.id, officerTokens[1]!);
    const raised = await approve(ceiling.action.id, officerTokens[0]!);
    expect(raised.action.status).toBe('approved');
    expect(
      db
        .prepare('SELECT enrollment_ceiling FROM universities WHERE id = ?')
        .get('uni-1'),
    ).toEqual({ enrollment_ceiling: 500 });
  });

  it('rejects a pending action with one officer and never executes it', async () => {
    const created = await propose(
      { kind: 'suspend_university', payload: { universityId: 'uni-1' } },
      officerTokens[0]!,
    );
    expect(created.statusCode).toBe(201);

    const rejected = await app!.inject({
      method: 'POST',
      url: `/api/ugc/actions/${created.action.id}/reject`,
      headers: { authorization: `Bearer ${officerTokens[1]!}` },
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json<CreatedAction>()).toMatchObject({
      status: 'rejected',
      approvals: [{}],
    });

    const officerTwoId = Number(
      (
        db
          .prepare('SELECT id FROM staff WHERE address = ?')
          .get('ugc-officer-2') as { id: number }
      ).id,
    );
    expect(rejected.json<CreatedAction>().result).toEqual({
      rejectedBy: officerTwoId,
    });

    // A later approval cannot revive a rejected action.
    const late = await approve(created.action.id, officerTokens[2]!);
    expect(late.action.status).toBe('rejected');
    expect(late.action.approvals).toHaveLength(1);
    expect(
      db
        .prepare('SELECT status FROM universities WHERE id = ?')
        .get('uni-1'),
    ).toEqual({ status: 'active' });
  });

  it('rejects non-officers, invalid proposals and unknown actions', async () => {
    const unauthenticated = await app!.inject({
      method: 'GET',
      url: '/api/ugc/actions',
    });
    expect(unauthenticated.statusCode).toBe(401);

    const registrar = await app!.inject({
      method: 'GET',
      url: '/api/ugc/actions',
      headers: { authorization: `Bearer ${officerTokens[3]!}` },
    });
    expect(registrar.statusCode).toBe(403);

    const invalidKind = await propose(
      { kind: 'dissolve_universe', payload: {} },
      officerTokens[0]!,
    );
    expect(invalidKind.statusCode).toBe(400);

    const invalidPayload = await propose(
      {
        kind: 'register_university',
        payload: {
          name: 'Bad University',
          domain: 'bad.edu',
          enrollmentCeiling: -1,
          registrarEmail: 'not-an-email',
        },
      },
      officerTokens[0]!,
    );
    expect(invalidPayload.statusCode).toBe(400);

    const duplicateDomain = await propose(
      {
        kind: 'register_university',
        payload: {
          name: 'Another University',
          domain: 'one.edu',
          enrollmentCeiling: 10,
          registrarEmail: 'registrar@one.edu',
        },
      },
      officerTokens[0]!,
    );
    expect(duplicateDomain.statusCode).toBe(409);

    const missingTarget = await propose(
      {
        kind: 'suspend_university',
        payload: { universityId: 'missing' },
      },
      officerTokens[0]!,
    );
    expect(missingTarget.statusCode).toBe(404);

    const unknownApproval = await approve('missing', officerTokens[0]!);
    expect(unknownApproval.statusCode).toBe(404);
  });
});
