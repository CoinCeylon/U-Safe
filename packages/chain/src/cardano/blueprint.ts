/**
 * Loads the compiled Aiken blueprint (`contracts/aiken/plutus.json`) and
 * derives the Cardano preprod scripts for U-Safe.
 *
 * The blueprint is a build artifact (`plutus.json` is git-ignored), so this
 * module never invents script hashes: it applies the declared parameters with
 * Mesh's own helpers and reads the resulting hash back from Mesh.
 */

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  applyParamsToScript,
  resolveScriptHash,
  serializePlutusScript,
} from "@meshsdk/core";

export const SUPPORTED_NETWORK = "preprod" as const;
export type SupportedNetwork = typeof SUPPORTED_NETWORK;

// Cardano preprod network id used by every Mesh address helper.
export const PREPROD_NETWORK_ID = 0;

export type ScriptPurpose = "mint" | "spend";

export interface BlueprintValidator {
  title: string;
  hash: string;
  compiledCode: string;
  parameters?: Array<{ title?: string }>;
}

export interface AikenBlueprint {
  preamble: {
    plutusVersion?: string;
    compiler?: { name?: string; version?: string };
  };
  validators: BlueprintValidator[];
}

export interface ScriptRecord {
  /** Blueprint title of the source validator. */
  title: string;
  /** Applied script CBOR (hex), ready for Mesh. */
  code: string;
  /** 28-byte (56 hex) script hash, or the policy id for mint scripts. */
  hash: string;
  /** Plutus language version. */
  version: "V3";
  /** Mint validators are policies; spend validators have an address. */
  purpose: ScriptPurpose;
  /** Preprod script address (spend validators only). */
  address?: string;
}

export interface CardanoScripts {
  network: SupportedNetwork;
  networkId: number;
  accreditation: ScriptRecord;
  registry: ScriptRecord;
  deadline: ScriptRecord;
  certificate: ScriptRecord;
}

/**
 * Validator titles exactly as Aiken writes them into `plutus.json`
 * (`<module>.<validator>.<purpose>`). The `else` twin entries are not used.
 */
export const VALIDATOR_TITLES = {
  accreditation: "accreditation.accreditation.mint",
  registry: "registry.registry.spend",
  deadline: "deadline.deadline.spend",
  certificate: "certificate.certificate.mint",
} as const;

const DEFAULT_BLUEPRINT_PATH = fileURLToPath(
  new URL("../../../../contracts/aiken/plutus.json", import.meta.url),
);

const HEX_56 = /^[0-9a-f]{56}$/i;

const requireHex56 = (value: string, label: string): string => {
  if (!HEX_56.test(value)) {
    throw new Error(`${label} must be a 56-character hex string`);
  }
  return value.toLowerCase();
};

const assertBlueprint = (value: unknown): AikenBlueprint => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Aiken blueprint is not a JSON object");
  }
  const blueprint = value as AikenBlueprint;
  if (!Array.isArray(blueprint.validators)) {
    throw new Error("Aiken blueprint has no validators array");
  }
  if (blueprint.validators.length === 0) {
    throw new Error("Aiken blueprint contains no validators");
  }
  for (const validator of blueprint.validators) {
    if (
      typeof validator.title !== "string" ||
      typeof validator.hash !== "string" ||
      typeof validator.compiledCode !== "string"
    ) {
      throw new Error("Aiken blueprint has a malformed validator entry");
    }
  }
  return blueprint;
};

/**
 * Read and validate the compiled blueprint. A missing file is almost always a
 * skipped build, so the error names the exact command that produces it.
 */
export const loadBlueprint = (path: string = DEFAULT_BLUEPRINT_PATH): AikenBlueprint => {
  if (!existsSync(path)) {
    throw new Error(
      `Aiken blueprint not found at ${path}. Run \`npm run aiken:build\` first.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(
      `Aiken blueprint at ${path} is not valid JSON. Run \`npm run aiken:build\` again.`,
    );
  }
  return assertBlueprint(parsed);
};

export const findValidator = (
  blueprint: AikenBlueprint,
  title: string,
): BlueprintValidator => {
  const validator = blueprint.validators.find((item) => item.title === title);
  if (!validator) {
    throw new Error(`Aiken blueprint has no validator titled ${title}`);
  }
  return validator;
};

const buildScript = (
  validator: BlueprintValidator,
  params: string[],
  purpose: ScriptPurpose,
): ScriptRecord => {
  // applyParamsToScript returns double-CBOR hex; the parameter byte strings
  // come from Mesh's default "Mesh" data encoding (hex -> bytes).
  const code = applyParamsToScript(validator.compiledCode, params);
  // The script hash is Blake2b-224 over the applied Plutus bytes. Mesh
  // computes it, so the chain and these bindings can never drift.
  const hash = requireHex56(
    resolveScriptHash(code, "V3"),
    `hash of ${validator.title}`,
  );
  const record: ScriptRecord = {
    title: validator.title,
    code,
    hash,
    version: "V3",
    purpose,
  };
  if (purpose === "spend") {
    // Mesh types this field as `any`; the runtime value must be a bech32 string.
    const address: unknown = serializePlutusScript(
      { code, version: "V3" },
      undefined,
      PREPROD_NETWORK_ID,
    ).address;
    if (typeof address !== "string") {
      throw new Error(`Could not derive preprod address for ${validator.title}`);
    }
    record.address = address;
  }
  return record;
};

export const assertSupportedNetwork = (
  network: string,
): SupportedNetwork => {
  if (network !== SUPPORTED_NETWORK) {
    throw new Error(
      `Unsupported Cardano network ${network}; only ${SUPPORTED_NETWORK} is supported`,
    );
  }
  return SUPPORTED_NETWORK;
};

/**
 * Derive every U-Safe script. Parameter order is load-bearing:
 * `registry` takes the accreditation policy id produced by applying the UGC
 * multisig hash to the accreditation minting policy first.
 */
export const buildScripts = (
  network: string,
  ugcMultisigHash: string,
  blueprint: AikenBlueprint = loadBlueprint(),
): CardanoScripts => {
  const supported = assertSupportedNetwork(network);
  const multisig = requireHex56(ugcMultisigHash, "UGC multisig script hash");

  const accreditation = buildScript(
    findValidator(blueprint, VALIDATOR_TITLES.accreditation),
    [multisig],
    "mint",
  );
  // The registry validator pins the accreditation policy id it will trust.
  const accreditationPolicyId = requireHex56(
    accreditation.hash,
    "accreditation policy id",
  );
  const registry = buildScript(
    findValidator(blueprint, VALIDATOR_TITLES.registry),
    [multisig, accreditationPolicyId],
    "spend",
  );
  const deadline = buildScript(
    findValidator(blueprint, VALIDATOR_TITLES.deadline),
    [],
    "spend",
  );
  const certificate = buildScript(
    findValidator(blueprint, VALIDATOR_TITLES.certificate),
    [multisig],
    "mint",
  );

  return {
    network: supported,
    networkId: PREPROD_NETWORK_ID,
    accreditation,
    registry,
    deadline,
    certificate,
  };
};

/**
 * Read the UGC native-script hash written by `npm run cardano:multisig`
 * (M084). `buildScripts` takes the hash as an argument so tests stay
 * independent of the deployment file.
 */
export const readUgcMultisigHash = (preprodJsonPath: string): string => {
  if (!existsSync(preprodJsonPath)) {
    throw new Error(
      `Deployment file not found at ${preprodJsonPath}. Run \`npm run cardano:multisig\` first (M084).`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(preprodJsonPath, "utf8"));
  } catch {
    throw new Error(`${preprodJsonPath} is not valid JSON`);
  }
  const scriptHash = (
    parsed as { ugcMultisig?: { scriptHash?: unknown } } | null
  )?.ugcMultisig?.scriptHash;
  if (typeof scriptHash !== "string" || !HEX_56.test(scriptHash)) {
    throw new Error(
      `${preprodJsonPath} has no ugcMultisig.scriptHash (56-hex). Run \`npm run cardano:multisig\` first (M084).`,
    );
  }
  return scriptHash.toLowerCase();
};

export const DEFAULT_PREPROD_DEPLOYMENT_PATH = fileURLToPath(
  new URL("../../../../deployments/preprod.json", import.meta.url),
);
