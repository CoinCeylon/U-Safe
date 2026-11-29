import { describe, expect, it } from 'vitest';
import {
  encryptFile,
  generateRoleKeyPair,
  wrapAesKeyBytes,
  type EncryptedChunk,
} from '@usafe/crypto';
import { bytesToBase64 } from '@usafe/shared';
import {
  decryptEvidenceBlob,
  EVIDENCE_BLOB_CHUNK_BYTES,
  sha256Hex,
  unwrapEvidenceFileKey,
  verifyEvidenceIntegrity,
} from './evidenceCrypto';

const FILE_CHUNK_BYTES = 1024 * 1024;
const GCM_OVERHEAD_BYTES = 12 + 16;

// getRandomValues is capped at 65,536 bytes per call.
const randomBytes = (length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += 65_536) {
    crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + 65_536, length)));
  }
  return bytes;
};

const fakeFile = (bytes: Uint8Array) => ({
  size: bytes.length,
  slice: (start: number, end: number) => ({
    arrayBuffer: () => Promise.resolve(bytes.slice(start, end).buffer),
  }),
});

const concat = (parts: readonly Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};

describe('evidence decryption and integrity (M067)', () => {
  it(
    'unwraps the file key, decrypts a multi-chunk blob and verifies the hash',
    async () => {
      const pair = await generateRoleKeyPair();
      // 2.5 MB forces three 1 MB chunks.
      const plain = randomBytes(FILE_CHUNK_BYTES * 2 + 500_000);
      const { chunks, key, totalBytes } = await encryptFile(fakeFile(plain));
      expect(chunks).toHaveLength(3);

      const blob = concat(chunks.map((chunk: EncryptedChunk) => chunk.data));
      const wrappedKey = bytesToBase64(
        await wrapAesKeyBytes(key, pair.publicKey),
      );

      const fileKey = await unwrapEvidenceFileKey(wrappedKey, pair.privateKey);
      expect(Array.from(fileKey)).toEqual(Array.from(key));

      const decrypted = await decryptEvidenceBlob(blob, fileKey);
      expect(decrypted.length).toBe(totalBytes);
      expect(Array.from(decrypted)).toEqual(Array.from(plain));

      const entry = {
        size: totalBytes,
        sha256: await sha256Hex(plain),
      };
      expect(await verifyEvidenceIntegrity(decrypted, entry)).toEqual({
        ok: true,
      });
    },
  );

  it('handles a file whose size is an exact chunk multiple', async () => {
    const pair = await generateRoleKeyPair();
    const plain = randomBytes(FILE_CHUNK_BYTES * 2);
    const { chunks, key } = await encryptFile(fakeFile(plain));

    const blob = concat(chunks.map((chunk: EncryptedChunk) => chunk.data));
    expect(blob.length).toBe(EVIDENCE_BLOB_CHUNK_BYTES * 2);

    const fileKey = await unwrapEvidenceFileKey(
      bytesToBase64(await wrapAesKeyBytes(key, pair.publicKey)),
      pair.privateKey,
    );
    const decrypted = await decryptEvidenceBlob(blob, fileKey);
    expect(Array.from(decrypted)).toEqual(Array.from(plain));
  });

  it('rejects a tampered blob so the UI shows the red warning', async () => {
    const pair = await generateRoleKeyPair();
    const plain = crypto.getRandomValues(new Uint8Array(1000));
    const { chunks, key } = await encryptFile(fakeFile(plain));
    const blob = concat(chunks.map((chunk: EncryptedChunk) => chunk.data));

    // Flip one ciphertext byte in the middle of the blob.
    const tampered = new Uint8Array(blob);
    const mid = Math.floor(tampered.length / 2);
    tampered[mid] = (tampered[mid] ?? 0) ^ 0xff;

    const fileKey = await unwrapEvidenceFileKey(
      bytesToBase64(await wrapAesKeyBytes(key, pair.publicKey)),
      pair.privateKey,
    );
    await expect(decryptEvidenceBlob(tampered, fileKey)).rejects.toThrow();
  });

  it('flags a manifest hash and size mismatch as failed integrity', async () => {
    const plain = crypto.getRandomValues(new Uint8Array(64));
    const entry = { size: 64, sha256: await sha256Hex(plain) };

    expect(await verifyEvidenceIntegrity(plain, entry)).toEqual({ ok: true });
    expect(await verifyEvidenceIntegrity(plain, { ...entry, size: 65 })).toEqual(
      { ok: false, reason: 'size' },
    );
    expect(
      await verifyEvidenceIntegrity(plain, {
        size: 64,
        sha256: await sha256Hex(new Uint8Array(64)),
      }),
    ).toEqual({ ok: false, reason: 'hash' });
  });

  it('uses 1 MB + IV + GCM tag as the encrypted chunk size', () => {
    expect(EVIDENCE_BLOB_CHUNK_BYTES).toBe(
      FILE_CHUNK_BYTES + GCM_OVERHEAD_BYTES,
    );
  });
});
