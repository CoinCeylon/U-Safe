// File-complaint circuit test (M102).
//
// Exercises `canFileComplaint`, `normalDeadline` and `urgentDeadline` from
// `contracts/compact/src/file-complaint.compact`. The tests cover a reused
// filing nullifier, an unknown root (invalid membership), an expired epoch and
// a valid filing.

import { pureCircuits } from './managed/file-complaint/contract/index.js';
import { describe, it, expect } from 'vitest';

describe('File-complaint circuit', () => {
  it('accepts a valid filing', () => {
    expect(pureCircuits.canFileComplaint(true, true, false, true)).toBe(true);
    expect(pureCircuits.canFileComplaint(true, false, true, true)).toBe(true);
  });

  it('rejects a reused filing nullifier', () => {
    expect(pureCircuits.canFileComplaint(true, true, false, false)).toBe(false);
  });

  it('rejects an unknown root (invalid membership)', () => {
    expect(pureCircuits.canFileComplaint(false, true, false, true)).toBe(false);
  });

  it('rejects an expired epoch', () => {
    expect(pureCircuits.canFileComplaint(true, false, false, true)).toBe(false);
  });

  it('computes normal and urgent deadlines from block time', () => {
    const now = 1_700_000_000n;
    expect(pureCircuits.normalDeadline(now)).toBe(now + 604_800n);
    expect(pureCircuits.urgentDeadline(now)).toBe(now + 86_400n);
  });
});
