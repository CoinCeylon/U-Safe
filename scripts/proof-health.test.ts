import { describe, expect, it, vi } from 'vitest';
import { parseProofUrl, waitForPort } from './proof-health.js';

describe('proof-health', () => {
  it('parses URL host/port and defaults', () => {
    expect(parseProofUrl('http://127.0.0.1:6300')).toEqual({ host: '127.0.0.1', port: 6300 });
    expect(parseProofUrl('http://localhost:9999')).toEqual({ host: 'localhost', port: 9999 });
    expect(parseProofUrl('not-a-url')).toEqual({ host: '127.0.0.1', port: 6300 });
  });

  it('waitForPort succeeds when connector connects', async () => {
    const connect = vi.fn().mockResolvedValue(undefined);
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(waitForPort('127.0.0.1', 6300, { retries: 3, delayMs: 1, connect, sleep })).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('waitForPort retries then fails on timeout', async () => {
    const connect = vi.fn().mockRejectedValue(new Error('nope'));
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(waitForPort('127.0.0.1', 6300, { retries: 3, delayMs: 5, connect, sleep })).rejects.toThrow(/not reachable/);
    expect(connect).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });
});
