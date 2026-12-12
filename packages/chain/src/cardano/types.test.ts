import { describe, expect, it } from "vitest";
import {
  DEADLINE_ACTION_INDEX,
  REGISTRY_ACTION_INDEX,
  encodeCertificateDatum,
  encodeCertificateRedeemer,
  encodeDeadlineAction,
  encodeDeadlineDatum,
  encodeOverdueDatum,
  encodeRegistryAction,
  encodeRegistryDatum,
  type CertificateDatum,
  type CertificateRedeemer,
  type DeadlineDatum,
  type OverdueDatum,
  type RegistryDatum,
} from "./types";

describe("M083 shared Cardano/Aiken types", () => {
  it("encodes RegistryDatum matching Aiken field order", () => {
    const datum: RegistryDatum = {
      universityId: "756e692d636f6c6f6d626f",
      nameHash: "01020304",
      enrollmentCeiling: 5000,
      suspended: false,
    };
    expect(encodeRegistryDatum(datum)).toEqual({
      alternative: 0,
      fields: [
        "756e692d636f6c6f6d626f",
        "01020304",
        5000,
        { alternative: 0, fields: [] },
      ],
    });
  });

  it("encodes DeadlineDatum and OverdueDatum matching Aiken field order", () => {
    const closer = "00".repeat(28);
    const deadline: DeadlineDatum = {
      complaintRef: "636f6d702d31",
      deadline: 1700000000000,
      closer,
    };
    const overdue: OverdueDatum = {
      ...deadline,
      overdue: true,
    };

    expect(encodeDeadlineDatum(deadline)).toEqual({
      alternative: 0,
      fields: ["636f6d702d31", 1700000000000, closer],
    });
    expect(encodeOverdueDatum(overdue)).toEqual({
      alternative: 0,
      fields: [
        "636f6d702d31",
        1700000000000,
        closer,
        { alternative: 1, fields: [] },
      ],
    });
  });

  it("encodes CertificateDatum matching Aiken field order", () => {
    const cert: CertificateDatum = {
      complaintRef: "636f6d702d31",
      outcomeHash: "aabbccdd",
      universityId: "756e692d636f6c6f6d626f",
    };
    expect(encodeCertificateDatum(cert)).toEqual({
      alternative: 0,
      fields: ["636f6d702d31", "aabbccdd", "756e692d636f6c6f6d626f"],
    });
  });

  it("encodes RegistryAction and DeadlineAction with matching constructor indices", () => {
    expect(REGISTRY_ACTION_INDEX).toEqual({
      UpdateCeiling: 0,
      Suspend: 1,
      Reinstate: 2,
    });
    expect(DEADLINE_ACTION_INDEX).toEqual({
      MarkOverdue: 0,
      Close: 1,
    });
    expect(encodeRegistryAction("UpdateCeiling")).toEqual({
      alternative: 0,
      fields: [],
    });
    expect(encodeRegistryAction("Suspend")).toEqual({
      alternative: 1,
      fields: [],
    });
    expect(encodeRegistryAction("Reinstate")).toEqual({
      alternative: 2,
      fields: [],
    });
    expect(encodeDeadlineAction("MarkOverdue")).toEqual({
      alternative: 0,
      fields: [],
    });
    expect(encodeDeadlineAction("Close")).toEqual({
      alternative: 1,
      fields: [],
    });

    const certRedeemer: CertificateRedeemer = { registrarVkh: "11".repeat(28) };
    expect(encodeCertificateRedeemer(certRedeemer)).toEqual({
      alternative: 0,
      fields: ["11".repeat(28)],
    });
  });
});
