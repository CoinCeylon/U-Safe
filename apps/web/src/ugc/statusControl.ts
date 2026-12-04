// Status change control for UGC-owned complaints (M080).
//
// Only forward transitions are offered: not_started -> pending_investigation
// -> finished. Finishing opens a modal that requires an outcome message; the
// portal seals it with both the community key (so students can read it) and a
// UGC-only key (so only the UGC can read it). The university never sees the
// outcome text for staff-involved complaints.
//
// See statusControl.ts (M068) for the university-side equivalent.

import type { Status } from "@usafe/shared";
import { base64ToBytes } from "@usafe/shared";
import { unwrapAesKeyBytes } from "@usafe/crypto";
import { button } from "../ui/button";
import { card } from "../ui/card";
import { toast } from "../ui/toast";
import type { StaffSession } from "../university/auth";
import { getLoadedUgcKey } from "./ugcKeys";
import {
  isValidOutcomeMessage,
  OUTCOME_MIN_LENGTH,
  postUgcStatusChange,
  sealOutcomeDual,
  uploadOutcomeBlob,
} from "./outcomeSeal";

export interface UgcStatusControlOptions {
  session: StaffSession;
  complaintId: string;
  universityId: string;
  status: Status;
  /** The shared UGC public key JWK, for wrapping the UGC-only outcome key. */
  ugcPublicKeyJwk: JsonWebKey;
  /** Re-renders the detail page after a successful change. */
  onUpdated: () => void;
}

export const renderUgcStatusControl = (
  outlet: HTMLElement,
  options: UgcStatusControlOptions,
): void => {
  const body = document.createElement("div");
  body.className = "flex flex-col gap-2";
  outlet.append(card("Status", body));

  if (options.status === "finished") {
    const text = document.createElement("p");
    text.className = "text-sm text-slate-600";
    text.textContent =
      "This complaint is finished. Status changes cannot be undone.";
    body.append(text);
    return;
  }

  const ugcKey = getLoadedUgcKey();

  if (options.status === "not_started") {
    const next = button({
      label: "Move to pending investigation",
      onClick: () => {
        confirmTransition(options, {
          title: "Move to pending investigation",
          lines: [
            `Complaint ${options.complaintId} will move from Not started to Pending investigation.`,
            "The student portal sees the new status immediately.",
            "This cannot be undone.",
          ],
          confirmLabel: "Move forward",
          run: async () => {
            await postUgcStatusChange(
              options.session.token,
              options.complaintId,
              {
                newStatus: "pending_investigation",
                outcomeHash: null,
                outcomeLocator: null,
                outcomeLocatorUgc: null,
              },
            );
          },
        });
      },
      disabled: ugcKey === null,
    });
    if (ugcKey === null) {
      next.title = "Load the shared UGC key under Key setup.";
    }
    body.append(next);
    return;
  }

  const finish = button({
    label: "Finish with outcome",
    onClick: () => {
      if (ugcKey === null) {
        const note = document.createElement("p");
        note.className = "text-sm text-slate-600";
        note.textContent =
          "Load the shared UGC key under Key setup before finishing.";
        body.append(note);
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
  const dialog = document.createElement("dialog");
  dialog.className =
    "w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 shadow-xl";

  const wrapper = document.createElement("div");
  wrapper.className = "flex flex-col gap-4 p-4";

  const heading = document.createElement("h2");
  heading.className = "text-base font-semibold text-slate-900";
  heading.textContent = title;

  const body = document.createElement("div");
  body.className = "flex flex-col gap-3 text-sm text-slate-600";
  body.append(content);

  const footer = document.createElement("div");
  footer.className = "flex justify-end gap-2";

  wrapper.append(heading, body, footer);
  dialog.append(wrapper);
  dialog.addEventListener("close", () => {
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, footer };
};

const closeDialog = (dialog: HTMLDialogElement): void => {
  dialog.close();
};

const confirmTransition = (
  options: UgcStatusControlOptions,
  config: {
    title: string;
    lines: string[];
    confirmLabel: string;
    run: () => Promise<void>;
  },
): void => {
  const summary = document.createElement("ul");
  summary.className = "list-disc pl-5 space-y-1";
  for (const line of config.lines) {
    const item = document.createElement("li");
    item.textContent = line;
    summary.append(item);
  }

  const error = document.createElement("p");
  error.className = "hidden text-sm text-danger";
  error.setAttribute("role", "alert");

  const { dialog, footer } = openDialog(config.title, summary);

  const confirm = button({
    label: config.confirmLabel,
    onClick: () => {
      confirm.disabled = true;
      confirm.textContent = "Submitting…";
      void config
        .run()
        .then(() => {
          closeDialog(dialog);
          toast("Status updated.", "success");
          options.onUpdated();
        })
        .catch((submitError: unknown) => {
          confirm.disabled = false;
          confirm.textContent = config.confirmLabel;
          error.textContent =
            submitError instanceof Error
              ? submitError.message
              : "The status change failed.";
          error.classList.remove("hidden");
        });
    },
  });
  footer.append(confirm);
  summary.append(error);
};

const openOutcomeModal = (options: UgcStatusControlOptions): void => {
  const content = document.createElement("div");
  content.className = "flex flex-col gap-2";
  renderOutcomeForm(content, options, "");
  openDialog("Finish this complaint", content);
};

const renderOutcomeForm = (
  content: HTMLElement,
  options: UgcStatusControlOptions,
  initialMessage: string,
): void => {
  content.replaceChildren();

  const label = document.createElement("label");
  label.htmlFor = "ugc-complaint-outcome-message";
  label.className = "text-sm font-medium text-slate-700";
  label.textContent = "Outcome message";
  const textarea = document.createElement("textarea");
  textarea.id = "ugc-complaint-outcome-message";
  textarea.rows = 4;
  textarea.value = initialMessage;
  textarea.className =
    "w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary-light";
  textarea.placeholder = `For example: 2 students suspended for one semester (at least ${OUTCOME_MIN_LENGTH} characters)`;
  content.append(label, textarea);

  const error = document.createElement("p");
  error.className = "hidden text-sm text-danger";
  error.setAttribute("role", "alert");
  content.append(error);

  const continueButton = button({
    label: "Continue",
    onClick: () => {
      const message = textarea.value.trim();
      if (!isValidOutcomeMessage(message)) {
        error.textContent = `Write at least ${OUTCOME_MIN_LENGTH} characters describing the outcome.`;
        error.classList.remove("hidden");
        return;
      }
      renderConfirmation(content, options, message);
    },
  });
  content.append(continueButton);
};

const renderConfirmation = (
  content: HTMLElement,
  options: UgcStatusControlOptions,
  message: string,
): void => {
  content.replaceChildren();

  const summary = document.createElement("ul");
  summary.className = "list-disc pl-5 space-y-1";
  for (const line of [
    `Complaint ${options.complaintId} will move from Pending investigation to Finished.`,
    `Outcome message: \u201C${message}\u201D`,
    "The message is sealed with the community key (students can read it) and a UGC-only key (only the UGC can read it).",
    "The university sees only the new status, not the outcome text.",
    "This cannot be undone.",
  ]) {
    const item = document.createElement("li");
    item.textContent = line;
    summary.append(item);
  }
  content.append(summary);

  const error = document.createElement("p");
  error.className = "hidden text-sm text-danger";
  error.setAttribute("role", "alert");

  const row = document.createElement("div");
  row.className = "flex justify-end gap-2";
  const back = button({
    label: "Back",
    variant: "secondary",
    onClick: () => {
      renderOutcomeForm(content, options, message);
    },
  });
  const confirm = button({
    label: "Confirm and finish",
    onClick: () => {
      confirm.disabled = true;
      confirm.textContent = "Sealing and uploading…";
      const ugcKey = getLoadedUgcKey();
      if (ugcKey === null) {
        confirm.disabled = false;
        confirm.textContent = "Confirm and finish";
        error.textContent = "The UGC key is no longer loaded.";
        error.classList.remove("hidden");
        return;
      }
      void (async () => {
        try {
          const communityKey = await unwrapCommunityKey(
            options.session.token,
            options.universityId,
          );
          if (communityKey === null) {
            confirm.disabled = false;
            confirm.textContent = "Confirm and finish";
            error.textContent =
              "The university community key is not available.";
            error.classList.remove("hidden");
            return;
          }
          const sealed = await sealOutcomeDual(
            message,
            communityKey,
            options.ugcPublicKeyJwk,
          );
          await uploadOutcomeBlob(
            options.session.token,
            sealed.communityBlobHash,
            sealed.communityBlobText,
          );
          await uploadOutcomeBlob(
            options.session.token,
            sealed.ugcBlobHash,
            sealed.ugcBlobText,
          );
          await postUgcStatusChange(
            options.session.token,
            options.complaintId,
            {
              newStatus: "finished",
              outcomeHash: sealed.outcomeHash,
              outcomeLocator: sealed.communityBlobHash,
              outcomeLocatorUgc: sealed.ugcBlobHash,
            },
          );
          content.closest("dialog")?.close();
          toast(
            "Complaint finished. Students can read the outcome.",
            "success",
          );
          options.onUpdated();
        } catch (submitError) {
          confirm.disabled = false;
          confirm.textContent = "Confirm and finish";
          error.textContent =
            submitError instanceof Error
              ? submitError.message
              : "The status change failed.";
          error.classList.remove("hidden");
        }
      })();
    },
  });
  row.append(back, confirm);
  content.append(error, row);
};

const unwrapCommunityKey = async (
  token: string,
  universityId: string,
): Promise<Uint8Array | null> => {
  try {
    const response = await fetch(
      `/api/ugc/universities/${encodeURIComponent(universityId)}/community-key`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as { wrappedForUgc?: string };
    if (typeof body.wrappedForUgc !== "string" || body.wrappedForUgc === "") {
      return null;
    }
    const ugcKey = getLoadedUgcKey();
    if (ugcKey === null) {
      return null;
    }
    return await unwrapAesKeyBytes(
      base64ToBytes(body.wrappedForUgc),
      ugcKey.privateKey,
    );
  } catch {
    return null;
  }
};
