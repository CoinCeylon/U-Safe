// Deadline anchor tx builders (M114).
//
// Builds lock/overdue/close transactions using the existing M091 builders.
// Only hashes/public values are handled here; no plaintext or identifiers.

import type { UTxO } from '@meshsdk/core';
import { lockDeadline, markOverdue, closeDeadline } from '@usafe/chain/cardano';
import type { ScriptTxContext } from '@usafe/chain/cardano';
import type { DeadlineUtxoRepository } from './deadlineUtxos.js';

export interface DeadlineBuildResult {
  tx: string;
  /** For lock: the script output index is resolved after submit when possible. */
  outputIndex?: number | null;
}

export interface DeadlineBuildDeps {
  deadlineUtxos: DeadlineUtxoRepository;
  getScriptContext: () => Promise<ScriptTxContext>;
  /** Fetch current UTxOs at the deadline script address. */
  fetchScriptUtxos: () => Promise<UTxO[]>;
  /** Sponsor key hash (closer). */
  closerKeyHash: string;
}

const findUtxo = (
  utxos: UTxO[],
  txHash: string,
  outputIndex: number | null,
): UTxO | null => {
  const hash = txHash.toLowerCase();
  const match = utxos.find((u) => {
    if (u.input.txHash.toLowerCase() !== hash) return false;
    if (outputIndex === null || outputIndex === undefined) return true;
    return u.input.outputIndex === outputIndex;
  });
  return match ?? null;
};

export const buildDeadlineTx = async (
  kind: 'deadline_lock' | 'deadline_overdue' | 'deadline_close',
  refHash: string,
  deps: DeadlineBuildDeps,
): Promise<DeadlineBuildResult> => {
  const row = deps.deadlineUtxos.get(refHash);
  if (!row) {
    throw new Error('deadline utxo record not found');
  }
  const ctx = await deps.getScriptContext();
  const closer = row.closer_key_hash || deps.closerKeyHash;

  if (kind === 'deadline_lock') {
    const tx = await lockDeadline(
      {
        complaintRef: refHash,
        deadline: row.deadline_ms,
        closer,
      },
      ctx,
    );
    return { tx, outputIndex: null };
  }

  // For overdue/close we need the current on-chain deadline UTxO.
  const scriptUtxos = await deps.fetchScriptUtxos();
  const utxo =
    (row.tx_hash ? findUtxo(scriptUtxos, row.tx_hash, row.output_index) : null) ??
    // Fallback: if there's exactly one UTxO at the script address, use it.
    (scriptUtxos.length === 1 ? scriptUtxos[0] ?? null : null);
  if (!utxo) {
    throw new Error('deadline script UTxO not found');
  }

  const datum = {
    complaintRef: refHash,
    deadline: row.deadline_ms,
    closer,
  };

  if (kind === 'deadline_overdue') {
    const tx = await markOverdue({ deadlineUtxo: utxo, datum }, ctx);
    // The continuing output index is not known from the builder alone.
    return { tx, outputIndex: null };
  }

  const tx = await closeDeadline({ deadlineUtxo: utxo, datum }, ctx);
  return { tx, outputIndex: null };
};

/**
 * After a successful lock submit, resolve the locked output index by finding
 * the tx output at the script address. Returns null when it cannot be resolved.
 */
export const resolveLockedOutputIndex = (
  scriptUtxos: UTxO[],
  txHash: string,
): number | null => {
  const match = scriptUtxos.find(
    (u) => u.input.txHash.toLowerCase() === txHash.toLowerCase(),
  );
  return match ? match.input.outputIndex : null;
};
