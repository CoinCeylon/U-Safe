import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveNativeScriptHash,
  serializeNativeScript,
  type NativeScript,
} from "@meshsdk/core";

export interface UgcMultisigDeployment {
  policyId: string;
  scriptHash: string;
  address: string;
  scriptCbor: string;
  required: 2;
  keyHashes: [string, string, string];
  script: NativeScript;
}

export interface PreprodDeployments {
  network?: "preprod";
  ugcMultisig?: UgcMultisigDeployment;
  [key: string]: unknown;
}

const KEY_HASH_RE = /^[0-9a-f]{56}$/i;

export const repoRoot = (): string =>
  fileURLToPath(new URL("..", import.meta.url));

export const parseOfficerKeyHashes = (
  raw: unknown,
): [string, string, string] => {
  const candidates = Array.isArray(raw)
    ? raw
    : raw !== null && typeof raw === "object"
      ? ((raw as { keyHashes?: unknown; officers?: unknown }).keyHashes ??
        (raw as { officers?: unknown }).officers)
      : undefined;

  if (!Array.isArray(candidates) || candidates.length !== 3) {
    throw new Error(
      "deployments/ugc-officers.json must provide exactly 3 officer key hashes",
    );
  }

  const normalized = candidates.map((item, idx) => {
    if (typeof item !== "string" || !KEY_HASH_RE.test(item.trim())) {
      throw new Error(
        `Officer key hash at index ${idx} must be a 56-character hex Blake2b-224 hash`,
      );
    }
    return item.trim().toLowerCase();
  });

  if (new Set(normalized).size !== 3) {
    throw new Error("The 3 UGC officer key hashes must be distinct");
  }

  return [normalized[0]!, normalized[1]!, normalized[2]!];
};

export const buildUgcMultisig = (
  keyHashes: [string, string, string],
): UgcMultisigDeployment => {
  const script: NativeScript = {
    type: "atLeast",
    required: 2,
    scripts: keyHashes.map((keyHash) => ({ type: "sig", keyHash })),
  };
  const policyId = resolveNativeScriptHash(script);
  const { address, scriptCbor } = serializeNativeScript(script, undefined, 0);
  if (!scriptCbor) {
    throw new Error("Failed to serialize UGC multisig native script");
  }

  return {
    policyId,
    scriptHash: policyId,
    address,
    scriptCbor,
    required: 2,
    keyHashes,
    script,
  };
};

export const writeUgcMultisigDeployment = (
  officersPath: string,
  preprodPath: string,
): UgcMultisigDeployment => {
  const rawOfficers: unknown = JSON.parse(readFileSync(officersPath, "utf8"));
  const keyHashes = parseOfficerKeyHashes(rawOfficers);
  const ugcMultisig = buildUgcMultisig(keyHashes);

  let existing: PreprodDeployments = {};
  if (existsSync(preprodPath)) {
    const parsed: unknown = JSON.parse(readFileSync(preprodPath, "utf8"));
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      existing = parsed as PreprodDeployments;
    }
  }

  const next: PreprodDeployments = {
    ...existing,
    network: "preprod",
    ugcMultisig,
  };

  mkdirSync(dirname(preprodPath), { recursive: true });
  writeFileSync(preprodPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return ugcMultisig;
};

const main = (): void => {
  const root = repoRoot();
  const officersPath = resolve(root, "deployments", "ugc-officers.json");
  const preprodPath = resolve(root, "deployments", "preprod.json");

  if (!existsSync(officersPath)) {
    console.error(
      "deployments/ugc-officers.json not found. Add 3 preprod officer key hashes first. See docs/HUMAN_TODO.md (M084).",
    );
    process.exitCode = 2;
    return;
  }

  const deployment = writeUgcMultisigDeployment(officersPath, preprodPath);
  console.log(`UGC multisig policyId: ${deployment.policyId}`);
  console.log(`UGC multisig address:  ${deployment.address}`);
  console.log(`Updated: ${preprodPath}`);
};

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
