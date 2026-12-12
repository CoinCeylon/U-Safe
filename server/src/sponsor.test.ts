// Sponsor wallet service tests (M092).
//
// Verifies the /api/admin/sponsor route guards, the fake wallet balance
// response, the low-balance warning (once per interval), and that
// sponsorSubmit signs then submits. Assertions avoid the privacy words.

import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import type { Config } from './config.js';
import { runMigrations } from './db/migrate.js';
import {
  createSponsorService,
  type ProviderLike,
  type SponsorService,
  type WalletLike,
} from './cardano/sponsor.js';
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
  MAIL_MODE: 'dev',
  SMTP_HOST: '',
  SMTP_PORT: 587,
  SMTP_USER: '',
  SMTP_PASS: '',
  MAIL_FROM: 'noreply@usafe.local',
};

const makeWallet = (lovelace: string): WalletLike => ({
  init: (): Promise<void> => Promise.resolve(),
  getChangeAddress: (): Promise<string> => Promise.resolve('addr_test1fake'),
  getLovelace: (): Promise<string> => Promise.resolve(lovelace),
  signTx: (tx: string): Promise<string> => Promise.resolve(`signed:${tx}`),
});

const makeProvider = (): ProviderLike & {
  submitTx: (tx: string) => Promise<string>;
} => ({
  submitTx: (tx: string): Promise<string> => Promise.resolve(`txhash:${tx}`),
});

const makeService = async (
  lovelace: string,
  logger?: { warn: (message: string) => void },
): Promise<SponsorService> => {
  const service = await createSponsorService({
    wallet: makeWallet(lovelace),
    provider: makeProvider(),
    logger,
  });
  if (!service) {
    throw new Error('service should be created');
  }
  return service;
};

describe('M092 sponsor wallet service', () => {
  describe('service', () => {
    it('returns null without a mnemonic and a wallet', async () => {
      await expect(createSponsorService({})).resolves.toBeNull();
    });

    it('submits by signing then submitting and returns the hash', async () => {
      const service = await makeService('1500000000');
      const hash = await service.submit('unsigned-tx');
      expect(hash).toBe('txhash:signed:unsigned-tx');
    });

    it('scrubs submit errors and never echoes the mnemonic', async () => {
      const provider: ProviderLike & {
        submitTx: (tx: string) => Promise<string>;
      } = {
        submitTx: (): Promise<string> => Promise.reject(
          new Error('submit failed Bearer secret-token'),
        ),
      };
      const service = await createSponsorService({
        wallet: makeWallet('1500000000'),
        provider,
      });
      if (!service) throw new Error('service missing');
      await expect(service.submit('unsigned-tx')).rejects.toThrow(
        /submit failed Bearer \[redacted\]/,
      );
    });

    it('warns once when the balance is below the threshold', async () => {
      const warn = vi.fn();
      let current = 1_000_000;
      const service = await createSponsorService({
        wallet: makeWallet('1000000'),
        provider: makeProvider(),
        logger: { warn },
        now: () => current,
      });
      if (!service) throw new Error('service missing');
      await service.getBalance();
      current += 60_000;
      await service.getBalance();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toContain('ADA');
      expect(warn.mock.calls[0]?.[0]).not.toContain('mnemonic');
    });
  });

  describe('GET /api/admin/sponsor', () => {
    let db: Database.Database;
    let app: FastifyInstance | undefined;
    let adminToken: string;
    let investigatorToken: string;

    beforeEach(() => {
      db = new Database(':memory:');
      runMigrations(db, migrationsDir);
      db.prepare(
        `INSERT INTO staff (university_id, role, address, public_key_jwk)
       VALUES (NULL, 'registrar', 'registrar-1', NULL)`,
      ).run();
      const adminId = db
        .prepare(
          `INSERT INTO staff (university_id, role, address, public_key_jwk)
       VALUES (NULL, 'admin', 'admin-1', NULL)`,
        )
        .run().lastInsertRowid;
      adminToken = issueSession(db, Number(adminId));
      const investigatorId = db
        .prepare(
          `INSERT INTO staff (university_id, role, address, public_key_jwk)
       VALUES (NULL, 'investigator', 'investigator-1', NULL)`,
        )
        .run().lastInsertRowid;
      investigatorToken = issueSession(db, Number(investigatorId));
    });

    afterEach(async () => {
      await app?.close();
      db.close();
    });

    it('returns 401 without a token', async () => {
      app = await buildApp(config, db);
      const response = await app.inject({
        method: 'GET',
        url: '/api/admin/sponsor',
      });
      expect(response.statusCode).toBe(401);
    });

    it('returns 403 for a non-admin staff', async () => {
      app = await buildApp(config, db);
      const response = await app.inject({
        method: 'GET',
        url: '/api/admin/sponsor',
        headers: { authorization: `Bearer ${investigatorToken}` },
      });
      expect(response.statusCode).toBe(403);
    });

    it('returns 503 when the sponsor is not configured', async () => {
      app = await buildApp(config, db);
      const response = await app.inject({
        method: 'GET',
        url: '/api/admin/sponsor',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ error: 'sponsor is not configured' });
    });

    it('returns address and balance from a fake wallet', async () => {
      const service = await makeService('1500000000');
      app = await buildApp(
        config,
        db,
        undefined,
        undefined,
        undefined,
        undefined,
        service,
      );
      const response = await app.inject({
        method: 'GET',
        url: '/api/admin/sponsor',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        address: 'addr_test1fake',
        lovelace: '1500000000',
        ada: '1500.000000',
      });
    });
  });
});
