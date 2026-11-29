// UGC key import and passphrase unlock flow (M073).

import { badge } from '../ui/badge';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { input } from '../ui/input';
import { publicKeyFingerprint } from '../university/staffKeys';
import {
  clearLoadedUgcKey,
  getLoadedUgcKey,
  hasStoredUgcBackup,
  importUgcBackup,
  ugcKeyStorage,
  unlockStoredUgcBackup,
} from './ugcKeys';

export interface UgcKeySetupOptions {
  onChanged: () => void;
}

export const renderUgcKeySetup = async (
  outlet: HTMLElement,
  { onChanged }: UgcKeySetupOptions,
): Promise<void> => {
  const wrapper = document.createElement('section');
  wrapper.className = 'mx-auto flex w-full max-w-xl flex-col gap-4';
  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'UGC key setup';
  const explanation = document.createElement('p');
  explanation.className = 'text-sm text-slate-600';
  explanation.textContent =
    'All UGC officers use the shared UGC RSA key pair. Import the passphrase-protected backup from .dev-keys/ugc.json; the private key stays in this tab and IndexedDB stores only the encrypted backup.';
  wrapper.append(heading, explanation);
  outlet.replaceChildren(wrapper);

  const loaded = getLoadedUgcKey();
  if (loaded !== null) {
    renderLoaded(wrapper, loaded.publicKeyJwk, onChanged);
    return;
  }

  const storage = ugcKeyStorage();
  let stored = false;
  try {
    stored = await hasStoredUgcBackup(storage);
  } catch {
    stored = false;
  }
  if (stored) {
    wrapper.append(renderUnlockCard(storage, onChanged));
  }
  wrapper.append(renderImportCard(storage, onChanged));
};

const renderLoaded = (
  wrapper: HTMLElement,
  publicKeyJwk: JsonWebKey,
  onChanged: () => void,
): void => {
  const details = document.createElement('div');
  details.className = 'flex flex-col gap-2';
  const note = document.createElement('p');
  note.className = 'text-sm text-slate-600';
  note.textContent =
    'The shared UGC private key is loaded in this tab. Refreshing the page clears it and requires the backup passphrase again.';
  const fingerprint = document.createElement('p');
  fingerprint.className = 'font-mono text-xs text-slate-500';
  void publicKeyFingerprint(publicKeyJwk).then((value) => {
    fingerprint.textContent = `public key fingerprint: ${value}`;
  });
  const lock = button({
    label: 'Lock (forget for this tab)',
    variant: 'secondary',
    onClick: () => {
      clearLoadedUgcKey();
      onChanged();
    },
  });
  details.append(badge('Loaded', 'success'), note, fingerprint, lock);
  wrapper.append(card('Shared UGC private key', details));
};

const renderUnlockCard = (
  storage: ReturnType<typeof ugcKeyStorage>,
  onChanged: () => void,
): HTMLElement => {
  const body = document.createElement('form');
  body.className = 'flex flex-col gap-3';
  const passphraseField = input({
    id: 'ugc-key-unlock-passphrase',
    label: 'Backup passphrase',
    type: 'password',
  });
  const passphrase = passphraseField.querySelector<HTMLInputElement>('input')!;
  passphrase.autocomplete = 'current-password';
  passphrase.required = true;
  const error = errorMessage();
  const unlock = button({ label: 'Unlock shared key', type: 'submit' });
  body.append(passphraseField, error, unlock);
  body.addEventListener('submit', (event) => {
    event.preventDefault();
    unlock.disabled = true;
    void unlockStoredUgcBackup(passphrase.value, storage)
      .then(() => onChanged())
      .catch((failure: unknown) => {
        error.textContent =
          failure instanceof Error ? failure.message : 'The UGC key could not be unlocked.';
        error.classList.remove('hidden');
      })
      .finally(() => {
        unlock.disabled = false;
      });
  });
  return card('Unlock stored backup', body);
};

const renderImportCard = (
  storage: ReturnType<typeof ugcKeyStorage>,
  onChanged: () => void,
): HTMLElement => {
  const body = document.createElement('form');
  body.className = 'flex flex-col gap-3';
  const fileLabel = document.createElement('label');
  fileLabel.htmlFor = 'ugc-key-backup-file';
  fileLabel.className = 'text-sm font-medium text-slate-700';
  fileLabel.textContent = 'Shared UGC key backup file';
  const file = document.createElement('input');
  file.id = 'ugc-key-backup-file';
  file.type = 'file';
  file.accept = '.json,application/json';
  file.required = true;
  file.className = 'block w-full text-sm text-slate-600';
  const passphraseField = input({
    id: 'ugc-key-import-passphrase',
    label: 'Backup passphrase',
    type: 'password',
  });
  const passphrase = passphraseField.querySelector<HTMLInputElement>('input')!;
  passphrase.autocomplete = 'current-password';
  passphrase.required = true;
  const error = errorMessage();
  const importButton = button({ label: 'Import and unlock', type: 'submit' });
  body.append(fileLabel, file, passphraseField, error, importButton);
  body.addEventListener('submit', (event) => {
    event.preventDefault();
    const backupFile = file.files?.[0];
    if (backupFile === undefined) {
      file.reportValidity();
      return;
    }
    importButton.disabled = true;
    void backupFile
      .text()
      .then((backupJson) =>
        importUgcBackup(backupJson, passphrase.value, storage),
      )
      .then(() => onChanged())
      .catch((failure: unknown) => {
        error.textContent =
          failure instanceof Error ? failure.message : 'The UGC key could not be imported.';
        error.classList.remove('hidden');
      })
      .finally(() => {
        importButton.disabled = false;
      });
  });
  return card('Import shared UGC key', body);
};

const errorMessage = (): HTMLParagraphElement => {
  const error = document.createElement('p');
  error.className = 'hidden text-sm text-danger';
  error.setAttribute('role', 'alert');
  return error;
};
