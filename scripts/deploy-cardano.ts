// M094 deployment script.
//
// Order (per AGENT_RUN_M090-M094.md): aiken build, officer test keys,
// UGC multisig info, fund the multisig UTxO, then per seeded university
// registration. Re-running is safe: finished work is skipped and the
// preprod record is merged (never overwritten wholesale).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  BlockfrostProvider,
  KoiosProvider,
  MeshTxBuilder,
  MeshWallet,
  deserializeAddress,
  type UTxO,
} from '@meshsdk/core';
import { AppWallet } from '@meshsdk/wallet';
import {
  buildScripts,
  cip68TokenNames,
  registerUniversity,
  type CardanoScripts,
} from '@usafe/chain/cardano';
import { openDatabase } from '../server/src/db/index.js';
import {
  assertPreprod,
  createProvider,
  loadSettings,
  parseMnemonic,
  safeError,
  selectProvider,
} from './cardano-ping';
import { writeUgcMultisigDeployment } from './make-ugc-multisig';
import {
  assertOfficerHashesMatch,
  readOfficerDevMnemonics,
  readOfficerHashes,
} from './lib/officerKeys';

export interface ScriptRecordInfo {
  address?: string;
  policyId?: string;
  hash: string;
}

export interface UniversityMintRecord {
  universityId: string;
  mintTxHash: string | null;
  refTokenName: string;
  userTokenName: string;
}

export interface PreprodRecord {
  network: string;
  ugcMultisig?: {
    scriptHash?: string;
    scriptCbor?: string;
    address?: string;
    keyHashes?: string[];
    [key: string]: unknown;
  };
  accreditationPolicyId?: string;
  scripts?: Record<string, ScriptRecordInfo>;
  universities?: Record<string, UniversityMintRecord>;
  [key: string]: unknown;
}

export interface UniversityRow {
  id: string;
  name: string;
  enrollment_ceiling: number;
}

// Pure planning/merge helpers (exported for offline tests).

export const planUniversities = (
  preprod: PreprodRecord,
  universityIds: string[],
): UniversityMintRecord[] => {
  const known = preprod.universities ?? {};
  return universityIds
    .filter((id) => {
      const record = known[id];
      return !(record && typeof record.mintTxHash === 'string' && record.mintTxHash.length > 0);
    })
    .map((id) => {
      const { refTokenName, userTokenName } = cip68TokenNames(universityIdHex(id));
      return {
        universityId: id,
        mintTxHash: null,
        refTokenName,
        userTokenName,
      };
    });
};

export const mergePreprod = (
  existing: PreprodRecord,
  updates: UniversityMintRecord[],
): PreprodRecord => {
  const universities: Record<string, UniversityMintRecord> = {
    ...(existing.universities ?? {}),
  };
  for (const update of updates) {
    universities[update.universityId] = update;
  }
  return { ...existing, universities };
};

export const mergeScriptRecords = (
  existing: PreprodRecord,
  scripts: CardanoScripts,
): PreprodRecord => {
  return {
    ...existing,
    network: 'preprod',
    accreditationPolicyId: scripts.accreditation.hash,
    scripts: {
      accreditation: { hash: scripts.accreditation.hash },
      registry: { address: scripts.registry.address, hash: scripts.registry.hash },
      deadline: { address: scripts.deadline.address, hash: scripts.deadline.hash },
      certificate: { hash: scripts.certificate.hash },
    },
  };
};

export const sha256Hex = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex');

export const universityIdHex = (id: string): string =>
  Buffer.from(id, 'utf8').toString('hex');

export const defaultCeiling = (value: number | null | undefined): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 1000000;

// The public officer hashes file contains only public key hashes, never mnemonics.
export const buildOfficerHashRecord = (keyHashes: string[]): { keyHashes: string[] } => ({
  keyHashes: keyHashes.map((hash) => hash.toLowerCase()),
});

export const hasSecretLikeFields = (value: unknown): boolean => {
  if (typeof value === 'string') {
    // A 24-word mnemonic-like string (many spaces) or a bech32 private-ish key.
    const words = value.trim().split(/\s+/);
    if (words.length >= 12 && words.length <= 24) return true;
    if (/^(xprv|ed25519e_sk|ed25519_sk)/.test(value.trim())) return true;
    return false;
  }
  if (Array.isArray(value)) return value.some(hasSecretLikeFields);
  if (value !== null && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (/mnemonic|private|secret|seed/i.test(key)) return true;
      if (hasSecretLikeFields(inner)) return true;
    }
  }
  return false;
};

const repoRoot = (): string => fileURLToPath(new URL('..', import.meta.url));

const readJsonFile = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8')) as unknown;

const readPreprod = (path: string): PreprodRecord => {
  if (!existsSync(path)) {
    return { network: 'preprod' };
  }
  return readJsonFile(path) as PreprodRecord;
};

const writeJsonFile = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

const runAikenBuild = (): void => {
  const result = spawnSync('npm', ['run', 'aiken:build'], {
    stdio: 'inherit',
    cwd: repoRoot(),
  });
  if (result.status !== 0) {
    throw new Error('aiken build failed');
  }
};

const loadUniversityRows = (dbPath: string, migrationsDir: string): UniversityRow[] => {
  const db = openDatabase(dbPath, migrationsDir);
  try {
    return db
      .prepare('SELECT id, name, enrollment_ceiling FROM universities ORDER BY id')
      .all() as UniversityRow[];
  } finally {
    db.close();
  }
};

const derivePaymentKeyHash = (mnemonic: string): string => {
  const words = parseMnemonic(mnemonic);
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: 'mnemonic', words },
  });
  // getUsedAddress() is sync and returns an Address whose bech32 form can be
  // deserialized to the payment key hash. This avoids a network call.
  const address: string = String(wallet.getUsedAddress().toBech32());
  const deserialized = deserializeAddress(address) as { pubKeyHash?: string };
  const pubKeyHash = deserialized.pubKeyHash;
  if (typeof pubKeyHash !== 'string' || !/^[0-9a-f]{56}$/i.test(pubKeyHash)) {
    throw new Error('failed to derive a 56-hex payment key hash from officer mnemonic');
  }
  return pubKeyHash.toLowerCase();
};

const generateOfficerMnemonics = (): string[] => {
  // AppWallet.brew() returns a 24-word mnemonic as string[] (Mesh SDK 1.9.x).
  return [0, 1, 2].map(() => {
    const words = AppWallet.brew();
    if (!Array.isArray(words) || words.length < 12) {
      throw new Error('failed to generate an officer mnemonic');
    }
    return words.join(' ');
  });
};

const ensureOfficerFiles = (
  devKeysPath: string,
  officersPath: string,
): { mnemonics: string[]; keyHashes: string[] } => {
  let mnemonics = readOfficerDevMnemonics(devKeysPath);
  if (mnemonics === null) {
    mnemonics = generateOfficerMnemonics();
    mkdirSync(dirname(devKeysPath), { recursive: true });
    writeJsonFile(devKeysPath, mnemonics);
    console.log('officer dev keys: created (.dev-keys/ugc-officers.json)');
  } else {
    console.log('officer dev keys: skipped (exists)');
  }

  const derivedHashes = mnemonics.map((mnemonic) => derivePaymentKeyHash(mnemonic));

  const recorded = readOfficerHashes(officersPath);
  if (recorded === null) {
    writeJsonFile(officersPath, buildOfficerHashRecord(derivedHashes));
    console.log('officer public hashes: created (deployments/ugc-officers.json)');
    return { mnemonics, keyHashes: derivedHashes };
  }

  assertOfficerHashesMatch(derivedHashes, recorded);
  console.log('officer public hashes: skipped (exists)');
  return { mnemonics, keyHashes: recorded };
};

interface LiveContext {
  provider: BlockfrostProvider | KoiosProvider;
  sponsorWallet: MeshWallet;
  sponsorAddress: string;
  scripts: CardanoScripts;
  multisigCbor: string;
  multisigAddress: string;
}

const loadLiveContext = (
  preprod: PreprodRecord,
): LiveContext => {
  const settings = loadSettings();
  assertPreprod(settings.CARDANO_NETWORK ?? 'preprod');
  const provider = createProvider(selectProvider(settings), settings);
  const mnemonic = parseMnemonic(settings.SPONSOR_MNEMONIC ?? '');
  const sponsorWallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: 'mnemonic', words: mnemonic },
  });

  const multisig = preprod.ugcMultisig;
  const multisigHash = multisig?.scriptHash;
  const multisigCbor = multisig?.scriptCbor;
  const multisigAddress = multisig?.address;
  if (typeof multisigHash !== 'string' || !/^[0-9a-f]{56}$/i.test(multisigHash)) {
    throw new Error('deployments/preprod.json has no ugcMultisig.scriptHash');
  }
  if (typeof multisigCbor !== 'string' || multisigCbor.length === 0) {
    throw new Error('deployments/preprod.json has no ugcMultisig.scriptCbor');
  }
  if (typeof multisigAddress !== 'string' || multisigAddress.length === 0) {
    throw new Error('deployments/preprod.json has no ugcMultisig.address');
  }
  const scripts = buildScripts('preprod', multisigHash);
  // Sponsor address is derived from the mnemonic (no network call).
  const sponsorAddress = String(sponsorWallet.getUsedAddress().toBech32());
  return {
    provider,
    sponsorWallet,
    sponsorAddress,
    scripts,
    multisigCbor,
    multisigAddress,
  };
};

const findMultisigUtxo = async (
  provider: BlockfrostProvider | KoiosProvider,
  address: string,
): Promise<UTxO | null> => {
  const utxos = await provider.fetchAddressUTxOs(address);
  // Pick the first UTxO that carries some lovelace (plain ADA is enough for
  // the multisig witness input).
  return utxos.find((u) => u.output.amount.some((a) => a.unit === 'lovelace')) ?? null;
};

const fundMultisigUtxo = async (
  ctx: LiveContext,
): Promise<UTxO> => {
  const existing = await findMultisigUtxo(ctx.provider, ctx.multisigAddress);
  if (existing) {
    console.log(`multisig utxo: skipped (exists ${existing.input.txHash}#${existing.input.outputIndex})`);
    return existing;
  }

  const sponsorUtxos = await ctx.provider.fetchAddressUTxOs(ctx.sponsorAddress);
  if (sponsorUtxos.length === 0) {
    throw new Error('sponsor wallet has no UTxOs to fund the multisig address');
  }
  const txBuilder = new MeshTxBuilder({
    fetcher: ctx.provider,
    submitter: ctx.provider,
  });
  // 5 ADA is enough to cover the multisig witness input and min-UTxO needs.
  const unsignedTx = await txBuilder
    .txOut(ctx.multisigAddress, [{ unit: 'lovelace', quantity: '5000000' }])
    .changeAddress(ctx.sponsorAddress)
    .selectUtxosFrom(sponsorUtxos)
    .complete();
  const signedTx = await ctx.sponsorWallet.signTx(unsignedTx);
  const txHash = await ctx.sponsorWallet.submitTx(signedTx);
  console.log(`multisig utxo: funded (${txHash})`);
  // Wait briefly for the UTxO to appear.
  const utxo = await waitForMultisigUtxo(ctx.provider, ctx.multisigAddress, txHash);
  return utxo;
};

const waitForMultisigUtxo = async (
  provider: BlockfrostProvider | KoiosProvider,
  address: string,
  txHash: string,
): Promise<UTxO> => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const utxos = await provider.fetchAddressUTxOs(address);
    const match = utxos.find((u) => u.input.txHash === txHash);
    if (match) return match;
    await new Promise((resolveWait) => setTimeout(resolveWait, 5000));
  }
  throw new Error(
    `funding tx ${txHash} submitted but UTxO not visible yet; re-run to continue`,
  );
};

const waitForConfirmation = async (
  provider: BlockfrostProvider | KoiosProvider,
  txHash: string,
): Promise<void> => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      // Blockfrost providers expose fetchTxInfo; Koios has get('tx_info').
      const info = await (provider as unknown as { fetchTxInfo?: (h: string) => Promise<{ block?: string }> }).fetchTxInfo?.(txHash);
      if (info && typeof info.block === 'string' && info.block.length > 0) {
        console.log(`tx confirmed: ${txHash}`);
        return;
      }
    } catch {
      // not confirmed yet / method unavailable
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 10000));
  }
  console.log(`tx submitted (confirmation not observed yet): ${txHash}`);
};

const mintUniversity = async (
  ctx: LiveContext,
  row: UniversityRow,
  officerMnemonics: string[],
  multisigUtxo: UTxO,
): Promise<string> => {
  const universityId = universityIdHex(row.id);
  // SHA-256 of the university name (never the plain name on chain).
  const nameHash = sha256Hex(row.name);
  const enrollmentCeiling = defaultCeiling(row.enrollment_ceiling);
  // Demo registrar token recipient is the sponsor address (recorded choice).
  const registrarAddress = ctx.sponsorAddress;

  const sponsorUtxos = await ctx.provider.fetchAddressUTxOs(ctx.sponsorAddress);
  // Exclude the multisig UTxO if it happens to be in the sponsor set.
  const fundingUtxos = sponsorUtxos.filter(
    (u) => !(u.input.txHash === multisigUtxo.input.txHash && u.input.outputIndex === multisigUtxo.input.outputIndex),
  );
  if (fundingUtxos.length === 0) {
    throw new Error('sponsor wallet has no funding UTxOs (apart from multisig UTxO)');
  }
  const collateral = fundingUtxos.slice(0, 1);

  const unsignedTx = await registerUniversity(
    {
      multisig: { utxo: multisigUtxo, scriptCbor: ctx.multisigCbor },
      registrarAddress,
      universityId,
      nameHash,
      enrollmentCeiling,
    },
    {
      scripts: ctx.scripts,
      changeAddress: ctx.sponsorAddress,
      utxos: fundingUtxos,
      collateral,
      fetcher: ctx.provider,
      evaluator: undefined,
      network: 'preprod',
    },
  );

  // Sign with two officer wallets locally (2-of-3), then co-sign with the
  // sponsor as fee payer. Each signTx(..., true) adds a partial vkey witness.
  const officerWallets = officerMnemonics.slice(0, 2).map(
    (mnemonic) =>
      new MeshWallet({
        networkId: 0,
        key: { type: 'mnemonic', words: parseMnemonic(mnemonic) },
      }),
  );
  let signedTx = unsignedTx;
  for (const officerWallet of officerWallets) {
    signedTx = await officerWallet.signTx(signedTx, true);
  }
  // Sponsor co-signs (fee payer / funding inputs). Final signature.
  signedTx = await ctx.sponsorWallet.signTx(signedTx, true);

  const txHash = await ctx.sponsorWallet.submitTx(signedTx);
  return txHash;
};

const recordMintTx = (
  preprodPath: string,
  universityId: string,
  mintTxHash: string,
): void => {
  const current = readPreprod(preprodPath);
  const universities = { ...(current.universities ?? {}) };
  const existing = universities[universityId];
  const names = cip68TokenNames(universityIdHex(universityId));
  universities[universityId] = {
    universityId,
    refTokenName: existing?.refTokenName ?? names.refTokenName,
    userTokenName: existing?.userTokenName ?? names.userTokenName,
    mintTxHash,
  };
  writeJsonFile(preprodPath, { ...current, universities });
};

const main = async (): Promise<void> => {
  const root = repoRoot();
  const devKeysPath = resolve(root, '.dev-keys', 'ugc-officers.json');
  const officersPath = resolve(root, 'deployments', 'ugc-officers.json');
  const preprodPath = resolve(root, 'deployments', 'preprod.json');

  // 1. Build.
  runAikenBuild();
  console.log('aiken build: ok');

  // 2. Officer test keys.
  const { mnemonics } = ensureOfficerFiles(devKeysPath, officersPath);

  // 3. Multisig info.
  // Reuse M084 writer (reads public hashes file, merges into preprod.json).
  writeUgcMultisigDeployment(officersPath, preprodPath);
  console.log('ugc multisig: written (deployments/preprod.json)');

  // 4. Enrich preprod record with script bindings.
  let preprod = readPreprod(preprodPath);
  const multisigHash = preprod.ugcMultisig?.scriptHash;
  if (typeof multisigHash !== 'string') {
    throw new Error('deployments/preprod.json has no ugcMultisig.scriptHash');
  }
  const scripts = buildScripts('preprod', multisigHash);
  preprod = mergeScriptRecords(preprod, scripts);
  writeJsonFile(preprodPath, preprod);
  console.log(`accreditation policy: ${scripts.accreditation.hash}`);

  // 5. Planned universities (from seeded DB).
  const dbPath = resolve(
    root,
    process.env.DATABASE_PATH ?? process.env.DB_PATH ?? './data/usafe.db',
  );
  const migrationsDir = resolve(root, 'server', 'migrations');
  const rows = loadUniversityRows(dbPath, migrationsDir);
  const planned = planUniversities(preprod, rows.map((row) => row.id));

  // Persist planned records (without tx hashes) so the file is complete/mergeable.
  if (planned.length > 0) {
    preprod = mergePreprod(preprod, planned);
    writeJsonFile(preprodPath, preprod);
  }

  // 6. Live steps need a funded sponsor wallet + provider.
  const liveSettings = loadSettings();
  const network = process.env.CARDANO_NETWORK ?? liveSettings.CARDANO_NETWORK ?? 'preprod';
  if (network !== 'preprod') {
    throw new Error('CARDANO_NETWORK must be preprod');
  }

  const hasSponsor =
    typeof liveSettings.SPONSOR_MNEMONIC === 'string' &&
    liveSettings.SPONSOR_MNEMONIC.trim().length > 0;

  if (!hasSponsor) {
    for (const row of rows) {
      const existing = (preprod.universities ?? {})[row.id];
      if (existing?.mintTxHash) {
        console.log(`${row.id}: skipped (exists)`);
      } else {
        console.log(`${row.id}: waiting (no SPONSOR_MNEMONIC configured)`);
      }
    }
    console.log('live minting skipped: set SPONSOR_MNEMONIC and provider env, then re-run');
    return;
  }

  // Reload preprod after writes.
  preprod = readPreprod(preprodPath);
  const ctx = loadLiveContext(preprod);
  console.log(`sponsor: ${ctx.sponsorAddress}`);

  // Fund multisig UTxO (idempotent).
  const multisigUtxo = await fundMultisigUtxo(ctx);

  // Per seeded university.
  for (const row of rows) {
    const current = readPreprod(preprodPath);
    const existing = (current.universities ?? {})[row.id];
    if (existing && typeof existing.mintTxHash === 'string' && existing.mintTxHash.length > 0) {
      console.log(`${row.id}: skipped (exists)`);
      continue;
    }

    try {
      const txHash = await mintUniversity(ctx, row, mnemonics, multisigUtxo);
      // Record the tx hash immediately after submit (crash-safe).
      recordMintTx(preprodPath, row.id, txHash);
      console.log(`${row.id}: submitted (${txHash})`);
      await waitForConfirmation(ctx.provider, txHash);
    } catch (error) {
      const message = safeError(error);
      throw new Error(`${row.id}: mint failed (${message})`);
    }
  }

  console.log('deploy:cardano complete');
};

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main().catch((error: unknown) => {
    const message = safeError(error);
    console.error(message);
    process.exit(1);
  });
}
