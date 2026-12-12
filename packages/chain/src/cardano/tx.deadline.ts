/**
 * Deadline escrow transaction builders (M091).
 *
 * Mirrors `validators/deadline.ak`: locking stores an inline `DeadlineDatum`,
 * `MarkOverdue` needs a validity start after the deadline and returns an
 * `OverdueDatum`, and `Close` needs the closer's signature.
 */

import {
  addPlutusInput,
  assertHex,
  assertKeyHash,
  assertLovelace,
  assertPositiveInteger,
  assertPreprodSlotAfter,
  assertScriptUtxo,
  completeTx,
  createBuilder,
  lovelaceOf,
  MIN_ADA_OUTPUT,
  preprodSlotAfter,
  selectFunding,
  type ScriptTxContext,
  TxBuildError,
} from './tx.common';
import {
  encodeDeadlineAction,
  encodeDeadlineDatum,
  encodeOverdueDatum,
  type DeadlineDatum,
  type OverdueDatum,
} from './types';
import type { UTxO } from '@meshsdk/core';

const assertDeadlineScript = (ctx: ScriptTxContext): string => {
  if (ctx.scripts.deadline.purpose !== 'spend' || !ctx.scripts.deadline.address) {
    throw new TxBuildError('BUILD_FAILED', 'deadline script address is missing');
  }
  return ctx.scripts.deadline.address;
};

const assertDeadlineDatum = (datum: DeadlineDatum): DeadlineDatum => ({
  complaintRef: assertHex(datum.complaintRef, 'complaint reference'),
  deadline: assertPositiveInteger(datum.deadline, 'deadline'),
  closer: assertKeyHash(datum.closer, 'closer key hash'),
});

export interface LockDeadlineInput {
  complaintRef: string;
  /** POSIX time in milliseconds, as the validator compares it. */
  deadline: number;
  closer: string;
  lovelace?: string;
}

/** Send a small ADA output to the deadline script with an inline datum. */
export const lockDeadline = async (
  input: LockDeadlineInput,
  ctx: ScriptTxContext,
): Promise<string> => {
  const address = assertDeadlineScript(ctx);
  const datum = assertDeadlineDatum({
    complaintRef: input.complaintRef,
    deadline: input.deadline,
    closer: input.closer,
  });
  const lovelace = assertLovelace(
    input.lovelace ?? MIN_ADA_OUTPUT,
    'deadline lovelace',
  );

  const builder = createBuilder(ctx);
  builder
    .txOut(address, [{ unit: 'lovelace', quantity: lovelace }])
    .txOutInlineDatumValue(encodeDeadlineDatum(datum));
  selectFunding(builder, ctx, []);
  return completeTx(builder);
};

export interface MarkOverdueInput {
  deadlineUtxo: UTxO;
  datum: DeadlineDatum;
  /** Defaults to the first preprod slot after `datum.deadline`. */
  invalidBeforeSlot?: number;
}

/** Spend the deadline UTxO with `MarkOverdue` and write an overdue datum. */
export const markOverdue = async (
  input: MarkOverdueInput,
  ctx: ScriptTxContext,
): Promise<string> => {
  const address = assertScriptUtxo(
    input.deadlineUtxo,
    assertDeadlineScript(ctx),
    'deadline',
  );
  const datum = assertDeadlineDatum(input.datum);
  const slot =
    input.invalidBeforeSlot === undefined
      ? preprodSlotAfter(datum.deadline)
      : assertPreprodSlotAfter(input.invalidBeforeSlot, datum.deadline);
  const overdue: OverdueDatum = { ...datum, overdue: true };

  const builder = createBuilder(ctx);
  addPlutusInput(
    builder,
    input.deadlineUtxo,
    ctx.scripts.deadline.code,
    encodeDeadlineAction('MarkOverdue'),
  );
  builder
    .invalidBefore(slot)
    .txOut(address, input.deadlineUtxo.output.amount.map((asset) => ({ ...asset })))
    .txOutInlineDatumValue(encodeOverdueDatum(overdue));
  selectFunding(builder, ctx, [input.deadlineUtxo]);
  return completeTx(builder);
};

export interface CloseDeadlineInput {
  deadlineUtxo: UTxO;
  datum: DeadlineDatum | OverdueDatum;
}

/** Spend the deadline UTxO with `Close` and require the closer's signature. */
export const closeDeadline = async (
  input: CloseDeadlineInput,
  ctx: ScriptTxContext,
): Promise<string> => {
  assertScriptUtxo(input.deadlineUtxo, assertDeadlineScript(ctx), 'deadline');
  const datum = assertDeadlineDatum(input.datum);
  // The deadline validator only needs the closer in extra_signatories.
  lovelaceOf(input.deadlineUtxo.output.amount);

  const builder = createBuilder(ctx);
  addPlutusInput(
    builder,
    input.deadlineUtxo,
    ctx.scripts.deadline.code,
    encodeDeadlineAction('Close'),
  );
  builder.requiredSignerHash(datum.closer);
  selectFunding(builder, ctx, [input.deadlineUtxo]);
  return completeTx(builder);
};
