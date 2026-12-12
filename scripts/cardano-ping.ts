import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  BlockfrostProvider,
  KoiosProvider,
  MeshWallet,
  type BlockInfo,
} from "@meshsdk/core";

// Sponsor keys stay in git-ignored env files. This script prints only the
// address and lovelace total. It never prints the mnemonic or a provider key.

export const CARDANO_ENV_KEYS = [
  "CARDANO_NETWORK",
  "CARDANO_PROVIDER",
  "BLOCKFROST_KEY",
  "BLOCKFROST_URL",
  "KOIOS_TOKEN",
  "SPONSOR_MNEMONIC",
] as const;

export type CardanoEnvKey = (typeof CARDANO_ENV_KEYS)[number];
export type CardanoProviderKind = "blockfrost" | "koios";

export interface LatestBlock {
  hash: string;
  slot: string;
  epoch: number;
  height?: number;
}

export interface PingReport {
  network: "preprod";
  provider: CardanoProviderKind;
  block: LatestBlock;
  sponsor: string;
  lovelace: string;
}

const BIP39_LENGTHS = new Set([12, 15, 24]);

export const repoRoot = (): string =>
  fileURLToPath(new URL("..", import.meta.url));

export const readEnvFile = (path: string): Record<string, string> => {
  if (!existsSync(path)) return {};
  return dotenv.parse(readFileSync(path));
};

// Process env wins, then server/.env (the milestone location), then the root .env.
export const pickSetting = (
  processValue: string | undefined,
  fileValues: Array<string | undefined>,
): string | undefined => {
  const fromProcess = processValue?.trim();
  if (fromProcess) return fromProcess;
  for (const value of fileValues) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
};

export const cardanoSettings = (
  env: NodeJS.ProcessEnv,
  files: Array<Record<string, string>>,
): Record<CardanoEnvKey, string | undefined> => {
  const settings = {} as Record<CardanoEnvKey, string | undefined>;
  for (const key of CARDANO_ENV_KEYS) {
    settings[key] = pickSetting(
      env[key],
      files.map((file) => file[key]),
    );
  }
  return settings;
};

export const selectProvider = (
  settings: Record<CardanoEnvKey, string | undefined>,
): CardanoProviderKind => {
  const explicit = settings.CARDANO_PROVIDER?.toLowerCase();
  if (explicit === "blockfrost" || explicit === "koios") return explicit;
  if (explicit) {
    throw new Error("CARDANO_PROVIDER must be blockfrost or koios");
  }
  if (settings.BLOCKFROST_KEY || settings.BLOCKFROST_URL) return "blockfrost";
  return "koios";
};

export const assertPreprod = (network: string | undefined): "preprod" => {
  const value = network ?? "preprod";
  if (value !== "preprod") {
    throw new Error(`CARDANO_NETWORK must be preprod, got ${value}`);
  }
  return "preprod";
};

export const parseMnemonic = (raw: string): string[] => {
  const words = raw.trim().split(/\s+/);
  if (!BIP39_LENGTHS.has(words.length)) {
    throw new Error(
      `SPONSOR_MNEMONIC must be 12, 15 or 24 words, got ${words.length}`,
    );
  }
  return words;
};

export const isPositiveLovelace = (lovelace: string): boolean =>
  /^\d+$/.test(lovelace) && !/^0+$/.test(lovelace);

export const formatAda = (lovelace: string): string => {
  if (!/^\d+$/.test(lovelace)) {
    throw new Error("balance was not a lovelace integer");
  }
  const padded = lovelace.padStart(7, "0");
  const whole = padded.slice(0, -6).replace(/^0+(?=\d)/, "");
  const frac = padded.slice(-6);
  return `${whole}.${frac}`;
};

export const blockFromKoiosTip = (payload: unknown): LatestBlock => {
  const row: unknown = Array.isArray(payload)
    ? (payload as unknown[])[0]
    : payload;
  if (row === null || typeof row !== "object") {
    throw new Error("Koios tip response was empty");
  }
  const tip = row as {
    hash?: unknown;
    abs_slot?: unknown;
    epoch_no?: unknown;
    block_no?: unknown;
    block_height?: unknown;
  };
  if (typeof tip.hash !== "string" || tip.hash.length === 0) {
    throw new Error("Koios tip response had no block hash");
  }
  if (typeof tip.abs_slot !== "number" && typeof tip.abs_slot !== "string") {
    throw new Error("Koios tip response had no slot");
  }
  if (typeof tip.epoch_no !== "number") {
    throw new Error("Koios tip response had no epoch");
  }
  const height =
    typeof tip.block_no === "number"
      ? tip.block_no
      : typeof tip.block_height === "number"
        ? tip.block_height
        : undefined;
  return {
    hash: tip.hash,
    slot: String(tip.abs_slot),
    epoch: tip.epoch_no,
    height,
  };
};

export const blockFromBlockfrost = (block: BlockInfo): LatestBlock => ({
  hash: block.hash,
  slot: block.slot,
  epoch: block.epoch,
});

export const formatPingReport = (report: PingReport): string =>
  [
    formatBlockLines(report.provider, report.block),
    `sponsor: ${report.sponsor}`,
    `balance: ${formatAda(report.lovelace)} ADA`,
  ].join("\n");

export const safeError = (error: unknown): string => {
  const message =
    error instanceof Error ? error.message : "cardano ping failed";
  return message.replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
};

export const loadSettings = (): Record<CardanoEnvKey, string | undefined> => {
  const root = repoRoot();
  const files = [
    readEnvFile(resolve(root, "server", ".env")),
    readEnvFile(resolve(root, ".env")),
  ];
  return cardanoSettings(process.env, files);
};

export const createProvider = (
  kind: CardanoProviderKind,
  settings: Record<CardanoEnvKey, string | undefined>,
): BlockfrostProvider | KoiosProvider => {
  if (kind === "blockfrost") {
    const target = settings.BLOCKFROST_URL ?? settings.BLOCKFROST_KEY;
    if (!target) {
      throw new Error(
        "CARDANO_PROVIDER=blockfrost requires BLOCKFROST_KEY or BLOCKFROST_URL",
      );
    }
    return new BlockfrostProvider(target);
  }
  const token = settings.KOIOS_TOKEN;
  return token
    ? new KoiosProvider("preprod", token)
    : new KoiosProvider("preprod");
};

const latestBlock = async (
  provider: BlockfrostProvider | KoiosProvider,
): Promise<LatestBlock> => {
  if (provider instanceof BlockfrostProvider) {
    return blockFromBlockfrost(await provider.fetchLatestBlock());
  }
  // KoiosProvider 1.9.x has get(), not fetchLatestBlock. The public tip
  // endpoint is what fetchProtocolParameters already uses internally.
  return blockFromKoiosTip(await provider.get("tip"));
};

const formatBlockLines = (
  provider: CardanoProviderKind,
  block: LatestBlock,
): string => {
  const height = block.height === undefined ? "unknown" : String(block.height);
  return [
    "network: preprod",
    `provider: ${provider}`,
    `block: ${block.hash}`,
    `slot: ${block.slot}`,
    `epoch: ${block.epoch}`,
    `height: ${height}`,
  ].join("\n");
};

const main = async (): Promise<void> => {
  const settings = loadSettings();
  const network = assertPreprod(settings.CARDANO_NETWORK);
  const providerKind = selectProvider(settings);
  const provider = createProvider(providerKind, settings);
  const block = await latestBlock(provider);

  const mnemonic = settings.SPONSOR_MNEMONIC;
  if (!mnemonic) {
    console.log(formatBlockLines(providerKind, block));
    console.error(
      "SPONSOR_MNEMONIC is not set. Paste it into server/.env. See docs/HUMAN_TODO.md (M081).",
    );
    process.exitCode = 2;
    return;
  }

  // Mesh derives the CIP-1852 account 0 / address 0 key. That is the first
  // receive address Lace shows for a 24-word preprod wallet.
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: parseMnemonic(mnemonic) },
  });
  await wallet.init();
  const sponsor = await wallet.getChangeAddress();
  const lovelace = await wallet.getLovelace();
  const report: PingReport = {
    network,
    provider: providerKind,
    block,
    sponsor,
    lovelace,
  };
  console.log(formatPingReport(report));
  if (!isPositiveLovelace(lovelace)) {
    console.error(
      "Sponsor balance is not positive. Fund the address from the preprod faucet. See docs/HUMAN_TODO.md (M081).",
    );
    process.exitCode = 2;
  }
};

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main().catch((error: unknown) => {
    console.error(safeError(error));
    process.exit(1);
  });
}
