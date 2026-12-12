import { describe, expect, it } from 'vitest';
import {
  encryptFile,
  generateRoleKeyPair,
  serializeEncryptedChunks,
  wrapAesKeyBytes,
  type EncryptedChunk,
} from '@usafe/crypto';
import { bytesToBase64 } from '@usafe/shared';
import {
  decryptEvidenceBlob,
  sha256Hex,
  unwrapEvidenceFileKey,
  verifyEvidenceIntegrity,
} from './evidenceCrypto';

const FILE_CHUNK_BYTES = 1024 * 1024;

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

const frame = (chunks: readonly EncryptedChunk[]): Uint8Array =>
  serializeEncryptedChunks([...chunks]);

describe('evidence decryption and integrity (M067)', () => {
  it(
    'unwraps the file key, decrypts a multi-chunk blob and verifies the hash',
    async () => {
      const pair = await generateRoleKeyPair();
      // 2.5 MB forces three 1 MB chunks.
      const plain = randomBytes(FILE_CHUNK_BYTES * 2 + 500_000);
      const { chunks, key, totalBytes } = await encryptFile(fakeFile(plain));
      expect(chunks).toHaveLength(3);

      const blob = frame(chunks);
      const wrappedKey = bytesToBase64(
        await wrapAesKeyBytes(key, pair.publicKey),
      );

      const fileKey = await unwrapEvidenceFileKey(wrappedKey, pair.privateKey);
      expect(Array.from(fileKey)).toEqual(Array.from(key));

      const decrypted = await decryptEvidenceBlob(blob, fileKey, totalBytes);
      expect(decrypted.length).toBe(totalBytes);
      expect(Array.from(decrypted)).toEqual(Array.from(plain));

      const entry = {
        size: totalBytes,
        hash: await sha256Hex(blob),
      };
      expect(await verifyEvidenceIntegrity(decrypted, blob, entry)).toEqual({
        ok: true,
      });
    },
  );

  it('handles a file whose size is an exact chunk multiple', async () => {
    const pair = await generateRoleKeyPair();
    const plain = randomBytes(FILE_CHUNK_BYTES * 2);
    const { chunks, key, totalBytes } = await encryptFile(fakeFile(plain));

    const blob = frame(chunks);

    const fileKey = await unwrapEvidenceFileKey(
      bytesToBase64(await wrapAesKeyBytes(key, pair.publicKey)),
      pair.privateKey,
    );
    const decrypted = await decryptEvidenceBlob(blob, fileKey, totalBytes);
    expect(Array.from(decrypted)).toEqual(Array.from(plain));
  });

  it('rejects a tampered blob so the UI shows the red warning', async () => {
    const pair = await generateRoleKeyPair();
    const plain = crypto.getRandomValues(new Uint8Array(1000));
    const { chunks, key, totalBytes } = await encryptFile(fakeFile(plain));
    const blob = frame(chunks);

    // Flip one ciphertext byte in the middle of the blob.
    const tampered = new Uint8Array(blob);
    const mid = Math.floor(tampered.length / 2);
    tampered[mid] = (tampered[mid] ?? 0) ^ 0xff;

    const fileKey = await unwrapEvidenceFileKey(
      bytesToBase64(await wrapAesKeyBytes(key, pair.publicKey)),
      pair.privateKey,
    );
    await expect(
      decryptEvidenceBlob(tampered, fileKey, totalBytes),
    ).rejects.toThrow();
  });

  it('flags a manifest hash and size mismatch as failed integrity', async () => {
    const plain = crypto.getRandomValues(new Uint8Array(64));
    const encrypted = crypto.getRandomValues(new Uint8Array(96));
    const entry = { size: 64, hash: await sha256Hex(encrypted) };

    expect(await verifyEvidenceIntegrity(plain, encrypted, entry)).toEqual({
      ok: true,
    });
    expect(
      await verifyEvidenceIntegrity(plain, encrypted, { ...entry, size: 65 }),
    ).toEqual({ ok: false, reason: 'size' });
    expect(
      await verifyEvidenceIntegrity(plain, encrypted, {
        size: 64,
        hash: await sha256Hex(new Uint8Array(96)),
      }),
    ).toEqual({ ok: false, reason: 'hash' });
  });
});
