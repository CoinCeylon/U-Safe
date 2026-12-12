import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MeshWallet } from '@meshsdk/core';
import { buildApp } from './app.js';
import type { Config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { issueSession } from './services/staffAuth.js';
import { canonicalApprovalMessage, canonicalPayloadHash } from './services/ugcActions.js';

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

const TEST_MNEMONICS = [
  'solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution solution',
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art',
  'legal winner thank year wave sausage worth useful legal winner thank yellow',
];

interface CreatedAction {
  id: string;
  kind: 'register_university' | 'suspend_university' | 'set_ceiling';
  status: string;
  payload: Record<string, unknown>;
  expiresAt: string | null;
  approvals: Array<{ officerId: number }>;
  result: Record<string, unknown> | null;
}

describe('UGC multi-signature actions (M117)', () => {
  let db: Database.Database;
  let app: FastifyInstance | undefined;
  let officerTokens: string[];
  let wallets: MeshWallet[];
  let addresses: string[];

  const signApproval = async (
    officerIndex: number,
    kind: 'register_university' | 'suspend_university' | 'set_ceiling',
    payload: Record<string, unknown>,
    expiresAt: string,
  ) => {
    const message = canonicalApprovalMessage({
      kind,
      payloadHash: canonicalPayloadHash(payload),
      expiresAt,
    });
    return wallets[officerIndex]!.signData(message, addresses[officerIndex]);
  };

  const propose = async (
    kind: 'register_university' | 'suspend_university' | 'set_ceiling',
    payload: Record<string, unknown>,
    token: string,
    officerIndex: number,
    expiresAt = '2030-01-01T00:00:00.000Z',
  ): Promise<{ statusCode: number; action: CreatedAction }> => {
    const approvalSignature = await signApproval(officerIndex, kind, payload, expiresAt);
    const response = await app!.inject({
      method: 'POST',
      url: '/api/ugc/actions',
      headers: { authorization: `Bearer ${token}` },
      payload: { kind, payload, expiresAt, approvalSignature },
    });
    return { statusCode: response.statusCode, action: response.json<CreatedAction>() };
  };

  const approve = async (
    actionId: string,
    token: string,
    officerIndex: number,
    action: { kind: 'register_university' | 'suspend_university' | 'set_ceiling'; payload: Record<string, unknown>; expiresAt: string | null },
  ): Promise<{ statusCode: number; action: CreatedAction }> => {
    const approvalSignature = await signApproval(
      officerIndex,
      action.kind,
      action.payload,
      action.expiresAt ?? '2030-01-01T00:00:00.000Z',
    );
    const response = await app!.inject({
      method: 'POST',
      url: `/api/ugc/actions/${actionId}/approve`,
      headers: { authorization: `Bearer ${token}` },
      payload: { approvalSignature },
    });
    return { statusCode: response.statusCode, action: response.json<CreatedAction>() };
  };

  beforeEach(async () => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO universities (id, name, domain, enrollment_ceiling, status)
       VALUES ('uni-1', 'University One', 'one.edu', 100, 'active')`,
    ).run();

    wallets = [];
    addresses = [];
    officerTokens = [];
    for (let index = 0; index < 3; index += 1) {
      const w = new MeshWallet({
        networkId: 0,
        key: { type: 'mnemonic', words: TEST_MNEMONICS[index]!.split(' ') },
      });
      await w.init();
      const address = await w.getChangeAddress();
      wallets.push(w);
      addresses.push(address);
      const staffId = db
        .prepare(
          `INSERT INTO staff (university_id, role, address, public_key_jwk, display_name)
           VALUES (NULL, 'ugc_officer', ?, NULL, ?)`,
        )
        .run(address, `UGC Officer ${index + 1}`).lastInsertRowid;
      officerTokens.push(issueSession(db, Number(staffId)));
    }

    // A non-UGC registrar (for forbidden test).
    const registrarId = db
      .prepare(`INSERT INTO staff (university_id, role, address, public_key_jwk) VALUES ('uni-1', 'registrar', 'registrar-addr', NULL)`)
      .run().lastInsertRowid;
    officerTokens.push(issueSession(db, Number(registrarId)));

    app = await buildApp(config, db);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    db.close();
  });

  it('valid officer signature accepted and 2 distinct approvals register university (mock mode)', async () => {
    const payload = {
      name: 'New University',
      domain: 'new.edu',
      enrollmentCeiling: 250,
      registrarEmail: 'registrar@new.edu',
    };
    const created = await propose('register_university', payload, officerTokens[0]!, 0);
    expect(created.statusCode).toBe(201);
    expect(created.action.status).toBe('pending');
    expect(created.action.approvals).toHaveLength(1);

    const repeated = await approve(created.action.id, officerTokens[0]!, 0, created.action);
    expect(repeated.action.status).toBe('pending');
    expect(repeated.action.approvals).toHaveLength(1);

    const second = await approve(created.action.id, officerTokens[1]!, 1, created.action);
    expect(second.statusCode).toBe(200);
    expect(second.action.status).toBe('approved');
    expect(second.action.approvals).toHaveLength(2);
    expect(second.action.result).toMatchObject({ status: 'active' });

    const uni = db.prepare('SELECT domain, status FROM universities WHERE domain = ?').get('new.edu') as { domain: string; status: string } | undefined;
    expect(uni).toEqual({ domain: 'new.edu', status: 'active' });
  });

  it('rejects non-officer, duplicate, replay, and expired approvals', async () => {
    const payload = { universityId: 'uni-1' };
    const expiresAt = '2030-01-01T00:00:00.000Z';
    const created = await propose('suspend_university', payload, officerTokens[0]!, 0, expiresAt);
    expect(created.statusCode).toBe(201);

    // non-UGC role cannot call endpoint
    const asRegistrar = await app!.inject({
      method: 'POST',
      url: `/api/ugc/actions/${created.action.id}/approve`,
      headers: { authorization: `Bearer ${officerTokens[3]!}` },
      payload: { approvalSignature: await signApproval(0, 'suspend_university', payload, expiresAt) },
    });
    expect(asRegistrar.statusCode).toBe(403);

    // expired action rejected
    const expired = await propose('suspend_university', { universityId: 'uni-1' }, officerTokens[1]!, 1, '2000-01-01T00:00:00.000Z');
    expect(expired.statusCode).toBe(400);

    // replay: signature over different payload should fail
    const badSig = await signApproval(2, 'suspend_university', { universityId: 'other' }, expiresAt);
    const replay = await app!.inject({
      method: 'POST',
      url: `/api/ugc/actions/${created.action.id}/approve`,
      headers: { authorization: `Bearer ${officerTokens[2]!}` },
      payload: { approvalSignature: badSig },
    });
    expect(replay.statusCode).toBe(400);
  });

  it('one approval alone never executes', async () => {
    const payload = { universityId: 'uni-1', enrollmentCeiling: 500 };
    const created = await propose('set_ceiling', payload, officerTokens[0]!, 0);
    expect(created.action.status).toBe('pending');
    const uni = db.prepare('SELECT enrollment_ceiling FROM universities WHERE id = ?').get('uni-1') as { enrollment_ceiling: number };
    expect(uni.enrollment_ceiling).toBe(100);
  });

  it('rejects a pending action and never executes it', async () => {
    const payload = { universityId: 'uni-1' };
    const created = await propose('suspend_university', payload, officerTokens[0]!, 0);
    const rejected = await app!.inject({
      method: 'POST',
      url: `/api/ugc/actions/${created.action.id}/reject`,
      headers: { authorization: `Bearer ${officerTokens[1]!}` },
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json<CreatedAction>()).toMatchObject({ status: 'rejected' });
    const uni = db.prepare('SELECT status FROM universities WHERE id = ?').get('uni-1') as { status: string };
    expect(uni.status).toBe('active');
  });

  it('two distinct approvals can move to awaiting_tx_signatures and merge witness sets (fake provider)', async () => {
    const { proposeUgcAction, approveUgcAction, submitUgcTxSignature } = await import('./services/ugcActions.js');
    const kind = 'suspend_university' as const;
    const payload = { universityId: 'uni-1' };
    const expiresAt = '2030-01-01T00:00:00.000Z';
    const msg = canonicalApprovalMessage({ kind, payloadHash: canonicalPayloadHash(payload), expiresAt });
    const sig0 = await wallets[0]!.signData(msg, addresses[0]);
    const sig1 = await wallets[1]!.signData(msg, addresses[1]);

    const staff0 = { id: Number((db.prepare('SELECT id FROM staff WHERE address = ?').get(addresses[0]) as {id:number}).id), university_id: null, role: 'ugc_officer' as const, address: addresses[0]!, public_key_jwk: null, display_name: 'UGC Officer 1', authority_public_key: null };
    const staff1 = { id: Number((db.prepare('SELECT id FROM staff WHERE address = ?').get(addresses[1]) as {id:number}).id), university_id: null, role: 'ugc_officer' as const, address: addresses[1]!, public_key_jwk: null, display_name: 'UGC Officer 2', authority_public_key: null };

    const created = await proposeUgcAction(db, {
      kind, payload, officer: staff0, approvalSignature: sig0, expiresAt, executeOnThreshold: false,
      now: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(created.status).toBe('pending');

    let built = 0;
    const pending = await approveUgcAction(db, {
      actionId: created.id,
      officer: staff1,
      approvalSignature: sig1,
      now: new Date('2026-01-01T00:00:01.000Z'),
      executeOnThreshold: false,
      buildUnsignedTx: () => { built += 1; return Promise.resolve('unsigned-tx-1'); },
    });
    expect(pending.status).toBe('awaiting_tx_signatures');
    expect(pending.unsignedTx).toBe('unsigned-tx-1');
    expect(built).toBe(1);

    let submitted: { actionId: string; witnessSets: string[] } | null = null;
    const afterOne = await submitUgcTxSignature(db, {
      actionId: created.id,
      officer: staff0,
      witnessSet: 'witness-a',
      mergeAndSubmit: (action, witnessSets) => { submitted = { actionId: action.id, witnessSets }; return Promise.resolve('tx-hash-1'); },
    });
    expect(afterOne.status).toBe('awaiting_tx_signatures');
    expect(submitted).toBeNull();

    const done = await submitUgcTxSignature(db, {
      actionId: created.id,
      officer: staff1,
      witnessSet: 'witness-b',
      mergeAndSubmit: (action, witnessSets) => { submitted = { actionId: action.id, witnessSets }; return Promise.resolve('tx-hash-1'); },
    });
    expect(done.status).toBe('approved');
    expect(done.txHash).toBe('tx-hash-1');
    expect(submitted).toEqual({ actionId: created.id, witnessSets: ['witness-a', 'witness-b'] });
  });
});
