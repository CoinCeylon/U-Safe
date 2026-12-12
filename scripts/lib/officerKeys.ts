// Officer key helpers for the Cardano deployment script (M094).
//
// The demo officer mnemonics live in the git-ignored
// `.dev-keys/ugc-officers.json`; the public key hashes live in
// `deployments/ugc-officers.json`. This module never prints or returns
// mnemonics to callers that log.

import { existsSync, readFileSync } from 'node:fs';

const HEX_56 = /^[0-9a-f]{56}$/i;

export interface OfficerHashRecord {
  keyHashes: string[];
}

export const isHex56 = (value: string): boolean => HEX_56.test(value);

export const readOfficerDevMnemonics = (path: string): string[] | null => {
  if (!existsSync(path)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) {
    return null;
  }
  const mnemonics = parsed.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (item !== null && typeof item === 'object' && 'mnemonic' in item) {
      const value = (item as { mnemonic?: unknown }).mnemonic;
      return typeof value === 'string' ? value.trim() : '';
    }
    return '';
  });
  if (mnemonics.some((m) => m.length === 0)) {
    return null;
  }
  return mnemonics;
};

export const readOfficerHashes = (path: string): string[] | null => {
  if (!existsSync(path)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as OfficerHashRecord;
  if (!Array.isArray(record.keyHashes) || record.keyHashes.length !== 3) {
    return null;
  }
  const hashes = record.keyHashes.map((item) =>
    typeof item === 'string' ? item.trim().toLowerCase() : '',
  );
  if (hashes.some((hash) => !isHex56(hash))) {
    return null;
  }
  return hashes;
};

export const officerHashesMatch = (a: string[], b: string[]): boolean => {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value.toLowerCase() === b[index]?.toLowerCase());
};

/**
 * Compare hashes derived from the local dev-key mnemonics against the public
 * `deployments/ugc-officers.json`. A mismatch means the local dev keys cannot
 * sign for the recorded officers, so the deploy must stop rather than overwrite.
 */
export const assertOfficerHashesMatch = (
  derivedHashes: string[] | null,
  recordedHashes: string[] | null,
): void => {
  if (derivedHashes === null || recordedHashes === null) {
    return;
  }
  if (!officerHashesMatch(derivedHashes, recordedHashes)) {
    throw new Error(
      'the dev officer key hashes do not match deployments/ugc-officers.json; refusing to overwrite or sign with mismatched officers',
    );
  }
};
