use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash, blake2b_256}
use aiken/primitive/bytearray
use cardano/address
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use usafe/multisig.{is_ugc_multisig_satisfied}
use usafe/types.{CertificateDatum, CertificateRedeemer}

/// Asset name for a complaint's resolution certificate is Blake2b-256 of complaint_ref.
pub fn certificate_asset_name(complaint_ref: ByteArray) -> ByteArray {
  blake2b_256(complaint_ref)
}

fn has_valid_certificate_output(
  outputs: List<Output>,
  policy_id: PolicyId,
  expected_asset_name: ByteArray,
) -> Option<CertificateDatum> {
  list.find_map(
    outputs,
    fn(output) {
      if assets.quantity_of(output.value, policy_id, expected_asset_name) == 1 {
        when output.datum is {
          InlineDatum(raw) ->
            if raw is cert: CertificateDatum {
              if and {
                !bytearray.is_empty(cert.complaint_ref),
                !bytearray.is_empty(cert.outcome_hash),
                !bytearray.is_empty(cert.university_id),
                certificate_asset_name(cert.complaint_ref) == expected_asset_name,
              } {
                Some(cert)
              } else {
                None
              }
            } else {
              None
            }
          _ -> None
        }
      } else {
        None
      }
    },
  )
}

validator certificate(ugc_multisig_hash: ScriptHash) {
  mint(
    redeemer: CertificateRedeemer,
    policy_id: PolicyId,
    self: Transaction,
  ) {
    let minted = assets.tokens(self.mint, policy_id) |> dict.to_pairs
    let registrar_signed =
      bytearray.length(redeemer.registrar_vkh) == 28 && list.has(
        self.extra_signatories,
        redeemer.registrar_vkh,
      )
    let multisig_ok = is_ugc_multisig_satisfied(self, ugc_multisig_hash)

    when minted is {
      [Pair(asset_name, qty)] -> {
        let already_exists_in_inputs =
          list.any(
            self.inputs,
            fn(input) {
              assets.quantity_of(input.output.value, policy_id, asset_name) > 0
            },
          )
        let cert_output_ok =
          when has_valid_certificate_output(self.outputs, policy_id, asset_name) is {
            Some(_) -> True
            None -> False
          }

        and {
          registrar_signed,
          multisig_ok,
          qty == 1,
          !already_exists_in_inputs,
          cert_output_ok,
        }
      }
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

const test_multisig_hash: ScriptHash =
  #"11111111111111111111111111111111111111111111111111111111"

const test_policy_id: PolicyId =
  #"88888888888888888888888888888888888888888888888888888888"

const test_registrar_vkh: VerificationKeyHash =
  #"99999999999999999999999999999999999999999999999999999999"

fn sample_cert_datum() -> CertificateDatum {
  CertificateDatum {
    complaint_ref: #"636f6d702d31",
    outcome_hash: #"aabbccddeeff",
    university_id: "university-colombo",
  }
}

fn sample_cert_tx(
  qty: Int,
  with_registrar: Bool,
  with_multisig: Bool,
  with_datum: Bool,
) -> Transaction {
  let cert = sample_cert_datum()
  let asset = certificate_asset_name(cert.complaint_ref)
  let base_mint = assets.from_asset(test_policy_id, asset, qty)
  let mint =
    if with_multisig {
      assets.add(base_mint, test_multisig_hash, "auth", 1)
    } else {
      base_mint
    }
  let output =
    Output {
      address: address.from_verification_key(test_registrar_vkh),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(test_policy_id, asset, 1),
      datum: if with_datum {
        InlineDatum(cert)
      } else {
        transaction.NoDatum
      },
      reference_script: None,
    }
  let signatories =
    if with_registrar {
      [test_registrar_vkh]
    } else {
      []
    }
  Transaction {
    ..placeholder,
    outputs: [output],
    mint: mint,
    extra_signatories: signatories,
  }
}

// Minting one certificate token with both registrar signature and UGC multisig succeeds.
test certificate_mint_succeeds_with_both_signatures() {
  let tx = sample_cert_tx(1, True, True, True)
  certificate.mint(
    test_multisig_hash,
    CertificateRedeemer { registrar_vkh: test_registrar_vkh },
    test_policy_id,
    tx,
  )
}

// Minting with only the registrar signature (missing UGC multisig) fails.
test certificate_mint_fails_without_ugc_multisig() {
  let tx = sample_cert_tx(1, True, False, True)
  !certificate.mint(
    test_multisig_hash,
    CertificateRedeemer { registrar_vkh: test_registrar_vkh },
    test_policy_id,
    tx,
  )
}

// Minting with only the UGC multisig (missing registrar signature) fails.
test certificate_mint_fails_without_registrar_signature() {
  let tx = sample_cert_tx(1, False, True, True)
  !certificate.mint(
    test_multisig_hash,
    CertificateRedeemer { registrar_vkh: test_registrar_vkh },
    test_policy_id,
    tx,
  )
}

// Minting two certificate tokens for the same complaint reference fails.
test certificate_mint_fails_when_minting_twice_in_tx() {
  let tx = sample_cert_tx(2, True, True, True)
  !certificate.mint(
    test_multisig_hash,
    CertificateRedeemer { registrar_vkh: test_registrar_vkh },
    test_policy_id,
    tx,
  )
}

// Re-minting for a complaint reference already carried in an input fails.
test certificate_mint_fails_when_reference_already_exists_in_inputs() {
  let cert = sample_cert_datum()
  let asset = certificate_asset_name(cert.complaint_ref)
  let existing_input =
    Input {
      output_reference: OutputReference { transaction_id: #"", output_index: 0 },
      output: Output {
        address: address.from_verification_key(test_registrar_vkh),
        value: assets.from_lovelace(2_000_000)
          |> assets.add(test_policy_id, asset, 1),
        datum: InlineDatum(cert),
        reference_script: None,
      },
    }
  let tx =
    Transaction { ..sample_cert_tx(1, True, True, True), inputs: [existing_input] }
  !certificate.mint(
    test_multisig_hash,
    CertificateRedeemer { registrar_vkh: test_registrar_vkh },
    test_policy_id,
    tx,
  )
}

// Minting without attaching a CertificateDatum inline datum fails.
test certificate_mint_fails_without_certificate_datum() {
  let tx = sample_cert_tx(1, True, True, False)
  !certificate.mint(
    test_multisig_hash,
    CertificateRedeemer { registrar_vkh: test_registrar_vkh },
    test_policy_id,
    tx,
  )
}
