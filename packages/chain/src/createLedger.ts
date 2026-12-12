import type Database from 'better-sqlite3';
import { MockLedger } from './mock.js';
import { MidnightLedger } from './midnight/ledger.js';
import type { MidnightLedgerConfig } from './midnight/ledger.js';

export type MockLedgerModeConfig = {
  mode: 'mock';
  db: Database.Database;
  publish?: (event: { type: string; id: string }) => void;
};

export type TestnetLedgerModeConfig = {
  mode: 'testnet';
  midnight: MidnightLedgerConfig;
};

export type CreateLedgerConfig = MockLedgerModeConfig | TestnetLedgerModeConfig;

export type CreatedLedger = MockLedger | MidnightLedger;

/**
 * Selects the ledger implementation by chain mode.
 *
 * - `mock` returns the in-memory/SQLite MockLedger (Groups 1-7). The mock proof
 *   carries the commitment and Merkle path so the server can check membership;
 *   it is never anonymous.
 * - `testnet` returns the MidnightLedger skeleton (Group 9/10). It is wired to
 *   a real Midnight contract only when the testnet environment is configured.
 */
export function createLedger(config: MockLedgerModeConfig): MockLedger;
export function createLedger(config: TestnetLedgerModeConfig): MidnightLedger;
export function createLedger(config: CreateLedgerConfig): CreatedLedger;
export function createLedger(config: CreateLedgerConfig): CreatedLedger {
  if (config.mode === 'mock') {
    return new MockLedger(config.db, { publish: config.publish });
  }
  return new MidnightLedger(config.midnight);
}
