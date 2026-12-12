/**
 * Registry and accreditation transaction builders (M091).
 *
 * These mirror `validators/accreditation.ak` and `validators/registry.ak`:
 * the UGC native-script UTxO is always spent, and registry updates only touch
 * the field the redeemer allows.
 */

import type { UTxO } from '@meshsdk/core';
import {
  addMultisigInput,
  assertHex,
  assertHexBytes,
  assertPositiveInteger,
  assertPreprodAddress,
  assertScriptUtxo,
  assetUnit,
  cip68TokenNames,
  completeTx,
  createBuilder,
  findQuantity,
  MIN_ADA_OUTPUT,
  selectFunding,
  type MultisigAuth,
  type ScriptTxContext,
  TxBuildError,
} from './tx.common';
import {
  encodeRegistryAction,
  encodeRegistryDatum,
  type PlutusData,
  type RegistryAction,
  type RegistryDatum,
} from './types';

// Accreditation ignores its redeemer; a null constructor is valid Data.
const MINT_REDEEMER: PlutusData = { alternative: 0, fields: [] };

export interface RegisterUniversityInput {
  multisig: MultisigAuth;
  registrarAddress: string;
  /** University id as UTF-8 bytes, hex encoded (never the plain name). */
  universityId: string;
  /** SHA-256 of the university name, 32 bytes of hex. */
  nameHash: string;
  enrollmentCeiling: number;
}

const assertRegistryScript = (
  ctx: ScriptTxContext,
): { address: string; policyId: string } => {
  if (ctx.scripts.registry.purpose !== 'spend' || !ctx.scripts.registry.address) {
    throw new TxBuildError('BUILD_FAILED', 'registry script address is missing');
  }
  if (ctx.scripts.accreditation.purpose !== 'mint') {
    throw new TxBuildError(
      'BUILD_FAILED',
      'accreditation script is not a minting policy',
    );
  }
  return {
    address: ctx.scripts.registry.address,
    policyId: ctx.scripts.accreditation.hash,
  };
};

/**
 * Mint the CIP-68 pair for a university: the (100) reference token goes to
 * the registry script with an inline `RegistryDatum`, the (222) user token
 * goes to the registrar.
 */
export const registerUniversity = async (
  input: RegisterUniversityInput,
  ctx: ScriptTxContext,
): Promise<string> => {
  const { address: registryAddress, policyId } = assertRegistryScript(ctx);
  const universityId = assertHex(input.universityId, 'university id');
  const nameHash = assertHexBytes(input.nameHash, 32, 'university name hash');
  const registrar = assertPreprodAddress(
    input.registrarAddress,
    'registrar address',
  );
  const ceiling = assertPositiveInteger(
    input.enrollmentCeiling,
    'enrollment ceiling',
  );
  const { refTokenName, userTokenName } = cip68TokenNames(universityId);
  const datum = encodeRegistryDatum({
    universityId,
    nameHash,
    enrollmentCeiling: ceiling,
    suspended: false,
  });

  const builder = createBuilder(ctx);
  addMultisigInput(builder, input.multisig);
  builder
    .mintPlutusScriptV3()
    .mint('1', policyId, refTokenName)
    .mintingScript(ctx.scripts.accreditation.code)
    .mintRedeemerValue(MINT_REDEEMER)
    .mintPlutusScriptV3()
    .mint('1', policyId, userTokenName)
    .mintingScript(ctx.scripts.accreditation.code)
    .mintRedeemerValue(MINT_REDEEMER)
    .txOut(registryAddress, [
      { unit: 'lovelace', quantity: MIN_ADA_OUTPUT },
      { unit: assetUnit(policyId, refTokenName), quantity: '1' },
    ])
    .txOutInlineDatumValue(datum)
    .txOut(registrar, [
      { unit: 'lovelace', quantity: MIN_ADA_OUTPUT },
      { unit: assetUnit(policyId, userTokenName), quantity: '1' },
    ]);

  selectFunding(builder, ctx, [input.multisig.utxo]);
  return completeTx(builder);
};

interface RegistryUpdateBase {
  multisig: MultisigAuth;
  registryUtxo: UTxO;
  /** Current inline datum on the reference-token UTxO. */
  current: RegistryDatum;
}

const runRegistryUpdate = async (
  action: RegistryAction,
  input: RegistryUpdateBase,
  next: RegistryDatum,
  ctx: ScriptTxContext,
): Promise<string> => {
  const { address: registryAddress, policyId } = assertRegistryScript(ctx);
  assertScriptUtxo(input.registryUtxo, registryAddress, 'registry');

  const currentId = assertHex(input.current.universityId, 'university id');
  const currentNameHash = assertHexBytes(
    input.current.nameHash,
    32,
    'university name hash',
  );
  const currentCeiling = assertPositiveInteger(
    input.current.enrollmentCeiling,
    'enrollment ceiling',
  );
  // Only the field the redeemer names may change (registry.ak).
  const identityUnchanged =
    assertHex(next.universityId, 'university id') === currentId &&
    assertHexBytes(next.nameHash, 32, 'university name hash') ===
      currentNameHash;
  const ceilingUnchanged =
    assertPositiveInteger(next.enrollmentCeiling, 'enrollment ceiling') ===
    currentCeiling;
  const actionValid =
    identityUnchanged &&
    (action === 'UpdateCeiling'
      ? next.suspended === input.current.suspended && !ceilingUnchanged
      : action === 'Suspend'
        ? next.suspended === true && ceilingUnchanged
        : next.suspended === false && ceilingUnchanged);
  if (!actionValid) {
    throw new TxBuildError(
      'INVALID_AMOUNT',
      'registry update may only change the field the action allows',
    );
  }

  const { refTokenName } = cip68TokenNames(currentId);
  const refUnit = assetUnit(policyId, refTokenName);
  if (findQuantity(input.registryUtxo.output.amount, refUnit) !== '1') {
    throw new TxBuildError(
      'MISSING_ASSET',
      'registry UTxO does not hold the university reference token',
    );
  }

  const builder = createBuilder(ctx);
  addMultisigInput(builder, input.multisig);
  builder
    .spendingPlutusScriptV3()
    .txIn(
      input.registryUtxo.input.txHash,
      input.registryUtxo.input.outputIndex,
      input.registryUtxo.output.amount,
      input.registryUtxo.output.address,
      0,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(encodeRegistryAction(action))
    .txInScript(ctx.scripts.registry.code)
    .txOut(
      registryAddress,
      input.registryUtxo.output.amount.map((asset) => ({ ...asset })),
    )
    .txOutInlineDatumValue(encodeRegistryDatum(next));

  selectFunding(builder, ctx, [input.multisig.utxo, input.registryUtxo]);
  return completeTx(builder);
};

export interface UpdateCeilingInput extends RegistryUpdateBase {
  enrollmentCeiling: number;
}

export const updateCeiling = async (
  input: UpdateCeilingInput,
  ctx: ScriptTxContext,
): Promise<string> =>
  runRegistryUpdate(
    'UpdateCeiling',
    input,
    {
      ...input.current,
      universityId: input.current.universityId.toLowerCase(),
      nameHash: input.current.nameHash.toLowerCase(),
      enrollmentCeiling: input.enrollmentCeiling,
    },
    ctx,
  );

export type SuspendUniversityInput = RegistryUpdateBase;

export const suspendUniversity = async (
  input: SuspendUniversityInput,
  ctx: ScriptTxContext,
): Promise<string> =>
  runRegistryUpdate(
    'Suspend',
    input,
    {
      ...input.current,
      universityId: input.current.universityId.toLowerCase(),
      nameHash: input.current.nameHash.toLowerCase(),
      suspended: true,
    },
    ctx,
  );
