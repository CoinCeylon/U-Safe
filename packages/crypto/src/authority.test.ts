import { describe, expect, it } from 'vitest';
import { authorityPublicKey, fromHex, generateAuthoritySecret, toHex } from './authority';

describe('authority keys (M113)', () => {
  it('generates a 32-byte secret and deterministic public key', () => {
    const secret = new Uint8Array(32).fill(7);
    const pk1 = authorityPublicKey(secret);
    const pk2 = authorityPublicKey(secret);
    expect(pk1).toHaveLength(32);
    expect(Array.from(pk1)).toEqual(Array.from(pk2));
    expect(toHex(pk1)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('generates random secrets', () => {
    const a = generateAuthoritySecret();
    const b = generateAuthoritySecret();
    expect(a).toHaveLength(32);
    expect(toHex(a)).not.toBe(toHex(b));
  });

  it('round-trips hex', () => {
    const bytes = new Uint8Array([0, 1, 255, 16]);
    expect(Array.from(fromHex(toHex(bytes)))).toEqual([0, 1, 255, 16]);
  });
});
