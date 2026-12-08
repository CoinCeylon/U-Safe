// U-Safe hello-world Compact contract test (M097).
//
// Runs the compiled `increment` circuit in the local Compact simulator and
// asserts the counter starts at zero and advances by one.

import { CounterSimulator } from './counter-simulator.js';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { describe, it, expect } from 'vitest';

setNetworkId('undeployed');

describe('Counter smart contract', () => {
  it('generates initial ledger state deterministically', async () => {
    const simulator0 = await CounterSimulator.create();
    const simulator1 = await CounterSimulator.create();
    expect(simulator0.getLedger()).toEqual(simulator1.getLedger());
  });

  it('initializes the counter at zero', async () => {
    const simulator = await CounterSimulator.create();
    expect(simulator.getLedger().round).toEqual(0n);
  });

  it('increments the counter correctly', async () => {
    const simulator = await CounterSimulator.create();
    expect(simulator.getLedger().round).toEqual(0n);
    const nextLedgerState = await simulator.increment();
    expect(nextLedgerState.round).toEqual(1n);
    const afterAgain = await simulator.increment();
    expect(afterAgain.round).toEqual(2n);
  });
});
