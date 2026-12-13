// UGC university registry screen (M075).
//
// Shows every university with its active/suspended status and a form that
// proposes a new registration. The proposal is not applied here: it becomes a
// pending action that two different UGC officers must approve.

import { badge } from '../ui/badge';
import { button } from '../ui/button';
import { card } from '../ui/card';
import { input } from '../ui/input';
import { toast } from '../ui/toast';
import { createActionStatus } from '../ui/actionStatus';
import { navigate } from '../lib/router';
import type { StaffSession } from '../university/auth';
import {
  universityStatusLabel,
  universityStatusVariant,
} from './actionView';

interface UniversityRow {
  id: string;
  name: string;
  status: string;
}

const errorText = (body: unknown, fallback: string): string => {
  if (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { error?: unknown }).error === 'string'
  ) {
    return (body as { error: string }).error;
  }
  return fallback;
};

const isUniversityRow = (value: unknown): value is UniversityRow =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as UniversityRow).id === 'string' &&
  typeof (value as UniversityRow).name === 'string' &&
  typeof (value as UniversityRow).status === 'string';

const universityTable = (universities: UniversityRow[]): HTMLElement => {
  if (universities.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'text-sm text-slate-500';
    empty.textContent = 'No universities are registered yet.';
    return empty;
  }

  const table = document.createElement('table');
  table.className = 'min-w-full divide-y divide-slate-200 text-left text-sm';
  const head = document.createElement('thead');
  head.className = 'bg-slate-50 text-xs uppercase tracking-wide text-slate-600';
  const headRow = document.createElement('tr');
  for (const label of ['University', 'ID', 'Status']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.className = 'whitespace-nowrap px-3 py-2 font-semibold';
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);

  const body = document.createElement('tbody');
  body.className = 'divide-y divide-slate-200 bg-surface text-slate-700';
  for (const university of universities) {
    const row = document.createElement('tr');
    const name = document.createElement('td');
    name.className = 'px-3 py-2 font-medium text-slate-900';
    name.textContent = university.name;
    const id = document.createElement('td');
    id.className = 'px-3 py-2 font-mono text-xs text-slate-500';
    id.textContent = university.id;
    const status = document.createElement('td');
    status.className = 'px-3 py-2';
    status.append(
      badge(
        universityStatusLabel(university.status),
        universityStatusVariant(university.status),
      ),
    );
    row.append(name, id, status);
    body.append(row);
  }
  table.append(head, body);
  return table;
};

export const renderUgcUniversities = async (
  outlet: HTMLElement,
  session: StaffSession,
): Promise<void> => {
  const section = document.createElement('section');
  section.className = 'mx-auto flex w-full max-w-3xl flex-col gap-4';

  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'Universities';

  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'Suspended universities stay visible here but cannot accept new complaints or enrollments, and are hidden from the student onboarding list.';

  const listBody = document.createElement('div');
  listBody.className = 'flex flex-col gap-2';
  const listStatus = document.createElement('p');
  listStatus.className = 'text-sm text-slate-600';
  listStatus.setAttribute('aria-live', 'polite');
  listStatus.textContent = 'Loading universities…';
  listBody.append(listStatus);

  const form = document.createElement('form');
  form.className = 'flex flex-col gap-3';
  const nameField = input({
    id: 'ugc-university-name',
    label: 'University name',
    placeholder: 'University of Example',
  });
  const nameControl =
    nameField.querySelector<HTMLInputElement>('input');
  if (nameControl !== null) {
    nameControl.required = true;
    nameControl.minLength = 2;
    nameControl.maxLength = 200;
  }

  const domainField = input({
    id: 'ugc-university-domain',
    label: 'Email domain',
    placeholder: 'example.ac.lk',
  });
  const domainControl =
    domainField.querySelector<HTMLInputElement>('input');
  if (domainControl !== null) {
    domainControl.required = true;
    domainControl.pattern = '[a-z0-9.-]+\\.[a-z]{2,}';
    domainControl.title =
      'Use the domain only, for example example.ac.lk (no @ or emails).';
    domainControl.autocapitalize = 'none';
    domainControl.spellcheck = false;
  }

  const ceilingField = input({
    id: 'ugc-university-ceiling',
    label: 'Enrollment ceiling',
    type: 'number',
    placeholder: '1000',
  });
  const ceilingControl =
    ceilingField.querySelector<HTMLInputElement>('input');
  if (ceilingControl !== null) {
    ceilingControl.required = true;
    ceilingControl.min = '1';
    ceilingControl.max = '1000000';
    ceilingControl.step = '1';
  }

  const registrarField = input({
    id: 'ugc-university-registrar',
    label: 'Registrar email',
    type: 'email',
    placeholder: 'registrar@example.ac.lk',
  });
  const registrarControl =
    registrarField.querySelector<HTMLInputElement>('input');
  if (registrarControl !== null) {
    registrarControl.required = true;
    registrarControl.autocomplete = 'off';
  }

  const formError = document.createElement('p');
  formError.className = 'hidden text-sm text-danger';
  formError.setAttribute('role', 'alert');
  const actionStatus = createActionStatus();

  const submit = button({
    label: 'Propose registration',
    type: 'submit',
  });

  const formNote = document.createElement('p');
  formNote.className = 'text-xs text-slate-500';
  formNote.textContent =
    'The proposal appears under Actions. It creates the university only after a second different officer approves.';

  form.append(
    nameField,
    domainField,
    ceilingField,
    registrarField,
    formError,
    actionStatus.element,
    submit,
    formNote,
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void propose();
  });

  const propose = async (): Promise<void> => {
    formError.classList.add('hidden');
    formError.textContent = '';

    const name = nameControl?.value.trim() ?? '';
    const domain = domainControl?.value.trim().toLowerCase() ?? '';
    const ceilingText = ceilingControl?.value.trim() ?? '';
    const registrarEmail = registrarControl?.value.trim() ?? '';
    const enrollmentCeiling = Number(ceilingText);
    if (
      name.length < 2 ||
      domain === '' ||
      !Number.isSafeInteger(enrollmentCeiling) ||
      enrollmentCeiling <= 0 ||
      registrarEmail === ''
    ) {
      formError.textContent = 'Fill in every field with a valid value.';
      formError.classList.remove('hidden');
      return;
    }

    const payload = { kind: 'register_university', payload: { name, domain, enrollmentCeiling, registrarEmail } };
    const attempt = async (): Promise<void> => {
      submit.disabled = true;
      actionStatus.setSubmitting('Submitted, waiting for confirmation…');
      const timeoutMs = 180_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs);
      });
      try {
        const response = await Promise.race([
          fetch('/api/ugc/actions', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${session.token}` },
            body: JSON.stringify(payload),
          }),
          timeoutPromise,
        ]);
        let body: unknown = null;
        try { body = await response.json(); } catch { body = null; }
        if (!response.ok) {
          throw new Error(errorText(body, 'The proposal could not be created.'));
        }
        actionStatus.setConfirmed('Confirmed. Proposal created.');
        toast('Registration proposed. A second officer must approve it.', 'success');
        form.reset();
        navigate('/actions');
      } catch (e) {
        submit.disabled = false;
        if (e instanceof Error && e.message === '__timeout__') {
          actionStatus.setTimeout(() => { void attempt(); });
        } else {
          actionStatus.setFailed(e instanceof Error ? e.message : 'The proposal could not be created.', () => { void attempt(); });
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    await attempt();
  };

  section.append(
    heading,
    intro,
    card('Registered universities', listBody),
    card('Propose a new university', form),
  );
  outlet.replaceChildren(section);

  const load = async (): Promise<void> => {
    try {
      const response = await fetch('/api/universities');
      if (!response.ok) {
        throw new Error(`universities ${response.status}`);
      }
      const payload: unknown = await response.json();
      const universities = Array.isArray(payload)
        ? payload.filter(isUniversityRow)
        : [];
      listBody.replaceChildren(universityTable(universities));
    } catch {
      listStatus.textContent =
        'The university list could not be loaded. Check your connection.';
    }
  };
  await load();
};
