// Community key unlock prompt for the university portal (M067/M068).
//
// Shown wherever a view needs the community key but it is not loaded in
// memory: enter the staff passphrase (this browser's encrypted copy) or
// import the backup file downloaded by the administrator.

import { input } from '../ui/input';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { toast } from '../ui/toast';
import {
  hasStoredCommunityKeyBackup,
  importCommunityKeyFile,
  unlockStoredCommunityKey,
} from './communityKeyAccess';

export const communityKeyGate = (
  universityId: string,
  onUnlocked: () => void,
): HTMLElement =>
  card(
    'Community key required',
    (() => {
      const note = document.createElement('p');
      note.className = 'text-sm text-slate-600';
      note.textContent =
        'Complaint descriptions and outcomes are sealed with the community key. Enter the staff passphrase used by your administrator to unlock this browser\u2019s copy.';
      return note;
    })(),
    (() => {
      const form = document.createElement('div');
      form.className = 'mt-2 flex flex-col gap-2';

      const passphraseInput = input({
        id: 'detail-community-passphrase',
        label: 'Staff passphrase',
        type: 'password',
        placeholder: 'community key passphrase',
      });

      const fileLabel = document.createElement('label');
      fileLabel.className = 'text-sm font-medium text-slate-700';
      fileLabel.textContent = 'Community key backup file (first time only)';
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'application/json,.json';
      fileInput.className =
        'w-full rounded-md border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm';
      const fileWrap = document.createElement('div');
      fileWrap.className =
        'flex w-full flex-col gap-1 text-sm font-medium text-slate-700';
      fileWrap.append(fileLabel, fileInput);

      const error = document.createElement('p');
      error.className = 'hidden text-sm text-danger';
      error.setAttribute('role', 'alert');

      const unlock = button({
        label: 'Unlock community key',
        onClick: () => {
          const passphrase =
            passphraseInput.querySelector<HTMLInputElement>(
              '#detail-community-passphrase',
            )?.value ?? '';
          const files = fileInput.files;
          void (async () => {
            try {
              if (files !== null && files.length > 0) {
                await importCommunityKeyFile(
                  universityId,
                  await files[0]!.text(),
                  passphrase,
                );
              } else {
                await unlockStoredCommunityKey(universityId, passphrase);
              }
              toast('Community key unlocked.', 'success');
              onUnlocked();
            } catch (unlockError) {
              error.textContent =
                unlockError instanceof Error
                  ? unlockError.message
                  : 'The community key could not be unlocked.';
              error.classList.remove('hidden');
            }
          })();
        },
      });

      form.append(passphraseInput, fileWrap, unlock, error);

      // Hide the file picker when this browser already stores the backup.
      void hasStoredCommunityKeyBackup(universityId).then((stored) => {
        if (stored) {
          fileWrap.classList.add('hidden');
        }
      });

      return form;
    })(),
  );
