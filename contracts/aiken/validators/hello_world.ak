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

test hello_world_accepts_matching_message() {
  let datum = Some(HelloDatum { msg: "Hello, U-Safe!" })
  let redeemer = HelloRedeemer { msg: "Hello, U-Safe!" }
  let utxo = OutputReference { transaction_id: #"", output_index: 0 }
  hello_world.spend(datum, redeemer, utxo, placeholder)
}

test hello_world_rejects_mismatched_message() {
  let datum = Some(HelloDatum { msg: "Hello, U-Safe!" })
  let redeemer = HelloRedeemer { msg: "Wrong message" }
  let utxo = OutputReference { transaction_id: #"", output_index: 0 }
  !hello_world.spend(datum, redeemer, utxo, placeholder)
}
