use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use cardano/address.{Script}
use cardano/assets
use cardano/transaction.{
  Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}

/// Returns True when the transaction satisfies the UGC multisig native script
/// (by spending from it, minting/burning under its policy id, or withdrawing
/// from its script credential).
pub fn is_ugc_multisig_satisfied(
  tx: Transaction,
  ugc_multisig_hash: ScriptHash,
) -> Bool {
  let spent_multisig =
    list.any(
      tx.inputs,
      fn(input) {
        input.output.address.payment_credential == Script(ugc_multisig_hash)
      },
    )
  let minted_multisig =
    !dict.is_empty(assets.tokens(tx.mint, ugc_multisig_hash))
  let withdrew_multisig =
    pairs.has_key(tx.withdrawals, Script(ugc_multisig_hash))
  spent_multisig || minted_multisig || withdrew_multisig
}

// Multisig check passes when an authorization token is minted under ugc_multisig_hash.
test multisig_satisfied_via_mint() {
  let hash = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  let tx =
    Transaction { ..placeholder, mint: assets.from_asset(hash, "auth", 1) }
  is_ugc_multisig_satisfied(tx, hash)
}

// Multisig check passes when an input locked at ugc_multisig_hash is spent.
test multisig_satisfied_via_input() {
  let hash = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  let input =
    Input {
      output_reference: OutputReference { transaction_id: #"", output_index: 0 },
      output: Output {
        address: address.from_script(hash),
        value: assets.from_lovelace(2_000_000),
        datum: NoDatum,
        reference_script: None,
      },
    }
  let tx = Transaction { ..placeholder, inputs: [input] }
  is_ugc_multisig_satisfied(tx, hash)
}

// Multisig check fails when no input, mint, or withdrawal references ugc_multisig_hash.
test multisig_rejected_when_absent() {
  let hash = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  !is_ugc_multisig_satisfied(placeholder, hash)
}
