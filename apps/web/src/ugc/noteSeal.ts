// Sealing a UGC note for the university community (M079).
//
// The note plaintext is `{v: 1, message}`, the same shape as an outcome, so
// students and university staff can open it with the community key they
// already hold. The server stores only the blob hash.

import { sealPayload, type SealedPayload } from '@usafe/crypto';
import { serializeSealedPayloadBlob } from '@usafe/shared';
import { sha256Hex } from '../university/evidenceCrypto';

export const NOTE_MAX_LENGTH = 2000;

export interface SealedNote {
  blobText: string;
  blobHash: string;
}

export const isValidNoteMessage = (message: string): boolean => {
  const trimmed = message.trim();
  return trimmed.length > 0 && trimmed.length <= NOTE_MAX_LENGTH;
};

export const sealNote = async (
  message: string,
  communityKey: Uint8Array,
): Promise<SealedNote> => {
  const sealed: SealedPayload = await sealPayload(
    { v: 1, message: message.trim() },
    communityKey,
  );
  const blobText = serializeSealedPayloadBlob(
    sealed.iv,
    sealed.ciphertext,
    sealed.payloadHash,
  );
  return {
    blobText,
    blobHash: await sha256Hex(new TextEncoder().encode(blobText)),
  };
};

export const uploadNoteBlob = async (
  token: string,
  sealed: SealedNote,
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
    throw new Error(`The note blob was rejected (status ${response.status}).`);
  }
};

export const postComplaintNote = async (
  token: string,
  complaintId: string,
  sealedBlobHash: string,
): Promise<void> => {
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/notes`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sealedBlobHash }),
    },
  );
  if (!response.ok) {
    throw new Error(`The note was rejected (status ${response.status}).`);
  }
};

export const postReopen = async (
  token: string,
  complaintId: string,
): Promise<void> => {
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/reopen`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    },
  );
  if (response.status === 403) {
    throw new Error('Only the UGC can reopen a complaint.');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    const detail =
      body !== null && typeof body.error === 'string' ? body.error : '';
    throw new Error(
      detail === ''
        ? `Reopen failed (status ${response.status}).`
        : detail,
    );
  }
};
