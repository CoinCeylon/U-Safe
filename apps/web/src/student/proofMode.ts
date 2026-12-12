import { Sha256Adapter, setHashAdapter } from '@usafe/crypto';
import { getChainMode, type ChainMode } from '../lib/chainMode';

let configured: ChainMode | null = null;

export async function loadMidnightHashAdapter(): Promise<void> {
  const { MidnightHashAdapter } = await import('@usafe/crypto/midnight');
  setHashAdapter(new MidnightHashAdapter());
}

/**
 * Selects the hash adapter for the active chain mode before any commitment is
 * computed. Mock mode keeps the SHA-256 adapter; testnet uses the Midnight
 * keccak256 adapter (M098/M112).
 */
export async function ensureProofMode(): Promise<ChainMode> {
  const mode = await getChainMode();
  if (configured === mode) return mode;
  if (mode === 'testnet') {
    await loadMidnightHashAdapter();
  } else {
    setHashAdapter(new Sha256Adapter());
  }
  configured = mode;
  return mode;
}

export function resetProofModeForTests(): void {
  configured = null;
  setHashAdapter(new Sha256Adapter());
}
