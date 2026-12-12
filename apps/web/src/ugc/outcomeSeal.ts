// Sealing and uploading of outcome messages for UGC staff-involved cases (M080).
//
// When the UGC finishes a staff-involved complaint, the outcome is sealed
// twice:
//
// 1. With the university community key -> students can read the result.
// 2. With a fresh random key wrapped for the UGC public key -> only the UGC
//    can read it. The university never sees the outcome text for
//    staff-involved complaints.
//
// Both sealed blobs are uploaded; the ledger stores both locators
// (outcomeLocator for students, outcomeLocatorUgc for the UGC).

import {
  generateAesKey,
  importPublicKeyJwk,
  openPayload,
  sealPayload,
  type SealedPayload,
  unwrapAesKeyBytes,
  wrapKey,
} from "@usafe/crypto";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  hexToBytes,
} from "@usafe/shared";
import { sha256Hex } from "../university/evidenceCrypto";

export interface SealedOutcomePair {
  /** Community-key-sealed outcome: blob text ready to upload. */
  communityBlobText: string;
  /** Blob hash of the community-key-sealed outcome (outcomeLocator). */
  communityBlobHash: string;
  /** Plaintext hash of the outcome (outcomeHash). */
  outcomeHash: string;
  /** UGC-only-sealed outcome: blob text ready to upload. */
  ugcBlobText: string;
  /** Blob hash of the UGC-only-sealed outcome (outcomeLocatorUgc). */
  ugcBlobHash: string;
  /** The UGC-only AES key wrapped for the UGC public key (base64). */
  ugcWrappedKeyBase64: string;
}

/** Minimum outcome message length. */
export const OUTCOME_MIN_LENGTH = 20;

export const isValidOutcomeMessage = (message: string): boolean => {
  const trimmed = message.trim();
  return trimmed.length > 0 && trimmed.length <= 2000;
};

/** Serialized sealed payload blob with an optional wrapped key for the UGC. */
interface SealedPayloadBlobWithWrappedKey {
  v: 1;
  iv: string;
  ciphertext: string;
  payloadHash: string;
  wrappedKeyUgc?: string;
}

/**
 * Seals an outcome message with both the community key and a UGC-only key.
 * The UGC-only key is a fresh AES-256 key wrapped for the UGC's RSA public
 * key, so only the UGC can recover it.
 */
export const sealOutcomeDual = async (
  message: string,
  communityKey: Uint8Array,
  ugcPublicKeyJwk: JsonWebKey,
): Promise<SealedOutcomePair> => {
  const trimmed = message.trim();
  if (!isValidOutcomeMessage(trimmed)) {
    throw new Error("Write an outcome message of 1 to 2000 characters.");
  }

  // --- 1. Seal with the community key (students can read) ---
  const communitySealed: SealedPayload = await sealPayload(
    { v: 1, message: trimmed },
    communityKey,
  );
  const communityBlob = {
    v: 1,
    iv: bytesToBase64(communitySealed.iv),
    ciphertext: bytesToBase64(communitySealed.ciphertext),
    payloadHash: bytesToHex(communitySealed.payloadHash),
  } satisfies SealedPayloadBlobWithWrappedKey;
  const communityBlobText = JSON.stringify(communityBlob);
  const communityBlobHash = await sha256Hex(
    new TextEncoder().encode(communityBlobText),
  );
  const outcomeHash = bytesToHex(communitySealed.payloadHash);

  // --- 2. Seal with a UGC-only key (only UGC can read) ---
  const ugcKey = await generateAesKey();
  const ugcKeyBytes = new Uint8Array(
    await crypto.subtle.exportKey("raw", ugcKey),
  );
  const ugcSealed: SealedPayload = await sealPayload(
    { v: 1, message: trimmed },
    ugcKeyBytes,
  );
  const ugcPublicKey = await importPublicKeyJwk(ugcPublicKeyJwk);
  const ugcWrappedKey = await wrapKey(ugcKey, ugcPublicKey);
  const ugcBlob = {
    v: 1,
    iv: bytesToBase64(ugcSealed.iv),
    ciphertext: bytesToBase64(ugcSealed.ciphertext),
    payloadHash: bytesToHex(ugcSealed.payloadHash),
    wrappedKeyUgc: bytesToBase64(ugcWrappedKey),
  } satisfies SealedPayloadBlobWithWrappedKey;
  const ugcBlobText = JSON.stringify(ugcBlob);
  const ugcBlobHash = await sha256Hex(new TextEncoder().encode(ugcBlobText));

  return {
    communityBlobText,
    communityBlobHash,
    outcomeHash,
    ugcBlobText,
    ugcBlobHash,
    ugcWrappedKeyBase64: bytesToBase64(ugcWrappedKey),
  };
};

/** Uploads a sealed outcome blob; the server verifies the hash itself. */
export const uploadOutcomeBlob = async (
  token: string,
  blobHash: string,
  blobText: string,
): Promise<void> => {
  const response = await fetch(`/api/blobs?hash=${blobHash}`, {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      authorization: `Bearer ${token}`,
    },
    body: blobText,
  });
  if (!response.ok) {
    throw new Error(
      `The outcome blob was rejected (status ${response.status}).`,
    );
  }
};

/**
 * Posts the UGC status change with both outcome locators.
 */
export const postUgcStatusChange = async (
  token: string,
  complaintId: string,
  input: {
    newStatus: "pending_investigation" | "finished";
    outcomeHash: string | null;
    outcomeLocator: string | null;
    outcomeLocatorUgc: string | null;
  },
): Promise<void> => {
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/status`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        newStatus: input.newStatus,
        outcomeHash: input.outcomeHash,
        outcomeLocator: input.outcomeLocator,
        outcomeLocatorUgc: input.outcomeLocatorUgc,
      }),
    },
  );
  if (response.status === 403) {
    throw new Error("Only the UGC can change this complaint.");
  }
  if (response.status === 400) {
    throw new Error(
      "The status change was rejected: the transition must move forward and finishing requires an outcome.",
    );
  }
  if (!response.ok) {
    throw new Error(`The status change failed (status ${response.status}).`);
  }
};

/**
 * Opens a UGC-only sealed outcome blob. Returns null on any failure.
 */
export const openUgcOnlyOutcome = async (
  blobText: string,
  ugcPrivateKey: CryptoKey,
): Promise<string | null> => {
  try {
    const parsed = JSON.parse(blobText) as SealedPayloadBlobWithWrappedKey;
    if (
      parsed.v !== 1 ||
      typeof parsed.iv !== "string" ||
      typeof parsed.ciphertext !== "string" ||
      typeof parsed.payloadHash !== "string"
    ) {
      return null;
    }
    if (parsed.wrappedKeyUgc === undefined) {
      return null;
    }

    const wrappedKey = base64ToBytes(parsed.wrappedKeyUgc);
    const ugcKey = await unwrapAesKeyBytes(wrappedKey, ugcPrivateKey);

    const sealed: SealedPayload = {
      iv: base64ToBytes(parsed.iv),
      ciphertext: base64ToBytes(parsed.ciphertext),
      payloadHash: hexToBytes(parsed.payloadHash),
    };

    const payload = (await openPayload(sealed, ugcKey)) as {
      message?: unknown;
    };
    return typeof payload.message === "string" ? payload.message : null;
  } catch {
    return null;
  }
};
