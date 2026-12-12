import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildScripts,
  loadBlueprint,
  readUgcMultisigHash,
  VALIDATOR_TITLES,
} from "./blueprint";

// A fixed 28-byte (56-hex) stand-in for the real UGC native-script hash.
const MULTISIG_HASH = "ab".repeat(28);
const OTHER_MULTISIG_HASH = "cd".repeat(28);
const HEX_56 = /^[0-9a-f]{56}$/;

describe("M090 blueprint bindings", () => {
  it("loads every product validator from the blueprint", () => {
    const blueprint = loadBlueprint();
    const titles = blueprint.validators.map((validator) => validator.title);
    for (const title of Object.values(VALIDATOR_TITLES)) {
      expect(titles).toContain(title);
    }
    expect(blueprint.preamble.plutusVersion).toBe("v3");
  });

  it("builds all four preprod scripts and prints each validator hash", () => {
    const scripts = buildScripts("preprod", MULTISIG_HASH);

    expect(scripts.network).toBe("preprod");
    expect(scripts.networkId).toBe(0);

    for (const [name, script] of Object.entries({
      accreditation: scripts.accreditation,
      registry: scripts.registry,
      deadline: scripts.deadline,
      certificate: scripts.certificate,
    })) {
      // M090 Done when: each validator is loaded and its hash printed.
      console.log(`[M090] ${name}: ${script.hash}`);
      expect(script.version).toBe("V3");
      expect(script.hash).toMatch(HEX_56);
      expect(script.code.length).toBeGreaterThan(0);
    }

    expect(scripts.accreditation.purpose).toBe("mint");
    expect(scripts.accreditation.address).toBeUndefined();
    expect(scripts.certificate.purpose).toBe("mint");
    expect(scripts.registry.purpose).toBe("spend");
    expect(scripts.registry.address).toMatch(/^addr_test1/);
    expect(scripts.deadline.address).toMatch(/^addr_test1/);
  });

  it("derives the same hashes deterministically", () => {
    const first = buildScripts("preprod", MULTISIG_HASH);
    const second = buildScripts("preprod", MULTISIG_HASH);
    expect(second).toEqual(first);
  });

  it("changes dependent hashes when the multisig hash changes", () => {
    const first = buildScripts("preprod", MULTISIG_HASH);
    const second = buildScripts("preprod", OTHER_MULTISIG_HASH);

    expect(second.accreditation.hash).not.toBe(first.accreditation.hash);
    expect(second.registry.hash).not.toBe(first.registry.hash);
    expect(second.certificate.hash).not.toBe(first.certificate.hash);
    // The deadline validator is unparameterised, so its hash must not move.
    expect(second.deadline.hash).toBe(first.deadline.hash);
  });

  it("rejects any network other than preprod", () => {
    expect(() => buildScripts("mainnet", MULTISIG_HASH)).toThrow(
      /only preprod is supported/,
    );
  });

  it("rejects a malformed multisig hash", () => {
    expect(() => buildScripts("preprod", "not-hex")).toThrow(/56-character hex/);
  });

  it("names the build command when plutus.json is missing", () => {
    expect(() => loadBlueprint("/nonexistent/usafe/plutus.json")).toThrow(
      /npm run aiken:build/,
    );
  });

  it("reads the UGC multisig hash from deployments/preprod.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "usafe-m090-"));
    try {
      const path = join(dir, "preprod.json");
      writeFileSync(
        path,
        JSON.stringify({ ugcMultisig: { scriptHash: MULTISIG_HASH } }),
      );
      expect(readUgcMultisigHash(path)).toBe(MULTISIG_HASH);
      expect(() => readUgcMultisigHash(join(dir, "missing.json"))).toThrow(
        /cardano:multisig/,
      );
      writeFileSync(path, JSON.stringify({ ugcMultisig: {} }));
      expect(() => readUgcMultisigHash(path)).toThrow(/scriptHash/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
