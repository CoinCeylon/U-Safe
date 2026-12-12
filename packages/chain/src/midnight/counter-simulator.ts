// Local simulator for the U-Safe hello-world Compact contract (M097).
//
// Runs the compiled `increment` circuit in-process using the Compact runtime,
// without a chain, proof server, or wallet. Mirrors the official example-counter
// test harness, adapted to the `@midnight-ntwrk/compact-runtime` 0.22.0 API
// (object-style `createCircuitContext`).

import {
  type CircuitContext,
  sampleContractAddress,
  createConstructorContext,
  createCircuitContext,
} from '@midnight-ntwrk/compact-runtime';
import { Contract, type Ledger, ledger } from './managed/counter/contract/index.js';
import { type CounterPrivateState, witnesses } from './witnesses.js';

// Zero coin public key: sufficient for a local simulation that never creates
// or consumes shielded coins.
const EMPTY_COIN_PUBLIC_KEY = { bytes: new Uint8Array(32) };

export class CounterSimulator {
  readonly contract: Contract<CounterPrivateState>;
  circuitContext: CircuitContext<CounterPrivateState>;

  private constructor(
    contract: Contract<CounterPrivateState>,
    circuitContext: CircuitContext<CounterPrivateState>,
  ) {
    this.contract = contract;
    this.circuitContext = circuitContext;
  }

  static async create(): Promise<CounterSimulator> {
    const contract = new Contract<CounterPrivateState>(witnesses);
    const { currentPrivateState, currentContractState, currentZswapLocalState } =
      await contract.initialState(
        createConstructorContext({ privateCounter: 0 }, EMPTY_COIN_PUBLIC_KEY),
      );
    const circuitContext = createCircuitContext({
      circuitId: 'increment',
      contractAddress: sampleContractAddress(),
      coinPublicKeyOrZswapState: currentZswapLocalState,
      contractState: currentContractState,
      privateState: currentPrivateState,
    });
    return new CounterSimulator(contract, circuitContext);
  }

  getLedger(): Ledger {
    return ledger(this.circuitContext.callContext.currentQueryContext.state);
  }

  getPrivateState(): CounterPrivateState {
    return this.circuitContext.callContext.currentPrivateState as CounterPrivateState;
  }

  async increment(): Promise<Ledger> {
    const result = await this.contract.impureCircuits.increment(
      this.circuitContext,
    );
    this.circuitContext = result.context;
    return ledger(this.circuitContext.callContext.currentQueryContext.state);
  }
}
