// MidnightLedger — LedgerAdapter backed by the real Midnight contract (M108).
//
// The live adapter reads public state through the Midnight indexer and sends
// writes through the circuits with the proof server. While the funded testnet
// environment is not configured (see docs/BLOCKERS.md and docs/HUMAN_TODO.md),
// every method reports that the adapter is not wired; the shared
// `ledger.contract.test.ts` suite only runs this adapter when
// `RUN_CHAIN_TESTS=1`.

import type {
  AddComplaintNoteResult,
  BuildWitnessResult,
  EnrollCommitmentResult,
  FileComplaintResult,
  GetComplaintResult,
  GetHistoryResult,
  GetLeavesResult,
  GetNationalSummaryResult,
  GetRootsResult,
  GetStatsResult,
  ListComplaintNotesResult,
  ListComplaintsResult,
  MarkEscalatedResult,
  ReopenComplaintResult,
  SupportComplaintResult,
  UpdateStatusResult,
} from '@usafe/shared';
import type { LedgerAdapter } from '../ledger.js';
import type { LedgerContractContext } from '../__contract__/mockContext.js';

export interface MidnightLedgerConfig {
  nodeUrl: string;
  indexerUrl: string;
  proofServerUrl: string;
  contractAddress: string;
}

export class MidnightLedger implements LedgerAdapter {
  constructor(private readonly config: MidnightLedgerConfig) {}

  private notWired(): never {
    throw new Error(
      'MidnightLedger is not wired to a live Midnight testnet in this environment ' +
        '(see docs/BLOCKERS.md and docs/HUMAN_TODO.md).',
    );
  }

  startNewEpoch(): Promise<{ epoch: number; root: string }> {
    return this.notWired();
  }

  enrollCommitment(): Promise<EnrollCommitmentResult> {
    return this.notWired();
  }

  buildWitness(): Promise<BuildWitnessResult> {
    return this.notWired();
  }

  getLeaves(): Promise<GetLeavesResult> {
    return this.notWired();
  }

  getRoots(): Promise<GetRootsResult> {
    return this.notWired();
  }

  fileComplaint(): Promise<FileComplaintResult> {
    return this.notWired();
  }

  supportComplaint(): Promise<SupportComplaintResult> {
    return this.notWired();
  }

  updateStatus(): Promise<UpdateStatusResult> {
    return this.notWired();
  }

  markEscalated(): Promise<MarkEscalatedResult> {
    return this.notWired();
  }

  reopenComplaint(): Promise<ReopenComplaintResult> {
    return this.notWired();
  }

  addNote(): Promise<AddComplaintNoteResult> {
    return this.notWired();
  }

  listNotes(): Promise<ListComplaintNotesResult> {
    return this.notWired();
  }

  listComplaints(): Promise<ListComplaintsResult> {
    return this.notWired();
  }

  getComplaint(): Promise<GetComplaintResult> {
    return this.notWired();
  }

  getHistory(): Promise<GetHistoryResult> {
    return this.notWired();
  }

  getStats(): Promise<GetStatsResult> {
    return this.notWired();
  }

  getNationalSummary(): Promise<GetNationalSummaryResult> {
    return this.notWired();
  }
}

/**
 * True when the env needed to run the shared contract suite against the real
 * Midnight adapter is present (node, indexer and a deployed contract).
 */
export function isMidnightConfigured(): boolean {
  return [
    process.env.MIDNIGHT_NODE_URL,
    process.env.MIDNIGHT_INDEXER_URL,
    process.env.MIDNIGHT_CONTRACT_ADDRESS,
  ].every((value) => typeof value === 'string' && value.trim() !== '');
}

/**
 * Builds a `MidnightLedger` context for the shared contract suite. Requires a
 * deployed testnet contract and funded sponsor wallet; throws with the missing
 * settings otherwise. Only called when `RUN_CHAIN_TESTS=1`.
 */
export function createMidnightLedgerContext(): LedgerContractContext {
  const nodeUrl = process.env.MIDNIGHT_NODE_URL;
  const indexerUrl = process.env.MIDNIGHT_INDEXER_URL;
  const proofServerUrl = process.env.PROOF_SERVER_URL;
  const contractAddress = process.env.MIDNIGHT_CONTRACT_ADDRESS;
  const missing = [
    ['MIDNIGHT_NODE_URL', nodeUrl],
    ['MIDNIGHT_INDEXER_URL', indexerUrl],
    ['PROOF_SERVER_URL', proofServerUrl],
    ['MIDNIGHT_CONTRACT_ADDRESS', contractAddress],
  ]
    .filter(([, value]) => value === undefined || value.trim() === '')
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`Midnight is not configured (missing ${missing.join(', ')})`);
  }
  const ledger = new MidnightLedger({
    nodeUrl: nodeUrl!,
    indexerUrl: indexerUrl!,
    proofServerUrl: proofServerUrl!,
    contractAddress: contractAddress!,
  });
  return {
    ledger,
    universityId: process.env.DEMO_UNIVERSITY_ID ?? 'moratuwa',
    cleanup: () => {},
  };
}
