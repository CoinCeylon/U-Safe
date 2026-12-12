import { z } from 'zod';
import './env.js';

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('127.0.0.1'),
  CHAIN_MODE: z.enum(['mock', 'testnet']).default('mock'),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  DATABASE_PATH: z.string().default('./data/usafe.db'),
  // Roadmap section 14 calls this DB_PATH; accept it as an alias while the
  // existing DATABASE_PATH environment variable keeps working.
  DB_PATH: z.string().optional(),
  EMAIL_HASH_SALT: z.string().default('dev-email-hash-salt'),
  // Wraps each university community key for delivery to newly enrolled
  // students. Optional so tests and local servers without a demo key set can
  // still start; community key delivery is disabled when it is empty.
  COMMUNITY_DELIVERY_SECRET: z.string().default(''),
  // Mock-mode key for the UGC action approval HMAC (M074). It is optional so
  // existing deployments keep working; the server falls back to
  // EMAIL_HASH_SALT. Group 8 replaces the HMAC with a real wallet signature.
  UGC_ACTION_SECRET: z.string().optional(),
  MAIL_MODE: z.enum(['dev', 'smtp']).default('dev'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  MAIL_FROM: z.string().default('noreply@usafe.local'),
  // Midnight testnet relay (M109). Optional: without them the relay reports
  // 503 and never logs bodies, IP addresses or identifiers.
  MIDNIGHT_NODE_URL: z.string().optional(),
  MIDNIGHT_INDEXER_URL: z.string().optional(),
  PROOF_SERVER_URL: z.string().optional(),
  MIDNIGHT_SPONSOR_SEED: z.string().optional(),
  MIDNIGHT_CONTRACT_ADDRESS: z.string().optional(),
  // Cardano preprod sponsor wallet (M092). Optional: without
  // SPONSOR_MNEMONIC the sponsor service reports not configured and the
  // /api/admin/sponsor route answers 503.
  CARDANO_NETWORK: z.enum(['preprod']).optional(),
  CARDANO_PROVIDER: z.string().optional(),
  BLOCKFROST_KEY: z.string().optional(),
  BLOCKFROST_URL: z.string().optional(),
  KOIOS_TOKEN: z.string().optional(),
  SPONSOR_MNEMONIC: z.string().optional(),
  // Sponsor/closer public key hash (56 hex) used for Cardano deadline UTxOs.
  SPONSOR_KEY_HASH: z.string().optional(),
  // Cardano anchor hooks (M114). Set to "0" to disable hook enqueueing.
  ANCHOR_HOOKS: z.string().optional(),
});

export type Config = z.infer<typeof envSchema>;

export const loadConfig = (): Config => {
  const config = envSchema.parse(process.env);
  // An empty environment value (for example `DB_PATH=` copied from
  // .env.example) means "unset", not the current directory.
  const configured = process.env.DATABASE_PATH?.trim();
  const alias = process.env.DB_PATH?.trim();
  if (configured === undefined || configured === '') {
    return {
      ...config,
      DATABASE_PATH:
        alias !== undefined && alias !== '' ? alias : './data/usafe.db',
    };
  }
  return config;
};