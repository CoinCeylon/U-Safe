// Midnight-compatible hash adapter (M098).
//
// Computes domain-separated hashes using the Compact runtime's `keccak256`, so
// that commitments and nullifiers derived off-chain match the values a Compact
// circuit computes on-chain. The byte layout mirrors `Sha256Adapter`: the
// domain tag and every part are 8-byte big-endian length-prefixed before
// concatenation, so `hash(domainTag, ...parts)` =
// keccak256(lengthPrefix(domainTag) || lengthPrefix(part1) || ...).
//
// `keccak256` is chosen because it is provided both by the Compact language
// and by `@midnight-ntwrk/compact-runtime` v0.22.0, and it returns a 32-byte
// digest, which fits commitment/nullifier-sized values.

import type { HashAdapter } from './hash';
import { CompactTypeBytes, keccak256 } from '@midnight-ntwrk/compact-runtime';

const encoder = new TextEncoder();

// Converts a string or Uint8Array into a canonical Uint8Array byte buffer.
// Strings are UTF-8 encoded; byte arrays are passed through unchanged.
function toBytes(input: string | Uint8Array): Uint8Array {
  if (input instanceof Uint8Array) {
    return input;
  }
  return encoder.encode(input);
}

// Prepends an 8-byte big-endian length prefix to a byte array.
function lengthPrefix(bytes: Uint8Array): Uint8Array {
  const lenBuf = new DataView(new ArrayBuffer(8));
  lenBuf.setBigUint64(0, BigInt(bytes.length), false);
  const lenBytes = new Uint8Array(lenBuf.buffer);
  const result = new Uint8Array(8 + bytes.length);
  result.set(lenBytes);
  result.set(bytes, 8);
  return result;
}

// Concatenates an array of Uint8Array chunks into a single buffer.
function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export class MidnightHashAdapter implements HashAdapter {
  hash(domainTag: string, ...parts: Uint8Array[]): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [lengthPrefix(toBytes(domainTag))];
    for (const part of parts) {
      chunks.push(lengthPrefix(part));
    }
    const data = concat(chunks);
    // `keccak256` serializes via `toBinaryRepr(rtType, value)`, which for
    // `CompactTypeBytes` yields the raw bytes, so this matches the Compact
    // circuit's `keccak256(input)` over the same byte sequence.
    return Promise.resolve(keccak256(new CompactTypeBytes(data.length), data));
  }
}
