use aiken/crypto.{VerificationKeyHash}

/// On-chain datum held with each university's CIP-68 reference token (label 100).
pub type RegistryDatum {
  university_id: ByteArray,
  name_hash: ByteArray,
  enrollment_ceiling: Int,
  suspended: Bool,
}

/// On-chain datum guarding a complaint's service-level deadline UTxO.
pub type DeadlineDatum {
  complaint_ref: ByteArray,
  deadline: Int,
  closer: VerificationKeyHash,
}

/// Output datum written when a deadline UTxO is marked overdue.
pub type OverdueDatum {
  complaint_ref: ByteArray,
  deadline: Int,
  closer: VerificationKeyHash,
  overdue: Bool,
}

/// On-chain datum attached to a minted resolution certificate token.
pub type CertificateDatum {
  complaint_ref: ByteArray,
  outcome_hash: ByteArray,
  university_id: ByteArray,
}

/// Redeemer for updating a university's registry UTxO.
pub type RegistryAction {
  UpdateCeiling
  Suspend
  Reinstate
}

/// Redeemer for transitioning a complaint deadline UTxO.
pub type DeadlineAction {
  MarkOverdue
  Close
}

/// Redeemer for minting a resolution certificate, naming the signing registrar key hash.
pub type CertificateRedeemer {
  registrar_vkh: VerificationKeyHash,
}

// RegistryDatum round-trips cleanly through Plutus Data.
test registry_datum_roundtrips_through_data() {
  let datum =
    RegistryDatum {
      university_id: #"756e692d636f6c6f6d626f",
      name_hash: #"01020304",
      enrollment_ceiling: 5000,
      suspended: False,
    }
  let raw: Data = datum
  expect parsed: RegistryDatum = raw
  parsed == datum
}

// DeadlineDatum round-trips cleanly through Plutus Data.
test deadline_datum_roundtrips_through_data() {
  let datum =
    DeadlineDatum {
      complaint_ref: #"636f6d702d31",
      deadline: 1700000000000,
      closer: #"00000000000000000000000000000000000000000000000000000000",
    }
  let raw: Data = datum
  expect parsed: DeadlineDatum = raw
  parsed == datum
}

// CertificateDatum round-trips cleanly through Plutus Data.
test certificate_datum_roundtrips_through_data() {
  let datum =
    CertificateDatum {
      complaint_ref: #"636f6d702d31",
      outcome_hash: #"aabbccdd",
      university_id: #"756e692d636f6c6f6d626f",
    }
  let raw: Data = datum
  expect parsed: CertificateDatum = raw
  parsed == datum
}

// RegistryAction and DeadlineAction constructors round-trip through Plutus Data.
test actions_roundtrip_through_data() {
  let r1: Data = UpdateCeiling
  let r2: Data = Suspend
  let r3: Data = Reinstate
  expect p1: RegistryAction = r1
  expect p2: RegistryAction = r2
  expect p3: RegistryAction = r3

  let d1: Data = MarkOverdue
  let d2: Data = Close
  expect q1: DeadlineAction = d1
  expect q2: DeadlineAction = d2

  p1 == UpdateCeiling && p2 == Suspend && p3 == Reinstate && q1 == MarkOverdue && q2 == Close
}
