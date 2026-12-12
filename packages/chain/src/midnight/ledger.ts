// MidnightLedger — LedgerAdapter backed by the real Midnight contract (M108).
//
// The live adapter reads public state through the Midnight indexer and sends
// writes through the circuits with the proof server. While the funded testnet
// environment is not configured (see docs/BLOCKERS.md and docs/HUMAN_TODO.md),
// every method reports that the adapter is not wired; the shared
// `ledger.contract.test.ts` suite only runs this adapter when
// `RUN_CHAIN_TESTS=1`.

import type {
  AddComplaintNoteInput,
  AddComplaintNoteResult,
  BuildWitnessInput,
  BuildWitnessResult,
  EnrollCommitmentInput,
  EnrollCommitmentResult,
  FileComplaintInput,
  FileComplaintResult,
  GetComplaintInput,
  GetComplaintResult,
  GetHistoryInput,
  GetHistoryResult,
  GetLeavesInput,
  GetLeavesResult,
  GetNationalSummaryResult,
  GetRootsInput,
  GetRootsResult,
  GetStatsInput,
  GetStatsResult,
  ListComplaintNotesInput,
  ListComplaintNotesResult,
  ListComplaintsFilter,
  ListComplaintsResult,
  MarkEscalatedInput,
  MarkEscalatedResult,
  MembershipProof,
  ReopenComplaintInput,
  ReopenComplaintResult,
  SupportComplaintInput,
  SupportComplaintResult,
  UpdateStatusInput,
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
    void this.config;
    throw new Error(
      'MidnightLedger is not wired to a live Midnight testnet in this environment ' +
        '(see docs/BLOCKERS.md and docs/HUMAN_TODO.md).',
    );
  }

  startNewEpoch(universityId: string): Promise<{ epoch: number; root: string }> {
    void universityId;
    return this.notWired();
  }

  enrollCommitment(input: EnrollCommitmentInput): Promise<EnrollCommitmentResult> {
    void input;
    return this.notWired();
  }

  buildWitness(input: BuildWitnessInput): Promise<BuildWitnessResult> {
    void input;
    return this.notWired();
  }

  getLeaves(input: GetLeavesInput): Promise<GetLeavesResult> {
    void input;
    return this.notWired();
  }

  getRoots(input: GetRootsInput): Promise<GetRootsResult> {
    void input;
    return this.notWired();
  }

  fileComplaint(input: FileComplaintInput): Promise<FileComplaintResult> {
    void input;
    return this.notWired();
  }

  supportComplaint(input: SupportComplaintInput): Promise<SupportComplaintResult> {
    void input;
    return this.notWired();
  }

  updateStatus(input: UpdateStatusInput): Promise<UpdateStatusResult> {
    void input;
    return this.notWired();
  }

  markEscalated(input: MarkEscalatedInput): Promise<MarkEscalatedResult> {
    void input;
    return this.notWired();
  }

  reopenComplaint(input: ReopenComplaintInput): Promise<ReopenComplaintResult> {
    void input;
    return this.notWired();
  }

  addNote(input: AddComplaintNoteInput): Promise<AddComplaintNoteResult> {
    void input;
    return this.notWired();
  }

  listNotes(input: ListComplaintNotesInput): Promise<ListComplaintNotesResult> {
    void input;
    return this.notWired();
  }

  listComplaints(input: ListComplaintsFilter): Promise<ListComplaintsResult> {
    void input;
    return this.notWired();
  }

  getComplaint(input: GetComplaintInput): Promise<GetComplaintResult> {
    void input;
    return this.notWired();
  }

  getHistory(input: GetHistoryInput): Promise<GetHistoryResult> {
    void input;
    return this.notWired();
  }

  getStats(input: GetStatsInput): Promise<GetStatsResult> {
    void input;
    return this.notWired();
  }

  getNationalSummary(): Promise<GetNationalSummaryResult> {
    return this.notWired();
  }

  // Server hooks call these names (mock-mode proof verification). Real
  // Midnight proof verification is wired in M112; until then testnet mode
  // cannot accept mock proofs.
  verifyMembershipMock(proof: MembershipProof): Promise<boolean> {
    void proof;
    return Promise.resolve(false);
  }

  verifyEnrollmentProof(proof: unknown): Promise<boolean> {
    void proof;
    return Promise.resolve(false);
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
