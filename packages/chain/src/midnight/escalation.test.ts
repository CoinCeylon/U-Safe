// Escalation and reopen circuit test (M105).
//
// Exercises `canMarkEscalated` and `canReopen` from
// `contracts/compact/src/escalation.compact`. Tests cover escalating before
// the deadline (rejected), after it (accepted), escalating twice (rejected) and
// the reopen authority.

import { pureCircuits } from './managed/escalation/contract/index.js';
import { describe, it, expect } from 'vitest';

describe('Escalation circuit', () => {
  const deadline = 1_700_000_000n;

  it('rejects escalating before the deadline', () => {
    expect(pureCircuits.canMarkEscalated(true, deadline - 1n, deadline, false)).toBe(
      false,
    );
    expect(pureCircuits.canMarkEscalated(true, deadline, deadline, false)).toBe(
      false,
    );
  });

  it('accepts escalating after the deadline', () => {
    expect(pureCircuits.canMarkEscalated(true, deadline + 1n, deadline, false)).toBe(
      true,
    );
  });

  it('rejects escalating twice', () => {
    expect(pureCircuits.canMarkEscalated(true, deadline + 1n, deadline, true)).toBe(
      false,
    );
  });

  it('rejects escalating a complaint that is no longer not_started', () => {
    expect(pureCircuits.canMarkEscalated(false, deadline + 1n, deadline, false)).toBe(
      false,
    );
  });
});

describe('Reopen circuit', () => {
  it('accepts reopening a finished complaint by the UGC', () => {
    expect(pureCircuits.canReopen(true, true, false)).toBe(true);
  });

  it('rejects reopening without authority', () => {
    expect(pureCircuits.canReopen(false, true, false)).toBe(false);
  });

  it('rejects reopening a non-finished complaint', () => {
    expect(pureCircuits.canReopen(true, false, false)).toBe(false);
  });

  it('rejects reopening twice', () => {
    expect(pureCircuits.canReopen(true, true, true)).toBe(false);
  });
});
