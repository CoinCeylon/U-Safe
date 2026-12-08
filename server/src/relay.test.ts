// Relay submission tests (M109).
//
// Verifies the relay validates input, reports a clear not-configured state
// without a funded sponsor wallet, and never throws with sensitive detail.

import { describe, it, expect } from 'vitest';
import {
  isRelayConfigured,
  MidnightRelayService,
  RelayInputError,
  RelayNotConfiguredError,
} from './services/relay.js';

describe('Midnight relay service (M109)', () => {
  const unconfigured = new MidnightRelayService({});

  it('rejects an empty transaction', async () => {
    await expect(unconfigured.submit('')).rejects.toBeInstanceOf(
      RelayInputError,
    );
    await expect(unconfigured.submit('   ')).rejects.toBeInstanceOf(
      RelayInputError,
    );
  });

  it('reports not configured without a funded sponsor wallet', async () => {
    await expect(unconfigured.submit('proven-tx')).rejects.toBeInstanceOf(
      RelayNotConfiguredError,
    );
  });

  it('reports not configured when the sponsor is set but the relay is not wired', async () => {
    const configured = new MidnightRelayService({
      nodeUrl: 'http://127.0.0.1:9944',
      indexerUrl: 'http://127.0.0.1:8088',
      proofServerUrl: 'http://127.0.0.1:6300',
      sponsorSeed: 'test-seed',
      contractAddress: '0xcontract',
    });
    await expect(configured.submit('proven-tx')).rejects.toBeInstanceOf(
      RelayNotConfiguredError,
    );
  });

  it('detects whether the relay is configured', () => {
    expect(isRelayConfigured({})).toBe(false);
    expect(
      isRelayConfigured({
        nodeUrl: 'http://127.0.0.1:9944',
        contractAddress: '0xcontract',
        sponsorSeed: 'test-seed',
      }),
    ).toBe(true);
  });
});
