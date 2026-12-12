// Anchor hash tests (M093).

import { describe, expect, it } from 'vitest';
import {
  filingAnchorHash,
  statusAnchorHash,
} from './anchorHash.js';

const PAYLOAD_HASH = 'ab'.repeat(32);

describe('anchor hash (M093)', () => {
  it('filing hash is 64 hex and deterministic', async () => {
    const first = await filingAnchorHash('complaint-1', PAYLOAD_HASH);
    const second = await filingAnchorHash('complaint-1', PAYLOAD_HASH);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(second);
  });

  it('changes with the complaint id', async () => {
    const a = await filingAnchorHash('complaint-1', PAYLOAD_HASH);
    const b = await filingAnchorHash('complaint-2', PAYLOAD_HASH);
    expect(a).not.toBe(b);
  });

  it('status hash encodes the status and history index', async () => {
    const first = await statusAnchorHash('complaint-1', 'finished', 0);
    const second = await statusAnchorHash('complaint-1', 'finished', 1);
    const other = await statusAnchorHash('complaint-1', 'escalated', 0);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
    expect(first).not.toBe(other);
  });

  it('separates filing and status domains', async () => {
    const filing = await filingAnchorHash('complaint-1', PAYLOAD_HASH);
    const status = await statusAnchorHash('complaint-1', 'finished', 0);
    expect(filing).not.toBe(status);
  });

  it('rejects a payload hash that is not 64 hex', async () => {
    await expect(filingAnchorHash('complaint-1', 'zz')).rejects.toThrow();
  });

  it('rejects an empty complaint id', async () => {
    await expect(filingAnchorHash('', PAYLOAD_HASH)).rejects.toThrow();
  });
});
