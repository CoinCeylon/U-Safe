import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildUgcMultisig,
  parseOfficerKeyHashes,
  writeUgcMultisigDeployment,
  type PreprodDeployments,
} from "./make-ugc-multisig";

const HASH_1 = "11".repeat(28);
const HASH_2 = "22".repeat(28);
const HASH_3 = "33".repeat(28);

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("M084 make-ugc-multisig", () => {
  it("parses and normalizes 3 distinct 56-hex officer key hashes", () => {
    expect(
      parseOfficerKeyHashes({
        keyHashes: [HASH_1.toUpperCase(), HASH_2, HASH_3],
      }),
    ).toEqual([HASH_1, HASH_2, HASH_3]);

    expect(
      parseOfficerKeyHashes({ officers: [HASH_1, HASH_2, HASH_3] }),
    ).toEqual([HASH_1, HASH_2, HASH_3]);

    expect(parseOfficerKeyHashes([HASH_1, HASH_2, HASH_3])).toEqual([
      HASH_1,
      HASH_2,
      HASH_3,
    ]);
  });

  it("rejects missing, malformed, or duplicate officer key hashes", () => {
    expect(() =>
      parseOfficerKeyHashes({ keyHashes: [HASH_1, HASH_2] }),
    ).toThrow(/exactly 3/);
    expect(() =>
      parseOfficerKeyHashes({ keyHashes: [HASH_1, HASH_2, "abcd"] }),
    ).toThrow(/56-character hex/);
    expect(() =>
      parseOfficerKeyHashes({ keyHashes: [HASH_1, HASH_1, HASH_2] }),
    ).toThrow(/distinct/);
  });

  it("builds an atLeast 2 native script with preprod address and deterministic hash", () => {
    const deployment = buildUgcMultisig([HASH_1, HASH_2, HASH_3]);
    expect(deployment.required).toBe(2);
    expect(deployment.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(deployment.scriptHash).toBe(deployment.policyId);
    expect(deployment.address).toMatch(/^addr_test1/);
    expect(deployment.scriptCbor.length).toBeGreaterThan(0);
    expect(deployment.script).toEqual({
      type: "atLeast",
      required: 2,
      scripts: [
        { type: "sig", keyHash: HASH_1 },
        { type: "sig", keyHash: HASH_2 },
        { type: "sig", keyHash: HASH_3 },
      ],
    });
  });

  it("writes ugcMultisig into deployments/preprod.json while preserving existing keys", () => {
    const dir = mkdtempSync(join(tmpdir(), "usafe-m084-"));
    tempDirs.push(dir);
    const officersPath = join(dir, "ugc-officers.json");
    const preprodPath = join(dir, "preprod.json");

    writeFileSync(
      officersPath,
      JSON.stringify({ keyHashes: [HASH_1, HASH_2, HASH_3] }),
      "utf8",
    );
    writeFileSync(
      preprodPath,
      JSON.stringify({ customNote: "keep-me" }),
      "utf8",
    );

    const created = writeUgcMultisigDeployment(officersPath, preprodPath);
    const written = JSON.parse(
      readFileSync(preprodPath, "utf8"),
    ) as PreprodDeployments & { customNote?: string };

    expect(written.customNote).toBe("keep-me");
    expect(written.network).toBe("preprod");
    expect(written.ugcMultisig?.policyId).toBe(created.policyId);
    expect(written.ugcMultisig?.address).toBe(created.address);
    expect(written.ugcMultisig?.keyHashes).toEqual([HASH_1, HASH_2, HASH_3]);
    expect(written.ugcMultisig?.script.type).toBe("atLeast");
  });
});
