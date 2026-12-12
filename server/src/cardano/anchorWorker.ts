// Anchor worker (M093).
//
// One job: take due anchors, build each transaction via the injected
// `build(kind, refHash)`, submit it via the injected `submit(tx)`, and
// confirm submitted anchors only after ANCHOR_REQUIRED_CONFIRMATIONS
// confirmations. The loop interval is unref'd so it never keeps the process
// alive; tests drive tick() with an injected clock.

import {
  ANCHOR_MAX_ATTEMPTS,
  ANCHOR_REQUIRED_CONFIRMATIONS,
} from '@usafe/shared';
import type { AnchorRepository } from './anchors.js';
import type { AnchorKind, AnchorRow } from './anchors.js';

export interface AnchorBuildResult {
  tx: string;
  outputIndex?: number | null;
}

export interface AnchorWorkerDeps {
  repo: AnchorRepository;
  /** Builds the unsigned transaction for an anchor (uses M091 builders). */
  build: (kind: AnchorKind, refHash: string) => Promise<string | AnchorBuildResult>;
  /** Submits a signed/unsigned transaction and returns its hash. */
  submit: (tx: string) => Promise<string>;
  /** Asks the provider how many confirmations a submitted tx has. */
  getConfirmations: (txHash: string) => Promise<number>;
  /** Injected clock (epoch ms). */
  clock: () => number;
  /** Optional post-submit hook (e.g. store deadline UTxO). */
  onSubmitted?: (anchor: AnchorRow, txHash: string, result: AnchorBuildResult) => Promise<void> | void;
  /** Optional hook when an anchor is permanently failed. */
  onFailed?: (anchor: AnchorRow) => Promise<void> | void;
}

export interface AnchorWorker {
  start(): void;
  stop(): void;
  tick(): Promise<void>;
}

const LOOP_INTERVAL_MS = 1000;

export const createAnchorWorker = (deps: AnchorWorkerDeps): AnchorWorker => {
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;

  const tick = async (): Promise<void> => {
    if (stopped) {
      return;
    }
    const now = deps.clock();

    // Confirm submitted anchors first.
    const submitted = deps.repo.listSubmitted();
    for (const anchor of submitted) {
      if (anchor.tx_hash === null) {
        continue;
      }
      try {
        const confirmations = await deps.getConfirmations(anchor.tx_hash);
        if (confirmations >= ANCHOR_REQUIRED_CONFIRMATIONS) {
          deps.repo.markConfirmed(anchor.id);
        }
      } catch {
        // Confirmation check failures are transient; retry on next tick.
      }
    }

    // Keep one transaction in flight at a time so two anchors never select the
    // same UTxO.
    if (deps.repo.listSubmitted().length > 0) {
      return;
    }

    const due = deps.repo.takeDue(now);
    for (const anchor of due) {
      if (anchor.attempts >= ANCHOR_MAX_ATTEMPTS) {
        deps.repo.markFailed(anchor.id);
        try {
          await deps.onFailed?.(anchor);
        } catch {
          // ignore
        }
        continue;
      }
      try {
        const built = await deps.build(anchor.kind, anchor.ref_hash);
        const result: AnchorBuildResult =
          typeof built === 'string' ? { tx: built } : built;
        const txHash = await deps.submit(result.tx);
        deps.repo.markSubmitted(anchor.id, txHash);
        try {
          await deps.onSubmitted?.(anchor, txHash, result);
        } catch {
          // Post-submit bookkeeping failure must not break the worker.
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'unknown submission error';
        deps.repo.markRetry(anchor.id, message);
      }
      // Only one submission attempt per tick (one tx in flight).
      break;
    }
  };

  return {
    start(): void {
      if (timer !== undefined || stopped) {
        return;
      }
      timer = setInterval(() => {
        void tick();
      }, LOOP_INTERVAL_MS);
      timer.unref?.();
    },
    stop(): void {
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
      stopped = true;
    },
    tick,
  };
};
