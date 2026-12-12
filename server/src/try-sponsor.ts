// M092 live check: build a test anchor transaction (M091) and submit it
// through the sponsor wallet service. Prints only the transaction hash.
// Without a configured sponsor it prints a skip message.

import type { UTxO } from '@meshsdk/core';
import { anchorHash } from '@usafe/chain/cardano';
import { createSponsorService } from './cardano/sponsor.js';
import { loadConfig } from './config.js';

const makeUtxo = (address: string): UTxO => ({
  input: { txHash: 'aa'.repeat(32), outputIndex: 0 },
  output: {
    address,
    amount: [{ unit: 'lovelace', quantity: '10000000' }],
  },
});

const main = async (): Promise<void> => {
  const config = loadConfig();
  if (!config.SPONSOR_MNEMONIC) {
    console.log('sponsor is not configured');
    return;
  }
  const service = await createSponsorService({
    mnemonic: config.SPONSOR_MNEMONIC,
  });
  if (!service) {
    console.log('sponsor is not configured');
    return;
  }
  const tx = await anchorHash(
    { recordType: 'sponsor-test', hash32: 'ab'.repeat(32) },
    { changeAddress: service.address, utxos: [makeUtxo(service.address)] },
  );
  const txHash = await service.submit(tx);
  console.log(txHash);
};

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'sponsor check failed');
  process.exit(1);
});
