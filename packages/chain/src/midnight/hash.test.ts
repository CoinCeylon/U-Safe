// MidnightHashAdapter vs Compact keccak256 circuit (M098).
//
// Compares the TypeScript-side `MidnightHashAdapter` (which uses the Compact
// runtime's `keccak256`) against the compiled `keccak256M098` Compact circuit
// for a fixed test vector. Both must produce the identical 32-byte digest.

import { MidnightHashAdapter } from '@usafe/crypto/midnight';
import { pureCircuits } from './managed/hash-test/contract/index.js';
import { describe, it, expect } from 'vitest';

const encoder = new TextEncoder();

// 8-byte big-endian length prefix, mirroring `Sha256Adapter` / `MidnightHashAdapter`.
function lengthPrefix(bytes: Uint8Array): Uint8Array {
  const len = new DataView(new ArrayBuffer(8));
  len.setBigUint64(0, BigInt(bytes.length), false);
  const out = new Uint8Array(8 + bytes.length);
  out.set(new Uint8Array(len.buffer));
  out.set(bytes, 8);
  return out;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// "usafe-m098" (10 bytes) length-prefixes to 18 bytes; a 38-byte part
// length-prefixes to 46 bytes; 18 + 46 = 64 bytes = Bytes<64>, matching the
// compiled circuit's fixed input size.
const DOMAIN_TAG = 'usafe-m098';
const PART = Uint8Array.from({ length: 38 }, (_, i) => (i * 7 + 3) & 0xff);
const TEST_INPUT = concat([lengthPrefix(encoder.encode(DOMAIN_TAG)), lengthPrefix(PART)]);

describe('MidnightHashAdapter vs Compact keccak256 circuit', () => {
  it('produces the same digest as the Compact circuit for a fixed vector', async () => {
    const adapter = new MidnightHashAdapter();
    expect(TEST_INPUT.length).toBe(64);

    const adapterDigest = await adapter.hash(DOMAIN_TAG, PART);
    const circuitDigest = pureCircuits.keccak256M098(TEST_INPUT);

    expect(Array.from(adapterDigest)).toEqual(Array.from(circuitDigest));
    expect(adapterDigest).toHaveLength(32);
    expect(circuitDigest).toHaveLength(32);
  });

  it('produces different digests for different domain tags', async () => {
    const adapter = new MidnightHashAdapter();
    const a = await adapter.hash('tag-a', PART);
    const b = await adapter.hash('tag-b', PART);
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });

  it('produces different digests for different parts', async () => {
    const adapter = new MidnightHashAdapter();
    const other = Uint8Array.from({ length: PART.length }, (_, i) => (PART[i]! + 1) & 0xff);
    const a = await adapter.hash(DOMAIN_TAG, PART);
    const b = await adapter.hash(DOMAIN_TAG, other);
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });
});
