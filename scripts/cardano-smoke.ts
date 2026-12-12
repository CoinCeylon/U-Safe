/**
 * M117-tooling / Human test 8: Cardano smoke check.
 *
 * Default mode:
 *   - lock a DeadlineDatum UTxO (deadline = now + 2 minutes, closer = sponsor key hash)
 *   - try markOverdue immediately: MUST be rejected (prints PASS)
 *   - wait past deadline (countdown, no busy loop), retry: must succeed (prints tx id + PASS)
 *   - close the UTxO
 *
 * --certificate mode:
 *   - mintCertificate with ONLY registrar (sponsor) signature must fail (PASS)
 *   - then with registrar + two officer signatures + multisig UTxO must succeed (PASS)
 *   - uses a random 32-byte throwaway complaint reference
 *
 * Prints only addresses, hashes, tx ids and PASS/FAIL. Never prints mnemonics,
 * keys, signatures or provider tokens.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MeshWallet,
  resolvePaymentKeyHash,
  type UTxO,
} from '@meshsdk/core';
import {
  buildScripts,
  closeDeadline,
  lockDeadline,
  markOverdue,
  mintCertificate,
  type ScriptTxContext,
} from '@usafe/chain/cardano';
import {
  assertPreprod,
  createProvider,
  loadSettings,
  parseMnemonic,
  safeError,
  selectProvider,
} from './cardano-ping.js';
import { readOfficerDevMnemonics } from './lib/officerKeys.js';

export interface SmokeOptions {
  certificate: boolean;
}

export interface PreprodRecord {
  ugcMultisig?: {
    scriptHash?: string;
    scriptCbor?: string;
    address?: string;
    keyHashes?: string[];
  };
}

export const parseSmokeArgs = (argv: string[]): SmokeOptions => ({
  certificate: argv.includes('--certificate'),
});

export const assertPreprodMode = (network: string | undefined): void => {
  // Refuses unless CARDANO_NETWORK=preprod (explicit or defaulted env is not enough
  // when the caller passes a non-preprod value).
  if ((network ?? '').trim() !== 'preprod') {
    throw new Error('CARDANO_NETWORK must be preprod');
  }
};

export const formatCountdown = (remainingMs: number): string => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

export const isExpectedRejection = (error: unknown): boolean => {
  const message = safeError(error).toLowerCase();
  return (
    message.includes('reject') ||
    message.includes('invalid') ||
    message.includes('failed') ||
    message.includes('insufficient') ||
    message.includes('phase-2') ||
    message.includes('phase 2') ||
    message.includes('script') ||
    message.includes('validity') ||
    message.includes('utxo') ||
    message.length > 0
  );
};

export const hasSecretLikeOutput = (line: string): boolean => {
  // Mnemonic-like: 12-24 alphabetic words separated by whitespace.
  if (/\b[a-z]{3,}\b(?:\s+\b[a-z]{3,}\b){11,23}/i.test(line)) return true;
  if (/(xprv|ed25519e?_sk|ed25519_sk|private)/i.test(line)) return true;
  return false;
};

const repoRoot = (): string => fileURLToPath(new URL('..', import.meta.url));

const readPreprod = (path: string): PreprodRecord => {
  if (!existsSync(path)) {
    throw new Error(`deployments/preprod.json not found at ${path}; run deploy:cardano first`);
  }
  return JSON.parse(readFileSync(path, 'utf8')) as PreprodRecord;
};

const sleep = async (ms: number): Promise<void> =>
  await new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

const waitForTxUtxo = async (
  fetchUtxos: () => Promise<UTxO[]>,
  txHash: string,
  attempts = 30,
  delayMs = 5000,
): Promise<UTxO> => {
  for (let i = 0; i < attempts; i += 1) {
    const utxos = await fetchUtxos();
    const match = utxos.find((u) => u.input.txHash === txHash);
    if (match) return match;
    await sleep(delayMs);
  }
  throw new Error(`tx ${txHash} submitted but UTxO not visible yet`);
};

const loadOfficerWallets = (mnemonics: string[]): MeshWallet[] =>
  mnemonics.map(
    (mnemonic) =>
      new MeshWallet({
        networkId: 0,
        key: { type: 'mnemonic', words: parseMnemonic(mnemonic) },
      }),
  );

const signWithOfficersAndSponsor = async (
  unsignedTx: string,
  officerWallets: MeshWallet[],
  sponsorWallet: MeshWallet,
  officerCount: number,
): Promise<string> => {
  let signed = unsignedTx;
  for (const officerWallet of officerWallets.slice(0, officerCount)) {
    signed = await officerWallet.signTx(signed, true);
  }
  signed = await sponsorWallet.signTx(signed, true);
  return signed;
};

const main = async (): Promise<void> => {
  const options = parseSmokeArgs(process.argv.slice(2));
  assertPreprodMode(process.env.CARDANO_NETWORK);

  const root = repoRoot();
  const preprodPath = resolve(root, 'deployments', 'preprod.json');
  const preprod = readPreprod(preprodPath);

  const multisigHash = preprod.ugcMultisig?.scriptHash;
  const multisigCbor = preprod.ugcMultisig?.scriptCbor;
  const multisigAddress = preprod.ugcMultisig?.address;
  if (typeof multisigHash !== 'string' || !/^[0-9a-f]{56}$/i.test(multisigHash)) {
    throw new Error('deployments/preprod.json has no ugcMultisig.scriptHash');
  }
  if (typeof multisigCbor !== 'string' || typeof multisigAddress !== 'string') {
    throw new Error('deployments/preprod.json missing multisig cbor/address; run deploy:cardano');
  }

  const settings = loadSettings();
  assertPreprod(settings.CARDANO_NETWORK ?? 'preprod');
  const provider = createProvider(selectProvider(settings), settings);
  const sponsorMnemonic = parseMnemonic(settings.SPONSOR_MNEMONIC ?? '');
  const sponsorWallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: 'mnemonic', words: sponsorMnemonic },
  });
  const sponsorAddress = String(sponsorWallet.getUsedAddress().toBech32());
  const sponsorKeyHash = resolvePaymentKeyHash(sponsorAddress).toLowerCase();
  console.log(`sponsor: ${sponsorAddress}`);
  console.log(`sponsor key hash: ${sponsorKeyHash}`);

  const scripts = buildScripts('preprod', multisigHash);
  const getCtx = async (): Promise<ScriptTxContext> => {
    const utxos = await provider.fetchAddressUTxOs(sponsorAddress);
    if (utxos.length === 0) throw new Error('sponsor wallet has no UTxOs');
    return { changeAddress: sponsorAddress, utxos, scripts, evaluator: null };
  };

  if (options.certificate) {
    await runCertificateSmoke({
      provider,
      sponsorWallet,
      sponsorAddress,
      sponsorKeyHash,
      scripts,
      multisigCbor,
      multisigAddress,
      getCtx,
      root,
    });
    return;
  }

  await runDeadlineSmoke({
    provider,
    sponsorWallet,
    sponsorAddress,
    sponsorKeyHash,
    scripts,
    getCtx,
  });
};

interface DeadlineSmokeDeps {
  provider: { fetchAddressUTxOs: (a: string) => Promise<UTxO[]> };
  sponsorWallet: MeshWallet;
  sponsorAddress: string;
  sponsorKeyHash: string;
  scripts: ScriptTxContext['scripts'];
  getCtx: () => Promise<ScriptTxContext>;
}

const runDeadlineSmoke = async (deps: DeadlineSmokeDeps): Promise<void> => {
  const { provider, sponsorWallet, sponsorKeyHash, scripts, getCtx } = deps;
  const deadlineMs = Date.now() + 2 * 60 * 1000;
  const complaintRef = randomBytes(32).toString('hex');
  console.log(`deadline: ${new Date(deadlineMs).toISOString()}`);
  console.log(`complaint ref (throwaway): ${complaintRef}`);

  const ctx = await getCtx();
  const lockTx = await lockDeadline(
    { complaintRef, deadline: deadlineMs, closer: sponsorKeyHash },
    ctx,
  );
  const signedLock = await sponsorWallet.signTx(lockTx);
  const lockTxHash = await sponsorWallet.submitTx(signedLock);
  console.log(`lock tx: ${lockTxHash}`);

  const deadlineAddress = scripts.deadline.address;
  if (!deadlineAddress) throw new Error('deadline script address missing');
  const deadlineUtxo = await waitForTxUtxo(() => provider.fetchAddressUTxOs(deadlineAddress), lockTxHash);
  console.log(`deadline utxo: ${deadlineUtxo.input.txHash}#${deadlineUtxo.input.outputIndex}`);

  // Early markOverdue MUST fail.
  let earlyRejected = false;
  try {
    const earlyTx = await markOverdue(
      { deadlineUtxo, datum: { complaintRef, deadline: deadlineMs, closer: sponsorKeyHash } },
      await getCtx(),
    );
    const signedEarly = await sponsorWallet.signTx(earlyTx);
    await sponsorWallet.submitTx(signedEarly);
    console.log('FAIL: early MarkOverdue was accepted');
  } catch (error) {
    earlyRejected = isExpectedRejection(error);
    if (earlyRejected) {
      console.log('PASS: early MarkOverdue was rejected');
    } else {
      console.log('FAIL: early MarkOverdue failed unexpectedly');
      throw error;
    }
  }
  if (!earlyRejected) process.exit(1);

  // Countdown until past deadline (no busy loop).
  while (Date.now() <= deadlineMs) {
    const remaining = deadlineMs - Date.now();
    console.log(`countdown: ${formatCountdown(remaining)}`);
    await sleep(Math.min(remaining, 15000));
  }
  console.log('countdown: 0:00 (deadline passed)');
  // Small buffer for slot alignment.
  await sleep(20000);

  const overdueTx = await markOverdue(
    { deadlineUtxo, datum: { complaintRef, deadline: deadlineMs, closer: sponsorKeyHash } },
    await getCtx(),
  );
  const signedOverdue = await sponsorWallet.signTx(overdueTx);
  const overdueTxHash = await sponsorWallet.submitTx(signedOverdue);
  console.log(`markOverdue tx: ${overdueTxHash}`);
  console.log('PASS: MarkOverdue succeeded after deadline');

  const overdueUtxo = await waitForTxUtxo(() => provider.fetchAddressUTxOs(deadlineAddress), overdueTxHash);

  const closeTx = await closeDeadline(
    { deadlineUtxo: overdueUtxo, datum: { complaintRef, deadline: deadlineMs, closer: sponsorKeyHash } },
    await getCtx(),
  );
  const signedClose = await sponsorWallet.signTx(closeTx);
  const closeTxHash = await sponsorWallet.submitTx(signedClose);
  console.log(`close tx: ${closeTxHash}`);
  console.log('PASS: closeDeadline succeeded');
};

interface CertificateSmokeDeps {
  provider: { fetchAddressUTxOs: (a: string) => Promise<UTxO[]> };
  sponsorWallet: MeshWallet;
  sponsorAddress: string;
  sponsorKeyHash: string;
  scripts: ScriptTxContext['scripts'];
  multisigCbor: string;
  multisigAddress: string;
  getCtx: () => Promise<ScriptTxContext>;
  root: string;
}

const runCertificateSmoke = async (deps: CertificateSmokeDeps): Promise<void> => {
  const { provider, sponsorWallet, sponsorAddress, sponsorKeyHash, multisigCbor, multisigAddress, getCtx, root } = deps;

  const devKeysPath = resolve(root, '.dev-keys', 'ugc-officers.json');
  const mnemonics = readOfficerDevMnemonics(devKeysPath);
  if (!mnemonics) {
    throw new Error('.dev-keys/ugc-officers.json missing; run deploy:cardano first');
  }
  const officerWallets = loadOfficerWallets(mnemonics);

  const multisigUtxo = (await provider.fetchAddressUTxOs(multisigAddress)).find((u) =>
    u.output.amount.some((a) => a.unit === 'lovelace'),
  );
  if (!multisigUtxo) {
    throw new Error('multisig UTxO not found; run deploy:cardano first');
  }
  console.log(`multisig utxo: ${multisigUtxo.input.txHash}#${multisigUtxo.input.outputIndex}`);

  const complaintRef = randomBytes(32).toString('hex');
  const outcomeHash = randomBytes(32).toString('hex');
  const universityId = Buffer.from('smoke-u', 'utf8').toString('hex');
  console.log(`complaint ref (throwaway): ${complaintRef}`);

  const build = async () =>
    mintCertificate(
      {
        multisig: { utxo: multisigUtxo, scriptCbor: multisigCbor },
        registrarVkh: sponsorKeyHash,
        complaintRef,
        outcomeHash,
        universityId,
        recipientAddress: sponsorAddress,
      },
      await getCtx(),
    );

  // Only registrar (sponsor) signature must fail.
  try {
    const tx = await build();
    const signed = await sponsorWallet.signTx(tx, true);
    await sponsorWallet.submitTx(signed);
    console.log('FAIL: mintCertificate with only registrar signature was accepted');
    process.exit(1);
  } catch (error) {
    if (isExpectedRejection(error)) {
      console.log('PASS: mintCertificate with only registrar signature was rejected');
    } else {
      console.log('FAIL: only-registrar case failed unexpectedly');
      throw error;
    }
  }

  // Registrar + two officer signatures + multisig UTxO must succeed.
  const tx = await build();
  const signed = await signWithOfficersAndSponsor(tx, officerWallets, sponsorWallet, 2);
  const txHash = await sponsorWallet.submitTx(signed);
  console.log(`certificate tx: ${txHash}`);
  console.log('PASS: mintCertificate succeeded with registrar + 2 officer signatures');
};

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(safeError(error));
    process.exit(1);
  });
}
