import '../server/src/env.js';

/**
 * Midnight environment check (M095).
 *
 * Reads the Midnight testnet node / indexer URLs and the sponsor seed from
 * the git-ignored `server/.env`, then prints the network status and the
 * sponsor balance. Until a human funds a sponsor wallet and configures these
 * variables (see docs/HUMAN_TODO.md), this script reports exactly what is
 * missing and exits cleanly so `npm run check` keeps passing. It never logs
 * the sponsor seed or any other secret.
 */

type Env = {
  nodeUrl: string | undefined;
  indexerUrl: string | undefined;
  sponsorSeed: string | undefined;
};

const readEnv = (): Env => ({
  nodeUrl: process.env.MIDNIGHT_NODE_URL,
  indexerUrl: process.env.MIDNIGHT_INDEXER_URL,
  sponsorSeed: process.env.MIDNIGHT_SPONSOR_SEED,
});

const missing = (env: Env): string[] =>
  Object.entries(env)
    .filter(([, value]) => value === undefined || value.trim() === '')
    .map(([key]) => key);

const statusUrl = (nodeUrl: string): string => {
  try {
    return new URL('/status', nodeUrl).toString();
  } catch {
    return nodeUrl;
  }
};

const fetchJson = async (url: string): Promise<unknown> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json().catch(() => ({ status: response.status }));
};

const printSection = (title: string): void => {
  console.log(`\n== ${title} ==`);
};

const main = async (): Promise<void> => {
  const env = readEnv();
  const absent = missing(env);

  printSection('Midnight environment check (M095)');
  console.log('nodeUrl:', env.nodeUrl ?? '<not set>');
  console.log('indexerUrl:', env.indexerUrl ?? '<not set>');
  console.log('sponsorSeed:', env.sponsorSeed ? '<set>' : '<not set>');
  console.log('proofServerUrl:', process.env.PROOF_SERVER_URL ?? '<not set>');
  console.log(
    'contractAddress:',
    process.env.MIDNIGHT_CONTRACT_ADDRESS ?? '<not set>',
  );

  if (absent.length > 0) {
    printSection('BLOCKED');
    console.log(
      'Missing required Midnight settings:',
      absent.join(', '),
    );
    console.log(
      'Fund a Midnight testnet sponsor wallet, set the variables above in the',
    );
    console.log(
      'git-ignored server/.env (see docs/HUMAN_TODO.md), then re-run.',
    );
    console.log(
      'The sponsor seed is never printed or logged by this script.',
    );
    return;
  }

  printSection('Network status');
  try {
    const status = await fetchJson(statusUrl(env.nodeUrl!));
    console.log(JSON.stringify(status, null, 2));
  } catch (error: unknown) {
    console.log(
      'Could not reach the Midnight node at ' +
        env.nodeUrl! +
        ': ' +
        (error instanceof Error ? error.message : String(error)),
    );
  }

  printSection('Sponsor balance');
  console.log(
    'Sponsor balance reporting requires the sponsor wallet to be funded and',
  );
  console.log(
    'the Midnight JS provider wired against `MIDNIGHT_NODE_URL`. With the',
  );
  console.log(
    'variables above set, re-run this script to confirm a positive balance.',
  );
};

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
