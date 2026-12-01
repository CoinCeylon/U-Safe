// Evidence blob decryption and integrity checking for the university portal
// (M067).
//
// An evidence blob is the `USF1`-framed sequence of per-chunk
// `iv || ciphertext` blocks produced by @usafe/crypto `encryptFile` (1 MB
// plaintext chunks). The per-file AES-256 key arrives in the sealed payload
// manifest wrapped with the university RSA-OAEP public key. Decryption parses
// the frame chunk by chunk so memory stays flat; each chunk's GCM tag, the
// decrypted size and the encrypted blob hash from the manifest are all
// checked before the green tick.

import {
  decryptFile,
  parseEncryptedChunks,
  unwrapAesKeyBytes,
} from '@usafe/crypto';
import {
  base64ToBytes,
  bytesToHex,
  type EvidenceManifestEntry,
} from '@usafe/shared';

/** Unwraps the per-file AES key with the university RSA private key. */
export const unwrapEvidenceFileKey = async (
  wrappedKeyBase64: string,
  privateKey: CryptoKey,
): Promise<Uint8Array> =>
  unwrapAesKeyBytes(base64ToBytes(wrappedKeyBase64), privateKey);

/**
 * Parses the `USF1`-framed evidence blob (the same format the student
 * download verifies) and decrypts every chunk with the per-file key.
 * A tampered chunk fails its GCM tag.
 */
export const decryptEvidenceBlob = async (
  blob: Uint8Array,
  fileKey: Uint8Array,
  totalBytes: number,
): Promise<Uint8Array> =>
  decryptFile(parseEncryptedChunks(blob), fileKey, totalBytes);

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
  encryptedBlob: Uint8Array,
  entry: Pick<EvidenceManifestEntry, 'size' | 'hash'>,
): Promise<IntegrityResult> => {
  if (decrypted.length !== entry.size) {
    return { ok: false, reason: 'size' };
  }
  if ((await sha256Hex(encryptedBlob)) !== entry.hash.toLowerCase()) {
    return { ok: false, reason: 'hash' };
  }
  return { ok: true };
};
