// Shared LedgerAdapter contract suite (M108).
//
// Exercises the behaviour every `LedgerAdapter` must provide, independent of
// the backend. It runs against the mock in every `npm run check`, and against
// the Midnight adapter only when `RUN_CHAIN_TESTS=1` (it then needs a deployed
// testnet contract and a funded sponsor wallet).

import { randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { createMockLedgerContext, type LedgerContractContext } from './mockContext.js';
import {
  createMidnightLedgerContext,
  isMidnightConfigured,
} from '../midnight/ledger.js';

export function runLedgerContractTests(
  name: string,
  createContext: () => LedgerContractContext,
): void {
  describe(`${name} satisfies the LedgerAdapter contract`, () => {
    it('enrolls commitments and exposes consistent leaves, roots and a witness', async () => {
      const ctx = createContext();
      try {
        const first = randomBytes(32).toString('hex');
        const second = randomBytes(32).toString('hex');

        const receipt = await ctx.ledger.enrollCommitment({
          universityId: ctx.universityId,
          commitment: first,
        });
        expect(receipt.leafIndex).toBe(0);
        expect(receipt.path.length).toBeGreaterThan(0);
        expect(receipt.root).toMatch(/^[0-9a-f]{64}$/);

        await ctx.ledger.enrollCommitment({
          universityId: ctx.universityId,
          commitment: second,
        });

        const leaves = await ctx.ledger.getLeaves({
          universityId: ctx.universityId,
        });
        expect(leaves.commitments).toContain(first);
        expect(leaves.commitments).toContain(second);

        const roots = await ctx.ledger.getRoots({
          universityId: ctx.universityId,
        });
        expect(roots.roots).toContain(roots.currentRoot);

        const witness = await ctx.ledger.buildWitness({
          universityId: ctx.universityId,
          commitment: first,
        });
        expect(witness.root).toBe(roots.currentRoot);
        expect(witness.leafIndex).toBe(0);
        expect(witness.path.length).toBe(receipt.path.length);
      } finally {
        ctx.cleanup();
      }
    });

    it('rejects a duplicate commitment', async () => {
      const ctx = createContext();
      try {
        const commitment = randomBytes(32).toString('hex');
        await ctx.ledger.enrollCommitment({
          universityId: ctx.universityId,
          commitment,
        });
        await expect(
          ctx.ledger.enrollCommitment({
            universityId: ctx.universityId,
            commitment,
          }),
        ).rejects.toThrow();
      } finally {
        ctx.cleanup();
      }
    });

    it('returns empty stats and an empty complaint list for a fresh university', async () => {
      const ctx = createContext();
      try {
        const stats = await ctx.ledger.getStats({
          viewerRole: 'university',
          universityId: ctx.universityId,
        });
        // A fresh university has no complaints; small-group protection may
        // report the count as null or 0 depending on the adapter.
        expect(stats.totalComplaints === null || stats.totalComplaints === 0).toBe(
          true,
        );

        const list = await ctx.ledger.listComplaints({
          viewerRole: 'university',
          universityId: ctx.universityId,
        });
        expect(list.complaints).toEqual([]);
      } finally {
        ctx.cleanup();
      }
    });
  });
}

// Run against the mock on every check.
runLedgerContractTests('MockLedger', () => createMockLedgerContext());

// Run against the real Midnight adapter only when explicitly enabled.
if (process.env.RUN_CHAIN_TESTS === '1') {
  if (isMidnightConfigured()) {
    runLedgerContractTests('MidnightLedger', () =>
      createMidnightLedgerContext(),
    );
  } else {
    // Graceful skip: RUN_CHAIN_TESTS=1 but no testnet is configured.
    console.warn(
      'RUN_CHAIN_TESTS=1 but Midnight is not configured (set MIDNIGHT_NODE_URL, ' +
        'MIDNIGHT_INDEXER_URL and MIDNIGHT_CONTRACT_ADDRESS); skipping the ' +
        'MidnightLedger contract suite.',
    );
  }
}
