// Status change control for the university complaint detail page (M068).
//
// Only forward transitions are offered: not_started -> pending_investigation
// -> finished. Finishing opens a modal that requires an outcome message of at
// least 20 characters; the portal seals it with the community key, uploads the
// sealed blob and posts the hash plus locator to
// POST /api/complaints/:id/status. Every change shows a confirmation summary
// first, because status cannot be undone.

import type { Status } from '@usafe/shared';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { toast } from '../ui/toast';
import { createActionStatus } from '../ui/actionStatus';
import type { StaffSession } from './auth';
import { getLoadedCommunityKey } from './communityKeyAccess';
import { communityKeyGate } from './communityKeyGate';
import {
  isValidOutcomeMessage,
  OUTCOME_MIN_LENGTH,
  postStatusChange,
  sealOutcome,
  uploadOutcomeBlob,
} from './outcomeSeal';

export interface StatusControlOptions {
  session: StaffSession;
  complaintId: string;
  universityId: string;
  status: Status;
  /** Re-renders the detail page after a successful change. */
  onUpdated: () => void;
}

export const renderStatusControl = (
  outlet: HTMLElement,
  options: StatusControlOptions,
): void => {
  const body = document.createElement('div');
  body.className = 'flex flex-col gap-2';
  outlet.append(card('Status', body));

  if (options.status === 'finished') {
    const text = document.createElement('p');
    text.className = 'text-sm text-slate-600';
    text.textContent =
      'This complaint is finished. Status changes cannot be undone.';
    body.append(text);
    return;
  }

  if (options.status === 'not_started') {
    const next = button({
      label: 'Move to pending investigation',
      onClick: () => {
        confirmTransition(options, {
          title: 'Move to pending investigation',
          lines: [
            `Complaint ${options.complaintId} will move from Not started to Pending investigation.`,
            'The student portal sees the new status immediately.',
            'This cannot be undone.',
          ],
          confirmLabel: 'Move forward',
          run: async () => {
            await postStatusChange(options.session.token, options.complaintId, {
              newStatus: 'pending_investigation',
              outcomeHash: null,
              outcomeLocator: null,
            });
          },
        });
      },
    });
    body.append(next);
    return;
  }

  const finish = button({
    label: 'Finish with outcome',
    onClick: () => {
      if (getLoadedCommunityKey() === null) {
        body.append(communityKeyGate(options.universityId, options.onUpdated));
        finish.disabled = true;
        return;
      }
      openOutcomeModal(options);
    },
  });
  body.append(finish);
};

// ---------------------------------------------------------------------------
// Confirmation and outcome dialogs
// ---------------------------------------------------------------------------

const openDialog = (
  title: string,
  content: HTMLElement,
): { dialog: HTMLDialogElement; footer: HTMLElement } => {
  const dialog = document.createElement('dialog');
  dialog.className =
    'w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 shadow-xl';

  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col gap-4 p-4';

  const heading = document.createElement('h2');
  heading.className = 'text-base font-semibold text-slate-900';
  heading.textContent = title;

  const body = document.createElement('div');
  body.className = 'flex flex-col gap-3 text-sm text-slate-600';
  body.append(content);

  const footer = document.createElement('div');
  footer.className = 'flex justify-end gap-2';

  wrapper.append(heading, body, footer);
  dialog.append(wrapper);
  dialog.addEventListener('close', () => {
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, footer };
};

const closeDialog = (dialog: HTMLDialogElement): void => {
  dialog.close();
};

/** Summary + confirm dialog shared by both forward transitions. */
const confirmTransition = (
  options: StatusControlOptions,
  config: {
    title: string;
    lines: string[];
    confirmLabel: string;
    run: () => Promise<void>;
  },
): void => {
  const summary = document.createElement('ul');
  summary.className = 'list-disc pl-5 space-y-1';
  for (const line of config.lines) {
    const item = document.createElement('li');
    item.textContent = line;
    summary.append(item);
  }

  const status = createActionStatus();

  const { dialog, footer } = openDialog(config.title, summary);

  const confirm = button({
    label: config.confirmLabel,
    onClick: () => {
      const attempt = async (): Promise<void> => {
        confirm.disabled = true;
        status.setSubmitting('Submitted, waiting for confirmation…');
        try {
          await config.run();
          status.setConfirmed('Confirmed. Status updated.');
          toast('Status updated.', 'success');
          options.onUpdated();
          closeDialog(dialog);
        } catch (submitError: unknown) {
          confirm.disabled = false;
          const message =
            submitError instanceof Error
              ? submitError.message
              : 'The status change failed.';
          status.setFailed(message, () => { void attempt(); });
        }
      };
      void attempt();
    },
  });
  footer.append(confirm);
  summary.append(status.element);
};

/**
 * The finish modal: outcome message first (minimum 20 characters, example
 * text shown), then the confirmation summary, then the sealed upload.
 */
const openOutcomeModal = (options: StatusControlOptions): void => {
  const content = document.createElement('div');
  content.className = 'flex flex-col gap-2';
  renderOutcomeForm(content, options, '');
  openDialog('Finish this complaint', content);
};

/** Builds the outcome-message form inside `content`. */
const renderOutcomeForm = (
  content: HTMLElement,
  options: StatusControlOptions,
  initialMessage: string,
): void => {
  content.replaceChildren();

  const label = document.createElement('label');
  label.htmlFor = 'complaint-outcome-message';
  label.className = 'text-sm font-medium text-slate-700';
  label.textContent = 'Outcome message';
  const textarea = document.createElement('textarea');
  textarea.id = 'complaint-outcome-message';
  textarea.rows = 4;
  textarea.value = initialMessage;
  textarea.className =
    'w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary-light';
  textarea.placeholder = `For example: 2 students suspended for one semester (at least ${OUTCOME_MIN_LENGTH} characters)`;
  content.append(label, textarea);

  const error = document.createElement('p');
  error.className = 'hidden text-sm text-danger';
  error.setAttribute('role', 'alert');
  content.append(error);

  const continueButton = button({
    label: 'Continue',
    onClick: () => {
      const message = textarea.value.trim();
      if (!isValidOutcomeMessage(message)) {
        error.textContent = `Write at least ${OUTCOME_MIN_LENGTH} characters describing the outcome.`;
        error.classList.remove('hidden');
        return;
      }
      renderConfirmation(content, options, message);
    },
  });
  content.append(continueButton);
};

/** Replaces the modal content with the final confirmation summary. */
const renderConfirmation = (
  content: HTMLElement,
  options: StatusControlOptions,
  message: string,
): void => {
  content.replaceChildren();

  const summary = document.createElement('ul');
  summary.className = 'list-disc pl-5 space-y-1';
  for (const line of [
    `Complaint ${options.complaintId} will move from Pending investigation to Finished.`,
    `Outcome message: \u201C${message}\u201D`,
    'The message is sealed with the community key, uploaded as a blob, and becomes readable to enrolled students.',
    'This cannot be undone.',
  ]) {
    const item = document.createElement('li');
    item.textContent = line;
    summary.append(item);
  }
  content.append(summary);

  const error = document.createElement('p');
  error.className = 'hidden text-sm text-danger';
  error.setAttribute('role', 'alert');

  const status = createActionStatus();
  const row = document.createElement('div');
  row.className = 'flex justify-end gap-2';
  const back = button({
    label: 'Back',
    variant: 'secondary',
    onClick: () => {
      // Rebuild the outcome form in place, keeping the typed message.
      renderOutcomeForm(content, options, message);
    },
  });
  let prepared: Awaited<ReturnType<typeof sealOutcome>> | null = null;
  const confirm = button({
    label: 'Confirm and finish',
    onClick: () => {
      const attempt = async (): Promise<void> => {
        confirm.disabled = true;
        back.disabled = true;
        status.setSubmitting('Submitted, waiting for confirmation…');
        const communityKey = getLoadedCommunityKey();
        if (communityKey === null) {
          confirm.disabled = false;
          back.disabled = false;
          status.setFailed('The community key is no longer loaded.');
          return;
        }
        const timeoutMs = 180_000;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs);
        });
        try {
          const sealed = prepared ?? await sealOutcome(message, communityKey);
          prepared = sealed;
          await Promise.race([
            (async () => {
              await uploadOutcomeBlob(options.session.token, sealed);
              await postStatusChange(options.session.token, options.complaintId, {
                newStatus: 'finished',
                outcomeHash: sealed.outcomeHash,
                outcomeLocator: sealed.blobHash,
              });
            })(),
            timeoutPromise,
          ]);
          status.setConfirmed('Confirmed. Complaint finished.');
          toast('Complaint finished. Students can read the outcome.', 'success');
          options.onUpdated();
          content.closest('dialog')?.close();
        } catch (submitError) {
          confirm.disabled = false;
          back.disabled = false;
          if (submitError instanceof Error && submitError.message === '__timeout__') {
            status.setTimeout(() => { void attempt(); });
          } else {
            const msg = submitError instanceof Error ? submitError.message : 'The status change failed.';
            status.setFailed(msg, () => { void attempt(); });
          }
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      void attempt();
    },
  });
  row.append(back, confirm);
  content.append(status.element, error, row);
};
