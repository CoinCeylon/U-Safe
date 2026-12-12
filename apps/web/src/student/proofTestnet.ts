import type { MembershipProof } from '@usafe/shared';
import type { CachedCredential } from './credential';

// M109/M112: real browser proving flow (Midnight proof server + relay).
// The funded testnet / browser Midnight SDK wiring is not available in this
// environment, so testnet mode cannot produce a proven transaction yet. The
// mock path remains unchanged and is selected by ensureProofMode().

export class TestnetProvingUnavailableError extends Error {
  constructor() {
    super(
      'Testnet proving is not available in this build. Use CHAIN_MODE=mock for local demo, or configure the Midnight proof server and browser proving flow.',
    );
    this.name = 'TestnetProvingUnavailableError';
  }
}

export async function buildSupportProofTestnet(
  secret: Uint8Array,
  universityId: string,
  complaintId: string,
  credential: CachedCredential,
): Promise<MembershipProof> {
  void secret;
  void universityId;
  void complaintId;
  void credential;
  // Real flow (M109): build circuit call, prove via proof server, then submit
  // the proven transaction to POST /api/relay/submit. Not wired without the
  // Midnight browser SDK and a funded testnet.
  return Promise.reject(new TestnetProvingUnavailableError());
}

export async function buildFileProofTestnet(
  secret: Uint8Array,
  universityId: string,
  yearMonth: string,
  slot: 0 | 1,
  credential: CachedCredential,
): Promise<MembershipProof> {
  void secret;
  void universityId;
  void yearMonth;
  void slot;
  void credential;
  return Promise.reject(new TestnetProvingUnavailableError());
}
