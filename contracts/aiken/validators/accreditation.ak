use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/primitive/bytearray
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, Output, Transaction, placeholder}
use usafe/cip68.{cip68_ref_prefix, cip68_user_prefix, university_token_suffix}
use usafe/multisig.{is_ugc_multisig_satisfied}
use usafe/types.{RegistryDatum}

fn has_valid_reference_output(
  outputs: List<Output>,
  policy_id: PolicyId,
  ref_name: ByteArray,
  suffix: ByteArray,
) -> Bool {
  list.any(
    outputs,
    fn(output) {
      when output.address.payment_credential is {
        Script(_) ->
          if assets.quantity_of(output.value, policy_id, ref_name) == 1 {
            when output.datum is {
              InlineDatum(raw) ->
                if raw is datum: RegistryDatum {
                  and {
                    university_token_suffix(datum.university_id) == suffix,
                    datum.enrollment_ceiling > 0,
                  }
                } else {
                  False
                }
              _ -> False
            }
          } else {
            False
          }
        _ -> False
      }
    },
  )
}

validator accreditation(ugc_multisig_hash: ScriptHash) {
  mint(_redeemer: Data, policy_id: PolicyId, self: Transaction) {
    let minted = assets.tokens(self.mint, policy_id) |> dict.to_pairs
    let is_burning = list.all(minted, fn(pair) { pair.2nd < 0 })

    and {
      is_ugc_multisig_satisfied(self, ugc_multisig_hash),
      !list.is_empty(minted),
      if is_burning {
        True
      } else {
        when minted is {
          [Pair(name_a, qty_a), Pair(name_b, qty_b)] ->
            if qty_a == 1 && qty_b == 1 {
              let prefix_a = bytearray.take(name_a, 4)
              let prefix_b = bytearray.take(name_b, 4)
              let suffix_a = bytearray.drop(name_a, 4)
              let suffix_b = bytearray.drop(name_b, 4)
              let valid_prefixes =
                ( prefix_a == cip68_ref_prefix && prefix_b == cip68_user_prefix ) || ( prefix_a == cip68_user_prefix && prefix_b == cip68_ref_prefix )
              let ref_name =
                if prefix_a == cip68_ref_prefix {
                  name_a
                } else {
                  name_b
                }
              and {
                valid_prefixes,
                !bytearray.is_empty(suffix_a),
                suffix_a == suffix_b,
                has_valid_reference_output(
                  self.outputs,
                  policy_id,
                  ref_name,
                  suffix_a,
                ),
              }
            } else {
              False
            }
          _ -> False
        }
      },
    }
  }

  else(_) {
    fail
  }
}

const test_multisig_hash: ScriptHash =
  #"11111111111111111111111111111111111111111111111111111111"

const test_policy_id: PolicyId =
  #"22222222222222222222222222222222222222222222222222222222"

const test_registry_hash: ScriptHash =
  #"33333333333333333333333333333333333333333333333333333333"

const test_registrar_vkh: ByteArray =
  #"44444444444444444444444444444444444444444444444444444444"

fn test_ref_name() -> ByteArray {
  bytearray.concat(cip68_ref_prefix, "university-colombo")
}

fn test_user_name() -> ByteArray {
  bytearray.concat(cip68_user_prefix, "university-colombo")
}

fn valid_mint_tx(with_multisig: Bool) -> Transaction {
  let datum =
    RegistryDatum {
      university_id: "university-colombo",
      name_hash: #"aabbcc",
      enrollment_ceiling: 5000,
      suspended: False,
    }
  let ref_output =
    Output {
      address: address.from_script(test_registry_hash),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(test_policy_id, test_ref_name(), 1),
      datum: InlineDatum(datum),
      reference_script: None,
    }
  let user_output =
    Output {
      address: address.from_verification_key(test_registrar_vkh),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(test_policy_id, test_user_name(), 1),
      datum: transaction.NoDatum,
      reference_script: None,
    }
  let base_mint =
    assets.from_asset(test_policy_id, test_ref_name(), 1)
      |> assets.add(test_policy_id, test_user_name(), 1)
  let mint =
    if with_multisig {
      assets.add(base_mint, test_multisig_hash, "auth", 1)
    } else {
      base_mint
    }
  Transaction { ..placeholder, outputs: [ref_output, user_output], mint: mint }
}

// Minting a CIP-68 pair with UGC multisig and a valid RegistryDatum succeeds.
test accreditation_mint_succeeds_with_multisig() {
  accreditation.mint(test_multisig_hash, Void, test_policy_id, valid_mint_tx(True))
}

// Minting without satisfying the UGC multisig fails.
test accreditation_mint_fails_without_multisig() {
  !accreditation.mint(
    test_multisig_hash,
    Void,
    test_policy_id,
    valid_mint_tx(False),
  )
}

// Minting when the reference token is sent to a non-script address fails.
test accreditation_mint_fails_if_ref_not_at_script() {
  let datum =
    RegistryDatum {
      university_id: "university-colombo",
      name_hash: #"aabbcc",
      enrollment_ceiling: 5000,
      suspended: False,
    }
  let bad_ref_output =
    Output {
      address: address.from_verification_key(test_registrar_vkh),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(test_policy_id, test_ref_name(), 1),
      datum: InlineDatum(datum),
      reference_script: None,
    }
  let tx =
    Transaction { ..valid_mint_tx(True), outputs: [bad_ref_output] }
  !accreditation.mint(test_multisig_hash, Void, test_policy_id, tx)
}

// Burning accreditation tokens is allowed when UGC multisig is satisfied.
test accreditation_burn_succeeds_with_multisig() {
  let burn_mint =
    assets.from_asset(test_policy_id, test_ref_name(), -1)
      |> assets.add(test_policy_id, test_user_name(), -1)
      |> assets.add(test_multisig_hash, "auth", 1)
  let tx = Transaction { ..placeholder, mint: burn_mint }
  accreditation.mint(test_multisig_hash, Void, test_policy_id, tx)
}

// Minting with a non-positive enrollment ceiling in RegistryDatum fails.
test accreditation_mint_fails_with_non_positive_ceiling() {
  let bad_datum =
    RegistryDatum {
      university_id: "university-colombo",
      name_hash: #"aabbcc",
      enrollment_ceiling: 0,
      suspended: False,
    }
  let bad_ref_output =
    Output {
      address: address.from_script(test_registry_hash),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(test_policy_id, test_ref_name(), 1),
      datum: InlineDatum(bad_datum),
      reference_script: None,
    }
  let tx = Transaction { ..valid_mint_tx(True), outputs: [bad_ref_output] }
  !accreditation.mint(test_multisig_hash, Void, test_policy_id, tx)
}
