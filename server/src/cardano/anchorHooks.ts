// M114: wire anchor service into ledger events.
//
// All Cardano actions are queued (M093) and never block the user. Hooks only
// enqueue and are wrapped so a queue/DB failure never fails a student action.
// Logs must not contain identifiers, hashes, emails or bodies.

import type { AnchorRepository } from './anchors.js';
import type { DeadlineUtxoRepository } from './deadlineUtxos.js';
import { filingAnchorHash, statusAnchorHash } from './anchorHash.js';

export interface AnchorHooksOptions {
  /** When false, hooks are no-ops (ANCHOR_HOOKS=0). Defaults to enabled. */
  enabled?: boolean;
  /** Sponsor/closer key hash (56 hex). Required to lock deadline UTxOs. */
  closerKeyHash?: string;
  /** Deadline UTxO tracking repo (M114). */
  deadlineUtxos?: DeadlineUtxoRepository | null;
}

export interface AnchorHooks {
  onComplaintFiled(input: {
    complaintId: string;
    payloadHash: string;
    deadlineAt: string;
  }): Promise<void>;
  onStatusChanged(input: {
    complaintId: string;
    status: string;
    historyIndex: number;
  }): Promise<void>;
  onEscalated(input: {
    complaintId: string;
    payloadHash: string;
    deadlineAt: string;
  }): Promise<void>;
  onFinished(input: {
    complaintId: string;
    payloadHash: string;
  }): Promise<void>;
}

const noop: AnchorHooks = {
  async onComplaintFiled() {},
  async onStatusChanged() {},
  async onEscalated() {},
  async onFinished() {},
};

const safe = async (fn: () => Promise<void>): Promise<void> => {
  try {
    await fn();
  } catch {
    // Never fail the caller and never log identifiers.
  }
};

const parseDeadlineMs = (deadlineAt: string): number | null => {
  if (typeof deadlineAt !== 'string' || deadlineAt.trim() === '') return null;
  const ms = Date.parse(deadlineAt);
  return Number.isFinite(ms) ? ms : null;
};

export const createAnchorHooks = (
  repo: AnchorRepository | null,
  options: AnchorHooksOptions = {},
): AnchorHooks => {
  if (!repo || options.enabled === false) {
    return noop;
  }
  const closerKeyHash = options.closerKeyHash?.trim().toLowerCase() ?? '';
  const deadlineUtxos = options.deadlineUtxos ?? null;

  return {
    async onComplaintFiled(input) {
      await safe(async () => {
        const refHash = await filingAnchorHash(input.complaintId, input.payloadHash);
        repo.enqueueAnchor({ kind: 'filing', refHash });
        const deadlineMs = parseDeadlineMs(input.deadlineAt);
        // Lock a deadline UTxO (datum carries the complaint reference hash and
        // deadline). Only enqueued when we have the data needed to build it.
        if (deadlineMs !== null && closerKeyHash && deadlineUtxos) {
          deadlineUtxos.upsertPendingLock({
            refHash,
            deadlineMs,
            closerKeyHash,
          });
          repo.enqueueAnchor({ kind: 'deadline_lock', refHash });
        }
      });
    },

    async onStatusChanged(input) {
      await safe(async () => {
        const refHash = await statusAnchorHash(
          input.complaintId,
          input.status,
          input.historyIndex,
        );
        repo.enqueueAnchor({ kind: 'status', refHash });
      });
    },

    async onEscalated(input) {
      await safe(async () => {
        const refHash = await filingAnchorHash(input.complaintId, input.payloadHash);
        const deadlineMs = parseDeadlineMs(input.deadlineAt);
        repo.enqueueAnchor({
          kind: 'deadline_overdue',
          refHash,
          nextAttemptAt: deadlineMs ?? undefined,
        });
      });
    },

    async onFinished(input) {
      await safe(async () => {
        const refHash = await filingAnchorHash(input.complaintId, input.payloadHash);
        repo.enqueueAnchor({ kind: 'deadline_close', refHash });
      });
    },
  };
};
