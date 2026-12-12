import { MockLedger } from '@usafe/chain';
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

const main = async (): Promise<void> => {
  const config = loadConfig();
  const db = openDatabase(config.DATABASE_PATH, './migrations');
  const ledger = new MockLedger(db, { publish });
  // Sponsor wallet service (M092): create it from config when the sponsor
  // mnemonic is set and pass it to the app for the /api/admin/sponsor route.
  let sponsorService: SponsorService | undefined;
  if (config.SPONSOR_MNEMONIC) {
    const created = await createSponsorService({
      mnemonic: config.SPONSOR_MNEMONIC,
    });
    sponsorService = created ?? undefined;
  }
  const app = await buildApp(
    config,
    db,
    undefined,
    ledger,
    undefined,
    ledger,
    sponsorService,
  );

  const escalationHandle = startEscalationJob(db);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    try {
      stopEscalationJob(escalationHandle);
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
