// Complaint detail page for university staff (M067).
//
// Opens a complaint of this university, fetches its sealed payload blob,
// decrypts it with the community key and renders the description, accused
// details and the evidence manifest. Every evidence file is fetched as an
// encrypted blob, its per-file key is unwrapped with the university private
// key, and it is decrypted chunk by chunk in the browser; the plaintext
// SHA-256 is verified against the manifest for the green "Integrity verified"
// tick (a tampered blob shows a red warning instead). The status history is
// shown at the bottom.

import { badge, statusBadge } from '../ui/badge';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { input } from '../ui/input';
import { toast } from '../ui/toast';
import type { Status } from '@usafe/shared';
import { openPayload, type SealedPayload } from '@usafe/crypto';
import {
  parseSealedPayloadBlob,
  type ComplaintPayload,
  type EvidenceManifestEntry,
} from '@usafe/shared';
import type { StaffSession } from './auth';
import { getLoadedRoleKey } from './staffKeys';
import {
  getLoadedCommunityKey,
  hasStoredCommunityKeyBackup,
  importCommunityKeyFile,
  unlockStoredCommunityKey,
} from './communityKeyAccess';
import {
  decryptEvidenceBlob,
  unwrapEvidenceFileKey,
  verifyEvidenceIntegrity,
} from './evidenceCrypto';

interface HistoryEntryView {
  status: Status;
  at: string;
  actorRole: string;
}

interface ComplaintView {
  id: string;
  universityId?: string;
  category: string;
  urgency?: string;
  status: Status;
  supportCount: number;
  ownerRole?: string;
  escalated?: boolean;
  reopened?: boolean;
  createdAt: string;
  deadlineAt?: string;
  payloadLocator?: string | null;
  payloadHash?: string;
}

export interface ComplaintDetailOptions {
  session: StaffSession;
  complaintId: string;
}

const authHeaders = (token: string): { authorization: string } => ({
  authorization: `Bearer ${token}`,
});

export const renderComplaintDetail = async (
  outlet: HTMLElement,
  { session, complaintId }: ComplaintDetailOptions,
): Promise<void> => {
  const back = document.createElement('a');
  back.href = '#/complaints';
  back.className = 'text-sm text-primary underline';
  back.textContent = 'Back to complaints';

  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col gap-3';
  wrapper.append(back);

  const loading = document.createElement('p');
  loading.className = 'text-sm text-slate-600';
  loading.textContent = 'Loading complaint…';
  wrapper.append(loading);
  outlet.replaceChildren(wrapper);

  let complaint: ComplaintView;
  let history: HistoryEntryView[];
  try {
    const [complaintResponse, historyResponse] = await Promise.all([
      fetch(`/api/complaints/${encodeURIComponent(complaintId)}`, {
        headers: authHeaders(session.token),
      }),
      fetch(
        `/api/complaints/${encodeURIComponent(complaintId)}/history`,
        { headers: authHeaders(session.token) },
      ),
    ]);
    if (complaintResponse.status === 404) {
      throw new Error('This complaint does not exist.');
    }
    if (!complaintResponse.ok || !historyResponse.ok) {
      throw new Error(
        `The complaint could not be loaded (status ${complaintResponse.status}).`,
      );
    }
    const complaintBody = (await complaintResponse.json()) as {
      complaint?: ComplaintView;
    };
    const historyBody = (await historyResponse.json()) as {
      entries?: HistoryEntryView[];
    };
    if (complaintBody.complaint === undefined) {
      throw new Error('The complaint record was malformed.');
    }
    complaint = complaintBody.complaint;
    history = historyBody.entries ?? [];
  } catch (error) {
    loading.remove();
    const message = document.createElement('p');
    message.className = 'text-sm text-danger';
    message.textContent =
      error instanceof Error ? error.message : 'Could not load the complaint.';
    wrapper.append(message);
    return;
  }

  loading.remove();
  wrapper.append(renderHeader(complaint));

  // Staff-involved complaints are redacted for the university viewer: no
  // ownerRole field arrives at all. The UGC owns them; nothing to decrypt.
  if (complaint.ownerRole === undefined) {
    wrapper.append(
      card(
        'Handled by the UGC',
        (() => {
          const text = document.createElement('p');
          text.className = 'text-sm text-slate-600';
          text.textContent =
            'This complaint involves a staff member, so the UGC handles it. The university sees only its status and support count.';
          return text;
        })(),
      ),
    );
    wrapper.append(renderHistory(history));
    return;
  }

  wrapper.append(renderHistory(history));
  renderPayloadSection(wrapper, session, complaint, () => {
    void renderComplaintDetail(outlet, { session, complaintId: complaint.id });
  });
};

// ---------------------------------------------------------------------------

const renderHeader = (complaint: ComplaintView): HTMLElement =>
  card(
    `Complaint ${complaint.id}`,
    (() => {
      const line = document.createElement('p');
      line.className = 'text-sm text-slate-600';
      line.textContent =
        `Filed ${formatDate(complaint.createdAt)}` +
        (complaint.deadlineAt === undefined
          ? ''
          : ` · deadline ${formatDate(complaint.deadlineAt)}`);
      line.append(document.createElement('br'));
      const supports = document.createElement('span');
      supports.textContent = `${complaint.supportCount} ${complaint.supportCount === 1 ? 'student supports' : 'students support'} this complaint`;
      line.append(supports);
      return line;
    })(),
    (() => {
      const badges = document.createElement('div');
      badges.className = 'mt-2 flex flex-wrap gap-1';
      badges.append(statusBadge(complaint.status));
      if (complaint.urgency !== undefined) {
        badges.append(
          badge(
            complaint.urgency,
            complaint.urgency === 'urgent' ? 'danger' : 'neutral',
          ),
        );
      }
      badges.append(badge(titleCase(complaint.category), 'neutral'));
      if (complaint.escalated === true) {
        badges.append(badge('Overdue', 'danger'));
      }
      if (complaint.reopened === true) {
        badges.append(badge('Reopened', 'warning'));
      }
      return badges;
    })(),
  );

const renderHistory = (history: HistoryEntryView[]): HTMLElement =>
  card(
    'Status history',
    (() => {
      if (history.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'text-sm text-slate-500';
        empty.textContent = 'No status changes yet.';
        return empty;
      }
      const list = document.createElement('ol');
      list.className = 'space-y-1 text-sm text-slate-600';
      for (const entry of history) {
        const item = document.createElement('li');
        item.textContent = `${formatDate(entry.at)} — ${actorLabel(entry.actorRole)}: ${statusLabel(entry.status)}`;
        list.append(item);
      }
      return list;
    })(),
  );

// ---------------------------------------------------------------------------
// Payload decryption
// ---------------------------------------------------------------------------

const renderPayloadSection = (
  wrapper: HTMLElement,
  session: StaffSession,
  complaint: ComplaintView,
  onCommunityKeyUnlocked: () => void,
): void => {
  const section = document.createElement('div');
  section.className = 'flex flex-col gap-3';
  wrapper.append(section);

  if (complaint.payloadLocator === null || complaint.payloadLocator === undefined) {
    section.append(
      card(
        'Encrypted payload',
        (() => {
          const text = document.createElement('p');
          text.className = 'text-sm text-slate-600';
          text.textContent =
            'No encrypted payload was uploaded for this complaint, so there is nothing to decrypt. Real submissions store the description here.';
          return text;
        })(),
      ),
    );
    return;
  }

  const communityKey = getLoadedCommunityKey();
  if (communityKey === null) {
    section.append(communityKeyGate(session, complaint, onCommunityKeyUnlocked));
    return;
  }

  const locator = complaint.payloadLocator;

  const heading = document.createElement('p');
  heading.className = 'text-sm font-medium text-slate-600';
  heading.textContent = 'Decrypting the sealed payload…';
  section.append(heading);

  void (async () => {
    try {
      const payload = await fetchAndOpenPayload(locator, communityKey);
      heading.remove();
      renderPayload(section, payload);
      renderEvidence(section, payload.evidence ?? []);
    } catch (error) {
      heading.remove();
      section.append(integrityWarning(
        'The payload could not be decrypted or verified. It may have been tampered with, or the community key does not match this complaint.',
        error,
      ));
    }
  })();
};

const fetchAndOpenPayload = async (
  locator: string,
  communityKey: Uint8Array,
): Promise<ComplaintPayload> => {
  const response = await fetch(`/api/blobs/${locator}`);
  if (!response.ok) {
    throw new Error(`The payload blob could not be fetched (status ${response.status}).`);
  }
  const sealed: SealedPayload = parseSealedPayloadBlob(await response.text());
  const payload = (await openPayload(sealed, communityKey)) as Partial<ComplaintPayload>;
  if (
    typeof payload.description !== 'string' ||
    !Array.isArray(payload.evidence)
  ) {
    throw new Error('The decrypted payload has an unexpected format.');
  }
  return payload as ComplaintPayload;
};

const renderPayload = (
  section: HTMLElement,
  payload: ComplaintPayload,
): void => {
  const description = card('Description');
  const text = document.createElement('p');
  text.className = 'whitespace-pre-wrap text-sm text-slate-700';
  text.textContent = payload.description;
  description.append(text);
  section.append(description);

  if (
    payload.accusedPersonDetails !== undefined &&
    payload.accusedPersonDetails !== ''
  ) {
    const accused = card(
      'Accused person details',
      (() => {
        const inner = document.createElement('p');
        inner.className = 'whitespace-pre-wrap text-sm text-slate-700';
        inner.textContent = payload.accusedPersonDetails ?? '';
        return inner;
      })(),
    );
    section.append(accused);
  }
};

// ---------------------------------------------------------------------------
// Community key gate
// ---------------------------------------------------------------------------

const communityKeyGate = (
  session: StaffSession,
  complaint: ComplaintView,
  onUnlocked: () => void,
): HTMLElement =>
  card(
    'Community key required',
    (() => {
      const note = document.createElement('p');
      note.className = 'text-sm text-slate-600';
      note.textContent =
        'Complaint descriptions are sealed with the community key. Enter the staff passphrase used by your administrator to unlock this browser\u2019s copy.';
      return note;
    })(),
    (() => {
      const form = document.createElement('div');
      form.className = 'mt-2 flex flex-col gap-2';

      const universityId = session.staff.universityId ?? complaint.universityId ?? '';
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
        'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm';
      const fileWrap = document.createElement('div');
      fileWrap.className = 'flex w-full flex-col gap-1 text-sm font-medium text-slate-700';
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

// ---------------------------------------------------------------------------
// Evidence rendering
// ---------------------------------------------------------------------------

const renderEvidence = (
  section: HTMLElement,
  evidence: readonly EvidenceManifestEntry[],
): void => {
  if (evidence.length === 0) {
    return;
  }

  const privateKey = getLoadedRoleKey()?.privateKey ?? null;
  const heading = document.createElement('h3');
  heading.className = 'text-base font-semibold text-slate-900';
  heading.textContent = `Evidence (${evidence.length} ${evidence.length === 1 ? 'file' : 'files'})`;
  const list = document.createElement('div');
  list.className = 'flex flex-col gap-3';
  section.append(heading, list);

  for (const entry of evidence) {
    const item = document.createElement('div');
    item.className =
      'rounded-lg border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-2';
    list.append(item);
    renderEvidenceItem(item, entry, privateKey);
  }
};

const renderEvidenceItem = (
  item: HTMLElement,
  entry: EvidenceManifestEntry,
  privateKey: CryptoKey | null,
): void => {
  const name = document.createElement('p');
  name.className = 'text-sm font-medium text-slate-900';
  name.textContent = entry.name;
  const meta = document.createElement('p');
  meta.className = 'text-xs text-slate-500';
  meta.textContent = `${entry.type} · ${formatBytes(entry.size)}`;
  item.append(name, meta);

  if (privateKey === null) {
    const warning = integrityWarning(
      'The university private key is not loaded in this tab, so this file cannot be decrypted.',
    );
    item.append(warning);
    return;
  }

  const status = document.createElement('p');
  status.className = 'text-xs text-slate-500';
  status.textContent = 'Fetching and decrypting…';
  item.append(status);

  void (async () => {
    try {
      const response = await fetch(`/api/blobs/${entry.blobHash}`);
      if (!response.ok) {
        throw new Error(`blob status ${response.status}`);
      }
      const blob = new Uint8Array(await response.arrayBuffer());
      const fileKey = await unwrapEvidenceFileKey(entry.wrappedKey, privateKey);
      const plain = await decryptEvidenceBlob(blob, fileKey);
      const integrity = await verifyEvidenceIntegrity(plain, entry);
      status.remove();

      if (!integrity.ok) {
        item.append(
          integrityWarning(
            integrity.reason === 'size'
              ? 'Integrity check failed: the decrypted size does not match the manifest.'
              : 'Integrity check failed: the SHA-256 does not match the manifest. This file was tampered with.',
          ),
        );
        return;
      }

      item.append(integrityTick());
      item.append(fileView(entry, plain));
    } catch (error) {
      status.remove();
      item.append(
        integrityWarning(
          'Integrity check failed: the blob could not be decrypted. It may have been tampered with.',
          error,
        ),
      );
    }
  })();
};

const fileView = (
  entry: EvidenceManifestEntry,
  plain: Uint8Array,
): HTMLElement => {
  const blob = new Blob([plain as unknown as BlobPart], { type: entry.type });
  const url = URL.createObjectURL(blob);

  if (entry.type.startsWith('image/')) {
    const image = document.createElement('img');
    image.src = url;
    image.alt = entry.name;
    image.className = 'max-h-96 rounded-md border border-slate-200 object-contain';
    return image;
  }
  if (entry.type.startsWith('video/')) {
    const video = document.createElement('video');
    video.src = url;
    video.controls = true;
    video.className = 'max-h-96 rounded-md border border-slate-200';
    return video;
  }

  const link = document.createElement('a');
  link.href = url;
  link.download = entry.name;
  link.className =
    'inline-flex w-fit rounded-md border border-primary bg-white px-3 py-2 text-sm font-medium text-primary hover:bg-primary-light';
  link.textContent = 'Download file';
  return link;
};

const integrityTick = (): HTMLElement => {
  const tick = badge('Integrity verified', 'success');
  tick.className += ' w-fit';
  return tick;
};

const integrityWarning = (message: string, error?: unknown): HTMLElement => {
  const warning = document.createElement('div');
  warning.className =
    'flex items-start gap-2 rounded-md border border-danger bg-danger-light p-3 text-sm text-danger';
  warning.setAttribute('role', 'alert');
  warning.textContent = message;
  if (error !== undefined) {
    const detail = document.createElement('p');
    detail.className = 'sr-only';
    detail.textContent =
      error instanceof Error ? error.message : 'unknown decryption error';
    warning.append(detail);
  }
  return warning;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const titleCase = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1).replace('_', ' ');

const statusLabel = (status: Status): string => status.replaceAll('_', ' ');

const actorLabel = (role: string): string => {
  const labels: Record<string, string> = {
    student: 'Student',
    university: 'University',
    ugc: 'UGC',
    system: 'System',
  };
  return labels[role] ?? role;
};

const formatDate = (iso: string): string => new Date(iso).toLocaleString();

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes;
  let unit = 'B';
  for (const next of units) {
    if (value < 1024) {
      break;
    }
    value /= 1024;
    unit = next;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
};
