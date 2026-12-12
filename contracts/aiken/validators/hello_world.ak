use cardano/transaction.{OutputReference, Transaction, placeholder}

pub type HelloDatum {
  msg: ByteArray,
}

pub type HelloRedeemer {
  msg: ByteArray,
}

validator hello_world {
  spend(
    datum: Option<HelloDatum>,
    redeemer: HelloRedeemer,
    _utxo: OutputReference,
    _self: Transaction,
  ) {
    when datum is {
      Some(d) -> d.msg == redeemer.msg
      None -> False
    }
  }

  else(_) {
    fail
  }
}

// Spending with a matching message in datum and redeemer succeeds.
test hello_world_accepts_matching_message() {
  let datum = Some(HelloDatum { msg: "Hello, U-Safe!" })
  let redeemer = HelloRedeemer { msg: "Hello, U-Safe!" }
  let utxo = OutputReference { transaction_id: #"", output_index: 0 }
  hello_world.spend(datum, redeemer, utxo, placeholder)
}

// Spending with a mismatched redeemer message fails.
test hello_world_rejects_mismatched_message() {
  let datum = Some(HelloDatum { msg: "Hello, U-Safe!" })
  let redeemer = HelloRedeemer { msg: "Wrong message" }
  let utxo = OutputReference { transaction_id: #"", output_index: 0 }
  !hello_world.spend(datum, redeemer, utxo, placeholder)
}

// Spending with a missing datum fails.
test hello_world_rejects_missing_datum() {
  let redeemer = HelloRedeemer { msg: "Hello, U-Safe!" }
  let utxo = OutputReference { transaction_id: #"", output_index: 0 }
  !hello_world.spend(None, redeemer, utxo, placeholder)
}
