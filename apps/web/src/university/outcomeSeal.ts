// Sealing and uploading of outcome messages (M068).
//
// When a university finishes a complaint, the portal seals the outcome text
// with the community key (so every enrolled student can read it), uploads the
// sealed document as a blob and hands the ledger the plaintext hash plus the
// blob locator. The outcome plaintext is `{v: 1, message}`.

import { sealPayload, type SealedPayload } from '@usafe/crypto';
import {
  bytesToHex,
  serializeSealedPayloadBlob,
} from '@usafe/shared';
import { sha256Hex } from './evidenceCrypto';

export interface SealedOutcome {
  /** JSON blob document, ready to upload as the request body. */
  blobText: string;
  /** SHA-256 hex of the outcome plaintext — the ledger's outcomeHash. */
  outcomeHash: string;
  /** SHA-256 hex of the blob document — its locator in the blob store. */
  blobHash: string;
}

/** Minimum outcome message length required by M068. */
export const OUTCOME_MIN_LENGTH = 20;

export const isValidOutcomeMessage = (message: string): boolean =>
  message.trim().length >= OUTCOME_MIN_LENGTH;

export const sealOutcome = async (
  message: string,
  communityKey: Uint8Array,
): Promise<SealedOutcome> => {
  const sealed: SealedPayload = await sealPayload({ v: 1, message }, communityKey);
  const blobText = serializeSealedPayloadBlob(
    sealed.iv,
    sealed.ciphertext,
    sealed.payloadHash,
  );
  return {
    blobText,
    outcomeHash: bytesToHex(sealed.payloadHash),
    blobHash: await sha256Hex(new TextEncoder().encode(blobText)),
  };
};

/** Uploads the sealed outcome blob; the server verifies the hash itself. */
export const uploadOutcomeBlob = async (
  token: string,
  sealed: SealedOutcome,
): Promise<void> => {
  const response = await fetch(`/api/blobs?hash=${sealed.blobHash}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream',
      authorization: `Bearer ${token}`,
    },
    body: sealed.blobText,
  });
  if (!response.ok) {
    throw new Error(
      `The outcome blob was rejected (status ${response.status}).`,
    );
  }
};

/**
 * Posts the status change. `outcomeHash`/`outcomeLocator` must be set when
 * finishing (sealed outcome uploaded first).
 */
export const postStatusChange = async (
  token: string,
  complaintId: string,
  input: {
    newStatus: 'pending_investigation' | 'finished';
    outcomeHash: string | null;
    outcomeLocator: string | null;
  },
): Promise<void> => {
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/status`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        newStatus: input.newStatus,
        outcomeHash: input.outcomeHash,
        outcomeLocator: input.outcomeLocator,
      }),
    },
  );
  if (response.status === 403) {
    throw new Error(
      'The university is not allowed to change this complaint (the UGC owns it).',
    );
  }
  if (response.status === 400) {
    throw new Error(
      'The status change was rejected: the transition must move forward and finishing requires an outcome.',
    );
  }
  if (!response.ok) {
    throw new Error(`The status change failed (status ${response.status}).`);
  }
};
