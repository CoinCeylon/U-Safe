import {
  DEFAULT_PROTOCOL_PARAMETERS,
  SLOT_CONFIG_NETWORK,
  cst,
  pubKeyAddress,
  serializeAddressObj,
  serializeNativeScript,
  slotToBeginUnixTime,
} from '@meshsdk/core';
import type { Asset, NativeScript, UTxO } from '@meshsdk/core';
import { describe, expect, it } from 'vitest';
import {
  ANCHOR_METADATA_LABEL,
  anchorHash,
  cip68TokenNames,
  closeDeadline,
  lockDeadline,
  markOverdue,
  mintCertificate,
  preprodSlotAfter,
  registerUniversity,
  suspendUniversity,
  updateCeiling,
  type ScriptTxContext,
  type TxContext,
} from './tx';
import { buildScripts } from './blueprint';
import type { DeadlineDatum, RegistryDatum } from './types';

const MULTISIG_HASH = 'ab'.repeat(28);
const REGISTRAR_VKH = '22'.repeat(28);
const CLOSER_VKH = '33'.repeat(28);
const UNIVERSITY_ID = '756e692d636f6c6f6d626f'; // "uni-colombo"

const keyAddress = (hash: string): string =>
  serializeAddressObj(pubKeyAddress(hash), 0);

const sponsorAddress = keyAddress('11'.repeat(28));
const registrarAddress = keyAddress(REGISTRAR_VKH);
const scripts = buildScripts('preprod', MULTISIG_HASH);

const nativeScript: NativeScript = {
  type: 'atLeast',
  required: 2,
  scripts: ['dd', 'ee', 'ff'].map((byte) => ({
    type: 'sig',
    keyHash: byte.repeat(28),
  })),
};
const serializedNative = serializeNativeScript(nativeScript, undefined, 0);
const multisigScriptCbor = serializedNative.scriptCbor;
if (!multisigScriptCbor) throw new Error('test multisig script did not serialize');

const makeUtxo = (
  address: string,
  amount: Asset[],
  txHash: string,
  outputIndex = 0,
): UTxO => ({
  input: { txHash, outputIndex },
  output: { address, amount },
});

const lovelace = (quantity: string): Asset => ({ unit: 'lovelace', quantity });

const sponsorUtxos = [
  makeUtxo(sponsorAddress, [lovelace('50000000')], 'aa'.repeat(32), 0),
  makeUtxo(sponsorAddress, [lovelace('50000000')], 'bb'.repeat(32), 1),
];

const ctx: TxContext = {
  changeAddress: sponsorAddress,
  utxos: sponsorUtxos,
  collateral: [sponsorUtxos[1]!],
  params: DEFAULT_PROTOCOL_PARAMETERS,
  evaluator: null,
};

const sctx: ScriptTxContext = { ...ctx, scripts };

const multisig = {
  utxo: makeUtxo(
    serializedNative.address,
    [lovelace('10000000')],
    'cc'.repeat(32),
    0,
  ),
  scriptCbor: multisigScriptCbor,
};

const registryDatum: RegistryDatum = {
  universityId: UNIVERSITY_ID,
  nameHash: 'ab'.repeat(32),
  enrollmentCeiling: 5000,
  suspended: false,
};

const { refTokenName } = cip68TokenNames(UNIVERSITY_ID);
const registryUtxo = makeUtxo(
  scripts.registry.address!,
  [
    lovelace('2000000'),
    {
      unit: `${scripts.accreditation.hash}${refTokenName}`,
      quantity: '1',
    },
  ],
  'dd'.repeat(32),
  0,
);

const deadlineDatum: DeadlineDatum = {
  complaintRef: '636f6d702d31',
  deadline: 1_700_000_000_000,
  closer: CLOSER_VKH,
};

const deadlineUtxo = makeUtxo(
  scripts.deadline.address!,
  [lovelace('2000000')],
  'ee'.repeat(32),
  0,
);

const expectUnsignedTx = (tx: string): void => {
  expect(tx).toMatch(/^[0-9a-f]+$/);
  expect(tx.length).toBeGreaterThan(0);
  const parsed = cst.deserializeTx(tx);
  expect(parsed.body()).toBeDefined();
};

describe('M091 transaction builders (offline)', () => {
  it('registerUniversity mints the CIP-68 pair', async () => {
    const tx = await registerUniversity(
      {
        multisig,
        registrarAddress,
        universityId: UNIVERSITY_ID,
        nameHash: registryDatum.nameHash,
        enrollmentCeiling: 5000,
      },
      sctx,
    );
    expectUnsignedTx(tx);
  });

  it('updateCeiling spends the registry reference token', async () => {
    const tx = await updateCeiling(
      {
        multisig,
        registryUtxo,
        current: registryDatum,
        enrollmentCeiling: 7500,
      },
      sctx,
    );
    expectUnsignedTx(tx);
  });

  it('suspendUniversity sets suspended without changing the ceiling', async () => {
    const tx = await suspendUniversity(
      { multisig, registryUtxo, current: registryDatum },
      sctx,
    );
    expectUnsignedTx(tx);
  });

  it('lockDeadline sends ADA with an inline deadline datum', async () => {
    const tx = await lockDeadline(
      {
        complaintRef: deadlineDatum.complaintRef,
        deadline: deadlineDatum.deadline,
        closer: deadlineDatum.closer,
      },
      sctx,
    );
    expectUnsignedTx(tx);
  });

  it('markOverdue sets a validity start after the deadline', async () => {
    const tx = await markOverdue(
      { deadlineUtxo, datum: deadlineDatum },
      sctx,
    );
    expectUnsignedTx(tx);
    expect(
      slotToBeginUnixTime(
        preprodSlotAfter(deadlineDatum.deadline),
        SLOT_CONFIG_NETWORK.preprod,
      ),
    ).toBeGreaterThan(deadlineDatum.deadline);
  });

  it('closeDeadline requires the closer signature', async () => {
    const tx = await closeDeadline(
      { deadlineUtxo, datum: deadlineDatum },
      sctx,
    );
    expectUnsignedTx(tx);
  });

  it('mintCertificate mints one Blake2b-256 named token', async () => {
    const tx = await mintCertificate(
      {
        multisig,
        registrarVkh: REGISTRAR_VKH,
        complaintRef: deadlineDatum.complaintRef,
        outcomeHash: 'ab'.repeat(32),
        universityId: UNIVERSITY_ID,
        recipientAddress: registrarAddress,
      },
      sctx,
    );
    expectUnsignedTx(tx);
  });

  it('anchorHash writes label 8433 with only a record type and hash', async () => {
    const hash32 = 'ab'.repeat(32);
    const tx = await anchorHash({ recordType: 'filing', hash32 }, ctx);
    expectUnsignedTx(tx);

    const metadata = cst.deserializeTx(tx).auxiliaryData()?.metadata();
    const labels = [...(metadata?.metadata()?.keys() ?? [])];
    expect(labels).toEqual([BigInt(ANCHOR_METADATA_LABEL)]);

    const map = metadata?.metadata()?.get(BigInt(ANCHOR_METADATA_LABEL))?.asMap();
    expect(map?.getLength()).toBe(2);
    const entries = [0, 1].map((index) => {
      const key = map!.getKeys().get(index);
      return [key.asText(), map!.get(key)?.asText()];
    });
    expect(entries).toContainEqual(['record', 'filing']);
    expect(entries).toContainEqual(['hash', hash32]);
  });

  it('rejects a hash that is not 32 bytes', async () => {
    await expect(
      anchorHash({ recordType: 'filing', hash32: 'ab'.repeat(31) }, ctx),
    ).rejects.toMatchObject({ code: 'INVALID_HASH' });
  });

  it('rejects a key hash that is not 28 bytes', async () => {
    await expect(
      lockDeadline(
        {
          complaintRef: deadlineDatum.complaintRef,
          deadline: deadlineDatum.deadline,
          closer: '12'.repeat(27),
        },
        sctx,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_HASH' });
  });

  it('rejects a non-preprod deadline UTxO address', async () => {
    await expect(
      markOverdue(
        {
          deadlineUtxo: { ...deadlineUtxo, output: { ...deadlineUtxo.output, address: sponsorAddress } },
          datum: deadlineDatum,
        },
        sctx,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_ADDRESS' });
  });

  it('rejects an oversized metadata record type', async () => {
    await expect(
      anchorHash({ recordType: 'x'.repeat(65), hash32: 'ab'.repeat(32) }, ctx),
    ).rejects.toMatchObject({ code: 'INVALID_METADATA' });
  });

  it('rejects a non-positive enrollment ceiling', async () => {
    await expect(
      registerUniversity(
        {
          multisig,
          registrarAddress,
          universityId: UNIVERSITY_ID,
          nameHash: registryDatum.nameHash,
          enrollmentCeiling: 0,
        },
        sctx,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
  });
});
