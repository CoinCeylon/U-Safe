export type ChainMode = 'mock' | 'testnet';

let cached: ChainMode | null = null;
let inflight: Promise<ChainMode> | null = null;

export async function getChainMode(
  fetchImpl: typeof fetch = fetch,
): Promise<ChainMode> {
  if (cached !== null) return cached;
  if (inflight === null) {
    inflight = (async () => {
      try {
        const res = await fetchImpl('/api/health');
        if (!res.ok) return 'mock' as const;
        const body = (await res.json()) as { mode?: unknown };
        cached = body.mode === 'testnet' ? 'testnet' : 'mock';
        return cached;
      } catch {
        // Default to mock so the portal still works when health is unavailable.
        return 'mock' as const;
      } finally {
        inflight = null;
      }
    })();
  }
  return inflight;
}

export function resetChainModeForTests(): void {
  cached = null;
  inflight = null;
}

export function _setChainModeForTests(mode: ChainMode | null): void {
  cached = mode;
}
