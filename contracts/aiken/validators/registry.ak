use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use usafe/cip68.{ref_asset_name}
use usafe/multisig.{is_ugc_multisig_satisfied}
use usafe/types.{
  Reinstate, RegistryAction, RegistryDatum, Suspend, UpdateCeiling,
}

fn valid_updated_datum(
  old: RegistryDatum,
  new: RegistryDatum,
  action: RegistryAction,
) -> Bool {
  let identity_unchanged =
    old.university_id == new.university_id && old.name_hash == new.name_hash

  let action_valid =
    when action is {
      UpdateCeiling ->
        new.enrollment_ceiling > 0 && new.suspended == old.suspended
      Suspend ->
        new.suspended == True && new.enrollment_ceiling == old.enrollment_ceiling
      Reinstate ->
        new.suspended == False && new.enrollment_ceiling == old.enrollment_ceiling
    }

  identity_unchanged && action_valid
}

validator registry(
  ugc_multisig_hash: ScriptHash,
  accreditation_policy_id: PolicyId,
) {
  spend(
    datum: Option<RegistryDatum>,
    redeemer: RegistryAction,
    utxo: OutputReference,
    self: Transaction,
  ) {
    when (datum, find_input(self.inputs, utxo)) is {
      (Some(old_datum), Some(own_input)) -> {
        let asset_name = ref_asset_name(old_datum.university_id)
        let input_has_ref =
          assets.quantity_of(
            own_input.output.value,
            accreditation_policy_id,
            asset_name,
          ) == 1

        let has_continuing_output =
          list.any(
            self.outputs,
            fn(output) {
              if
                output.address == own_input.output.address && assets.quantity_of(
                  output.value,
                  accreditation_policy_id,
                  asset_name,
                ) == 1
              {
                when output.datum is {
                  InlineDatum(raw) ->
                    if raw is new_datum: RegistryDatum {
                      valid_updated_datum(old_datum, new_datum, redeemer)
                    } else {
                      False
                    }
                  _ -> False
                }
              } else {
                False
              }
            },
          )

        and {
          is_ugc_multisig_satisfied(self, ugc_multisig_hash),
          input_has_ref,
          has_continuing_output,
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
  #"22222222222222222222222222222222222222222222222222222222"

const test_registry_hash: ScriptHash =
  #"33333333333333333333333333333333333333333333333333333333"

const test_other_vkh: ByteArray =
  #"44444444444444444444444444444444444444444444444444444444"

fn test_utxo() -> OutputReference {
  OutputReference {
    transaction_id: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    output_index: 0,
  }
}

fn base_datum() -> RegistryDatum {
  RegistryDatum {
    university_id: "university-colombo",
    name_hash: #"aabbcc",
    enrollment_ceiling: 5000,
    suspended: False,
  }
}

fn build_tx(
  old_datum: RegistryDatum,
  new_datum: RegistryDatum,
  output_to_script: Bool,
  with_multisig: Bool,
) -> Transaction {
  let asset = ref_asset_name(old_datum.university_id)
  let script_addr = address.from_script(test_registry_hash)
  let out_addr =
    if output_to_script {
      script_addr
    } else {
      address.from_verification_key(test_other_vkh)
    }
  let input =
    Input {
      output_reference: test_utxo(),
      output: Output {
        address: script_addr,
        value: assets.from_lovelace(2_000_000)
          |> assets.add(test_policy_id, asset, 1),
        datum: InlineDatum(old_datum),
        reference_script: None,
      },
    }
  let output =
    Output {
      address: out_addr,
      value: assets.from_lovelace(2_000_000)
        |> assets.add(test_policy_id, asset, 1),
      datum: InlineDatum(new_datum),
      reference_script: None,
    }
  let mint =
    if with_multisig {
      assets.from_asset(test_multisig_hash, "auth", 1)
    } else {
      assets.zero
    }
  Transaction {
    ..placeholder,
    inputs: [input],
    outputs: [output],
    mint: mint,
  }
}

// Updating enrollment ceiling with UGC multisig and unchanged identity succeeds.
test registry_update_ceiling_succeeds() {
  let old = base_datum()
  let new = RegistryDatum { ..old, enrollment_ceiling: 7500 }
  let tx = build_tx(old, new, True, True)
  registry.spend(
    test_multisig_hash,
    test_policy_id,
    Some(old),
    UpdateCeiling,
    test_utxo(),
    tx,
  )
}

// Suspending and reinstating a university with UGC multisig succeeds.
test registry_suspend_and_reinstate_succeed() {
  let old = base_datum()
  let suspended = RegistryDatum { ..old, suspended: True }
  let tx_suspend = build_tx(old, suspended, True, True)
  let tx_reinstate = build_tx(suspended, old, True, True)

  and {
    registry.spend(
      test_multisig_hash,
      test_policy_id,
      Some(old),
      Suspend,
      test_utxo(),
      tx_suspend,
    ),
    registry.spend(
      test_multisig_hash,
      test_policy_id,
      Some(suspended),
      Reinstate,
      test_utxo(),
      tx_reinstate,
    ),
  }
}

// Updating registry without UGC multisig fails.
test registry_fails_without_multisig() {
  let old = base_datum()
  let new = RegistryDatum { ..old, enrollment_ceiling: 7500 }
  let tx = build_tx(old, new, True, False)
  !registry.spend(
    test_multisig_hash,
    test_policy_id,
    Some(old),
    UpdateCeiling,
    test_utxo(),
    tx,
  )
}

// Changing university_id during a registry update fails.
test registry_fails_when_university_id_changes() {
  let old = base_datum()
  let new = RegistryDatum { ..old, university_id: "university-moratuwa" }
  let tx = build_tx(old, new, True, True)
  !registry.spend(
    test_multisig_hash,
    test_policy_id,
    Some(old),
    UpdateCeiling,
    test_utxo(),
    tx,
  )
}

// Sending the reference token to a non-script address fails.
test registry_fails_when_token_sent_elsewhere() {
  let old = base_datum()
  let new = RegistryDatum { ..old, suspended: True }
  let tx = build_tx(old, new, False, True)
  !registry.spend(
    test_multisig_hash,
    test_policy_id,
    Some(old),
    Suspend,
    test_utxo(),
    tx,
  )
}

// Suspending while also altering enrollment_ceiling fails.
test registry_fails_when_disallowed_field_changes() {
  let old = base_datum()
  let new = RegistryDatum { ..old, suspended: True, enrollment_ceiling: 9000 }
  let tx = build_tx(old, new, True, True)
  !registry.spend(
    test_multisig_hash,
    test_policy_id,
    Some(old),
    Suspend,
    test_utxo(),
    tx,
  )
}
