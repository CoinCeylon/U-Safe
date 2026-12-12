// Sponsor wallet service (M092).
//
// The service loads the sponsor wallet from SPONSOR_MNEMONIC (exactly as
// scripts/cardano-ping.ts builds the provider and wallet) and exposes
// address, balance and submit(unsignedTx). It returns null when no mnemonic
// is configured so the server can start in mock mode. Nothing here logs the
// mnemonic; error scrubbing mirrors safeError in cardano-ping.ts.

import { MeshWallet, type UTxO } from '@meshsdk/core';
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
  fetchAddressUTxOs?(address: string): Promise<UTxO[]>;
  fetchTxInfo?(hash: string): Promise<unknown>;
}

export interface WalletLike {
  init(): Promise<void>;
  getChangeAddress(): Promise<string>;
  getLovelace(): Promise<string>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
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
  /** Sign an unsigned/partially-signed transaction (sponsor fee key). */
  signTx(unsignedTx: string, partialSign?: boolean): Promise<string>;
  /** Sign and submit an unsigned transaction, returning its hash. */
  submit(unsignedTx: string): Promise<string>;
  /** Fetch UTxOs for the sponsor address (used by anchor worker). */
  getUtxos(): Promise<UTxO[]>;
  /** Best-effort confirmation count for a submitted tx hash. */
  getConfirmations(txHash: string): Promise<number>;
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
    async signTx(unsignedTx: string, partialSign = false): Promise<string> {
      try {
        if (typeof unsignedTx !== 'string' || unsignedTx.trim().length === 0) {
          throw new Error('transaction is required');
        }
        return await wallet.signTx(unsignedTx, partialSign);
      } catch (error) {
        throw new Error(safeError(error));
      }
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
    async getUtxos(): Promise<UTxO[]> {
      if (!provider?.fetchAddressUTxOs) return [];
      return provider.fetchAddressUTxOs(address);
    },
    async getConfirmations(txHash: string): Promise<number> {
      if (!provider?.fetchTxInfo || typeof txHash !== 'string' || txHash.trim() === '') {
        return 0;
      }
      try {
        const info = (await provider.fetchTxInfo(txHash)) as Record<string, unknown>;
        const n = info?.confirmations;
        if (typeof n === 'number' && Number.isFinite(n) && n >= 0) return n;
        if (info && typeof info === 'object' && ('block_height' in info || 'block' in info)) {
          return 1;
        }
        return 0;
      } catch {
        return 0;
      }
    },
  };
};
