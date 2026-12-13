// Student complaint detail page (M055/M056).
//
// Shows the complaint meta, support count, status timeline, escalation notice
// and, when finished, the recorded outcome. UGC-owned complaints show
// "Details restricted to the UGC" instead of text.
//
// M056 adds the Support flow: the student secret is unlocked on demand, the
// credential is refreshed locally, a mock proof is built in the browser, the
// request is delayed through submitQueue, and the supported id is remembered
// in encrypted SecureStore so the button survives a reload.

import type { Status } from "@usafe/shared";
import { openPayload } from "@usafe/crypto";
import { bytesToHex, parseSealedPayloadBlob } from "@usafe/shared";
import { badge } from "../ui/badge";
import { friendlyError } from "../lib/offline";
import {
  fetchComplaintNotes,
  renderComplaintNotes,
} from "../lib/complaintNotes";
import { getStudentSecret, getUnlockedUniversityId } from "./unlock";
import { loadEnrollment } from "./enroll";
import { getCachedCredential, refreshCredential } from "./credential";
import { ensureUnlocked } from "./session";
import { hasSupported, rememberSupported } from "./supported";
import {
  DuplicateSupportError,
  buildSupportProof,
  submitSupport,
} from "./support";
import { toast } from "../ui/toast";
import { createActionStatus } from "../ui/actionStatus";
import { WRITE_TIMEOUT_SECONDS } from "@usafe/shared";
import { getCommunityKey } from "./submit";
import { loadComplaintDescription } from "./complaintContent";
import { rememberComplaintText } from "./complaint-text";

interface HistoryEntryView {
  status: Status;
  at: string;
  actorRole: string;
  noteHash: string | null;
}

interface ComplaintView {
  id: string;
  category: string;
  urgency: string;
  status: Status;
  supportCount: number;
  ownerRole: string;
  payloadHash: string;
  escalated: boolean;
  reopened: boolean;
  outcomeHash: string | null;
  outcomeLocator?: string | null;
  createdAt: string;
}

export interface DetailStateSummary {
  status: string;
  showEscalation: boolean;
  showOutcome: boolean;
}

/**
 * Pure state summary used by the detail page and its tests. Covers the four
 * M055 states: not started, pending investigation, escalated and finished.
 */
export function detailStateSummary(complaint: {
  status: Status;
  escalated: boolean;
  outcomeHash: string | null;
}): DetailStateSummary {
  return {
    status: statusLabel(complaint.status),
    showEscalation: complaint.escalated,
    showOutcome:
      complaint.status === "finished" &&
      complaint.outcomeHash !== null &&
      complaint.outcomeHash !== "",
  };
}

export async function renderDetail(
  outlet: HTMLElement,
  complaintId: string,
): Promise<void> {
  const secret = getStudentSecret();
  if (secret === null) {
    outlet.replaceChildren(unlockPrompt(outlet, complaintId));
    return;
  }

  // Rebuild the in-memory credential after a fresh enrolment or module reload.
  let cred = getCachedCredential();
  if (!cred) {
    const universityIdForCredential =
      getUnlockedUniversityId() ??
      sessionStorage.getItem("usafe-student-university");
    if (universityIdForCredential === null) {
      outlet.innerHTML =
        '<p class="text-sm text-slate-600">Your enrollment credential is not ready yet. Go back to the feed and unlock your student secret again.</p>';
      return;
    }
    try {
      cred = await refreshCredential(universityIdForCredential);
    } catch {
      outlet.innerHTML =
        '<p class="text-sm text-slate-600">Could not rebuild your enrollment credential. Unlock your student secret and try again.</p>';
      return;
    }
  }

  const universityId = cred.universityId;

  try {
    const [complaintResponse, historyResponse] = await Promise.all([
      fetch(
        `/api/complaints/${encodeURIComponent(complaintId)}?university=${encodeURIComponent(universityId)}`,
      ),
      fetch(
        `/api/complaints/${encodeURIComponent(complaintId)}/history?university=${encodeURIComponent(universityId)}`,
      ),
    ]);
    if (!complaintResponse.ok) {
      throw new Error("Failed to load complaint");
    }
    if (!historyResponse.ok) {
      throw new Error("Failed to load status history");
    }

    const complaintPayload = (await complaintResponse.json()) as {
      complaint?: ComplaintView;
    };
    const historyPayload = (await historyResponse.json()) as {
      entries?: HistoryEntryView[];
    };
    const complaint = complaintPayload.complaint;
    if (!complaint) {
      throw new Error("Complaint was not found");
    }
    const history = historyPayload.entries ?? [];

    const container = document.createElement("div");
    container.className = "flex flex-col gap-4 max-w-xl mx-auto py-2";

    const card = document.createElement("section");
    card.className = "rounded-lg border border-slate-200 bg-surface p-4";

    const heading = document.createElement("h2");
    heading.className = "font-semibold text-slate-900";
    heading.textContent = `Complaint ${complaint.id}`;
    card.append(heading);

    const state = detailStateSummary(complaint);
    const meta = document.createElement("p");
    meta.className = "mt-1 text-xs text-slate-500";
    meta.textContent = `${titleCase(complaint.category)} • ${complaint.urgency} • ${state.status} • filed ${formatAge(complaint.createdAt)}`;
    card.append(meta);

    const supportLine = document.createElement("p");
    supportLine.className = "mt-2 text-sm text-slate-700";
    supportLine.textContent = supportText(complaint.supportCount);
    card.append(supportLine);

    if (state.showEscalation) {
      const notice = document.createElement("p");
      notice.className =
        "mt-3 rounded border border-danger bg-danger-light px-3 py-2 text-sm text-danger";
      notice.textContent =
        "Overdue: this complaint was not moved to investigation in time.";
      card.append(notice);
    }
    if (complaint.reopened === true) {
      card.append(badge("Reopened", "warning"));
    }

    const description = document.createElement("p");
    description.className = "mt-3 text-sm text-slate-600";
    description.textContent =
      complaint.ownerRole === "ugc"
        ? "Details restricted to the UGC"
        : "Loading description…";
    card.append(description);

    if (state.showOutcome) {
      const outcome = document.createElement("p");
      outcome.className = "mt-3 text-sm text-slate-600";
      outcome.textContent = "Outcome recorded.";
      card.append(outcome);
      // M068: the university sealed the outcome with the community key;
      // enrolled students decrypt it locally (no identity is attached to the
      // blob fetch, which uses only the public locator).
      void renderDecryptedOutcome(card, complaint);
    }

    const timeline = document.createElement("section");
    timeline.className = "rounded-lg border border-slate-200 bg-surface p-4";
    const timelineHeading = document.createElement("h3");
    timelineHeading.className = "font-medium text-slate-900";
    timelineHeading.textContent = "Status timeline";
    timeline.append(timelineHeading);

    if (history.length === 0) {
      const empty = document.createElement("p");
      empty.className = "mt-2 text-sm text-slate-500";
      empty.textContent = "No status changes yet.";
      timeline.append(empty);
    } else {
      const list = document.createElement("ol");
      list.className = "mt-2 space-y-1 text-sm text-slate-600";
      for (const entry of history) {
        const item = document.createElement("li");
        item.textContent = `${formatDate(entry.at)} — ${actorLabel(entry.actorRole)}: ${statusLabel(entry.status)}`;
        list.append(item);
      }
      timeline.append(list);
    }

    const supportButton = document.createElement("button");
    supportButton.type = "button";
    supportButton.className =
      "w-full rounded-md border border-primary bg-primary px-4 py-2 text-sm font-medium text-crust transition disabled:cursor-not-allowed disabled:opacity-60";
    supportButton.textContent = "Checking your support status…";
    supportButton.disabled = true;

    let alreadySupported = await hasSupported(complaintId);
    let busy = false;

    const updateButton = (): void => {
      if (busy) {
        supportButton.textContent = "Supporting…";
        supportButton.disabled = true;
      } else if (alreadySupported) {
        supportButton.textContent = "You support this";
        supportButton.disabled = true;
      } else {
        supportButton.textContent = "Support this complaint";
        supportButton.disabled = false;
      }
    };
    updateButton();

    const supportStatus = createActionStatus();
    supportStatus.element.className = "text-sm";

    let preparedSupportProof: Awaited<ReturnType<typeof buildSupportProof>> | null = null;

    const runSupport = async (): Promise<void> => {
      if (alreadySupported) return;
      busy = true;
      updateButton();
      supportStatus.setSubmitting();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutMs = WRITE_TIMEOUT_SECONDS * 1000;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs);
      });
      try {
        const count = await Promise.race([
          (async () => {
            if (preparedSupportProof === null) {
              await ensureUnlocked(universityId);
              const currentSecret = getStudentSecret();
              if (currentSecret === null) {
                throw new Error("Student secret is not available");
              }
              const currentCredential =
                getCachedCredential() ?? (await refreshCredential(universityId));
              preparedSupportProof = await buildSupportProof(
                currentSecret,
                universityId,
                complaintId,
                currentCredential,
              );
            }
            // Reuse the same prepared proof (same nullifier) on retry.
            return await submitSupport(complaintId, preparedSupportProof);
          })(),
          timeoutPromise,
        ]);
        alreadySupported = true;
        await rememberSupported(complaintId);
        supportLine.textContent = supportText(count);
        supportStatus.setConfirmed("Confirmed. Your support was recorded.");
        toast("Your support was recorded.", "success");
      } catch (error) {
        if (error instanceof DuplicateSupportError) {
          // A reused nullifier after a previous success is Confirmed, not an error.
          alreadySupported = true;
          await rememberSupported(complaintId);
          supportStatus.setConfirmed("Confirmed. This support was already recorded.");
          toast("You already support this complaint.", "info");
        } else if (error instanceof Error && error.message === '__timeout__') {
          supportStatus.setTimeout(() => { void runSupport(); });
        } else {
          supportStatus.setFailed(
            friendlyError(error, "Could not support this complaint."),
            () => { void runSupport(); },
          );
          toast(friendlyError(error, "Could not support this complaint."), "danger");
        }
      } finally {
        if (timer) clearTimeout(timer);
        busy = false;
        updateButton();
      }
    };

    supportButton.addEventListener("click", () => {
      if (busy || alreadySupported) {
        return;
      }
      void runSupport();
    });

    const back = document.createElement("a");
    back.href = "#/feed";
    back.className = "text-sm text-primary underline";
    back.textContent = "Back to community feed";

    container.append(card, supportButton, supportStatus.element, timeline, back);

    // M079: UGC notes are sealed with the community key and readable here.
    const notesSection = document.createElement("div");
    notesSection.className = "mt-4";
    container.append(notesSection);
    outlet.replaceChildren(container);

    // Decrypt the sealed description and outcome with the university community
    // key. Staff-involved complaints remain restricted to the UGC (M054/M055).
    let communityKey: Uint8Array | null = null;
    if (complaint.ownerRole !== "ugc") {
      try {
        communityKey = await getCommunityKey(fetch, secret, universityId, cred);
      } catch {
        communityKey = null;
      }
    }

    // M079: fetch and render UGC notes for this complaint.
    if (communityKey !== null) {
      void (async () => {
        try {
          const notes = await fetchComplaintNotes(complaint.id, {
            universityId: universityId,
          });
          notesSection.replaceChildren(
            renderComplaintNotes(notes, communityKey, async (hash) => {
              const response = await fetch(`/api/blobs/${hash}`);
              if (!response.ok) {
                throw new Error(`blob status ${response.status}`);
              }
              return response.text();
            }),
          );
        } catch {
          notesSection.replaceChildren();
        }
      })();
    }

    void loadComplaintDescription({
      payloadHash: complaint.payloadHash,
      ownerRole: complaint.ownerRole,
      communityKey,
    }).then((content) => {
      if (content.kind === "text") {
        description.textContent = content.text;
        rememberComplaintText(universityId, complaint.id, content.text);
      } else if (content.kind === "restricted") {
        description.textContent = "Details restricted to the UGC";
      } else {
        description.textContent = "Description unavailable.";
      }
    });
  } catch (error) {
    outlet.replaceChildren();
    const message = document.createElement("p");
    message.className = "text-sm text-danger";
    message.textContent = friendlyError(
      error,
      "Could not load this complaint. Please try again.",
    );
    const back = document.createElement("a");
    back.href = "#/feed";
    back.className = "text-sm text-primary underline";
    back.textContent = "Back to community feed";
    outlet.append(message, back);
  }
}

function unlockPrompt(outlet: HTMLElement, complaintId: string): HTMLElement {
  const wrapper = document.createElement("section");
  wrapper.className = "flex flex-col gap-3 max-w-md mx-auto py-4";
  const message = document.createElement("p");
  message.className = "text-sm text-slate-600";
  message.textContent = "Unlock your student secret to view this complaint.";
  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "rounded-md border border-primary bg-primary px-4 py-2 text-sm font-medium text-crust";
  button.textContent = "Unlock student secret";
  button.addEventListener("click", () => {
    void (async () => {
      const universityId = sessionStorage.getItem("usafe-student-university");
      if (!universityId) {
        toast("Please enrol before opening complaints.", "danger");
        return;
      }
      try {
        await ensureUnlocked(universityId);
        await refreshCredential(universityId);
        await renderDetail(outlet, complaintId);
      } catch (error) {
        toast(
          error instanceof Error ? error.message : "Could not unlock.",
          "danger",
        );
      }
    })();
  });
  wrapper.append(message, button);
  return wrapper;
}

function supportText(count: number): string {
  return `${count} ${count === 1 ? "student supports" : "students support"} this complaint`;
}

/**
 * Fetches the sealed outcome blob and decrypts it with the community key
 * received at enrollment. On any failure the plain "Outcome recorded." note
 * stays; a verification mismatch adds a visible warning instead of text.
 */
async function renderDecryptedOutcome(
  card: HTMLElement,
  complaint: ComplaintView,
): Promise<void> {
  if (
    complaint.outcomeLocator === null ||
    complaint.outcomeLocator === undefined
  ) {
    return;
  }
  const enrollment = await loadEnrollment();
  if (enrollment === null || enrollment.communityKey === null) {
    return;
  }
  try {
    const response = await fetch(`/api/blobs/${complaint.outcomeLocator}`);
    if (!response.ok) {
      throw new Error("blob unavailable");
    }
    const sealed = parseSealedPayloadBlob(await response.text());
    const keyBytes = Uint8Array.from(atob(enrollment.communityKey), (c) =>
      c.charCodeAt(0),
    );
    const payload = (await openPayload(sealed, keyBytes)) as {
      message?: unknown;
    };
    if (typeof payload.message !== "string") {
      throw new Error("unexpected outcome format");
    }
    if (bytesToHex(sealed.payloadHash) !== complaint.outcomeHash) {
      throw new Error("outcome hash mismatch");
    }

    const box = document.createElement("div");
    box.className = "mt-3 rounded-md border border-slate-200 bg-slate-50 p-3";
    const heading = document.createElement("p");
    heading.className =
      "text-xs font-semibold uppercase tracking-wide text-slate-500";
    heading.textContent = "Outcome";
    const message = document.createElement("p");
    message.className = "mt-1 text-sm text-slate-700";
    message.textContent = payload.message;
    box.append(heading, message);
    card.append(box);
  } catch {
    const warning = document.createElement("p");
    warning.className = "mt-1 text-xs text-danger";
    warning.textContent =
      "The outcome message could not be decrypted or verified.";
    card.append(warning);
  }
}

function statusLabel(status: Status): string {
  const labels: Record<Status, string> = {
    not_started: "Not started",
    pending_investigation: "Pending investigation",
    finished: "Finished",
  };
  return labels[status] ?? status;
}

function actorLabel(role: string): string {
  const labels: Record<string, string> = {
    student: "Student",
    university: "University",
    ugc: "UGC",
    system: "System",
  };
  return labels[role] ?? role;
}

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).replace("_", " ");
}

function formatAge(createdAt: string): string {
  const diffMs = Date.now() - new Date(createdAt).getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays < 1) {
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    return diffHours === 0 ? "just now" : `${diffHours}h ago`;
  }
  return `${diffDays}d ago`;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString();
}
