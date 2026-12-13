// University role key setup view (M064). Three states:
// 1. loaded      - private key is in memory for this tab
// 2. unlock      - a passphrase-protected backup exists (shown after every
//                  page refresh); asks for the passphrase, wrong ones fail
// 3. setup       - no key yet: import the demo `.dev-keys` backup file or
//                  generate a new pair, download the mandatory backup and
//                  register the public key with the server

import { badge } from '../ui/badge';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { input } from '../ui/input';
import type { StaffSession } from './auth';
import { createActionStatus } from '../ui/actionStatus';
import {
  clearLoadedRoleKey,
  generateAndStoreAuthorityKey,
  generateAndStoreRoleKey,
  getLoadedAuthorityKey,
  getLoadedRoleKey,
  hasStoredAuthorityBackup,
  hasStoredBackup,
  publicKeyFingerprint,
  registerAuthorityPublicKey,
  registerPublicKey,
  staffKeyStorage,
  unlockBackupBlob,
  unlockStoredAuthorityBackup,
  unlockStoredBackup,
  type LoadedRoleKey,
} from './staffKeys';

export interface KeySetupOptions {
  session: StaffSession;
  /** Re-renders the current route (state changed). */
  onChanged: () => void;
}

const errorParagraph = (): HTMLParagraphElement => {
  const element = document.createElement('p');
  element.className = 'hidden text-sm text-danger';
  element.setAttribute('role', 'alert');
  return element;
};

const showError = (element: HTMLParagraphElement, message: string): void => {
  element.textContent = message;
  element.classList.remove('hidden');
};

export const renderKeySetup = async (
  section: HTMLElement,
  { session, onChanged }: KeySetupOptions,
): Promise<void> => {
  const storage = staffKeyStorage();
  const universityId = session.staff.universityId ?? '';

  const loaded = getLoadedRoleKey();
  if (loaded !== null && loaded.universityId === universityId) {
    renderLoadedState(section, session, onChanged, loaded);
    return;
  }

  const waiting = document.createElement('p');
  waiting.className = 'text-sm text-slate-600';
  waiting.textContent = 'Checking for a stored key…';
  section.replaceChildren(waiting);

  let stored = false;
  try {
    stored = await hasStoredBackup(storage, universityId);
  } catch {
    stored = false;
  }

  if (stored) {
    renderUnlockState(section, session, onChanged);
    return;
  }
  renderSetupState(section, session);
};


const renderAuthoritySection = async (
  container: HTMLElement,
  session: StaffSession,
): Promise<void> => {
  const universityId = session.staff.universityId ?? '';
  const staffId = session.staff.id;
  const storage = staffKeyStorage();
  const existing = getLoadedAuthorityKey();
  const stored = existing?.staffId === staffId || await hasStoredAuthorityBackup(storage, universityId, staffId);

  const statusText = document.createElement('p');
  statusText.className = 'text-sm text-slate-600';
  const keyBox = document.createElement('p');
  keyBox.className = 'font-mono text-xs break-all text-slate-700';
  const error = errorParagraph();
  const pass = input({ id: 'authority-passphrase', label: 'Passphrase', type: 'password', placeholder: 'passphrase for authority key backup' });

  const showKey = (publicKeyHex: string): void => {
    statusText.textContent = session.staff.authorityPublicKey
      ? 'Authority public key is registered for this account.'
      : 'Authority public key (give this to an administrator to register in the contract):';
    keyBox.textContent = publicKeyHex;
  };

  if (existing?.staffId === staffId) {
    showKey(existing.publicKeyHex);
  } else if (stored) {
    statusText.textContent = 'An authority key backup exists in this browser. Unlock it with your passphrase.';
  } else {
    statusText.textContent = 'No authority key linked yet. Generate one once, save the backup, and give the public key to an administrator to register.';
  }

  const unlockBtn = button({
    label: 'Unlock authority key',
    variant: 'secondary',
    onClick: () => {
      const value = pass.querySelector<HTMLInputElement>('#authority-passphrase')?.value ?? '';
      if (value === '') { showError(error, 'Enter the passphrase.'); return; }
      unlockBtn.disabled = true;
      void unlockStoredAuthorityBackup(storage, universityId, staffId, value)
        .then((k) => { error.classList.add('hidden'); showKey(k.publicKeyHex); unlockBtn.textContent = 'Unlocked'; })
        .catch((e: unknown) => showError(error, e instanceof Error ? e.message : String(e)))
        .finally(() => { unlockBtn.disabled = false; });
    },
  });

  const generateBtn = button({
    label: 'Generate authority key',
    onClick: () => {
      const value = pass.querySelector<HTMLInputElement>('#authority-passphrase')?.value ?? '';
      if (value.length < 8) { showError(error, 'Choose a passphrase with at least 8 characters.'); return; }
      generateBtn.disabled = true;
      void generateAndStoreAuthorityKey(storage, universityId, staffId, value)
        .then(({ backupJson, publicKeyHex }) => {
          error.classList.add('hidden');
          const blobUrl = URL.createObjectURL(new Blob([backupJson], { type: 'application/json' }));
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = `usafe-authority-${universityId}-${staffId}.json`;
          link.click();
          URL.revokeObjectURL(blobUrl);
          showKey(publicKeyHex);
          generateBtn.replaceWith(successNote('Authority key generated. Backup downloaded.'));
        })
        .catch((e: unknown) => showError(error, e instanceof Error ? e.message : String(e)))
        .finally(() => { generateBtn.disabled = false; });
    },
  });

  const adminNote = document.createElement('p');
  adminNote.className = 'text-xs text-slate-500';
  adminNote.textContent = 'An administrator registers this public key in the contract (or in mock mode, on the server). The secret never leaves this browser.';

  const actions = document.createElement('div');
  actions.className = 'flex flex-wrap gap-2';
  if (stored && !existing) actions.append(unlockBtn);
  if (!stored) actions.append(generateBtn);

  // Admin can self-register (mock/demo convenience) when the key is loaded.
  if (session.staff.role === 'admin') {
    const regStatus = createActionStatus();
    const regBtn = button({
      label: 'Register my authority key (admin)',
      variant: 'secondary',
      onClick: () => {
        const loaded = getLoadedAuthorityKey();
        if (!loaded) { showError(error, 'Unlock or generate your authority key first.'); return; }
        const attempt = async (): Promise<void> => {
          regBtn.disabled = true;
          regStatus.setSubmitting('Submitted, waiting for confirmation…');
          try {
            await registerAuthorityPublicKey(session.token, staffId, loaded.publicKeyHex);
            regStatus.setConfirmed('Confirmed. Authority key registered.');
            regBtn.replaceWith(successNote('Authority public key registered.'));
          } catch (e: unknown) {
            regBtn.disabled = false;
            regStatus.setFailed(e instanceof Error ? e.message : String(e), () => { void attempt(); });
          }
        };
        void attempt();
      },
    });
    actions.append(regBtn);
    container.append(regStatus.element);
  }

  container.append(card('Authority key (Midnight)', statusText, keyBox, pass, actions, adminNote, error));
};

const renderLoadedState = (
  section: HTMLElement,
  session: StaffSession,
  onChanged: () => void,
  loaded: LoadedRoleKey,
): void => {
  const fingerprint = document.createElement('p');
  fingerprint.className = 'font-mono text-xs text-slate-500';
  void publicKeyFingerprint(loaded.publicKeyJwk).then((value) => {
    fingerprint.textContent = `public key fingerprint: ${value}`;
  });

  const note = document.createElement('p');
  note.className = 'text-sm text-slate-600';
  note.textContent =
    'The private key stays in this browser tab only. Refreshing the page asks for the passphrase again.';

  const registrationNote = document.createElement('p');
  registrationNote.className = 'text-sm text-slate-600';
  registrationNote.textContent =
    'Only an administrator can register the university public key. Ask one to finish key setup if it is not registered yet.';

  const error = errorParagraph();

  const lockButton = button({
    label: 'Lock (forget for this tab)',
    variant: 'secondary',
    onClick: () => {
      clearLoadedRoleKey();
      onChanged();
    },
  });

  const registerStatus = createActionStatus();
  const registerButton = button({
    label: 'Register public key with server',
    onClick: () => {
      const attempt = async (): Promise<void> => {
        registerButton.disabled = true;
        registerStatus.setSubmitting('Submitted, waiting for confirmation…');
        try {
          await registerPublicKey(session.token, loaded.universityId, JSON.stringify(loaded.publicKeyJwk));
          registerStatus.setConfirmed('Confirmed. Public key registered.');
          registerButton.replaceWith(successNote('Public key registered with the server.'));
        } catch (error_) {
          registerButton.disabled = false;
          registerStatus.setFailed(error_ instanceof Error ? error_.message : String(error_), () => { void attempt(); });
        }
      };
      void attempt();
    },
  });

  const status = card(
    'University private key',
    badge('Loaded', 'success'),
    fingerprint,
    note,
    session.staff.role === 'admin' ? registerButton : registrationNote,
    registerStatus.element,
    lockButton,
    error,
  );
  section.replaceChildren(status);
  void renderAuthoritySection(section, session);
};

const successNote = (message: string): HTMLParagraphElement => {
  const element = document.createElement('p');
  element.className = 'text-sm text-success';
  element.textContent = message;
  return element;
};

const renderUnlockState = (
  section: HTMLElement,
  session: StaffSession,
  onChanged: () => void,
): void => {
  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'Unlock the university key';

  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'A passphrase-protected key backup is stored in this browser. Enter the passphrase to load the private key.';

  const passphraseInput = input({
    id: 'key-passphrase',
    label: 'Passphrase',
    type: 'password',
    placeholder: 'key passphrase',
  });

  const error = errorParagraph();

  const unlockButton = button({
    label: 'Unlock key',
    onClick: () => {
      const value =
        passphraseInput.querySelector<HTMLInputElement>('#key-passphrase')
          ?.value ?? '';
      if (value === '') {
        showError(error, 'Enter the passphrase.');
        return;
      }
      unlockButton.disabled = true;
      void unlockStoredBackup(
        staffKeyStorage(),
        session.staff.universityId ?? '',
        value,
      )
        .then(() => {
          onChanged();
        })
        .catch((error_: unknown) => {
          showError(
            error,
            error_ instanceof Error ? error_.message : String(error_),
          );
        })
        .finally(() => {
          unlockButton.disabled = false;
        });
    },
  });

  const status = card('Unlock', passphraseInput, unlockButton, error);
  section.replaceChildren(heading, intro, status);
};

const renderSetupState = (
  section: HTMLElement,
  session: StaffSession,
): void => {
  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'Set up the university key';

  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'The university key pair is an RSA-OAEP 2048 key used to seal and open complaint evidence. Choose one of the two options below.';

  const importError = errorParagraph();
  const fileLabel = document.createElement('label');
  fileLabel.className = 'text-sm font-medium text-slate-700';
  fileLabel.textContent = 'Backup file (.json)';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'application/json,.json';
  fileInput.className =
    'w-full rounded-md border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 file:mr-3 file:rounded-md file:border-0 file:bg-primary-light file:px-3 file:py-1 file:text-sm file:text-primary-dark';

  const importPassphrase = input({
    id: 'import-passphrase',
    label: 'Backup passphrase',
    type: 'password',
    placeholder: 'passphrase of the backup file',
  });

  const importHint = document.createElement('p');
  importHint.className = 'text-xs text-slate-500';
  importHint.textContent =
    'For the demo: pick the file from the server\u2019s .dev-keys folder (university-<id>.json); its passphrase is \u201cdemo\u201d.';

  const importButton = button({
    label: 'Import backup',
    variant: 'secondary',
    onClick: () => {
      const file = fileInput.files?.[0];
      if (file === undefined) {
        showError(importError, 'Choose a backup file first.');
        return;
      }
      const passphrase =
        importPassphrase.querySelector<HTMLInputElement>('#import-passphrase')
          ?.value ?? '';
      if (passphrase === '') {
        showError(importError, 'Enter the backup passphrase.');
        return;
      }
      importButton.disabled = true;
      void file
        .text()
        .then((backupJson) =>
          unlockBackupBlob(
            staffKeyStorage(),
            session.staff.universityId ?? '',
            backupJson,
            passphrase,
          ).then((loaded) => ({ backupJson, loaded })),
        )
        .then(({ backupJson, loaded }) => {
          renderFinishState(section, session, {
            backupJson,
            loaded,
            generated: false,
          });
        })
        .catch((error_: unknown) => {
          showError(
            importError,
            error_ instanceof Error ? error_.message : String(error_),
          );
        })
        .finally(() => {
          importButton.disabled = false;
        });
    },
  });

  const importCard = card(
    'Option 1: Import an existing key backup',
    fileLabel,
    fileInput,
    importPassphrase,
    importHint,
    importButton,
    importError,
  );

  const generateError = errorParagraph();
  const passphraseInput = input({
    id: 'generate-passphrase',
    label: 'Choose a passphrase',
    type: 'password',
    placeholder: 'at least 8 characters',
  });
  const confirmInput = input({
    id: 'generate-confirm',
    label: 'Confirm passphrase',
    type: 'password',
    placeholder: 'repeat the passphrase',
  });

  const generateButton = button({
    label: 'Generate key pair',
    onClick: () => {
      const passphrase =
        passphraseInput.querySelector<HTMLInputElement>('#generate-passphrase')
          ?.value ?? '';
      const confirm =
        confirmInput.querySelector<HTMLInputElement>('#generate-confirm')
          ?.value ?? '';
      if (passphrase.length < 8) {
        showError(generateError, 'The passphrase needs at least 8 characters.');
        return;
      }
      if (passphrase !== confirm) {
        showError(generateError, 'The passphrases do not match.');
        return;
      }
      generateButton.disabled = true;
      void generateAndStoreRoleKey(
        staffKeyStorage(),
        session.staff.universityId ?? '',
        passphrase,
      )
        .then((result) => {
          const loaded = getLoadedRoleKey();
          if (loaded === null) {
            throw new Error('The generated key could not be loaded.');
          }
          renderFinishState(section, session, {
            backupJson: result.backupJson,
            loaded,
            generated: true,
          });
        })
        .catch((error_: unknown) => {
          showError(
            generateError,
            error_ instanceof Error ? error_.message : String(error_),
          );
        })
        .finally(() => {
          generateButton.disabled = false;
        });
    },
  });

  const generateCard = card(
    'Option 2: Generate a new key pair',
    passphraseInput,
    confirmInput,
    generateButton,
    generateError,
  );

  section.replaceChildren(heading, intro, importCard, generateCard);
};

interface FinishSetup {
  backupJson: string;
  loaded: LoadedRoleKey;
  generated: boolean;
}

const renderFinishState = (
  section: HTMLElement,
  session: StaffSession,
  { backupJson, loaded, generated }: FinishSetup,
): void => {
  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'Key ready';

  const fingerprint = document.createElement('p');
  fingerprint.className = 'font-mono text-xs text-slate-500';
  void publicKeyFingerprint(loaded.publicKeyJwk).then((value) => {
    fingerprint.textContent = `public key fingerprint: ${value}`;
  });

  const backupNote = document.createElement('p');
  backupNote.className = 'text-sm text-slate-600';
  backupNote.textContent = generated
    ? 'Download the backup file now and keep it somewhere safe. Without it the key cannot be recovered, and complaints sealed with this key would become unreadable.'
    : 'The imported file is your backup. You can download another copy below.';

  let downloaded = !generated;
  const downloadButton = button({
    label: 'Download key backup',
    variant: 'secondary',
    onClick: () => {
      downloaded = true;
      const blobUrl = URL.createObjectURL(
        new Blob([backupJson], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `usafe-university-${loaded.universityId}-key.json`;
      link.click();
      URL.revokeObjectURL(blobUrl);
      continueButton.disabled = false;
      downloadNote.textContent = 'Backup downloaded.';
    },
  });

  const downloadNote = document.createElement('p');
  downloadNote.className = 'text-sm text-slate-600';
  downloadNote.textContent = generated
    ? 'The backup download is mandatory before continuing.'
    : '';

  const error = errorParagraph();
  const registered = document.createElement('p');
  const canRegister = session.staff.role === 'admin';
  const registrationNote = document.createElement('p');
  registrationNote.className = 'text-sm text-slate-600';
  registrationNote.textContent =
    'The key is loaded, but only an administrator can register the university public key. Ask one to finish key setup if it is not registered yet.';

  const registerStatus = createActionStatus();
  const continueButton = button({
    label: 'Continue: register the public key',
    disabled: !downloaded,
    onClick: () => {
      const attempt = async (): Promise<void> => {
        continueButton.disabled = true;
        registerStatus.setSubmitting('Submitted, waiting for confirmation…');
        try {
          await registerPublicKey(session.token, loaded.universityId, JSON.stringify(loaded.publicKeyJwk));
          registerStatus.setConfirmed('Confirmed. Public key registered.');
          registered.textContent = 'The public key is registered with the server. Complaint pages are now available.';
          registered.className = 'text-sm text-success';
        } catch (error_) {
          continueButton.disabled = false;
          registerStatus.setFailed(error_ instanceof Error ? error_.message : String(error_), () => { void attempt(); });
        }
      };
      void attempt();
    },
  });

  const status = card(
    'University key',
    badge('Private key loaded', 'success'),
    fingerprint,
    backupNote,
    downloadButton,
    downloadNote,
    canRegister ? continueButton : registrationNote,
    registerStatus.element,
    registered,
    error,
  );
  section.replaceChildren(heading, status);
};
