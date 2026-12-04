// Reopen and add-note controls on the UGC complaint detail page (M079).
//
// Reopen is UGC-only and only offered for a finished complaint. A note is
// sealed in the browser with the university community key (unwrapped from
// the UGC copy) so the university and students can read it. Staff-involved
// complaint text stays UGC-only; the note uses the community key on purpose.

import { unwrapAesKeyBytes } from '@usafe/crypto';
import { base64ToBytes } from '@usafe/shared';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { textarea } from '../ui/textarea';
import { toast } from '../ui/toast';
import type { StaffSession } from '../university/auth';
import { getLoadedUgcKey } from './ugcKeys';
import {
  isValidNoteMessage,
  NOTE_MAX_LENGTH,
  postComplaintNote,
  postReopen,
  sealNote,
  uploadNoteBlob,
} from './noteSeal';

const authHeaders = (token: string): { authorization: string } => ({
  authorization: `Bearer ${token}`,
});

const fetchWrappedCommunityKey = async (
  token: string,
  universityId: string,
): Promise<string> => {
  const response = await fetch(
    `/api/ugc/universities/${encodeURIComponent(universityId)}/community-key`,
    { headers: authHeaders(token) },
  );
  if (response.status === 404) {
    throw new Error(
      'This university has not created a community key, so a note cannot be sealed for students.',
    );
  }
  if (!response.ok) {
    throw new Error(
      `The wrapped community key could not be fetched (status ${response.status}).`,
    );
  }
  const body = (await response.json()) as { wrappedForUgc?: string };
  if (typeof body.wrappedForUgc !== 'string' || body.wrappedForUgc === '') {
    throw new Error('The wrapped community key response was malformed.');
  }
  return body.wrappedForUgc;
};

export const renderReopenControl = (
  session: StaffSession,
  complaint: { id: string; status: string; reopened: boolean },
  onUpdated: () => void,
): HTMLElement => {
  const note = document.createElement('p');
  note.className = 'text-sm text-slate-600';
  if (complaint.status !== 'finished') {
    note.textContent = complaint.reopened
      ? 'This complaint has been reopened and is pending investigation.'
      : 'Only a finished complaint can be reopened.';
    return card('Reopen', note);
  }

  note.textContent =
    'Reopening sets the status back to pending investigation and marks the complaint Reopened. The previous outcome stays on record.';
  let confirm = false;
  const action = button({
    label: 'Reopen complaint',
    onClick: () => {
      if (!confirm) {
        confirm = true;
        action.textContent = 'Confirm reopen';
        note.textContent =
          'This cannot be undone by the university. Confirm to reopen.';
        return;
      }
      action.disabled = true;
      void (async () => {
        try {
          await postReopen(session.token, complaint.id);
          toast('Complaint reopened.', 'success');
          onUpdated();
        } catch (error) {
          action.disabled = false;
          confirm = false;
          action.textContent = 'Reopen complaint';
          toast(
            error instanceof Error ? error.message : 'Could not reopen.',
            'danger',
          );
        }
      })();
    },
  });
  return card('Reopen', note, action);
};

export const renderAddNoteControl = (
  session: StaffSession,
  complaint: { id: string; universityId: string },
  onUpdated: () => void,
): HTMLElement => {
  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'Notes are sealed with the university community key, so the university and enrolled students can read them. Do not put a student name in a note.';

  const field = textarea({
    id: `ugc-note-${complaint.id}`,
    label: 'Note',
    rows: 4,
    placeholder: 'What should the university and students know?',
  });
  const control = field.querySelector('textarea');
  const error = document.createElement('p');
  error.className = 'hidden text-sm text-danger';
  error.setAttribute('role', 'alert');

  const submit = button({
    label: 'Add note',
    onClick: () => {
      const message = control?.value ?? '';
      if (!isValidNoteMessage(message)) {
        error.textContent = `Write a note of 1 to ${NOTE_MAX_LENGTH} characters.`;
        error.classList.remove('hidden');
        return;
      }
      const ugcKey = getLoadedUgcKey();
      if (ugcKey === null) {
        error.textContent =
          'Load the shared UGC key under Key setup before adding a note.';
        error.classList.remove('hidden');
        return;
      }
      error.classList.add('hidden');
      submit.disabled = true;
      void (async () => {
        try {
          const wrapped = await fetchWrappedCommunityKey(
            session.token,
            complaint.universityId,
          );
          const communityKey = await unwrapAesKeyBytes(
            base64ToBytes(wrapped),
            ugcKey.privateKey,
          );
          const sealed = await sealNote(message, communityKey);
          await uploadNoteBlob(session.token, sealed);
          await postComplaintNote(session.token, complaint.id, sealed.blobHash);
          toast('Note added.', 'success');
          onUpdated();
        } catch (caught) {
          submit.disabled = false;
          error.textContent =
            caught instanceof Error ? caught.message : 'Could not add the note.';
          error.classList.remove('hidden');
        }
      })();
    },
  });

  return card('Add note', intro, field, error, submit);
};
