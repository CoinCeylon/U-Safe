// Community key loading for the university portal (M067).
//
// Complaint payloads are sealed with the university community key created by
// an administrator in M065. This module loads that key into memory (never
// persisted in plaintext) from either the passphrase-encrypted IndexedDB copy
// or an imported backup file, so investigator browsers can decrypt payloads.

import { SecureStore } from '@usafe/crypto';
import {
  communityKeyStorage,
  communityKeyStorageKey,
} from './communityKey';

/** Raw community key, held in memory only. Cleared on every page reload. */
let loadedCommunityKey: Uint8Array | null = null;

export const getLoadedCommunityKey = (): Uint8Array | null =>
  loadedCommunityKey;

export const clearLoadedCommunityKey = (): void => {
  loadedCommunityKey = null;
};

/** True when this browser holds the encrypted community key copy. */
export const hasStoredCommunityKeyBackup = async (
  universityId: string,
): Promise<boolean> =>
  (await communityKeyStorage().getItem(
    communityKeyStorageKey(universityId),
  )) !== null;

/**
 * Decrypts a community key backup (stored blob or imported file) with the
 * staff passphrase and loads the raw key into memory. Throws a friendly error
 * on a wrong passphrase or a backup that is not a community key.
 */
export const unlockCommunityKeyBackup = async (
  universityId: string,
  backupJson: string,
  passphrase: string,
): Promise<Uint8Array> => {
  let material: Record<string, string>;
  try {
    material = await SecureStore.importBackup(backupJson, passphrase);
  } catch {
    throw new Error('Wrong passphrase or damaged community key backup.');
  }
  if (
    material.role !== 'community' ||
    material.universityId !== universityId ||
    typeof material.communityKey !== 'string'
  ) {
    throw new Error('This backup is not a community key of your university.');
  }

  const keyBytes = base64ToBytes(material.communityKey);
  if (keyBytes.length !== 32) {
    throw new Error('The backup does not contain a valid AES-256 community key.');
  }
  loadedCommunityKey = keyBytes;
  return keyBytes;
};

/** Unlocks the copy stored in this browser by the M065 admin flow. */
export const unlockStoredCommunityKey = async (
  universityId: string,
  passphrase: string,
): Promise<Uint8Array> => {
  const backupJson = await communityKeyStorage().getItem(
    communityKeyStorageKey(universityId),
  );
  if (backupJson === null) {
    throw new Error(
      'No encrypted community key copy is stored in this browser. Import the backup file downloaded by your administrator.',
    );
  }
  return unlockCommunityKeyBackup(universityId, backupJson, passphrase);
};

/**
 * Imports a community key backup file (downloaded from the M065 screen) and,
 * on success, keeps an encrypted copy in this browser so the passphrase alone
 * suffices from now on.
 */
export const importCommunityKeyFile = async (
  universityId: string,
  backupJson: string,
  passphrase: string,
): Promise<Uint8Array> => {
  const key = await unlockCommunityKeyBackup(universityId, backupJson, passphrase);
  await communityKeyStorage().setItem(
    communityKeyStorageKey(universityId),
    backupJson,
  );
  return key;
};

const base64ToBytes = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
