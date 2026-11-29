// Shared UGC RSA key loading (M073). The private key is kept in this tab only;
// IndexedDB contains the original passphrase-protected backup blob.

import {
  IndexedDbStorage,
  SecureStore,
  importPrivateKeyJwk,
  type StorageBackend,
} from '@usafe/crypto';

export interface LoadedUgcKey {
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
}

const BACKUP_KEY = 'shared-ugc-key-backup';
let loadedUgcKey: LoadedUgcKey | null = null;

export const ugcKeyStorage = (): StorageBackend =>
  new IndexedDbStorage('usafe-ugc', 'staff-keys');

export const getLoadedUgcKey = (): LoadedUgcKey | null => loadedUgcKey;

export const clearLoadedUgcKey = (): void => {
  loadedUgcKey = null;
};

export const hasStoredUgcBackup = async (
  storage: StorageBackend = ugcKeyStorage(),
): Promise<boolean> => (await storage.getItem(BACKUP_KEY)) !== null;

export const importUgcBackup = async (
  backupJson: string,
  passphrase: string,
  storage: StorageBackend = ugcKeyStorage(),
): Promise<LoadedUgcKey> => {
  let material: Record<string, string>;
  try {
    material = await SecureStore.importBackup(backupJson, passphrase);
  } catch {
    throw new Error('Wrong passphrase or damaged UGC key backup.');
  }
  if (
    material.role !== 'ugc' ||
    typeof material.publicKeyJwk !== 'string' ||
    typeof material.privateKeyJwk !== 'string'
  ) {
    throw new Error('Select the shared UGC key backup file.');
  }

  let publicKeyJwk: JsonWebKey;
  let privateKeyJwk: JsonWebKey;
  try {
    publicKeyJwk = JSON.parse(material.publicKeyJwk) as JsonWebKey;
    privateKeyJwk = JSON.parse(material.privateKeyJwk) as JsonWebKey;
  } catch {
    throw new Error('The UGC key backup does not contain valid RSA keys.');
  }
  if (
    publicKeyJwk.kty !== 'RSA' ||
    privateKeyJwk.kty !== 'RSA' ||
    typeof privateKeyJwk.d !== 'string'
  ) {
    throw new Error('The UGC key backup does not contain an RSA key pair.');
  }

  let privateKey: CryptoKey;
  try {
    privateKey = await importPrivateKeyJwk(privateKeyJwk);
  } catch {
    throw new Error('The UGC private key could not be imported.');
  }
  const loaded = { publicKeyJwk, privateKey };
  await storage.setItem(BACKUP_KEY, backupJson);
  loadedUgcKey = loaded;
  return loaded;
};

export const unlockStoredUgcBackup = async (
  passphrase: string,
  storage: StorageBackend = ugcKeyStorage(),
): Promise<LoadedUgcKey> => {
  const backupJson = await storage.getItem(BACKUP_KEY);
  if (backupJson === null) {
    throw new Error('No shared UGC key backup is stored in this browser.');
  }
  return importUgcBackup(backupJson, passphrase, storage);
};
