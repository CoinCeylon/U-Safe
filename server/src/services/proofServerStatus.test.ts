import { describe, expect, it, vi } from 'vitest';
import { createProofServerStatusChecker, parseProofPort } from './proofServerStatus.js';

describe('proofServerStatus', () => {
  it('parseProofPort handles urls', () => {
    expect(parseProofPort('http://127.0.0.1:6300')).toBe(6300);
    expect(parseProofPort('http://localhost:9999')).toBe(9999);
    expect(parseProofPort('bad')).toBe(6300);
  });

  it('returns disabled/unconfigured without probing', async () => {
    const probe = vi.fn();
    const disabled = createProofServerStatusChecker({ getMode: () => 'mock', getUrl: () => 'http://127.0.0.1:6300', probe });
    await expect(disabled()).resolves.toEqual({ status: 'disabled' });
    const unconfigured = createProofServerStatusChecker({ getMode: () => 'testnet', getUrl: () => '', probe });
    await expect(unconfigured()).resolves.toEqual({ status: 'unconfigured' });
    expect(probe).not.toHaveBeenCalled();
  });

  it('probes reachability and caches for 30s', async () => {
    let now = 1000;
    const probe = vi.fn().mockResolvedValue(true);
    const check = createProofServerStatusChecker({
      getMode: () => 'testnet',
      getUrl: () => 'http://127.0.0.1:6300',
      now: () => now,
      probe,
      cacheMs: 30_000,
    });
    await expect(check()).resolves.toEqual({ status: 'ok' });
    await expect(check()).resolves.toEqual({ status: 'ok' });
    expect(probe).toHaveBeenCalledTimes(1);
    now += 31_000;
    probe.mockResolvedValueOnce(false);
    await expect(check()).resolves.toEqual({ status: 'error' });
    expect(probe).toHaveBeenCalledTimes(2);
  });
});
