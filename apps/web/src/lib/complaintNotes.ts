// Shared UGC note helpers for M079.
//
// A UGC note is complaint text sealed with the university community key and
// stored as a blob. The ledger keeps only the blob hash (`ml_notes`), never
// the plaintext. Students and university staff open notes locally with the
// community key; the UGC can also reopen a finished complaint.

import { sealPayload, openPayload, type SealedPayload } from "@usafe/crypto";
import {
  parseSealedPayloadBlob,
  serializeSealedPayloadBlob,
} from "@usafe/shared";
import { sha256Hex } from "../university/evidenceCrypto";

export interface ComplaintNoteLocator {
  sealedBlobHash: string;
  at: string;
}

/** Maximum note length, in characters. */
export const NOTE_MAX_LENGTH = 2000;

export const isValidNoteMessage = (message: string): boolean => {
  const trimmed = message.trim();
  return trimmed.length > 0 && trimmed.length <= NOTE_MAX_LENGTH;
};

export interface SealedNote {
  /** JSON blob document, ready to upload as the request body. */
  blobText: string;
  /** SHA-256 hex of the blob document — its locator in the blob store. */
  blobHash: string;
}

/** Seals a note plaintext `{v: 1, message}` with the community key. */
export const sealNote = async (
  message: string,
  communityKey: Uint8Array,
): Promise<SealedNote> => {
  const sealed: SealedPayload = await sealPayload(
    { v: 1, message: message.trim() },
    communityKey,
  );
  const blobText = serializeSealedPayloadBlob(
    sealed.iv,
    sealed.ciphertext,
    sealed.payloadHash,
  );
  return {
    blobText,
    blobHash: await sha256Hex(new TextEncoder().encode(blobText)),
  };
};

/** Uploads the sealed note blob; the server verifies the hash itself. */
export const uploadNoteBlob = async (
  token: string,
  sealed: SealedNote,
): Promise<void> => {
  const response = await fetch(`/api/blobs?hash=${sealed.blobHash}`, {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      authorization: `Bearer ${token}`,
    },
    body: new Blob([sealed.blobText]),
  });
  if (!response.ok) {
    throw new Error(`The note blob was rejected (status ${response.status}).`);
  }
};

/** Records the sealed note hash against the complaint. */
export const postComplaintNote = async (
  token: string,
  complaintId: string,
  sealedBlobHash: string,
): Promise<void> => {
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/notes`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sealedBlobHash }),
    },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    const detail =
      body !== null && typeof body.error === "string" ? body.error : "";
    throw new Error(
      detail === ""
        ? `The note was rejected (status ${response.status}).`
        : detail,
    );
  }
};

/** Reopens a finished complaint (UGC only). */
export const postReopen = async (
  token: string,
  complaintId: string,
): Promise<void> => {
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/reopen`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    },
  );
  if (response.status === 403) {
    throw new Error("Only the UGC can reopen a complaint.");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    const detail =
      body !== null && typeof body.error === "string" ? body.error : "";
    throw new Error(
      detail === "" ? `Reopen failed (status ${response.status}).` : detail,
    );
  }
};

export interface FetchComplaintNotesOptions {
  token?: string;
  universityId?: string;
}

/** Fetches sealed note locators for a complaint. */
export const fetchComplaintNotes = async (
  complaintId: string,
  options: FetchComplaintNotesOptions = {},
): Promise<ComplaintNoteLocator[]> => {
  const query =
    options.universityId === undefined
      ? ""
      : `?university=${encodeURIComponent(options.universityId)}`;
  const headers: Record<string, string> = {};
  if (options.token !== undefined) {
    headers.authorization = `Bearer ${options.token}`;
  }
  const response = await fetch(
    `/api/complaints/${encodeURIComponent(complaintId)}/notes${query}`,
    { headers },
  );
  if (!response.ok) {
    throw new Error(`Notes could not be loaded (status ${response.status}).`);
  }
  const body = (await response.json()) as { notes?: unknown };
  return Array.isArray(body.notes)
    ? body.notes.filter(
        (entry): entry is ComplaintNoteLocator =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as ComplaintNoteLocator).sealedBlobHash === "string" &&
          typeof (entry as ComplaintNoteLocator).at === "string",
      )
    : [];
};

/** Opens a community-key-sealed note. Returns null on any failure. */
export const openComplaintNote = async (
  blobText: string,
  communityKey: Uint8Array,
): Promise<string | null> => {
  try {
    const sealed: SealedPayload = parseSealedPayloadBlob(blobText);
    const payload = (await openPayload(sealed, communityKey)) as {
      message?: unknown;
    };
    return typeof payload.message === "string" ? payload.message : null;
  } catch {
    return null;
  }
};

const formatDate = (iso: string): string => new Date(iso).toLocaleString();

/**
 * Renders the notes card. Each note is decrypted in place with the community
 * key when it is available; otherwise a placeholder tells the viewer to
 * unlock the key.
 */
export const renderComplaintNotes = (
  notes: readonly ComplaintNoteLocator[],
  communityKey: Uint8Array | null,
  fetchBlobText: (hash: string) => Promise<string>,
): HTMLElement => {
  const section = document.createElement("div");
  section.className = "flex flex-col gap-2";

  const heading = document.createElement("h3");
  heading.className = "text-base font-semibold text-slate-900";
  heading.textContent = "UGC notes";
  section.append(heading);

  if (notes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "text-sm text-slate-500";
    empty.textContent = "No notes have been added to this complaint yet.";
    section.append(empty);
    return section;
  }

  const list = document.createElement("ol");
  list.className = "space-y-2 text-sm text-slate-700";
  for (const note of notes) {
    const item = document.createElement("li");
    const when = document.createElement("p");
    when.className = "text-xs text-slate-500";
    when.textContent = formatDate(note.at);
    const body = document.createElement("p");
    body.className = "whitespace-pre-wrap";
    if (communityKey === null) {
      body.textContent =
        "A sealed note is present. Unlock the university community key to read it.";
    } else {
      body.textContent = "Opening note…";
      const key = communityKey;
      void (async () => {
        try {
          const message = await openComplaintNote(
            await fetchBlobText(note.sealedBlobHash),
            key,
          );
          body.textContent =
            message ?? "This note could not be decrypted or verified.";
        } catch {
          body.textContent = "This note could not be decrypted or verified.";
        }
      })();
    }
    item.append(when, body);
    list.append(item);
  }
  section.append(list);
  return section;
};
