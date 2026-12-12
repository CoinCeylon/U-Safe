// Status circuit test (M104).
//
// Exercises `canUpdateStatus` and `nextHistoryIndex` from
// `contracts/compact/src/status.compact`. Status values are
// 0 = not_started, 1 = pending_investigation, 2 = finished.

import { pureCircuits } from './managed/status/contract/index.js';
import { describe, it, expect } from 'vitest';

describe('Status circuit', () => {
  it('accepts forward transitions', () => {
    expect(pureCircuits.canUpdateStatus(0n, 1n, false, true)).toBe(true);
    expect(pureCircuits.canUpdateStatus(1n, 2n, true, true)).toBe(true);
  });

  it('rejects skipping a state', () => {
    expect(pureCircuits.canUpdateStatus(0n, 2n, true, true)).toBe(false);
  });

  it('rejects moving backwards', () => {
    expect(pureCircuits.canUpdateStatus(2n, 1n, false, true)).toBe(false);
  });

  it('rejects finishing without an outcome hash', () => {
    expect(pureCircuits.canUpdateStatus(1n, 2n, false, true)).toBe(false);
  });

  it('rejects the wrong authority', () => {
    expect(pureCircuits.canUpdateStatus(0n, 1n, false, false)).toBe(false);
  });

  it('increments the status-change counter', () => {
    expect(pureCircuits.nextHistoryIndex(0n)).toBe(1n);
    expect(pureCircuits.nextHistoryIndex(4n)).toBe(5n);
  });
});
