// Opening sealed complaint content with the shared UGC private key (M078).
//
// Two payload kinds exist (see lib/sealedEnvelope.ts):
//
// - "community": normal complaints. The community key copy wrapped for the
//   UGC public key is fetched from the UGC route, unwrapped in the browser
//   with the UGC private key, and used to open the envelope.
// - "ugc-only": staff-involved complaints. The per-complaint AES key rides
//   inside the envelope wrapped for the UGC public key; unwrapping it with
//   the UGC private key is the only way to open the payload.
//
// The server never sees either key: every unwrap happens after the wrapped
// bytes reach the browser, and only the blob hash travels back and forth.

import {
  unwrapAesKeyBytes,
  openPayload,
  type SealedPayload,
} from '@usafe/crypto';
import {
  base64ToBytes,
  bytesToHex,
  parseSealedPayloadBlob,
  type ComplaintPayload,
} from '@usafe/shared';
import {
  envelopeWrappedKey,
  openCommunityEnvelope,
  openSealedEnvelope,
  parseSealedEnvelope,
} from '../lib/sealedEnvelope';

/** Input shared by every open call. Fetchers are injected for testability. */
export interface OpenUgcPayloadInput {
  /** `ownerRole` from the complaint record. */
  ownerRole: string;
  universityId: string;
  /** Blob locator (hash) of the sealed payload envelope, or null. */
  payloadLocator: string | null;
  /** The shared UGC private key, loaded in this tab. */
  privateKey: CryptoKey;
  /** Returns the base64 community key copy wrapped for the UGC. */
  fetchCommunityKeyWrapped: (universityId: string) => Promise<string>;
  /** Returns the raw bytes of a blob by its hash. */
  fetchBlob: (hash: string) => Promise<Uint8Array>;
}

const isComplaintPayload = (value: unknown): value is ComplaintPayload => {
  const candidate = value as Partial<ComplaintPayload>;
  return (
    typeof candidate.description === 'string' &&
    Array.isArray(candidate.evidence)
  );
};

export interface OpenedUgcPayload {
  payload: ComplaintPayload;
  /**
   * The community key when the payload was community-sealed (normal
   * complaints), or null for UGC-only payloads. The outcome message of a
   * finished complaint is sealed with the community key (M068), so readers
   * of normal complaints reuse this key for it.
   */
  communityKey: Uint8Array | null;
}

/**
 * Opens a complaint's sealed payload with the UGC private key. Throws when
 * the record carries no locator, when the envelope kind does not match the
 * owner role, or when any decrypt/verify step fails.
 */
export const openUgcComplaintPayload = async (
  input: OpenUgcPayloadInput,
): Promise<OpenedUgcPayload> => {
  const { ownerRole, universityId, payloadLocator, privateKey } = input;
  if (payloadLocator === null || payloadLocator === '') {
    throw new Error('no encrypted payload was uploaded for this complaint');
  }

  const bytes = await input.fetchBlob(payloadLocator);

  let payload: unknown;
  let communityKey: Uint8Array | null = null;
  if (ownerRole === 'ugc') {
    // Staff-involved: the per-complaint key is wrapped for the UGC inside
    // the envelope itself.
    const envelope = parseSealedEnvelope(bytes);
    if (envelope.kind !== 'ugc-only') {
      throw new Error('this complaint is not sealed for the UGC only');
    }
    const ugcOnlyKey = await unwrapAesKeyBytes(
      envelopeWrappedKey(envelope),
      privateKey,
    );
    payload = await openSealedEnvelope(envelope, ugcOnlyKey);
  } else {
    // Normal complaint: unwrap the community key, then open the envelope.
    const wrapped = await input.fetchCommunityKeyWrapped(universityId);
    communityKey = await unwrapAesKeyBytes(base64ToBytes(wrapped), privateKey);
    payload = await openCommunityEnvelope(bytes, communityKey);
  }

  if (!isComplaintPayload(payload)) {
    throw new Error('the decrypted payload has an unexpected format');
  }
  return { payload, communityKey };
};

export interface OpenUgcOutcomeInput {
  outcomeLocator: string | null;
  /** Ledger-stored plaintext hash of the outcome, for verification. */
  outcomeHash: string | null;
  /** Community key bytes, or null when only the UGC copy exists. */
  communityKey: Uint8Array | null;
  fetchBlobText: (hash: string) => Promise<string>;
}

/**
 * Opens the sealed outcome message of a finished complaint. The outcome is
 * sealed with the community key (M068), so it is only readable when the
 * caller holds that key; otherwise null means "recorded but not readable
 * here". Any decrypt or hash failure resolves to null — the UI falls back to
 * the plain "Outcome recorded." note.
 */
export const openUgcOutcome = async (
  input: OpenUgcOutcomeInput,
): Promise<string | null> => {
  const { outcomeLocator, outcomeHash, communityKey } = input;
  if (outcomeLocator === null || outcomeLocator === '') {
    return null;
  }
  if (communityKey === null) {
    return null;
  }

  try {
    const sealed: SealedPayload = parseSealedPayloadBlob(
      await input.fetchBlobText(outcomeLocator),
    );
    const payload = (await openPayload(sealed, communityKey)) as {
      message?: unknown;
    };
    if (typeof payload.message !== 'string') {
      return null;
    }
    if (
      outcomeHash !== null &&
      outcomeHash !== '' &&
      bytesToHex(sealed.payloadHash) !== outcomeHash
    ) {
      return null;
    }
    return payload.message;
  } catch {
    return null;
  }
};
