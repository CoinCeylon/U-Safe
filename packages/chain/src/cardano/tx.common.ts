/**
 * Shared building blocks for the Cardano transaction builders (M091).
 *
 * Every builder here only *builds* an unsigned transaction. Signing and
 * submitting happen elsewhere (the sponsor service in M092), so no key
 * material ever enters this module.
 */

import {
  MeshTxBuilder,
  SLOT_CONFIG_NETWORK,
  cst,
  slotToBeginUnixTime,
  unixTimeToEnclosingSlot,
  type Asset,
  type IFetcher,
  type IEvaluator,
  type Network,
  type Protocol,
  type UTxO,
} from '@meshsdk/core';
import type { CardanoScripts } from './blueprint';
import type { PlutusData } from './types';

export const ANCHOR_METADATA_LABEL = 8433;
export const MIN_ADA_OUTPUT = '2000000';

const HEX = /^[0-9a-f]*$/i;
const PREPROD_ADDRESS = /^addr_test1[0-9a-z]+$/;
const DIGITS = /^\d+$/;

export type TxBuildErrorCode =
  | 'INVALID_HEX'
  | 'INVALID_HASH'
  | 'INVALID_KEY_HASH'
  | 'INVALID_ADDRESS'
  | 'INVALID_AMOUNT'
  | 'INVALID_METADATA'
  | 'MISSING_ASSET'
  | 'MISSING_FUNDS'
  | 'BUILD_FAILED';

/** Typed, secret-free builder error. */
export class TxBuildError extends Error {
  readonly code: TxBuildErrorCode;

  constructor(code: TxBuildErrorCode, message: string) {
    super(message);
    this.name = 'TxBuildError';
    this.code = code;
  }
}

export const assertHex = (
  value: string,
  label: string,
  code: TxBuildErrorCode = 'INVALID_HEX',
): string => {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length % 2 !== 0 ||
    !HEX.test(value)
  ) {
    throw new TxBuildError(
      code,
      `${label} must be a non-empty even-length hex string`,
    );
  }
  return value.toLowerCase();
};

export const assertHexBytes = (
  value: string,
  bytes: number,
  label: string,
): string => {
  const hex = assertHex(value, label);
  if (hex.length !== bytes * 2) {
    throw new TxBuildError(
      'INVALID_HASH',
      `${label} must be ${bytes} bytes (${bytes * 2} hex characters)`,
    );
  }
  return hex;
};

export const assertKeyHash = (value: string, label = 'key hash'): string =>
  assertHexBytes(value, 28, label);

export const assertPositiveInteger = (value: number, label: string): number => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TxBuildError(
      'INVALID_AMOUNT',
      `${label} must be a positive integer`,
    );
  }
  return value;
};

export const assertLovelace = (value: string, label: string): string => {
  if (typeof value !== 'string' || !DIGITS.test(value) || /^0+$/.test(value)) {
    throw new TxBuildError(
      'INVALID_AMOUNT',
      `${label} must be a positive lovelace integer`,
    );
  }
  return value;
};

export const assertPreprodAddress = (value: string, label: string): string => {
  if (typeof value !== 'string' || !PREPROD_ADDRESS.test(value)) {
    throw new TxBuildError(
      'INVALID_ADDRESS',
      `${label} must be a preprod bech32 addr_test1 address`,
    );
  }
  return value;
};

export const lovelaceOf = (amount: Asset[]): string => {
  const lovelace = amount.find((asset) => asset.unit === 'lovelace');
  if (!lovelace) {
    throw new TxBuildError('INVALID_AMOUNT', 'input has no lovelace');
  }
  return assertLovelace(lovelace.quantity, 'input lovelace');
};

export const assetUnit = (policyId: string, assetName: string): string =>
  `${assertHexBytes(policyId, 28, 'policy id')}${assertHex(assetName, 'asset name')}`;

export const findQuantity = (amount: Asset[], unit: string): string => {
  const asset = amount.find((item) => item.unit === unit);
  if (!asset) return '0';
  if (!DIGITS.test(asset.quantity)) {
    throw new TxBuildError('INVALID_AMOUNT', 'asset quantity was not an integer');
  }
  return asset.quantity;
};

const CIP68_REF_PREFIX = '000643b0';
const CIP68_USER_PREFIX = '000de140';

// Mesh re-exports `@meshsdk/core-cst` as the `cst` namespace. typescript-eslint
// cannot resolve the generic `blake2b.hash` overload through that alias, so pin
// the small surface used here to plain strings.
interface MeshCstHash {
  HexBlob(value: string): string;
  blake2b: { hash(message: string, outputLengthBytes: number): string };
}

const meshCst = cst as unknown as MeshCstHash;

/** Blake2b digest as lowercase hex. */
export const blake2bHash = (hex: string, outputLengthBytes: number): string => {
  if (
    !Number.isInteger(outputLengthBytes) ||
    outputLengthBytes <= 0 ||
    outputLengthBytes > 64
  ) {
    throw new TxBuildError(
      'INVALID_HASH',
      'blake2b output length must be between 1 and 64 bytes',
    );
  }
  const input = assertHex(hex, 'hash input');
  return meshCst.blake2b
    .hash(meshCst.HexBlob(input), outputLengthBytes)
    .toLowerCase();
};

/**
 * CIP-68 names for a university token pair: the 4-byte prefix followed by
 * the university id, or its Blake2b-224 digest when the id is over 28 bytes
 * (mirrors `contracts/aiken/lib/usafe/cip68.ak`).
 */
export const cip68TokenNames = (
  universityId: string,
): { refTokenName: string; userTokenName: string } => {
  const id = assertHex(universityId, 'university id');
  // 28-byte Blake2b-224 digest keeps the name within the on-chain limit.
  const suffix =
    id.length <= 56 ? id : blake2bHash(id, 28);
  return {
    refTokenName: `${CIP68_REF_PREFIX}${suffix}`,
    userTokenName: `${CIP68_USER_PREFIX}${suffix}`,
  };
};

/** Certificate token name: Blake2b-256 of the complaint reference. */
export const certificateAssetName = (complaintRef: string): string =>
  blake2bHash(assertHex(complaintRef, 'complaint reference'), 32);

/**
 * First preprod slot whose start time is strictly after a POSIX millisecond
 * instant. `markOverdue` needs the transaction's lower validity bound to be
 * after the deadline, and `invalidBefore` sets an inclusive lower bound: the
 * slot containing the deadline starts at or before it, so take its successor.
 */
export const preprodSlotAfter = (posixMs: number): number => {
  if (!Number.isSafeInteger(posixMs) || posixMs < 0) {
    throw new TxBuildError(
      'INVALID_AMOUNT',
      'deadline must be a non-negative POSIX millisecond integer',
    );
  }
  return (
    unixTimeToEnclosingSlot(posixMs, SLOT_CONFIG_NETWORK.preprod) + 1
  );
};

/** Reject an explicit validity slot whose start is not after the deadline. */
export const assertPreprodSlotAfter = (
  slot: number,
  posixMs: number,
): number => {
  assertPositiveInteger(slot, 'invalid-before slot');
  const start = slotToBeginUnixTime(slot, SLOT_CONFIG_NETWORK.preprod);
  if (start <= posixMs) {
    throw new TxBuildError(
      'INVALID_AMOUNT',
      'invalid-before slot must start after the deadline',
    );
  }
  return slot;
};

export interface TxContext {
  /** Sponsor address that pays fees and receives change. */
  changeAddress: string;
  /** Sponsor UTxOs available for fee selection (exclude explicit inputs). */
  utxos: UTxO[];
  /** Optional collateral UTxOs; required when a live evaluator checks scripts. */
  collateral?: UTxO[];
  /** Injected provider for live builds; tests run without one. */
  fetcher?: IFetcher;
  /** `null` disables local script evaluation, so fixed redeemers are used. */
  evaluator?: IEvaluator | null;
  /** Protocol parameters for offline builds (tests inject fixed values). */
  params?: Partial<Protocol>;
  network?: Network;
}

export interface ScriptTxContext extends TxContext {
  scripts: CardanoScripts;
}

export interface MultisigAuth {
  /** UTxO sitting at the UGC native-script address. */
  utxo: UTxO;
  /** Native-script CBOR from `deployments/preprod.json` (M084). */
  scriptCbor: string;
}

export const utxoRef = (utxo: UTxO): string =>
  `${utxo.input.txHash.toLowerCase()}#${utxo.input.outputIndex}`;

export const createBuilder = (ctx: TxContext): MeshTxBuilder => {
  assertPreprodAddress(ctx.changeAddress, 'change address');
  if (!Array.isArray(ctx.utxos) || ctx.utxos.length === 0) {
    throw new TxBuildError(
      'MISSING_FUNDS',
      'at least one sponsor UTxO is required',
    );
  }
  const builder = new MeshTxBuilder({
    fetcher: ctx.fetcher,
    evaluator: ctx.evaluator,
    params: ctx.params,
    network: ctx.network ?? 'preprod',
  });
  builder.changeAddress(ctx.changeAddress);
  for (const collateral of ctx.collateral ?? []) {
    builder.txInCollateral(
      collateral.input.txHash,
      collateral.input.outputIndex,
      collateral.output.amount,
      collateral.output.address,
    );
  }
  return builder;
};

/** Select Sponsor UTxOs that are not already explicit inputs. */
export const selectFunding = (
  builder: MeshTxBuilder,
  ctx: TxContext,
  explicit: UTxO[],
): void => {
  const used = new Set(explicit.map(utxoRef));
  const funding = ctx.utxos.filter((utxo) => !used.has(utxoRef(utxo)));
  if (funding.length === 0) {
    throw new TxBuildError(
      'MISSING_FUNDS',
      'no sponsor UTxO is left for fees after the explicit inputs',
    );
  }
  builder.selectUtxosFrom(funding);
};

const safeMessage = (error: unknown): string => {
  const message = error instanceof Error ? error.message : 'unknown error';
  return message.replace(/\s+/g, ' ').slice(0, 300);
};

/** Finish a build and return the unsigned transaction hex. */
export const completeTx = async (
  builder: MeshTxBuilder,
): Promise<string> => {
  try {
    const txHex = await builder.complete();
    if (typeof txHex !== 'string' || !HEX.test(txHex) || txHex.length === 0) {
      throw new TxBuildError(
        'BUILD_FAILED',
        'transaction builder returned no hex',
      );
    }
    return txHex.toLowerCase();
  } catch (error) {
    if (error instanceof TxBuildError) throw error;
    throw new TxBuildError(
      'BUILD_FAILED',
      `transaction build failed: ${safeMessage(error)}`,
    );
  }
};

/** Spend a Plutus V3 UTxO that carries an inline datum. */
export const addPlutusInput = (
  builder: MeshTxBuilder,
  utxo: UTxO,
  scriptCode: string,
  redeemer: PlutusData,
): void => {
  // The builder reads this flag in txIn, so the version must come first.
  builder
    .spendingPlutusScriptV3()
    .txIn(
      utxo.input.txHash,
      utxo.input.outputIndex,
      utxo.output.amount,
      utxo.output.address,
      0,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(redeemer)
    .txInScript(scriptCode);
};

/** Spend the UGC native-script UTxO that satisfies the on-chain multisig. */
export const addMultisigInput = (
  builder: MeshTxBuilder,
  auth: MultisigAuth,
): void => {
  assertPreprodAddress(auth.utxo.output.address, 'UGC multisig address');
  const scriptCbor = assertHex(auth.scriptCbor, 'UGC multisig script CBOR');
  builder
    .txIn(
      auth.utxo.input.txHash,
      auth.utxo.input.outputIndex,
      auth.utxo.output.amount,
      auth.utxo.output.address,
      0,
    )
    .txInScript(scriptCbor);
};

export const assertScriptUtxo = (
  utxo: UTxO,
  expectedAddress: string | undefined,
  label: string,
): string => {
  const address = assertPreprodAddress(expectedAddress ?? '', `${label} address`);
  if (utxo.output.address !== address) {
    throw new TxBuildError(
      'INVALID_ADDRESS',
      `${label} UTxO is not at the expected script address`,
    );
  }
  return address;
};
