/**
 * Builds unsigned UGC multisig transactions for real (non-mock) mode (M117).
 *
 * Uses M091 builders. Requires deployments/preprod.json and a funded sponsor
 * provider/wallet (live path is human-blocked). The server never holds officer
 * keys.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildScripts, registerUniversity } from '@usafe/chain/cardano';
import type { UTxO } from '@meshsdk/core';
import type { UgcAction } from './ugcActions.js';
import type { SponsorService } from '../cardano/sponsor.js';

interface Preprod {
  ugcMultisig?: { scriptHash?: string; scriptCbor?: string; address?: string };
  scripts?: unknown;
}

export interface BuildDeps {
  sponsor: SponsorService;
  fetchUtxos: (address: string) => Promise<UTxO[]>;
  changeAddress: string;
}

const readPreprod = (): Preprod => {
  const p = path.resolve(process.cwd(), 'deployments/preprod.json');
  if (!existsSync(p)) throw new Error('deployments/preprod.json missing');
  return JSON.parse(readFileSync(p, 'utf8')) as Preprod;
};

export async function buildUnsignedUgcActionTx(action: UgcAction, deps: BuildDeps): Promise<string> {
  const preprod = readPreprod();
  const ms = preprod.ugcMultisig;
  if (!ms?.scriptHash || !ms.scriptCbor || !ms.address) {
    throw new Error('multisig deployment missing');
  }
  const scripts = buildScripts('preprod', ms.scriptHash);
  const utxos = await deps.fetchUtxos(deps.changeAddress);
  if (utxos.length === 0) throw new Error('sponsor UTxOs missing');
  const multisigUtxos = await deps.fetchUtxos(ms.address);
  const multisigUtxo = multisigUtxos[0];
  if (!multisigUtxo) throw new Error('multisig UTxO missing');

  const ctx = { changeAddress: deps.changeAddress, utxos, scripts, evaluator: null } as unknown as Parameters<typeof registerUniversity>[1];
  const multisig = { utxo: multisigUtxo, scriptCbor: ms.scriptCbor };

  if (action.kind === 'register_university') {
    const payload = action.payload as { name?: string; domain?: string; enrollmentCeiling?: number; registrarAddress?: string };
    const nameHash = Buffer.from(String(payload.domain ?? payload.name ?? ''), 'utf8').toString('hex').padEnd(64, '0').slice(0, 64);
    const universityId = Buffer.from(String(payload.domain ?? payload.name ?? 'university'), 'utf8').toString('hex');
    return registerUniversity({
      multisig,
      registrarAddress: String(payload.registrarAddress ?? deps.changeAddress),
      universityId,
      nameHash,
      enrollmentCeiling: Number(payload.enrollmentCeiling ?? 1),
    }, ctx);
  }

  // suspend/set_ceiling require the registry UTxO for the university reference token.
  // Locating it needs the deployed registry address and the token; this is wired
  // here but will throw until deployments provide the registry UTxO context.
  const registryAddress = scripts.registry.address;
  if (!registryAddress) throw new Error('registry address missing');
  const registryUtxos = await deps.fetchUtxos(registryAddress);
  const registryUtxo = registryUtxos[0];
  if (!registryUtxo) throw new Error('registry UTxO missing');

  // Minimal current datum placeholder is not safe to guess; real mode requires
  // the actual on-chain datum. We fail closed.
  throw new Error('registry datum lookup not configured for real mode');
}
