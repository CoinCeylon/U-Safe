import { createLedger } from '@usafe/chain';
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { openDatabase } from './db/index.js';
import {
  startEscalationJob,
  stopEscalationJob,
} from './services/escalation.js';
import { publish } from './services/events.js';
import { createSponsorService } from './cardano/sponsor.js';
import type { SponsorService } from './cardano/sponsor.js';
import { createAnchorRepository } from './cardano/anchors.js';
import { createAnchorWorker } from './cardano/anchorWorker.js';
import { createAnchorHooks } from './cardano/anchorHooks.js';
import { reconcileAnchors } from './cardano/reconcile.js';
import { anchorHash } from '@usafe/chain/cardano';
import type { AnchorKind } from './cardano/anchors.js';

const main = async (): Promise<void> => {
  const config = loadConfig();
  const db = openDatabase(config.DATABASE_PATH, './migrations');
  const ledger =
    config.CHAIN_MODE === 'mock'
      ? createLedger({ mode: 'mock', db, publish })
      : createLedger({
          mode: 'testnet',
          midnight: {
            nodeUrl: config.MIDNIGHT_NODE_URL ?? '',
            indexerUrl: config.MIDNIGHT_INDEXER_URL ?? '',
            proofServerUrl: config.PROOF_SERVER_URL ?? '',
            contractAddress: config.MIDNIGHT_CONTRACT_ADDRESS ?? '',
          },
        });
  // Sponsor wallet service (M092): create it from config when the sponsor
  // mnemonic is set and pass it to the app for the /api/admin/sponsor route.
  let sponsorService: SponsorService | undefined;
  if (config.SPONSOR_MNEMONIC) {
    const created = await createSponsorService({
      mnemonic: config.SPONSOR_MNEMONIC,
    });
    sponsorService = created ?? undefined;
  }
  const anchorRepo = sponsorService ? createAnchorRepository(db) : null;
  const anchorHooks = createAnchorHooks(anchorRepo);
  const app = await buildApp(
    config,
    db,
    undefined,
    ledger,
    undefined,
    ledger,
    sponsorService,
    anchorHooks,
  );

  // Anchor worker (M093): start only when the sponsor wallet service exists
  // (so mock mode and tests are unaffected). Uses real sponsor UTxOs and
  // provider confirmation checks (no fake inputs).
  let anchorWorker: ReturnType<typeof createAnchorWorker> | undefined;
  if (sponsorService && anchorRepo) {
    const sponsorAddress = sponsorService.address;
    const buildAnchorTx = async (
      kind: AnchorKind,
      refHash: string,
    ): Promise<string> => {
      const recordType = kind === 'filing' ? 'filing' : 'status';
      const utxos = await sponsorService.getUtxos();
      if (utxos.length === 0) {
        throw new Error('sponsor wallet has no UTxOs available for anchoring');
      }
      return anchorHash(
        { recordType, hash32: refHash },
        { changeAddress: sponsorAddress, utxos },
      );
    };
    anchorWorker = createAnchorWorker({
      repo: anchorRepo,
      build: buildAnchorTx,
      submit: (tx) => sponsorService.submit(tx),
      getConfirmations: (txHash) => sponsorService.getConfirmations(txHash),
      clock: () => Date.now(),
    });
    anchorWorker.start();
  }

  // The mock escalation job updates the mock SQLite tables directly. In
  // testnet mode the real chain is the source of truth (M110+).
  const escalationHandle =
    config.CHAIN_MODE === 'mock' ? startEscalationJob(db) : undefined;

  // M115: reconciliation every 5 minutes (report only; never auto-fix).
  const reconcileHandle = setInterval(() => {
    void reconcileAnchors(db).catch(() => {});
  }, 5 * 60 * 1000);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    try {
      if (escalationHandle) stopEscalationJob(escalationHandle);
      clearInterval(reconcileHandle);
      anchorWorker?.stop();
      await app.close();
      db.close();
      process.exit(0);
    } catch (error) {
      app.log.error(error);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await app.listen({
    port: config.PORT,
    host: config.HOST,
    // Suppress Fastify's "Server listening at <address>" line: it contains
    // the bound address, and startup logs may carry no fields.
    listenTextResolver: () => '',
  });
  // No startup fields are logged (AGENT.md section 4): the health endpoint
  // reports the chain mode to clients without writing it to the log.
  app.log.info('server started');
};

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
