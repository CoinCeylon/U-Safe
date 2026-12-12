// Anchor hash derivation (M093).
//
// Anchor hashes are domain-separated SHA-256 over the complaint id (UTF-8),
// the payload hash (32 bytes) for filings, or the status (UTF-8) and a
// fixed-width big-endian history index for status changes. All outputs are
// 32 bytes / 64 hex characters.

import { Sha256Adapter } from '@usafe/crypto';

const encoder = new TextEncoder();

const HEX_64 = /^[0-9a-f]{64}$/i;

const utf8 = (value: string): Uint8Array => encoder.encode(value);

const hexToBytes = (hex: string): Uint8Array => {
  if (typeof hex !== 'string' || !HEX_64.test(hex)) {
    throw new Error('payload hash must be 64 hex characters');
  }
  return new Uint8Array(Buffer.from(hex, 'hex'));
};

const assertNonEmptyString = (value: string, label: string): string => {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
};

const assertHistoryIndex = (value: number): number => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('history index must be a non-negative integer');
  }
  return value;
};

// Fixed-width (8 byte) big-endian so the encoding is stable.
const historyIndexBytes = (index: number): Uint8Array => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(index));
  return new Uint8Array(buffer);
};

const digestHex = async (
  domainTag: string,
  parts: Uint8Array[],
): Promise<string> => {
  const adapter = new Sha256Adapter();
  const digest = await adapter.hash(domainTag, ...parts);
  return Buffer.from(digest).toString('hex');
};

/** H(complaintId, payloadHash) for filings. */
export const filingAnchorHash = async (
  complaintId: string,
  payloadHash: string,
): Promise<string> => {
  const id = assertNonEmptyString(complaintId, 'complaint id');
  const payload = hexToBytes(payloadHash);
  return digestHex('usafe/anchor/filing', [utf8(id), payload]);
};

/** H(complaintId, status, historyIndex) for status changes. */
export const statusAnchorHash = async (
  complaintId: string,
  status: string,
  historyIndex: number,
): Promise<string> => {
  const id = assertNonEmptyString(complaintId, 'complaint id');
  const name = assertNonEmptyString(status, 'status');
  const index = assertHistoryIndex(historyIndex);
  return digestHex(
    'usafe/anchor/status',
    [utf8(id), utf8(name), historyIndexBytes(index)],
  );
};
