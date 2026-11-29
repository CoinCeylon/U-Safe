// Evidence blob decryption and integrity checking for the university portal
// (M067).
//
// An evidence blob is the raw concatenation of the per-chunk
// `iv || ciphertext` blocks produced by @usafe/crypto `encryptFile` (1 MB
// plaintext chunks, so every encrypted chunk except the last is exactly
// FILE_CHUNK_BYTES + GCM_IV_SIZE + GCM_TAG_SIZE bytes). The per-file AES-256
// key arrives in the sealed payload manifest wrapped with the university
// RSA-OAEP public key. Decryption walks the blob chunk by chunk so memory
// stays flat, then the plaintext SHA-256 is checked against the manifest.

import {
  decryptBytes,
  FILE_CHUNK_BYTES,
  GCM_IV_SIZE,
  GCM_TAG_SIZE,
  unwrapAesKeyBytes,
} from '@usafe/crypto';
import {
  base64ToBytes,
  bytesToHex,
  type EvidenceManifestEntry,
} from '@usafe/shared';

/** Encrypted size of one full evidence chunk (plaintext + IV + GCM tag). */
export const EVIDENCE_BLOB_CHUNK_BYTES =
  FILE_CHUNK_BYTES + GCM_IV_SIZE + GCM_TAG_SIZE;

/** Unwraps the per-file AES key with the university RSA private key. */
export const unwrapEvidenceFileKey = async (
  wrappedKeyBase64: string,
  privateKey: CryptoKey,
): Promise<Uint8Array> =>
  unwrapAesKeyBytes(base64ToBytes(wrappedKeyBase64), privateKey);

/**
 * Decrypts an evidence blob chunk by chunk with the per-file key. Verifies
 * each chunk's GCM tag; a tampered chunk throws.
 */
export const decryptEvidenceBlob = async (
  blob: Uint8Array,
  fileKey: Uint8Array,
): Promise<Uint8Array> => {
  const parts: Uint8Array[] = [];
  for (let offset = 0; offset < blob.length; offset += EVIDENCE_BLOB_CHUNK_BYTES) {
    const end = Math.min(offset + EVIDENCE_BLOB_CHUNK_BYTES, blob.length);
    parts.push(await decryptBytes(blob.subarray(offset, end), fileKey));
  }

  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const plain = new Uint8Array(total);
  let written = 0;
  for (const part of parts) {
    plain.set(part, written);
    written += part.length;
  }
  return plain;
};

/** SHA-256 of arbitrary bytes as lowercase hex. */
export const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    bytes as unknown as BufferSource,
  );
  return bytesToHex(new Uint8Array(digest));
};

export type IntegrityResult =
  | { ok: true }
  | { ok: false; reason: 'size' | 'hash' };

/**
 * Compares decrypted evidence against its manifest entry. Any mismatch means
 * the blob or the manifest was tampered with and the UI must show a red
 * integrity warning instead of the file.
 */
export const verifyEvidenceIntegrity = async (
  decrypted: Uint8Array,
  entry: Pick<EvidenceManifestEntry, 'size' | 'sha256'>,
): Promise<IntegrityResult> => {
  if (decrypted.length !== entry.size) {
    return { ok: false, reason: 'size' };
  }
  if ((await sha256Hex(decrypted)) !== entry.sha256.toLowerCase()) {
    return { ok: false, reason: 'hash' };
  }
  return { ok: true };
};
