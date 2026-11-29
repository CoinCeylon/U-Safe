import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  hexToBytes,
  parseSealedPayloadBlob,
  serializeSealedPayloadBlob,
} from './payloadBlob';

describe('sealed payload blob wire format (M067)', () => {
  it('round-trips a sealed payload document', () => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = crypto.getRandomValues(new Uint8Array(128));
    const payloadHash = crypto.getRandomValues(new Uint8Array(32));

    const text = serializeSealedPayloadBlob(iv, ciphertext, payloadHash);
    const parsed = parseSealedPayloadBlob(text);

    expect(Array.from(parsed.iv)).toEqual(Array.from(iv));
    expect(Array.from(parsed.ciphertext)).toEqual(Array.from(ciphertext));
    expect(Array.from(parsed.payloadHash)).toEqual(Array.from(payloadHash));
    expect(bytesToHex(payloadHash)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects invalid JSON and malformed documents', () => {
    expect(() => parseSealedPayloadBlob('not json')).toThrow();
    expect(() => parseSealedPayloadBlob('{"v":2,"iv":"","ciphertext":"","payloadHash":""}')).toThrow();
    expect(() =>
      parseSealedPayloadBlob('{"v":1,"iv":"aGk=","ciphertext":"aGk="}'),
    ).toThrow();
  });

  it('rejects invalid hex and empty base64 values', () => {
    expect(() => hexToBytes('abc')).toThrow();
    expect(() => hexToBytes('zz')).toThrow();
    expect(() =>
      parseSealedPayloadBlob(
        '{"v":1,"iv":"aGk=","ciphertext":"aGk=","payloadHash":"xyz"}',
      ),
    ).toThrow();
  });

  it('round-trips base64 helpers over all byte values', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(
      Array.from(bytes),
    );
  });
});
