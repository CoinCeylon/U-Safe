// Midnight relay submission (M109).
//
// A student's browser proves a circuit call (via the proof server) and sends
// the resulting *proven transaction* here. The relay balances fees with the
// sponsor wallet and submits it, returning the transaction hash. The student's
// own wallet never pays and never signs the Midnight transaction.
//
// Privacy: the relay never logs the request body, IP address, or any
// identifier — only path/status/duration are logged by the shared request
// logger.
// The proven transaction itself contains only hashes and nullifiers.
//
// In an environment without a funded sponsor wallet (no
// `MIDNIGHT_SPONSOR_SEED`) the relay reports that it is not configured. The
// actual SDK submission is wired when the testnet environment is available
// (see docs/HUMAN_TODO.md and docs/BLOCKERS.md).

export class RelayInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RelayInputError';
  }
}

export class RelayNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RelayNotConfiguredError';
  }
}

export interface RelayResult {
  txHash: string;
}

export interface RelayService {
  submit(transaction: string): Promise<RelayResult>;
}

export interface RelayConfig {
  nodeUrl?: string;
  indexerUrl?: string;
  proofServerUrl?: string;
  sponsorSeed?: string;
  contractAddress?: string;
}

/** True when a funded sponsor wallet and the testnet endpoints are configured. */
export function isRelayConfigured(config: RelayConfig): boolean {
  return (
    (config.sponsorSeed ?? '').trim() !== '' &&
    (config.nodeUrl ?? '').trim() !== '' &&
    (config.contractAddress ?? '').trim() !== ''
  );
}

export class MidnightRelayService implements RelayService {
  constructor(private readonly config: RelayConfig) {}

  submit(transaction: string): Promise<RelayResult> {
    // Validate input without logging it. A proven transaction is an opaque
    // encoded blob; we only require that it is a non-empty string.
    if (typeof transaction !== 'string' || transaction.trim().length === 0) {
      return Promise.reject(new RelayInputError('transaction is required'));
    }
    if (!isRelayConfigured(this.config)) {
      return Promise.reject(
        new RelayNotConfiguredError('relay sponsor wallet is not configured'),
      );
    }
    // The real submission balances fees with the sponsor wallet and submits the
    // proven transaction through the Midnight SDK. That wiring needs the funded
    // testnet environment; until then this path is blocked.
    return Promise.reject(
      new RelayNotConfiguredError(
        'Midnight relay submission is not wired in this environment',
      ),
    );
  }
}
