// M114: wire anchor service into ledger events.
//
// Filing/status anchors are queued in the anchors table (M093). Deadline UTxO
// and markOverdue/closeDeadline actions require a deployed Cardano script and a
// funded sponsor wallet; when not configured they are skipped (no-op) so mock
// mode and unconfigured testnet stays safe.

import type { AnchorRepository } from './anchors.js';
import { filingAnchorHash, statusAnchorHash } from './anchorHash.js';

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
  onEscalated(input: { complaintId: string }): Promise<void>;
  onFinished(input: { complaintId: string }): Promise<void>;
}

export const createAnchorHooks = (
  repo: AnchorRepository | null,
): AnchorHooks => {
  if (!repo) {
    return {
      async onComplaintFiled() {},
      async onStatusChanged() {},
      async onEscalated() {},
      async onFinished() {},
    };
  }
  return {
    async onComplaintFiled(input) {
      const refHash = await filingAnchorHash(input.complaintId, input.payloadHash);
      repo.enqueueAnchor({ kind: 'filing', refHash });
      // Deadline UTxO locking (M091/M114) is performed by the configured
      // Cardano worker when a sponsor + script deployment is available.
      void input.deadlineAt;
    },
    async onStatusChanged(input) {
      const refHash = await statusAnchorHash(
        input.complaintId,
        input.status,
        input.historyIndex,
      );
      repo.enqueueAnchor({ kind: 'status', refHash });
    },
    async onEscalated() {
      // markOverdue tx is queued by a configured Cardano worker (M114).
    },
    async onFinished() {
      // closeDeadline tx is queued by a configured Cardano worker (M114).
    },
  };
};
