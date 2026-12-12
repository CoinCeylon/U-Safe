// Midnight authority key helpers (M113).
//
// The Compact authority circuits (M100) identify a staff member by
// `keccak256(secret) == expectedKey`. The secret is a random 32-byte value
// generated in the browser; only the public key (the keccak256 digest) is ever
// shared or stored on the server/contract.

import { CompactTypeBytes, keccak256 } from '@midnight-ntwrk/compact-runtime';

export function generateAuthoritySecret(): Uint8Array {
  const secret = new Uint8Array(32);
  crypto.getRandomValues(secret);
  return secret;
}

export function authorityPublicKey(secret: Uint8Array): Uint8Array {
  return keccak256(new CompactTypeBytes(secret.length), secret);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]*$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error('invalid hex');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
