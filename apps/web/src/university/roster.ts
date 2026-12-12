// Registrar roster import, enrollment counts and rollover (M069/M070).

import { button } from '../ui/button';
import { card } from '../ui/card';
import type { StaffSession } from './auth';
import { createActionStatus } from '../ui/actionStatus';

interface RosterStats {
  rosterCount: number;
  enrolledCount: number;
  notEnrolledCount: number;
  enrollmentCeiling: number;
}

interface ImportResult {
  accepted: number;
  rejected: number;
  errors: Array<{ row: number; reason: string }>;
  error?: string;
}

interface RolloverResult {
  accepted?: number;
  rejected?: number;
  errors?: Array<{ row: number; reason: string }>;
  error?: string;
  epoch?: number;
  root?: string;
}

const REFRESH_INTERVAL_MS = 2500;

export const renderRoster = (
  outlet: HTMLElement,
  session: StaffSession,
): void => {
  const universityId = session.staff.universityId;
  if (universityId === null) {
    outlet.replaceChildren(errorMessage('This account has no university assigned.'));
    return;
  }
  const activeUniversityId: string = universityId;

  const section = document.createElement('section');
  section.className = 'flex flex-col gap-4';

  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'Registrar tools';

  const stats = createStatsContent();
  const statsCard = document.createElement('div');
  statsCard.append(card('Enrollment summary', stats));
  const statsStatus = document.createElement('p');
  statsStatus.className = 'text-xs text-slate-500';
  statsStatus.setAttribute('aria-live', 'polite');
  statsStatus.textContent = 'Loading aggregate counts…';
  statsCard.append(statsStatus);

  const uploadBody = document.createElement('div');
  uploadBody.className = 'flex flex-col gap-3';
  const instruction = document.createElement('p');
  instruction.className = 'text-sm text-slate-600';
  instruction.textContent = 'Upload a CSV with email,index_number columns. Individual enrollment status is never shown.';

  const dropArea = document.createElement('label');
  dropArea.className =
    'flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center hover:border-primary';
  dropArea.tabIndex = 0;
  dropArea.setAttribute('aria-label', 'Choose a roster CSV or drop it here');
  const dropTitle = document.createElement('span');
  dropTitle.className = 'text-sm font-medium text-slate-700';
  dropTitle.textContent = 'Drop a roster CSV here or choose a file';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.csv,text/csv';
  fileInput.className = 'block w-full max-w-xs text-sm text-slate-600';
  dropArea.append(dropTitle, fileInput);

  const selectedFile = document.createElement('p');
  selectedFile.className = 'text-sm text-slate-600';
  selectedFile.setAttribute('aria-live', 'polite');
  selectedFile.textContent = 'No file selected.';
  const uploadButton = button({
    label: 'Upload roster',
    disabled: true,
    onClick: () => {
      void uploadRoster();
    },
  });
  const uploadStatus = document.createElement('div');
  uploadStatus.setAttribute('aria-live', 'polite');

  uploadBody.append(
    instruction,
    dropArea,
    selectedFile,
    uploadButton,
    uploadStatus,
  );

  const rolloverBody = document.createElement('div');
  rolloverBody.className = 'flex flex-col gap-3';
  const rolloverNotice = document.createElement('p');
  rolloverNotice.className = 'text-sm text-slate-600';
  rolloverNotice.textContent =
    'Start a new academic year with a CSV containing only continuing students. Their enrollment status resets; students omitted from the file cannot enroll in the new tree.';
  const rolloverInput = document.createElement('input');
  rolloverInput.type = 'file';
  rolloverInput.accept = '.csv,text/csv';
  rolloverInput.className = 'block w-full max-w-xs text-sm text-slate-600';
  const rolloverSelected = document.createElement('p');
  rolloverSelected.className = 'text-sm text-slate-600';
  rolloverSelected.textContent = 'No continuing-student CSV selected.';
  const rolloverStatus = document.createElement('div');
  rolloverStatus.setAttribute('aria-live', 'polite');
  let rolloverFile: File | null = null;
  let rollingOver = false;
  const rolloverButton = button({
    label: 'Start new academic year',
    disabled: true,
    onClick: () => {
      void startRollover();
    },
  });
  rolloverInput.addEventListener('change', () => {
    const candidate = rolloverInput.files?.[0];
    if (candidate === undefined) {
      return;
    }
    if (!candidate.name.toLowerCase().endsWith('.csv')) {
      rolloverFile = null;
      rolloverSelected.textContent = 'Choose a file with the .csv extension.';
      rolloverButton.disabled = true;
      return;
    }
    rolloverFile = candidate;
    rolloverSelected.textContent = `Selected: ${candidate.name}`;
    rolloverButton.disabled = false;
    rolloverStatus.replaceChildren();
  });
  rolloverBody.append(
    rolloverNotice,
    rolloverInput,
    rolloverSelected,
    rolloverButton,
    rolloverStatus,
  );

  const reissueBody = document.createElement('div');
  reissueBody.className = 'flex flex-col gap-3';
  const reissueNotice = document.createElement('p');
  reissueNotice.className = 'text-sm text-slate-600';
  reissueNotice.textContent =
    'For a student who lost their wallet, allow re-enrollment once per semester. The old anonymous tree leaf is not revoked and remains until the next rollover.';
  const reissueLabel = document.createElement('label');
  reissueLabel.htmlFor = 'roster-reissue-email';
  reissueLabel.className = 'text-sm font-medium text-slate-700';
  reissueLabel.textContent = 'Student university email';
  const reissueEmail = document.createElement('input');
  reissueEmail.id = 'roster-reissue-email';
  reissueEmail.type = 'email';
  reissueEmail.required = true;
  reissueEmail.autocomplete = 'off';
  reissueEmail.className =
    'w-full max-w-md rounded-md border border-slate-300 px-3 py-2 text-sm';
  const reissueStatus = document.createElement('p');
  reissueStatus.className = 'text-sm text-slate-600';
  reissueStatus.setAttribute('aria-live', 'polite');
  const reissueButton = button({
    label: 'Allow re-enrollment',
    disabled: true,
    onClick: () => {
      void allowReenrollment();
    },
  });
  reissueEmail.addEventListener('input', () => {
    reissueButton.disabled = !reissueEmail.checkValidity();
    reissueStatus.textContent = '';
  });
  reissueBody.append(
    reissueNotice,
    reissueLabel,
    reissueEmail,
    reissueButton,
    reissueStatus,
  );

  section.append(
    heading,
    statsCard,
    card('Import roster CSV', uploadBody),
    card('Academic-year rollover', rolloverBody),
    card('Wallet-loss re-issue', reissueBody),
  );
  outlet.replaceChildren(section);

  let file: File | null = null;
  let uploading = false;

  const chooseFile = (candidate: File | undefined): void => {
    if (candidate === undefined) {
      return;
    }
    if (!candidate.name.toLowerCase().endsWith('.csv')) {
      file = null;
      selectedFile.textContent = 'Choose a file with the .csv extension.';
      uploadButton.disabled = true;
      return;
    }
    file = candidate;
    selectedFile.textContent = `Selected: ${candidate.name}`;
    uploadButton.disabled = uploading;
    uploadStatus.replaceChildren();
  };

  fileInput.addEventListener('change', () => {
    chooseFile(fileInput.files?.[0]);
  });
  dropArea.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropArea.classList.add('border-primary', 'bg-primary-light');
  });
  dropArea.addEventListener('dragleave', () => {
    dropArea.classList.remove('border-primary', 'bg-primary-light');
  });
  dropArea.addEventListener('drop', (event) => {
    event.preventDefault();
    dropArea.classList.remove('border-primary', 'bg-primary-light');
    chooseFile(event.dataTransfer?.files[0]);
  });
  dropArea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });

  const uploadActionStatus = createActionStatus();
  uploadStatus.append(uploadActionStatus.element);
  async function uploadRoster(): Promise<void> {
    if (file === null || uploading) {
      return;
    }
    const fileText = await file.text();
    const attempt = async (): Promise<void> => {
      uploading = true;
      uploadButton.disabled = true;
      uploadActionStatus.setSubmitting('Submitted, waiting for confirmation…');
      const timeoutMs = 180_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs); });
      try {
        const response = await Promise.race([
          fetch(`/api/university/${encodeURIComponent(activeUniversityId)}/roster`, {
            method: 'POST',
            headers: { authorization: `Bearer ${session.token}`, 'content-type': 'text/csv' },
            body: fileText,
          }),
          timeoutPromise,
        ]);
        const result = (await response.json()) as ImportResult;
        if (!response.ok) throw new Error(result.error ?? `Roster upload failed (${response.status}).`);
        uploadActionStatus.setConfirmed('Confirmed. Roster imported.');
        renderImportResult(uploadStatus, result);
        uploadStatus.prepend(uploadActionStatus.element);
        file = null;
        fileInput.value = '';
        selectedFile.textContent = 'No file selected.';
        await refreshStats();
      } catch (error) {
        if (error instanceof Error && error.message === '__timeout__') {
          uploadActionStatus.setTimeout(() => { void attempt(); });
        } else {
          uploadActionStatus.setFailed(error instanceof Error ? error.message : 'Roster upload failed.', () => { void attempt(); });
        }
      } finally {
        if (timer) clearTimeout(timer);
        uploading = false;
        uploadButton.disabled = file === null;
        uploadButton.textContent = 'Upload roster';
      }
    };
    await attempt();
  }

  const rolloverActionStatus = createActionStatus();
  rolloverStatus.append(rolloverActionStatus.element);
  async function startRollover(): Promise<void> {
    if (rolloverFile === null || rollingOver) {
      return;
    }
    if (!window.confirm('Start a new academic year? The current enrollment tree will be replaced. Only students listed in this CSV will be eligible to re-enroll.')) {
      return;
    }
    const fileText = await rolloverFile.text();
    const attempt = async (): Promise<void> => {
      rollingOver = true;
      rolloverButton.disabled = true;
      rolloverActionStatus.setSubmitting('Submitted, waiting for confirmation…');
      const timeoutMs = 180_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs); });
      try {
        const response = await Promise.race([
          fetch(`/api/university/${encodeURIComponent(activeUniversityId)}/roster/rollover`, {
            method: 'POST',
            headers: { authorization: `Bearer ${session.token}`, 'content-type': 'text/csv' },
            body: fileText,
          }),
          timeoutPromise,
        ]);
        const result = (await response.json()) as RolloverResult;
        if (!response.ok) {
          renderRolloverResult(rolloverStatus, result);
          rolloverStatus.prepend(rolloverActionStatus.element);
          throw new Error(result.error ?? 'Academic-year rollover failed.');
        }
        rolloverActionStatus.setConfirmed('Confirmed. Academic year started.');
        const message = document.createElement('p');
        message.className = 'text-sm text-slate-700';
        const accepted = result.accepted ?? 0;
        message.textContent = `Academic year ${result.epoch ?? ''} started. ${accepted} continuing ${accepted === 1 ? 'student can' : 'students can'} re-enroll.`;
        rolloverStatus.replaceChildren(rolloverActionStatus.element, message);
        rolloverFile = null;
        rolloverInput.value = '';
        rolloverSelected.textContent = 'No continuing-student CSV selected.';
        await refreshStats();
      } catch (error) {
        if (error instanceof Error && error.message === '__timeout__') {
          rolloverActionStatus.setTimeout(() => { void attempt(); });
        } else {
          rolloverActionStatus.setFailed(error instanceof Error ? error.message : 'Academic-year rollover failed.', () => { void attempt(); });
        }
      } finally {
        if (timer) clearTimeout(timer);
        rollingOver = false;
        rolloverButton.disabled = rolloverFile === null;
        rolloverButton.textContent = 'Start new academic year';
      }
    };
    await attempt();
  }

  const reissueActionStatus = createActionStatus();
  reissueStatus.after(reissueActionStatus.element);
  async function allowReenrollment(): Promise<void> {
    if (!reissueEmail.checkValidity() || reissueButton.disabled) {
      reissueEmail.reportValidity();
      return;
    }
    const email = reissueEmail.value;
    const attempt = async (): Promise<void> => {
      reissueButton.disabled = true;
      reissueActionStatus.setSubmitting('Submitted, waiting for confirmation…');
      const timeoutMs = 180_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs); });
      try {
        const response = await Promise.race([
          fetch(`/api/university/${encodeURIComponent(activeUniversityId)}/roster/reissue`, {
            method: 'POST',
            headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ email }),
          }),
          timeoutPromise,
        ]);
        const result = (await response.json()) as { error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Could not allow re-enrollment for this entry.');
        reissueActionStatus.setConfirmed('Confirmed. Re-enrollment permission updated.');
        reissueEmail.value = '';
        await refreshStats();
      } catch (error) {
        if (error instanceof Error && error.message === '__timeout__') {
          reissueActionStatus.setTimeout(() => { void attempt(); });
        } else {
          reissueActionStatus.setFailed(error instanceof Error ? error.message : 'Could not allow re-enrollment for this entry.', () => { void attempt(); });
        }
      } finally {
        if (timer) clearTimeout(timer);
        reissueButton.textContent = 'Allow re-enrollment';
        reissueButton.disabled = !reissueEmail.checkValidity();
      }
    };
    await attempt();
  }

  const refreshStats = async (): Promise<void> => {
    try {
      const response = await fetch(
        `/api/university/${encodeURIComponent(activeUniversityId)}/roster/stats`,
        { headers: { authorization: `Bearer ${session.token}` } },
      );
      const payload = (await response.json()) as RosterStats & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? `Could not load counts (${response.status}).`);
      }
      updateStats(stats, payload);
      statsStatus.textContent = 'Counts refresh automatically while this page is open.';
    } catch (error) {
      statsStatus.textContent =
        error instanceof Error ? error.message : 'Could not refresh counts.';
    }
  };

  void refreshStats();
  const timer = window.setInterval(() => {
    if (!outlet.isConnected) {
      window.clearInterval(timer);
      return;
    }
    void refreshStats();
  }, REFRESH_INTERVAL_MS);
};

const createStatsContent = (): HTMLElement => {
  const wrapper = document.createElement('div');
  wrapper.dataset.rosterStats = 'true';
  wrapper.className = 'flex flex-col gap-4';
  wrapper.append(
    progressRow('Enrolled against roster', 'roster'),
    progressRow('Enrolled against ceiling', 'ceiling'),
  );
  const pending = document.createElement('p');
  pending.className = 'text-sm text-slate-700';
  pending.dataset.notEnrolled = 'true';
  pending.textContent = 'Not yet enrolled: —';
  wrapper.append(pending);
  return wrapper;
};

const progressRow = (
  label: string,
  kind: 'roster' | 'ceiling',
): HTMLElement => {
  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col gap-1';
  const text = document.createElement('p');
  text.className = 'text-sm text-slate-700';
  text.dataset.countLabel = kind;
  text.textContent = `${label}: —`;
  const progress = document.createElement('progress');
  progress.className = 'h-3 w-full accent-primary';
  progress.max = 1;
  progress.value = 0;
  progress.setAttribute('aria-label', label);
  wrapper.append(text, progress);
  return wrapper;
};

const updateStats = (wrapper: HTMLElement, stats: RosterStats): void => {
  const rosterLabel = wrapper.querySelector<HTMLElement>(
    '[data-count-label="roster"]',
  );
  const ceilingLabel = wrapper.querySelector<HTMLElement>(
    '[data-count-label="ceiling"]',
  );
  const progressBars = wrapper.querySelectorAll('progress');
  const rosterProgress = progressBars[0];
  const ceilingProgress = progressBars[1];
  if (
    rosterLabel === null ||
    ceilingLabel === null ||
    rosterProgress === undefined ||
    ceilingProgress === undefined
  ) {
    return;
  }

  rosterLabel.textContent =
    `Enrolled against roster: ${stats.enrolledCount} / ${stats.rosterCount}`;
  rosterProgress.max = Math.max(stats.rosterCount, 1);
  rosterProgress.value = Math.min(stats.enrolledCount, rosterProgress.max);
  ceilingLabel.textContent =
    `Enrolled against ceiling: ${stats.enrolledCount} / ${stats.enrollmentCeiling}`;
  ceilingProgress.max = Math.max(stats.enrollmentCeiling, 1);
  ceilingProgress.value = Math.min(stats.enrolledCount, ceilingProgress.max);
  const notEnrolled = wrapper.querySelector<HTMLElement>(
    '[data-not-enrolled="true"]',
  );
  if (notEnrolled !== null) {
    notEnrolled.textContent = `Not yet enrolled: ${stats.notEnrolledCount}`;
  }
};

const renderImportResult = (
  outlet: HTMLElement,
  result: ImportResult,
): void => {
  const summary = document.createElement('p');
  summary.className = 'text-sm text-slate-700';
  summary.textContent = `Added ${result.accepted} ${result.accepted === 1 ? 'student' : 'students'}; ${result.rejected} ${result.rejected === 1 ? 'row was' : 'rows were'} rejected.`;
  const content: Node[] = [summary];
  if (result.errors.length > 0) {
    const list = document.createElement('ul');
    list.className = 'list-disc pl-5 text-sm text-danger';
    for (const issue of result.errors) {
      const item = document.createElement('li');
      item.textContent = `Row ${issue.row}: ${issue.reason}`;
      list.append(item);
    }
    content.push(list);
  }
  outlet.replaceChildren(...content);
};

const renderRolloverResult = (
  outlet: HTMLElement,
  result: RolloverResult,
): void => {
  const summary = document.createElement('p');
  summary.className = 'text-sm text-danger';
  if (result.error !== undefined && result.errors === undefined) {
    summary.textContent = `Rollover stopped: ${result.error}`;
    outlet.replaceChildren(summary);
    return;
  }
  const accepted = result.accepted ?? 0;
  const rejected = result.rejected ?? 0;
  summary.textContent =
    `Rollover stopped: ${accepted} continuing ${accepted === 1 ? 'student was' : 'students were'} valid and ${rejected} ${rejected === 1 ? 'row was' : 'rows were'} rejected. Correct every row before trying again.`;
  const content: Node[] = [summary];
  const errors = result.errors ?? [];
  if (errors.length > 0) {
    const list = document.createElement('ul');
    list.className = 'list-disc pl-5 text-sm text-danger';
    for (const issue of errors) {
      const item = document.createElement('li');
      item.textContent = `Row ${issue.row}: ${issue.reason}`;
      list.append(item);
    }
    content.push(list);
  }
  outlet.replaceChildren(...content);
};

const errorMessage = (text: string): HTMLElement => {
  const message = document.createElement('p');
  message.className = 'text-sm text-danger';
  message.setAttribute('role', 'alert');
  message.textContent = text;
  return message;
};
