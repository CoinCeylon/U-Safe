// Authority circuits test (M100).
//
// Exercises the pure authority-check circuits compiled from
// `contracts/compact/src/authority.compact`: `checkAuthority`,
// `registerUniversity`, `setCeiling`, `suspendUniversity` and
// `reinstateUniversity`. Each returns true iff
// `keccak256(secret witness) == expectedKey`, so a wrong secret key is
// rejected. The expected key is computed with the same Compact runtime hash
// the circuits use.

import {
  CompactTypeBytes,
  keccak256,
} from '@midnight-ntwrk/compact-runtime';
import { pureCircuits } from './managed/authority/contract/index.js';
import { describe, it, expect } from 'vitest';

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

// The expected authority public key is the keccak256 digest of the secret.
function expectedKey(secret: Uint8Array): Uint8Array {
  return keccak256(new CompactTypeBytes(secret.length), secret);
}

function flipFirstByte(secret: Uint8Array): Uint8Array {
  const flipped = new Uint8Array(secret);
  flipped[0]! ^= 0xff;
  return flipped;
}

describe('Authority circuits', () => {
  const secret = randomBytes(32);
  const key = expectedKey(secret);

  it('checkAuthority accepts the correct secret', () => {
    expect(pureCircuits.checkAuthority(secret, key)).toBe(true);
  });

  it('checkAuthority rejects a wrong secret', () => {
    expect(pureCircuits.checkAuthority(flipFirstByte(secret), key)).toBe(false);
  });

  it('every authority circuit rejects a wrong secret key', () => {
    expect(pureCircuits.registerUniversity(flipFirstByte(secret), key)).toBe(
      false,
    );
    expect(pureCircuits.setCeiling(flipFirstByte(secret), key)).toBe(false);
    expect(pureCircuits.suspendUniversity(flipFirstByte(secret), key)).toBe(
      false,
    );
    expect(pureCircuits.reinstateUniversity(flipFirstByte(secret), key)).toBe(
      false,
    );
  });

  it('every authority circuit accepts the correct secret key', () => {
    expect(pureCircuits.registerUniversity(secret, key)).toBe(true);
    expect(pureCircuits.setCeiling(secret, key)).toBe(true);
    expect(pureCircuits.suspendUniversity(secret, key)).toBe(true);
    expect(pureCircuits.reinstateUniversity(secret, key)).toBe(true);
  });
});
