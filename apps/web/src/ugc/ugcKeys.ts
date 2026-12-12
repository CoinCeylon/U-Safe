// Shared UGC RSA key loading (M073). The private key is kept in this tab only;
// IndexedDB contains the original passphrase-protected backup blob.

import {
  IndexedDbStorage,
  SecureStore,
  importPrivateKeyJwk,
  type StorageBackend,
} from '@usafe/crypto';

const loadMidnightCrypto = () => import('@usafe/crypto/midnight');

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


// ---------------------------------------------------------------------------
// Midnight authority key (M113) for a UGC officer.
// ---------------------------------------------------------------------------

export interface LoadedUgcAuthorityKey {
  staffId: number;
  publicKeyHex: string;
  secretHex: string;
}

const authorityBackupKey = (staffId: number): string => `authorityKeyBackup:ugc:${staffId}`;
let loadedUgcAuthorityKey: LoadedUgcAuthorityKey | null = null;
export const getLoadedUgcAuthorityKey = (): LoadedUgcAuthorityKey | null => loadedUgcAuthorityKey;
export const clearLoadedUgcAuthorityKey = (): void => { loadedUgcAuthorityKey = null; };

export const hasStoredUgcAuthorityBackup = async (
  storage: StorageBackend,
  staffId: number,
): Promise<boolean> => (await storage.getItem(authorityBackupKey(staffId))) !== null;

export const generateAndStoreUgcAuthorityKey = async (
  storage: StorageBackend,
  staffId: number,
  passphrase: string,
): Promise<{ backupJson: string; publicKeyHex: string }> => {
  const { authorityPublicKey, generateAuthoritySecret, toHex } = await loadMidnightCrypto();
  const secret = generateAuthoritySecret();
  const publicKeyHex = toHex(authorityPublicKey(secret));
  const secretHex = toHex(secret);
  const backupJson = await SecureStore.exportBackup(
    { role: 'ugc-authority', staffId: String(staffId), secretHex, publicKeyHex },
    passphrase,
  );
  await storage.setItem(authorityBackupKey(staffId), backupJson);
  loadedUgcAuthorityKey = { staffId, publicKeyHex, secretHex };
  return { backupJson, publicKeyHex };
};

export const unlockStoredUgcAuthorityBackup = async (
  storage: StorageBackend,
  staffId: number,
  passphrase: string,
): Promise<LoadedUgcAuthorityKey> => {
  const backupJson = await storage.getItem(authorityBackupKey(staffId));
  if (backupJson === null) {
    throw new Error('No stored authority key backup was found for this account.');
  }
  let keys: Record<string, string>;
  try {
    keys = await SecureStore.importBackup(backupJson, passphrase);
  } catch {
    throw new Error('Wrong passphrase or damaged authority key backup.');
  }
  if (keys.role !== 'ugc-authority' || typeof keys.secretHex !== 'string') {
    throw new Error('The backup file does not contain an authority key.');
  }
  const { authorityPublicKey, fromHex, toHex } = await loadMidnightCrypto();
  const secret = fromHex(keys.secretHex);
  if (secret.length !== 32) throw new Error('The authority secret must be 32 bytes.');
  const publicKeyHex = toHex(authorityPublicKey(secret));
  loadedUgcAuthorityKey = { staffId, publicKeyHex, secretHex: toHex(secret) };
  return loadedUgcAuthorityKey;
};
