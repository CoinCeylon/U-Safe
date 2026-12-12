import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { createLedger } from './createLedger';
import { MockLedger } from './mock';
import { MidnightLedger } from './midnight/ledger';

describe('createLedger (M111)', () => {
  it('returns MockLedger in mock mode', () => {
    const db = new Database(':memory:');
    const ledger = createLedger({ mode: 'mock', db });
    expect(ledger).toBeInstanceOf(MockLedger);
    db.close();
  });

  it('returns MidnightLedger in testnet mode', () => {
    const ledger = createLedger({
      mode: 'testnet',
      midnight: {
        nodeUrl: 'http://localhost:9944',
        indexerUrl: 'http://localhost:8088/api/v1/graphql',
        proofServerUrl: 'http://localhost:6300',
        contractAddress: '00'.repeat(32),
      },
    });
    expect(ledger).toBeInstanceOf(MidnightLedger);
  });
});
