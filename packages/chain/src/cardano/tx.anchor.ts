/**
 * Anchor transaction builder (M091).
 *
 * Metadata under label 8433 holds exactly two values: a record type and a
 * 32-byte hash as 64 hex characters. No identifiers, names or payloads go on
 * chain; see `AGENT.md` §4.
 */

import {
  ANCHOR_METADATA_LABEL,
  assertHexBytes,
  completeTx,
  createBuilder,
  selectFunding,
  type TxContext,
  TxBuildError,
} from './tx.common';

export interface AnchorHashInput {
  /** Record kind, for example `filing` or `status`. */
  recordType: string;
  /** 32-byte hash of the anchored record, 64 hex characters. */
  hash32: string;
}

export const anchorHash = async (
  input: AnchorHashInput,
  ctx: TxContext,
): Promise<string> => {
  if (typeof input.recordType !== 'string' || input.recordType.trim() === '') {
    throw new TxBuildError('INVALID_METADATA', 'record type must not be empty');
  }
  const recordType = input.recordType.trim();
  // Cardano metadata text is capped at 64 bytes of UTF-8.
  if (Buffer.byteLength(recordType, 'utf8') > 64) {
    throw new TxBuildError(
      'INVALID_METADATA',
      'record type must be at most 64 UTF-8 bytes',
    );
  }
  const hash = assertHexBytes(input.hash32, 32, 'anchor hash');

  const builder = createBuilder(ctx);
  builder.metadataValue(ANCHOR_METADATA_LABEL, {
    record: recordType,
    hash,
  });
  selectFunding(builder, ctx, []);
  return completeTx(builder);
};
