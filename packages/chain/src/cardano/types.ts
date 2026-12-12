/**
 * TypeScript mirrors of the shared Aiken datum and redeemer types defined in
 * `contracts/aiken/lib/usafe/types.ak`.
 *
 * ByteArray fields are represented as lowercase hex strings (matching Mesh
 * `Data` byte-string fields); `VerificationKeyHash` is a 28-byte (56-hex-char)
 * Blake2b-224 key hash.
 */

export type HexByteArray = string;
export type VerificationKeyHash = string;

export interface RegistryDatum {
  universityId: HexByteArray;
  nameHash: HexByteArray;
  enrollmentCeiling: number;
  suspended: boolean;
}

export interface DeadlineDatum {
  complaintRef: HexByteArray;
  deadline: number;
  closer: VerificationKeyHash;
}

export interface OverdueDatum {
  complaintRef: HexByteArray;
  deadline: number;
  closer: VerificationKeyHash;
  overdue: boolean;
}

export interface CertificateDatum {
  complaintRef: HexByteArray;
  outcomeHash: HexByteArray;
  universityId: HexByteArray;
}

export type RegistryAction = "UpdateCeiling" | "Suspend" | "Reinstate";

export type DeadlineAction = "MarkOverdue" | "Close";

export interface CertificateRedeemer {
  registrarVkh: VerificationKeyHash;
}

/**
 * Plutus Data representation compatible with Mesh's `Data` type without
 * introducing a runtime dependency on `@meshsdk/core` in the types module.
 */
export type PlutusData =
  | string
  | number
  | bigint
  | PlutusData[]
  | Map<PlutusData, PlutusData>
  | { alternative: number; fields: PlutusData[] };

export const REGISTRY_ACTION_INDEX: Record<RegistryAction, number> = {
  UpdateCeiling: 0,
  Suspend: 1,
  Reinstate: 2,
};

export const DEADLINE_ACTION_INDEX: Record<DeadlineAction, number> = {
  MarkOverdue: 0,
  Close: 1,
};

const plutusBool = (value: boolean): PlutusData => ({
  alternative: value ? 1 : 0,
  fields: [],
});

export const encodeRegistryDatum = (datum: RegistryDatum): PlutusData => ({
  alternative: 0,
  fields: [
    datum.universityId,
    datum.nameHash,
    datum.enrollmentCeiling,
    plutusBool(datum.suspended),
  ],
});

export const encodeDeadlineDatum = (datum: DeadlineDatum): PlutusData => ({
  alternative: 0,
  fields: [datum.complaintRef, datum.deadline, datum.closer],
});

export const encodeOverdueDatum = (datum: OverdueDatum): PlutusData => ({
  alternative: 0,
  fields: [
    datum.complaintRef,
    datum.deadline,
    datum.closer,
    plutusBool(datum.overdue),
  ],
});

export const encodeCertificateDatum = (
  datum: CertificateDatum,
): PlutusData => ({
  alternative: 0,
  fields: [datum.complaintRef, datum.outcomeHash, datum.universityId],
});

export const encodeRegistryAction = (action: RegistryAction): PlutusData => ({
  alternative: REGISTRY_ACTION_INDEX[action],
  fields: [],
});

export const encodeDeadlineAction = (action: DeadlineAction): PlutusData => ({
  alternative: DEADLINE_ACTION_INDEX[action],
  fields: [],
});

export const encodeCertificateRedeemer = (
  redeemer: CertificateRedeemer,
): PlutusData => ({
  alternative: 0,
  fields: [redeemer.registrarVkh],
});
