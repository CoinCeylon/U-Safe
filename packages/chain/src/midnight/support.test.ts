// Support circuit test (M103).
//
// Exercises `canSupportComplaint` from `contracts/compact/src/support.compact`.
// The tests cover a valid support, a second support with the same secret (used
// nullifier) and a supporter from another university.

import { pureCircuits } from './managed/support/contract/index.js';
import { describe, it, expect } from 'vitest';

describe('Support circuit', () => {
  it('accepts a valid support', () => {
    expect(pureCircuits.canSupportComplaint(true, true, true)).toBe(true);
  });

  it('rejects a second support with the same secret (reused nullifier)', () => {
    expect(pureCircuits.canSupportComplaint(true, false, true)).toBe(false);
  });

  it('rejects a supporter from another university', () => {
    expect(pureCircuits.canSupportComplaint(true, true, false)).toBe(false);
  });

  it('rejects an invalid membership proof', () => {
    expect(pureCircuits.canSupportComplaint(false, true, true)).toBe(false);
  });
});
