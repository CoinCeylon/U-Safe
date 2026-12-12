import { beforeEach, describe, expect, it, vi } from 'vitest';

const setHashAdapter = vi.fn();
const MidnightHashAdapter = vi.fn().mockImplementation(function MockMidnightHashAdapter() {});
const getChainMode = vi.fn();

vi.mock('@usafe/crypto', () => ({
  Sha256Adapter: vi.fn().mockImplementation(function MockSha256Adapter() {}),
  setHashAdapter,
}));

vi.mock('@usafe/crypto/midnight', () => ({
  MidnightHashAdapter,
}));

vi.mock('../lib/chainMode', () => ({
  getChainMode,
}));

describe('ensureProofMode (M117-fix)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('does not import/load Midnight adapter in mock mode', async () => {
    getChainMode.mockResolvedValue('mock');
    const { ensureProofMode } = await import('./proofMode');
    const mode = await ensureProofMode();
    expect(mode).toBe('mock');
    expect(MidnightHashAdapter).not.toHaveBeenCalled();
  });

  it('loads Midnight adapter only in testnet mode', async () => {
    getChainMode.mockResolvedValue('testnet');
    const { ensureProofMode } = await import('./proofMode');
    const mode = await ensureProofMode();
    expect(mode).toBe('testnet');
    expect(MidnightHashAdapter).toHaveBeenCalledTimes(1);
  });
});
