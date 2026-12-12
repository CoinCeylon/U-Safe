import { beforeEach, describe, expect, it } from 'vitest';
import {
  MemoryStorage,
  SecureStore,
  exportPrivateKeyJwk,
  exportPublicKeyJwk,
  generateRoleKeyPair,
} from '@usafe/crypto';
import {
  clearLoadedUgcKey,
  getLoadedUgcKey,
  importUgcBackup,
  unlockStoredUgcBackup,
} from './ugcKeys';

beforeEach(() => {
  clearLoadedUgcKey();
});

const ugcBackup = async (role = 'ugc'): Promise<string> => {
  const pair = await generateRoleKeyPair();
  return SecureStore.exportBackup(
    {
      role,
      universityId: '',
      publicKeyJwk: JSON.stringify(await exportPublicKeyJwk(pair.publicKey)),
      privateKeyJwk: JSON.stringify(
        await exportPrivateKeyJwk(pair.privateKey),
      ),
    },
    'demo-passphrase',
  );
};

describe('shared UGC key setup (M073)', () => {
  it('imports a passphrase-protected UGC backup and asks for the passphrase after refresh', async () => {
    const storage = new MemoryStorage();
    const backup = await ugcBackup();
    const loaded = await importUgcBackup(backup, 'demo-passphrase', storage);
    expect(loaded.publicKeyJwk.kty).toBe('RSA');
    expect(loaded.privateKey.usages).toContain('unwrapKey');

    clearLoadedUgcKey();
    expect(getLoadedUgcKey()).toBeNull();
    await expect(
      unlockStoredUgcBackup('wrong-passphrase', storage),
    ).rejects.toThrow(/Wrong passphrase/);
    expect(getLoadedUgcKey()).toBeNull();

    const unlocked = await unlockStoredUgcBackup('demo-passphrase', storage);
    expect(unlocked.publicKeyJwk).toEqual(loaded.publicKeyJwk);
    expect(getLoadedUgcKey()).toEqual(unlocked);
  });

  it('rejects a university role backup', async () => {
    await expect(
      importUgcBackup(await ugcBackup('university'), 'demo-passphrase', new MemoryStorage()),
    ).rejects.toThrow(/shared UGC key backup/);
  });
});
