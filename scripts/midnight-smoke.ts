import { MockLedger } from '@usafe/chain';
import {
  DOMAIN_TAG_COMMITMENT,
  hash,
  proveMembershipMock,
} from '@usafe/crypto';
import type { ComplaintRecord } from '@usafe/shared';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../server/src/env.js';
import { openDatabase } from '../server/src/db/index.js';
import {
  createUniversity,
  getUniversity,
} from '../server/src/services/universities.js';

/**
 * Midnight smoke test (Human test 9, step 6).
 *
 * Enrolls three commitments, files a complaint, supports it twice with the same
 * secret (the count must stay 1), then supports with a second secret (count 2)
 * and prints the resulting record.
 *
 * On `CHAIN_MODE=testnet` this must run against the wired Midnight adapter
 * (proof server + funded sponsor wallet + deployed contract), which is blocked
 * in this environment (docs/BLOCKERS.md); in mock mode it runs the identical
 * flow against the mock ledger to prove the duplicate-prevention logic.
 */

const ENROLLED = 3;

async function runMockSmoke(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'usafe-smoke-'));
  const migrationsDir = fileURLToPath(
    new URL('../server/migrations', import.meta.url),
  );
  const db = openDatabase(join(dir, 'smoke.db'), migrationsDir);
  try {
    const universityId = 'smoke-university';
    if (getUniversity(db, universityId) === null) {
      createUniversity(db, {
        id: universityId,
        name: 'Smoke University',
        domain: 'smoke.ac.lk',
        enrollment_ceiling: 100,
        status: 'active',
      });
    }

    const ledger = new MockLedger(db);
    const secrets = [randomBytes(32), randomBytes(32), randomBytes(32)];
    const leafIndexes: number[] = [];
    for (const secret of secrets) {
      const commitment = Buffer.from(
        await hash(DOMAIN_TAG_COMMITMENT, secret),
      ).toString('hex');
      const receipt = await ledger.enrollCommitment({
        universityId,
        commitment,
      });
      leafIndexes.push(receipt.leafIndex);
    }

    const leaves = await ledger.getLeaves({ universityId });
    const yearMonth = new Date().toISOString().slice(0, 7);

    // File with student 0.
    const filingProof = await proveMembershipMock(
      secrets[0]!,
      leaves.commitments,
      leafIndexes[0]!,
      `file|${yearMonth}|0`,
    );
    filingProof.universityId = universityId;
    const filed = await ledger.fileComplaint({
      universityId,
      category: 'verbal',
      urgency: 'normal',
      staffInvolved: false,
      payloadHash: createHash('sha256').update('smoke').digest('hex'),
      payloadLocator: null,
      proof: filingProof,
    });

    // Support twice with student 1's secret. The second attempt is rejected as
    // a reused support nullifier.
    const support1 = await proveMembershipMock(
      secrets[1]!,
      leaves.commitments,
      leafIndexes[1]!,
      `support|${filed.id}`,
    );
    support1.universityId = universityId;
    await ledger.supportComplaint({ complaintId: filed.id, proof: support1 });

    let duplicateRejected = false;
    try {
      const support1b = await proveMembershipMock(
        secrets[1]!,
        leaves.commitments,
        leafIndexes[1]!,
        `support|${filed.id}`,
      );
      support1b.universityId = universityId;
      await ledger.supportComplaint({
        complaintId: filed.id,
        proof: support1b,
      });
    } catch {
      duplicateRejected = true;
    }

    const afterDuplicate = await ledger.getComplaint({
      viewerRole: 'ugc',
      complaintId: filed.id,
    });
    const countAfterDuplicate = (
      afterDuplicate.complaint as ComplaintRecord
    ).supportCount;

    // Support with student 2's secret.
    const support2 = await proveMembershipMock(
      secrets[2]!,
      leaves.commitments,
      leafIndexes[2]!,
      `support|${filed.id}`,
    );
    support2.universityId = universityId;
    await ledger.supportComplaint({ complaintId: filed.id, proof: support2 });

    const finalResult = await ledger.getComplaint({
      viewerRole: 'ugc',
      complaintId: filed.id,
    });
    const finalCount = (finalResult.complaint as ComplaintRecord).supportCount;

    console.log(`Enrolled students: ${ENROLLED}`);
    console.log(`Complaint id: ${filed.id}`);
    console.log(`Duplicate support rejected: ${duplicateRejected}`);
    console.log(`supportCount after two attempts by one secret: ${countAfterDuplicate}`);
    console.log(`supportCount after a second secret: ${finalCount}`);
    console.log('Final record:');
    console.log(JSON.stringify(finalResult.complaint, null, 2));

    if (!duplicateRejected || countAfterDuplicate !== 1 || finalCount !== 2) {
      throw new Error(
        `unexpected smoke result: duplicateRejected=${duplicateRejected}, ` +
          `countAfterDuplicate=${countAfterDuplicate}, finalCount=${finalCount}`,
      );
    }
    console.log(
      'Smoke OK: count stays 1 after two attempts by one secret and becomes 2 after a second secret.',
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const main = async (): Promise<void> => {
  const chainMode = process.env.CHAIN_MODE ?? 'mock';
  if (chainMode === 'testnet') {
    console.log('Midnight smoke: testnet mode');
    console.log(
      'The live flow needs the wired Midnight adapter (proof server, funded',
    );
    console.log(
      'sponsor wallet, deployed contract) — blocked in this environment.',
    );
    console.log('See docs/BLOCKERS.md and docs/HUMAN_TODO.md.');
    return;
  }
  await runMockSmoke();
};

if (
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  void main().catch((error: unknown) => {
    console.error((error as Error).message);
    process.exit(1);
  });
}
