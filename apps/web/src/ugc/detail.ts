// UGC complaint detail page (M078).
//
// Shows everything the university sees, but every key operation uses the
// shared UGC private key: normal complaints open through the community key
// copy wrapped for the UGC (M065/M078 route), staff-involved complaints
// open through the per-complaint UGC-only key sealed inside the envelope.
// Evidence per-file keys are always wrapped for the UGC, so the UGC can read
// both kinds. The status history, the escalation reason and UGC notes
// (empty until M079 adds the flow) sit below.

import { badge, statusBadge } from "../ui/badge";
import { button } from "../ui/button";
import { card } from "../ui/card";
import { textarea } from "../ui/textarea";
import { toast } from "../ui/toast";
import type { Status } from "@usafe/shared";
import {
  base64ToBytes,
  type ComplaintPayload,
  type EvidenceManifestEntry,
} from "@usafe/shared";
import { unwrapAesKeyBytes } from "@usafe/crypto";
import type { StaffSession } from "../university/auth";
import {
  decryptEvidenceBlob,
  unwrapEvidenceFileKey,
  verifyEvidenceIntegrity,
} from "../university/evidenceCrypto";
import { getLoadedUgcKey } from "./ugcKeys";
import { openUgcComplaintPayload, openUgcOutcome } from "./payloadOpen";
import {
  fetchComplaintNotes,
  isValidNoteMessage,
  postComplaintNote,
  postReopen,
  renderComplaintNotes,
  sealNote,
  type ComplaintNoteLocator,
  uploadNoteBlob,
} from "../lib/complaintNotes";
import { renderUgcStatusControl } from "./statusControl";
import { openUgcOnlyOutcome } from "./outcomeSeal";

interface HistoryEntryView {
  status: Status;
  at: string;
  actorRole: string;
}

interface ComplaintView {
  id: string;
  universityId: string;
  category: string;
  urgency: string;
  status: Status;
  supportCount: number;
  ownerRole: string;
  escalated: boolean;
  reopened: boolean;
  createdAt: string;
  deadlineAt: string;
  payloadLocator: string | null;
  outcomeHash: string | null;
  outcomeLocator?: string | null;
  outcomeLocatorUgc?: string | null;
}

const authHeaders = (token: string): { authorization: string } => ({
  authorization: `Bearer ${token}`,
});

const titleCase = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1).replace("_", " ");

const statusLabel = (status: Status): string => status.replaceAll("_", " ");

const actorLabel = (role: string): string => {
  const labels: Record<string, string> = {
    student: "Student",
    university: "University",
    ugc: "UGC",
    system: "System",
  };
  return labels[role] ?? role;
};

const formatDate = (iso: string): string => new Date(iso).toLocaleString();

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KiB", "MiB", "GiB"];
  let value = bytes;
  let unit = "B";
  for (const next of units) {
    if (value < 1024) {
      break;
    }
    value /= 1024;
    unit = next;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
};

const integrityTick = (): HTMLElement => {
  const tick = badge("Integrity verified", "success");
  tick.className += " w-fit";
  return tick;
};

const integrityWarning = (message: string, error?: unknown): HTMLElement => {
  const warning = document.createElement("div");
  warning.className =
    "flex items-start gap-2 rounded-md border border-danger bg-danger-light p-3 text-sm text-danger";
  warning.setAttribute("role", "alert");
  warning.textContent = message;
  if (error !== undefined) {
    const detail = document.createElement("p");
    detail.className = "sr-only";
    detail.textContent =
      error instanceof Error ? error.message : "unknown decryption error";
    warning.append(detail);
  }
  return warning;
};

export interface UgcComplaintDetailOptions {
  session: StaffSession;
  complaintId: string;
}

export const renderUgcComplaintDetail = async (
  outlet: HTMLElement,
  { session, complaintId }: UgcComplaintDetailOptions,
): Promise<void> => {
  const back = document.createElement("a");
  back.href = "#/complaints";
  back.className = "text-sm text-primary underline";
  back.textContent = "Back to all complaints";

  const wrapper = document.createElement("div");
  wrapper.className = "flex flex-col gap-3";
  wrapper.append(back);

  const loading = document.createElement("p");
  loading.className = "text-sm text-slate-600";
  loading.textContent = "Loading complaint…";
  wrapper.append(loading);
  outlet.replaceChildren(wrapper);

  let complaint: ComplaintView;
  let history: HistoryEntryView[];
  try {
    const [complaintResponse, historyResponse] = await Promise.all([
      fetch(`/api/complaints/${encodeURIComponent(complaintId)}`, {
        headers: authHeaders(session.token),
      }),
      fetch(`/api/complaints/${encodeURIComponent(complaintId)}/history`, {
        headers: authHeaders(session.token),
      }),
    ]);
    if (complaintResponse.status === 404) {
      throw new Error("This complaint does not exist.");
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
      throw new Error("The complaint record was malformed.");
    }
    complaint = complaintBody.complaint;
    history = historyBody.entries ?? [];
  } catch (error) {
    loading.remove();
    const message = document.createElement("p");
    message.className = "text-sm text-danger";
    message.textContent =
      error instanceof Error ? error.message : "Could not load the complaint.";
    wrapper.append(message);
    return;
  }

  loading.remove();
  wrapper.append(renderHeader(complaint));
  if (complaint.escalated) {
    wrapper.append(renderEscalation(complaint));
  }
  wrapper.append(renderHistory(history));

  // M079: reopen control and UGC notes. Reopen is offered only for finished
  // complaints; notes are sealed with the university community key so both
  // the university and enrolled students can read them.
  const notesSection = document.createElement("div");
  notesSection.className = "flex flex-col gap-3";
  const reopenControl = renderReopenControl(session, complaint);
  notesSection.append(reopenControl);

  let notes: ComplaintNoteLocator[] = [];
  try {
    notes = await fetchComplaintNotes(complaintId, {
      token: session.token,
      universityId: complaint.universityId,
    });
  } catch {
    notes = [];
  }
  const ugcKey = getLoadedUgcKey();
  let communityKey: Uint8Array | null = null;
  if (ugcKey !== null) {
    try {
      const wrapped = await fetch(
        `/api/ugc/universities/${encodeURIComponent(
          complaint.universityId,
        )}/community-key`,
        { headers: authHeaders(session.token) },
      );
      if (wrapped.ok) {
        const body = (await wrapped.json()) as { wrappedForUgc?: string };
        if (
          typeof body.wrappedForUgc === "string" &&
          body.wrappedForUgc !== ""
        ) {
          communityKey = await unwrapAesKeyBytes(
            base64ToBytes(body.wrappedForUgc),
            ugcKey.privateKey,
          );
        }
      }
    } catch {
      // Community key unavailable: notes stay sealed.
    }
  }

  const addNoteControl = renderAddNoteControl(
    session,
    complaint,
    communityKey,
    () => {
      void (async () => {
        try {
          notes = await fetchComplaintNotes(complaintId, {
            token: session.token,
            universityId: complaint.universityId,
          });
          notesSection.replaceChildren(
            reopenControl,
            renderComplaintNotes(notes, communityKey, async (hash) => {
              const response = await fetch(`/api/blobs/${hash}`, {
                headers: authHeaders(session.token),
              });
              if (!response.ok) {
                throw new Error(`blob status ${response.status}`);
              }
              return response.text();
            }),
          );
        } catch {
          // Note refresh failures are non-fatal.
        }
      })();
    },
  );
  notesSection.append(addNoteControl);
  notesSection.append(
    renderComplaintNotes(notes, communityKey, async (hash) => {
      const response = await fetch(`/api/blobs/${hash}`, {
        headers: authHeaders(session.token),
      });
      if (!response.ok) {
        throw new Error(`blob status ${response.status}`);
      }
      return response.text();
    }),
  );
  wrapper.append(notesSection);

  // M080: status control for UGC-owned complaints (staff-involved).
  // Only the UGC owner can move these forward; the university sees only the
  // redacted row with the new status.
  if (complaint.ownerRole === "ugc") {
    const ugcKey = getLoadedUgcKey();
    if (ugcKey !== null) {
      renderUgcStatusControl(wrapper, {
        session,
        complaintId: complaint.id,
        universityId: complaint.universityId,
        status: complaint.status,
        ugcPublicKeyJwk: ugcKey.publicKeyJwk,
        onUpdated: () => {
          void renderUgcComplaintDetail(outlet, {
            session,
            complaintId,
          });
        },
      });
    }
  }

  renderPayloadSection(wrapper, session, complaint);
};

// ---------------------------------------------------------------------------

const renderHeader = (complaint: ComplaintView): HTMLElement =>
  card(
    `Complaint ${complaint.id}`,
    (() => {
      const line = document.createElement("p");
      line.className = "text-sm text-slate-600";
      line.textContent =
        `Filed ${formatDate(complaint.createdAt)}` +
        ` · deadline ${formatDate(complaint.deadlineAt)}`;
      line.append(document.createElement("br"));
      const supports = document.createElement("span");
      supports.textContent = `${complaint.supportCount} ${complaint.supportCount === 1 ? "student supports" : "students support"} this complaint`;
      line.append(supports);
      return line;
    })(),
    (() => {
      const badges = document.createElement("div");
      badges.className = "mt-2 flex flex-wrap gap-1";
      badges.append(statusBadge(complaint.status));
      badges.append(
        badge(
          complaint.urgency,
          complaint.urgency === "urgent" ? "danger" : "neutral",
        ),
      );
      badges.append(badge(titleCase(complaint.category), "neutral"));
      if (complaint.escalated) {
        badges.append(badge("Overdue", "danger"));
      }
      if (complaint.reopened) {
        badges.append(badge("Reopened", "warning"));
      }
      if (complaint.ownerRole === "ugc") {
        badges.append(badge("UGC-owned", "primary"));
      }
      return badges;
    })(),
  );

/** The escalation reason: a deadline lapsed without the first action. */
const renderEscalation = (complaint: ComplaintView): HTMLElement => {
  const text = document.createElement("p");
  text.className = "text-sm text-slate-700";
  text.textContent =
    "The deadline for the first status change passed without action. The case is marked Overdue and pinned on the all-complaints list.";
  const deadline = document.createElement("p");
  deadline.className = "mt-1 text-xs text-slate-500";
  deadline.textContent = `Deadline was ${formatDate(complaint.deadlineAt)}.`;
  return card("Escalation", text, deadline);
};

const renderHistory = (history: HistoryEntryView[]): HTMLElement =>
  card(
    "Status history",
    (() => {
      if (history.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-sm text-slate-500";
        empty.textContent = "No status changes yet.";
        return empty;
      }
      const list = document.createElement("ol");
      list.className = "space-y-1 text-sm text-slate-600";
      for (const entry of history) {
        const item = document.createElement("li");
        item.textContent = `${formatDate(entry.at)} — ${actorLabel(entry.actorRole)}: ${statusLabel(entry.status)}`;
        list.append(item);
      }
      return list;
    })(),
  );

// ---------------------------------------------------------------------------
// M079: reopen control and add-note form
// ---------------------------------------------------------------------------

/** Offered only when the complaint is finished. A second click confirms. */
const renderReopenControl = (
  session: StaffSession,
  complaint: ComplaintView,
): HTMLElement => {
  const note = document.createElement("p");
  note.className = "text-sm text-slate-600";
  if (complaint.status !== "finished") {
    note.textContent = complaint.reopened
      ? "This complaint has been reopened and is pending investigation."
      : "Only a finished complaint can be reopened.";
    return card("Reopen", note);
  }

  note.textContent =
    "Reopening sets the status back to pending investigation and marks the complaint Reopened. The previous outcome stays on record. This cannot be undone by the university.";
  let confirm = false;
  const action = button({
    label: "Reopen complaint",
    onClick: () => {
      if (!confirm) {
        confirm = true;
        action.textContent = "Confirm reopen";
        note.textContent =
          "Confirm to reopen. The complaint moves back to pending investigation.";
        return;
      }
      action.disabled = true;
      void (async () => {
        try {
          await postReopen(session.token, complaint.id);
          toast("Complaint reopened.", "success");
          window.dispatchEvent(new Event("usafe-complaint-updated"));
        } catch (error) {
          action.disabled = false;
          confirm = false;
          action.textContent = "Reopen complaint";
          toast(
            error instanceof Error ? error.message : "Could not reopen.",
            "danger",
          );
        }
      })();
    },
  });
  return card("Reopen", note, action);
};

/** Seal a note with the university community key and record it. */
const renderAddNoteControl = (
  session: StaffSession,
  complaint: ComplaintView,
  communityKey: Uint8Array | null,
  onAdded: () => void,
): HTMLElement => {
  const intro = document.createElement("p");
  intro.className = "text-sm text-slate-600";
  intro.textContent =
    "Notes are sealed with the university community key, so the university and enrolled students can read them. Do not put a student name in a note.";

  const field = textarea({
    id: `ugc-note-${complaint.id}`,
    label: "Note",
    rows: 4,
    placeholder: "What should the university and students know?",
  });
  const control = field.querySelector("textarea");
  const error = document.createElement("p");
  error.className = "hidden text-sm text-danger";
  error.setAttribute("role", "alert");

  const submit = button({
    label: "Add note",
    disabled: communityKey === null,
    onClick: () => {
      const message = control?.value ?? "";
      if (!isValidNoteMessage(message)) {
        error.textContent = `Write a note of 1 to 2000 characters.`;
        error.classList.remove("hidden");
        return;
      }
      if (communityKey === null) {
        error.textContent =
          "Load the shared UGC key under Key setup before adding a note.";
        error.classList.remove("hidden");
        return;
      }
      error.classList.add("hidden");
      submit.disabled = true;
      void (async () => {
        try {
          const sealed = await sealNote(message, communityKey);
          await uploadNoteBlob(session.token, sealed);
          await postComplaintNote(session.token, complaint.id, sealed.blobHash);
          toast("Note added.", "success");
          onAdded();
        } catch (caught) {
          submit.disabled = false;
          error.textContent =
            caught instanceof Error
              ? caught.message
              : "Could not add the note.";
          error.classList.remove("hidden");
        }
      })();
    },
  });

  const disabledNote =
    communityKey === null ? document.createElement("p") : null;
  if (disabledNote !== null) {
    disabledNote.className = "text-xs text-slate-500";
    disabledNote.textContent =
      "Unlock the shared UGC key under Key setup to add notes.";
  }

  return card(
    "Add note",
    intro,
    disabledNote ?? document.createElement("div"),
    field,
    error,
    submit,
  );
};

// ---------------------------------------------------------------------------
// Payload and evidence decryption
// ---------------------------------------------------------------------------

const renderPayloadSection = (
  wrapper: HTMLElement,
  session: StaffSession,
  complaint: ComplaintView,
): void => {
  const section = document.createElement("div");
  section.className = "flex flex-col gap-3";
  wrapper.append(section);

  if (
    complaint.payloadLocator === null ||
    complaint.payloadLocator === undefined
  ) {
    section.append(
      card(
        "Encrypted payload",
        (() => {
          const text = document.createElement("p");
          text.className = "text-sm text-slate-600";
          text.textContent =
            "No encrypted payload was uploaded for this complaint, so there is nothing to decrypt.";
          return text;
        })(),
      ),
    );
    return;
  }

  const ugcKey = getLoadedUgcKey();
  if (ugcKey === null) {
    section.append(
      integrityWarning(
        "The shared UGC private key is not loaded in this tab. Load it under Key setup to read this complaint.",
      ),
    );
    return;
  }

  const heading = document.createElement("p");
  heading.className = "text-sm font-medium text-slate-600";
  heading.textContent = "Decrypting the sealed payload…";
  section.append(heading);

  const fetchCommunityKeyWrapped = async (
    universityId: string,
  ): Promise<string> => {
    const response = await fetch(
      `/api/ugc/universities/${encodeURIComponent(universityId)}/community-key`,
      { headers: authHeaders(session.token) },
    );
    if (response.status === 404) {
      throw new Error(
        "This university has not created a community key yet, so its complaint text cannot be read.",
      );
    }
    if (!response.ok) {
      throw new Error(
        `The wrapped community key could not be fetched (status ${response.status}).`,
      );
    }
    const body = (await response.json()) as { wrappedForUgc?: string };
    if (typeof body.wrappedForUgc !== "string" || body.wrappedForUgc === "") {
      throw new Error("The wrapped community key response was malformed.");
    }
    return body.wrappedForUgc;
  };

  const fetchBlob = async (hash: string): Promise<Uint8Array> => {
    const response = await fetch(`/api/blobs/${hash}`);
    if (!response.ok) {
      throw new Error(
        `The payload blob could not be fetched (status ${response.status}).`,
      );
    }
    return new Uint8Array(await response.arrayBuffer());
  };

  void (async () => {
    try {
      const opened = await openUgcComplaintPayload({
        ownerRole: complaint.ownerRole,
        universityId: complaint.universityId,
        payloadLocator: complaint.payloadLocator ?? null,
        privateKey: ugcKey.privateKey,
        fetchCommunityKeyWrapped,
        fetchBlob,
      });
      heading.remove();
      renderPayload(section, opened.payload);
      renderOutcome(
        section,
        session,
        complaint,
        opened.communityKey,
        ugcKey.privateKey,
      );
      renderEvidence(section, opened.payload.evidence ?? [], ugcKey.privateKey);
    } catch (error) {
      heading.remove();
      section.append(
        integrityWarning(
          "The payload could not be decrypted or verified. It may have been tampered with, or the UGC key does not match this complaint.",
          error,
        ),
      );
    }
  })();
};

const renderPayload = (
  section: HTMLElement,
  payload: ComplaintPayload,
): void => {
  const description = card("Description");
  const text = document.createElement("p");
  text.className = "whitespace-pre-wrap text-sm text-slate-700";
  text.textContent = payload.description;
  description.append(text);
  section.append(description);

  if (
    payload.accusedPersonDetails !== undefined &&
    payload.accusedPersonDetails !== ""
  ) {
    const inner = document.createElement("p");
    inner.className = "whitespace-pre-wrap text-sm text-slate-700";
    inner.textContent = payload.accusedPersonDetails ?? "";
    section.append(card("Accused person details", inner));
  }
};

const renderOutcome = (
  section: HTMLElement,
  session: StaffSession,
  complaint: ComplaintView,
  communityKey: Uint8Array | null,
  ugcPrivateKey: CryptoKey | null,
): void => {
  if (complaint.status !== "finished") {
    return;
  }
  const outcome = card("Outcome");
  const note = document.createElement("p");
  note.className = "text-sm text-slate-600";
  note.textContent = "Outcome recorded.";
  outcome.append(note);
  section.append(outcome);

  const fetchBlobText = async (hash: string): Promise<string> => {
    const response = await fetch(`/api/blobs/${hash}`, {
      headers: authHeaders(session.token),
    });
    if (!response.ok) {
      throw new Error(`blob status ${response.status}`);
    }
    return response.text();
  };

  // Try the community-key-sealed outcome first (readable by students and UGC).
  if (communityKey !== null && complaint.outcomeLocator !== null) {
    void (async () => {
      const message = await openUgcOutcome({
        outcomeLocator: complaint.outcomeLocator ?? null,
        outcomeHash: complaint.outcomeHash,
        communityKey,
        fetchBlobText,
      });
      if (message !== null) {
        const box = document.createElement("div");
        box.className =
          "mt-3 rounded-md border border-slate-200 bg-slate-50 p-3";
        const text = document.createElement("p");
        text.className = "text-sm text-slate-700";
        text.textContent = message;
        box.append(text);
        outcome.append(box);
        return;
      }
      // Community key didn't work; try the UGC-only sealed outcome.
      renderUgcOnlyOutcome(outcome, complaint, ugcPrivateKey, fetchBlobText);
    })();
    return;
  }

  // No community key: try the UGC-only sealed outcome directly.
  renderUgcOnlyOutcome(outcome, complaint, ugcPrivateKey, fetchBlobText);
};

/** Opens and renders the UGC-only sealed outcome (staff-involved complaints). */
const renderUgcOnlyOutcome = (
  outcome: HTMLElement,
  complaint: ComplaintView,
  ugcPrivateKey: CryptoKey | null,
  fetchBlobText: (hash: string) => Promise<string>,
): void => {
  if (ugcPrivateKey === null || complaint.outcomeLocatorUgc === null) {
    return;
  }
  void (async () => {
    const message = await openUgcOnlyOutcome(
      await fetchBlobText(complaint.outcomeLocatorUgc!),
      ugcPrivateKey,
    );
    if (message === null) {
      const warning = document.createElement("p");
      warning.className = "mt-1 text-xs text-danger";
      warning.textContent =
        "The outcome message could not be decrypted or verified.";
      outcome.append(warning);
      return;
    }
    const box = document.createElement("div");
    box.className = "mt-3 rounded-md border border-slate-200 bg-slate-50 p-3";
    const text = document.createElement("p");
    text.className = "text-sm text-slate-700";
    text.textContent = message;
    box.append(text);
    outcome.append(box);
  })();
};

const renderEvidence = (
  section: HTMLElement,
  evidence: readonly EvidenceManifestEntry[],
  privateKey: CryptoKey,
): void => {
  if (evidence.length === 0) {
    return;
  }

  const heading = document.createElement("h3");
  heading.className = "text-base font-semibold text-slate-900";
  heading.textContent = `Evidence (${evidence.length} ${evidence.length === 1 ? "file" : "files"})`;
  const list = document.createElement("div");
  list.className = "flex flex-col gap-3";
  section.append(heading, list);

  for (const entry of evidence) {
    const item = document.createElement("div");
    item.className =
      "rounded-lg border border-slate-200 bg-surface p-4 shadow-sm flex flex-col gap-2";
    list.append(item);
    renderEvidenceItem(item, entry, privateKey);
  }
};

const renderEvidenceItem = (
  item: HTMLElement,
  entry: EvidenceManifestEntry,
  privateKey: CryptoKey,
): void => {
  const name = document.createElement("p");
  name.className = "text-sm font-medium text-slate-900";
  name.textContent = entry.name;
  const meta = document.createElement("p");
  meta.className = "text-xs text-slate-500";
  meta.textContent = `${entry.type} · ${formatBytes(entry.size)}`;
  item.append(name, meta);

  const status = document.createElement("p");
  status.className = "text-xs text-slate-500";
  status.textContent = "Fetching and decrypting…";
  item.append(status);

  void (async () => {
    try {
      const response = await fetch(`/api/blobs/${entry.hash}`);
      if (!response.ok) {
        throw new Error(`blob status ${response.status}`);
      }
      const blob = new Uint8Array(await response.arrayBuffer());
      // The per-file key is always wrapped for the UGC, including on
      // staff-involved complaints the university cannot read.
      const wrappedKey = entry.wrappedKeys.ugc;
      if (wrappedKey === undefined) {
        throw new Error("no UGC-wrapped key in the manifest");
      }
      const fileKey = await unwrapEvidenceFileKey(wrappedKey, privateKey);
      const plain = await decryptEvidenceBlob(blob, fileKey, entry.size);
      const integrity = await verifyEvidenceIntegrity(plain, blob, entry);
      status.remove();

      if (!integrity.ok) {
        item.append(
          integrityWarning(
            integrity.reason === "size"
              ? "Integrity check failed: the decrypted size does not match the manifest."
              : "Integrity check failed: the encrypted file hash does not match the manifest. This file was tampered with.",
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
          "Integrity check failed: the blob could not be decrypted. It may have been tampered with.",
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

  if (entry.type.startsWith("image/")) {
    const image = document.createElement("img");
    image.src = url;
    image.alt = entry.name;
    image.className =
      "max-h-96 rounded-md border border-slate-200 object-contain";
    return image;
  }
  if (entry.type.startsWith("video/")) {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.className = "max-h-96 rounded-md border border-slate-200";
    return video;
  }

  const link = document.createElement("a");
  link.href = url;
  link.download = entry.name;
  link.className =
    "inline-flex w-fit rounded-md border border-primary bg-surface px-3 py-2 text-sm font-medium text-primary hover:bg-primary-light";
  link.textContent = "Download file";
  return link;
};
