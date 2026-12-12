// Enrollment circuit test (M101).
//
// Exercises `canEnrollStudent` and `epochValidUntil` from
// `contracts/compact/src/enrollment.compact`. The enrollment check covers the
// registrary authority, an active university, the enrollment ceiling and a
// duplicate leaf.

import {
  CompactTypeBytes,
  keccak256,
} from '@midnight-ntwrk/compact-runtime';
import { pureCircuits } from './managed/enrollment/contract/index.js';
import { describe, it, expect } from 'vitest';

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

function expectedKey(secret: Uint8Array): Uint8Array {
  return keccak256(new CompactTypeBytes(secret.length), secret);
}

describe('Enrollment circuit', () => {
  const registrarSecret = randomBytes(32);
  const registrarKey = expectedKey(registrarSecret);

  it('accepts a valid enrollment', () => {
    expect(
      pureCircuits.canEnrollStudent(
        registrarSecret,
        registrarKey,
        true,
        3n,
        10n,
        false,
      ),
    ).toBe(true);
  });

  it('rejects enrollment when the university is suspended', () => {
    expect(
      pureCircuits.canEnrollStudent(
        registrarSecret,
        registrarKey,
        false,
        3n,
        10n,
        false,
      ),
    ).toBe(false);
  });

  it('rejects enrollment at the ceiling', () => {
    expect(
      pureCircuits.canEnrollStudent(
        registrarSecret,
        registrarKey,
        true,
        10n,
        10n,
        false,
      ),
    ).toBe(false);
  });

  it('rejects a duplicate leaf', () => {
    expect(
      pureCircuits.canEnrollStudent(
        registrarSecret,
        registrarKey,
        true,
        3n,
        10n,
        true,
      ),
    ).toBe(false);
  });

  it('rejects a wrong registrar authority', () => {
    const wrongSecret = new Uint8Array(registrarSecret);
    wrongSecret[0]! ^= 0xff;
    expect(
      pureCircuits.canEnrollStudent(wrongSecret, registrarKey, true, 3n, 10n, false),
    ).toBe(false);
  });

  it('computes the epoch grace deadline as now + 14 days', () => {
    const now = 1_700_000_000n;
    expect(pureCircuits.epochValidUntil(now)).toBe(now + 1_209_600n);
  });
});
