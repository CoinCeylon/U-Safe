/**
 * Resolution certificate transaction builder (M091).
 *
 * Mirrors `validators/certificate.ak`: one token named
 * `Blake2b-256(complaint_ref)`, the registrar's key hash in
 * `extra_signatories`, the UGC multisig satisfied, and an inline
 * `CertificateDatum` on the certificate output.
 */

import {
  addMultisigInput,
  assertHex,
  assertKeyHash,
  assertLovelace,
  assertPreprodAddress,
  assetUnit,
  certificateAssetName,
  completeTx,
  createBuilder,
  MIN_ADA_OUTPUT,
  selectFunding,
  type MultisigAuth,
  type ScriptTxContext,
  TxBuildError,
} from './tx.common';
import {
  encodeCertificateDatum,
  encodeCertificateRedeemer,
} from './types';

export interface MintCertificateInput {
  multisig: MultisigAuth;
  /** Registrar verification key hash; also the required signer. */
  registrarVkh: string;
  complaintRef: string;
  outcomeHash: string;
  universityId: string;
  /** Address that receives the certificate token. */
  recipientAddress: string;
  lovelace?: string;
}

export const mintCertificate = async (
  input: MintCertificateInput,
  ctx: ScriptTxContext,
): Promise<string> => {
  if (
    ctx.scripts.certificate.purpose !== 'mint' ||
    !ctx.scripts.certificate.code
  ) {
    throw new TxBuildError(
      'BUILD_FAILED',
      'certificate script is not a minting policy',
    );
  }
  const registrar = assertKeyHash(input.registrarVkh, 'registrar key hash');
  const complaintRef = assertHex(input.complaintRef, 'complaint reference');
  const outcomeHash = assertHex(input.outcomeHash, 'outcome hash');
  const universityId = assertHex(input.universityId, 'university id');
  const recipient = assertPreprodAddress(
    input.recipientAddress,
    'certificate recipient',
  );
  const policyId = ctx.scripts.certificate.hash;
  const assetName = certificateAssetName(complaintRef);
  const lovelace = assertLovelace(
    input.lovelace ?? MIN_ADA_OUTPUT,
    'certificate lovelace',
  );

  const builder = createBuilder(ctx);
  addMultisigInput(builder, input.multisig);
  builder
    .mintPlutusScriptV3()
    .mint('1', policyId, assetName)
    .mintingScript(ctx.scripts.certificate.code)
    .mintRedeemerValue(encodeCertificateRedeemer({ registrarVkh: registrar }))
    .requiredSignerHash(registrar)
    .txOut(recipient, [
      { unit: 'lovelace', quantity: lovelace },
      { unit: assetUnit(policyId, assetName), quantity: '1' },
    ])
    .txOutInlineDatumValue(
      encodeCertificateDatum({ complaintRef, outcomeHash, universityId }),
    );

  selectFunding(builder, ctx, [input.multisig.utxo]);
  return completeTx(builder);
};
