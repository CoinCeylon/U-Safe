use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use usafe/types.{
  Close, DeadlineAction, DeadlineDatum, MarkOverdue, OverdueDatum,
}

fn has_valid_overdue_output(
  outputs: List<Output>,
  own_input: Input,
  expected: DeadlineDatum,
) -> Bool {
  let min_lovelace = assets.lovelace_of(own_input.output.value)
  list.any(
    outputs,
    fn(output) {
      if
        output.address == own_input.output.address && assets.lovelace_of(
          output.value,
        ) >= min_lovelace
      {
        when output.datum is {
          InlineDatum(raw) ->
            if raw is overdue: OverdueDatum {
              and {
                overdue.complaint_ref == expected.complaint_ref,
                overdue.deadline == expected.deadline,
                overdue.closer == expected.closer,
                overdue.overdue == True,
              }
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
}

validator deadline {
  spend(
    datum: Option<Data>,
    redeemer: DeadlineAction,
    utxo: OutputReference,
    self: Transaction,
  ) {
    when (datum, find_input(self.inputs, utxo)) is {
      (Some(raw_datum), Some(own_input)) ->
        when redeemer is {
          MarkOverdue ->
            if raw_datum is d: DeadlineDatum {
              and {
                interval.is_entirely_after(self.validity_range, d.deadline),
                has_valid_overdue_output(self.outputs, own_input, d),
              }
            } else {
              False
            }
          Close ->
            if raw_datum is d: DeadlineDatum {
              list.has(self.extra_signatories, d.closer)
            } else if raw_datum is o: OverdueDatum {
              list.has(self.extra_signatories, o.closer)
            } else {
              False
            }
        }
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

const test_script_hash: ScriptHash =
  #"55555555555555555555555555555555555555555555555555555555"

const test_closer: VerificationKeyHash =
  #"66666666666666666666666666666666666666666666666666666666"

const test_other_key: VerificationKeyHash =
  #"77777777777777777777777777777777777777777777777777777777"

fn test_utxo() -> OutputReference {
  OutputReference {
    transaction_id: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    output_index: 0,
  }
}

fn sample_deadline_datum() -> DeadlineDatum {
  DeadlineDatum {
    complaint_ref: #"636f6d702d31",
    deadline: 1_700_000_000_000,
    closer: test_closer,
  }
}

fn sample_overdue_datum() -> OverdueDatum {
  OverdueDatum {
    complaint_ref: #"636f6d702d31",
    deadline: 1_700_000_000_000,
    closer: test_closer,
    overdue: True,
  }
}

fn sample_input(raw_datum: Data) -> Input {
  Input {
    output_reference: test_utxo(),
    output: Output {
      address: address.from_script(test_script_hash),
      value: assets.from_lovelace(2_000_000),
      datum: InlineDatum(raw_datum),
      reference_script: None,
    },
  }
}

// MarkOverdue succeeds when validity range starts after deadline and OverdueDatum returns to script.
test deadline_mark_overdue_after_deadline_succeeds() {
  let d = sample_deadline_datum()
  let raw_d: Data = d
  let out =
    Output {
      address: address.from_script(test_script_hash),
      value: assets.from_lovelace(2_000_000),
      datum: InlineDatum(sample_overdue_datum()),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [sample_input(raw_d)],
      outputs: [out],
      validity_range: interval.after(1_700_000_000_001),
    }
  deadline.spend(Some(raw_d), MarkOverdue, test_utxo(), tx)
}

// MarkOverdue before the deadline fails.
test deadline_mark_overdue_before_deadline_fails() {
  let d = sample_deadline_datum()
  let raw_d: Data = d
  let out =
    Output {
      address: address.from_script(test_script_hash),
      value: assets.from_lovelace(2_000_000),
      datum: InlineDatum(sample_overdue_datum()),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [sample_input(raw_d)],
      outputs: [out],
      validity_range: interval.after(1_699_999_999_999),
    }
  !deadline.spend(Some(raw_d), MarkOverdue, test_utxo(), tx)
}

// MarkOverdue sending the output to a non-script address fails.
test deadline_mark_overdue_wrong_address_fails() {
  let d = sample_deadline_datum()
  let raw_d: Data = d
  let out =
    Output {
      address: address.from_verification_key(test_other_key),
      value: assets.from_lovelace(2_000_000),
      datum: InlineDatum(sample_overdue_datum()),
      reference_script: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [sample_input(raw_d)],
      outputs: [out],
      validity_range: interval.after(1_700_000_000_001),
    }
  !deadline.spend(Some(raw_d), MarkOverdue, test_utxo(), tx)
}

// Close succeeds for both DeadlineDatum and OverdueDatum when signed by closer.
test deadline_close_by_closer_succeeds() {
  let d = sample_deadline_datum()
  let o = sample_overdue_datum()
  let raw_d: Data = d
  let raw_o: Data = o
  let tx_active =
    Transaction {
      ..placeholder,
      inputs: [sample_input(raw_d)],
      extra_signatories: [test_closer],
    }
  let tx_overdue =
    Transaction {
      ..placeholder,
      inputs: [sample_input(raw_o)],
      extra_signatories: [test_closer],
    }
  and {
    deadline.spend(Some(raw_d), Close, test_utxo(), tx_active),
    deadline.spend(Some(raw_o), Close, test_utxo(), tx_overdue),
  }
}

// Close signed by a key other than closer fails.
test deadline_close_by_wrong_key_fails() {
  let d = sample_deadline_datum()
  let raw_d: Data = d
  let tx =
    Transaction {
      ..placeholder,
      inputs: [sample_input(raw_d)],
      extra_signatories: [test_other_key],
    }
  !deadline.spend(Some(raw_d), Close, test_utxo(), tx)
}
