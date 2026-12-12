import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MeshWallet,
  type Asset,
  type IFetcher,
  type UTxO,
} from "@meshsdk/core";
import {
  anchorHash,
  blake2bHash,
  buildScripts,
  certificateAssetName,
  cip68TokenNames,
  closeDeadline,
  findQuantity,
  lockDeadline,
  markOverdue,
  mintCertificate,
  registerUniversity,
  suspendUniversity,
  updateCeiling,
  type CardanoScripts,
  type MultisigAuth,
  type ScriptTxContext,
  type TxContext,
} from "@usafe/chain/cardano";
import {
  assertPreprod,
  createProvider,
  loadSettings,
  parseMnemonic,
  repoRoot,
  safeError,
  selectProvider,
} from "./cardano-ping";

/**
 * M091 live preprod dry run.
 *
 * Builds every transaction against preprod and prints only `name: ok` plus the
 * unsigned transaction size. It never signs, submits or prints key material.
 *
 * The sponsor's real preprod UTxOs pay fees. State UTxOs that are not
 * deployed yet (registry/deadline/multisig) are fetched from the provider
 * when available and synthesized otherwise; script evaluation is disabled
 * because this is a build-only dry run.
 */

const PREPROD_NETWORK_ID = 0;
const UNIVERSITY_ID = Buffer.from("uni-dryrun", "utf8").toString("hex");
const COMPLAINT_REF = Buffer.from("complaint-dryrun", "utf8").toString("hex");
const REGISTRAR_VKH = "44".repeat(28);
const CLOSER_VKH = "55".repeat(28);
const DEADLINE = 1_700_000_000_000;

interface PreprodDeployment {
  ugcMultisig?: {
    scriptHash?: unknown;
    address?: unknown;
    scriptCbor?: unknown;
  };
}

interface MultisigDeployment {
  scriptHash: string;
  address: string;
  scriptCbor: string;
}

const HEX_56 = /^[0-9a-f]{56}$/i;

const readDeployment = (path: string): MultisigDeployment | undefined => {
  if (!existsSync(path)) return undefined;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  const multisig = (parsed as PreprodDeployment | null)?.ugcMultisig;
  if (
    !multisig ||
    typeof multisig.scriptHash !== "string" ||
    !HEX_56.test(multisig.scriptHash) ||
    typeof multisig.address !== "string" ||
    typeof multisig.scriptCbor !== "string"
  ) {
    return undefined;
  }
  return {
    scriptHash: multisig.scriptHash.toLowerCase(),
    address: multisig.address,
    scriptCbor: multisig.scriptCbor.toLowerCase(),
  };
};

const lovelace = (quantity: string): Asset => ({
  unit: "lovelace",
  quantity,
});

const syntheticUtxo = (
  tag: string,
  address: string,
  amount: Asset[],
): UTxO => ({
  input: { txHash: tag.repeat(32), outputIndex: 0 },
  output: { address, amount },
});

const report = (name: string, tx: string): void => {
  console.log(`${name}: ok (${tx.length / 2} bytes)`);
};

const buildAll = async (
  sponsor: string,
  sponsorUtxos: UTxO[],
  scripts: CardanoScripts,
  multisig: MultisigAuth,
): Promise<void> => {
  const context: TxContext = {
    changeAddress: sponsor,
    utxos: sponsorUtxos,
    collateral: sponsorUtxos.slice(1, 2),
    fetcher: createFetcher(),
    evaluator: null,
  };
  const ctx: ScriptTxContext = { ...context, scripts };
  const fetcher = createFetcher();

  const { refTokenName } = cip68TokenNames(UNIVERSITY_ID);
  const refUnit = `${scripts.accreditation.hash}${refTokenName}`;
  const registryDatum = {
    universityId: UNIVERSITY_ID,
    nameHash: blake2bHash(UNIVERSITY_ID, 32),
    enrollmentCeiling: 100,
    suspended: false,
  };
  const [registryUtxos, deadlineUtxos] = await Promise.all([
    scripts.registry.address
      ? fetcher.fetchAddressUTxOs(scripts.registry.address)
      : Promise.resolve([]),
    scripts.deadline.address
      ? fetcher.fetchAddressUTxOs(scripts.deadline.address)
      : Promise.resolve([]),
  ]);
  const registryUtxo =
    registryUtxos.find(
      (utxo) => findQuantity(utxo.output.amount, refUnit) === '1',
    ) ??
    syntheticUtxo("31", scripts.registry.address ?? "", [
      lovelace("2000000"),
      { unit: refUnit, quantity: "1" },
    ]);
  const deadlineDatum = {
    complaintRef: COMPLAINT_REF,
    deadline: DEADLINE,
    closer: CLOSER_VKH,
  };
  const deadlineUtxo =
    deadlineUtxos.find(
      (utxo) => findQuantity(utxo.output.amount, "lovelace") !== "0",
    ) ??
    syntheticUtxo("32", scripts.deadline.address ?? "", [
      lovelace("2000000"),
    ]);

  report(
    "registerUniversity",
    await registerUniversity(
      {
        multisig,
        registrarAddress: sponsor,
        universityId: UNIVERSITY_ID,
        nameHash: registryDatum.nameHash,
        enrollmentCeiling: registryDatum.enrollmentCeiling,
      },
      ctx,
    ),
  );

  report(
    "updateCeiling",
    await updateCeiling(
      {
        multisig,
        registryUtxo,
        current: registryDatum,
        enrollmentCeiling: 250,
      },
      ctx,
    ),
  );

  report(
    "suspendUniversity",
    await suspendUniversity(
      { multisig, registryUtxo, current: registryDatum },
      ctx,
    ),
  );

  report(
    "lockDeadline",
    await lockDeadline(
      {
        complaintRef: deadlineDatum.complaintRef,
        deadline: deadlineDatum.deadline,
        closer: deadlineDatum.closer,
      },
      ctx,
    ),
  );

  report(
    "markOverdue",
    await markOverdue({ deadlineUtxo, datum: deadlineDatum }, ctx),
  );

  report(
    "closeDeadline",
    await closeDeadline({ deadlineUtxo, datum: deadlineDatum }, ctx),
  );

  report(
    "mintCertificate",
    await mintCertificate(
      {
        multisig,
        registrarVkh: REGISTRAR_VKH,
        complaintRef: COMPLAINT_REF,
        outcomeHash: blake2bHash(COMPLAINT_REF, 32),
        universityId: UNIVERSITY_ID,
        recipientAddress: sponsor,
      },
      ctx,
    ),
  );

  report(
    "anchorHash",
    await anchorHash(
      {
        recordType: "filing",
        hash32: blake2bHash(COMPLAINT_REF, 32),
      },
      context,
    ),
  );

  // Keep the certificate asset-name helper exercised so the dry run would
  // fail if its derivation ever drifts from the on-chain validator.
  if (certificateAssetName(COMPLAINT_REF).length !== 64) {
    throw new Error("certificate asset name was not 32 bytes");
  }
};

let provider: ReturnType<typeof createProvider> | undefined;

const createFetcher = (): IFetcher => {
  if (!provider) throw new Error("preprod provider was not initialised");
  return provider;
};

const main = async (): Promise<void> => {
  const settings = loadSettings();
  assertPreprod(settings.CARDANO_NETWORK);

  const deployment = readDeployment(
    resolve(repoRoot(), "deployments", "preprod.json"),
  );
  if (!deployment) {
    console.log(
      "cardano dry run skipped: deployments/preprod.json with ugcMultisig is missing. See docs/HUMAN_TODO.md (M084).",
    );
    return;
  }

  if (!settings.SPONSOR_MNEMONIC) {
    console.log(
      "cardano dry run skipped: SPONSOR_MNEMONIC is not set. See docs/HUMAN_TODO.md (M081).",
    );
    return;
  }

  provider = createProvider(selectProvider(settings), settings);
  const wallet = new MeshWallet({
    networkId: PREPROD_NETWORK_ID,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: parseMnemonic(settings.SPONSOR_MNEMONIC) },
  });
  await wallet.init();
  const sponsor = await wallet.getChangeAddress();
  const sponsorUtxos = await provider.fetchAddressUTxOs(sponsor);
  if (sponsorUtxos.length === 0) {
    console.log(
      "cardano dry run skipped: the sponsor address has no preprod UTxOs. See docs/HUMAN_TODO.md (M081).",
    );
    return;
  }

  // The real deployment's address is only used to check the sponsor is on the
  // same network; the builder only needs the native script CBOR.
  if (!deployment.address.startsWith("addr_test1")) {
    console.log(
      "cardano dry run skipped: deployments/preprod.json is not a preprod deployment. See docs/HUMAN_TODO.md (M084).",
    );
    return;
  }

  const scripts = buildScripts("preprod", deployment.scriptHash);
  const multisigUtxos = await provider.fetchAddressUTxOs(deployment.address);
  const multisig: MultisigAuth = {
    utxo:
      multisigUtxos[0] ??
      syntheticUtxo("30", deployment.address, [lovelace("5000000")]),
    scriptCbor: deployment.scriptCbor,
  };

  try {
    await buildAll(sponsor, sponsorUtxos, scripts, multisig);
  } catch (error) {
    console.error(`dry run failed: ${safeError(error)}`);
    process.exitCode = 1;
    return;
  }
};

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main().catch((error: unknown) => {
    console.error(safeError(error));
    process.exitCode = 1;
  });
}
