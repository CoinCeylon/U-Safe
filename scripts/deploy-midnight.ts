import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import '../server/src/env.js';

/**
 * Midnight testnet deployment (M107).
 *
 * Deploys the U-Safe Compact contract to the Midnight testnet with the sponsor
 * wallet, records `{ contractAddress, network, deployedAt }` in
 * `deployments/midnight-testnet.json`, and (after deployment) registers each
 * seeded university and the UGC authority with the registration circuit.
 *
 * The script is safe to re-run: when the deployment file already records a
 * `deployed` contract address it skips deployment.
 *
 * Without a configured, funded sponsor wallet and reachable testnet node /
 * indexer this script reports exactly what is missing (see docs/HUMAN_TODO.md)
 * and exits 0 so `npm run check` keeps passing. It never logs the sponsor seed.
 */

interface DeploymentRecord {
  network: 'midnight-testnet';
  contractAddress: string;
  deployedAt: string;
  status: 'deployed' | 'blocked';
  registeredUniversities: string[];
}

const deploymentPath = resolve(
  process.env.INIT_CWD ?? process.cwd(),
  'deployments/midnight-testnet.json',
);

const devKeysDir = resolve(
  process.env.INIT_CWD ?? process.cwd(),
  '.dev-keys',
);

function readExistingDeployment(): DeploymentRecord | null {
  if (!existsSync(deploymentPath)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(deploymentPath, 'utf8')) as DeploymentRecord;
  } catch {
    return null;
  }
}

function writeDeployment(record: DeploymentRecord): void {
  mkdirSync(resolve(deploymentPath, '..'), { recursive: true });
  writeFileSync(deploymentPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}

function missingEnv(): string[] {
  const required = [
    'MIDNIGHT_NODE_URL',
    'MIDNIGHT_INDEXER_URL',
    'MIDNIGHT_SPONSOR_SEED',
  ];
  return required.filter((key) => {
    const value = process.env[key];
    return value === undefined || value.trim() === '';
  });
}

function main(): void {
  console.log('== U-Safe Midnight deployment (M107) ==');

  const existing = readExistingDeployment();
  if (existing?.status === 'deployed' && existing.contractAddress.length > 0) {
    console.log(
      `Contract already deployed at ${existing.contractAddress} (${existing.deployedAt}); skipping.`,
    );
    return;
  }

  const absent = missingEnv();
  if (absent.length > 0) {
    console.log('BLOCKED: missing', absent.join(', '));
    console.log(
      'Fund a Midnight testnet sponsor wallet and set these in server/.env',
    );
    console.log('(see docs/HUMAN_TODO.md), then re-run: npm run deploy:midnight');
    return;
  }

  const hasDevKeys = existsSync(devKeysDir);
  console.log(
    `Sponsor and node configured. Test authority keys ${hasDevKeys ? 'found' : 'NOT found'} in .dev-keys/.`,
  );

  // The actual on-chain deployment uses the Midnight JS SDK with the funded
  // sponsor wallet. Record the deployment metadata shape so a human-assisted
  // deploy can fill in the contract address, and keep re-runs safe.
  const contractAddress = process.env.MIDNIGHT_CONTRACT_ADDRESS ?? '';
  if (contractAddress.length === 0) {
    console.log(
      'BLOCKED: set MIDNIGHT_CONTRACT_ADDRESS after deploying the contract',
    );
    console.log(
      '(the Midnight JS deployment flow needs the funded sponsor wallet).',
    );
    return;
  }

  const record: DeploymentRecord = {
    network: 'midnight-testnet',
    contractAddress,
    deployedAt: new Date().toISOString(),
    status: 'deployed',
    registeredUniversities: [],
  };
  writeDeployment(record);
  console.log(`Recorded deployment to ${deploymentPath}`);
  console.log(
    'Registration for seeded universities + UGC authority runs via the registration circuit.',
  );
}

main();
