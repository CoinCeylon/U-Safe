// Sponsor wallet service (M092).
//
// The service loads the sponsor wallet from SPONSOR_MNEMONIC (exactly as
// scripts/cardano-ping.ts builds the provider and wallet) and exposes
// address, balance and submit(unsignedTx). It returns null when no mnemonic
// is configured so the server can start in mock mode. Nothing here logs the
// mnemonic; error scrubbing mirrors safeError in cardano-ping.ts.

import { MeshWallet } from '@meshsdk/core';
import {
  createProvider,
  formatAda,
  loadSettings,
  parseMnemonic,
  safeError,
  selectProvider,
} from '../../../scripts/cardano-ping';
import { SPONSOR_LOW_BALANCE_ADA } from '@usafe/shared';

export interface ProviderLike {
  submitTx(tx: string): Promise<string>;
}

export interface WalletLike {
  init(): Promise<void>;
  getChangeAddress(): Promise<string>;
  getLovelace(): Promise<string>;
  signTx(tx: string): Promise<string>;
}

export interface SponsorDeps {
  /** Sponsor mnemonic; empty means "not configured". */
  mnemonic?: string;
  /** Injectable provider for tests. */
  provider?: ProviderLike;
  /** Injectable wallet for tests. */
  wallet?: WalletLike;
  /** Low balance threshold in ADA (default SPONSOR_LOW_BALANCE_ADA). */
  lowBalanceThreshold?: number;
  /** Injectable logger with a warn(message: string) method. */
  logger?: { warn(message: string): void };
  /** Injectable clock for the low-balance throttle. */
  now?: () => number;
}

export interface SponsorService {
  /** Sponsor address (CIP-1852 account 0 for a 24-word preprod wallet). */
  address: string;
  /** Sponsor lovelace total (integer string). */
  getBalance(): Promise<string>;
  /** Sign and submit an unsigned transaction, returning its hash. */
  submit(unsignedTx: string): Promise<string>;
}

const LOW_BALANCE_WARN_INTERVAL_MS = 5 * 60 * 1000;

interface LowBalanceNotifier {
  warnOnce(message: string, now: () => number): void;
}

const createNotifier = (
  logger: { warn(message: string): void } | undefined,
): LowBalanceNotifier => {
  let lastWarnAt: number | undefined;
  return {
    warnOnce(message: string, now: () => number): void {
      if (
        lastWarnAt !== undefined &&
        now() - lastWarnAt < LOW_BALANCE_WARN_INTERVAL_MS
      ) {
        return;
      }
      lastWarnAt = now();
      if (logger) {
        logger.warn(message);
      }
    },
  };
};

const buildProviderFromSettings = (): ProviderLike => {
  const settings = loadSettings();
  const provider = createProvider(selectProvider(settings), settings);
  return provider;
};

const buildWallet = async (
  mnemonic: string,
): Promise<WalletLike> => {
  const settings = loadSettings();
  const providerInstance = createProvider(
    selectProvider(settings),
    settings,
  );
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: providerInstance,
    submitter: providerInstance,
    key: { type: 'mnemonic', words: parseMnemonic(mnemonic) },
  });
  await wallet.init();
  return wallet;
};

export const createSponsorService = async (
  deps: SponsorDeps,
): Promise<SponsorService | null> => {
  const mnemonic = deps.mnemonic?.trim();
  if (!mnemonic && !deps.wallet) {
    return null;
  }
  const provider =
    deps.provider ?? (mnemonic ? buildProviderFromSettings() : undefined);
  if (!provider && !deps.wallet) {
    return null;
  }
  let wallet = deps.wallet;
  if (!wallet && mnemonic) {
    wallet = await buildWallet(mnemonic);
  }
  if (!wallet) {
    return null;
  }
  const address = await wallet.getChangeAddress();
  const lowBalanceThreshold =
    deps.lowBalanceThreshold ?? SPONSOR_LOW_BALANCE_ADA;
  const now = deps.now ?? (() => Date.now());
  const notifier = createNotifier(deps.logger);

  return {
    address,
    async getBalance(): Promise<string> {
      const lovelace = await wallet.getLovelace();
      if (Number(lovelace) < lowBalanceThreshold * 1_000_000) {
        notifier.warnOnce(
          `sponsor balance is below the ${lowBalanceThreshold} ADA threshold: ${formatAda(lovelace)}`,
          now,
        );
      }
      return lovelace;
    },
    async submit(unsignedTx: string): Promise<string> {
      try {
        if (!provider) {
          throw new Error('provider is not configured');
        }
        if (typeof unsignedTx !== 'string' || unsignedTx.trim().length === 0) {
          throw new Error('transaction is required');
        }
        const signed = await wallet.signTx(unsignedTx);
        return await provider.submitTx(signed);
      } catch (error) {
        throw new Error(safeError(error));
      }
    },
  };
};
