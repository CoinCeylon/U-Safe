import { WRITE_TIMEOUT_SECONDS } from '@usafe/shared';

export type ActionPhase = 'idle' | 'submitting' | 'confirmed' | 'failed' | 'timeout';

export interface ActionStatusHandle {
  element: HTMLElement;
  setSubmitting(message?: string): void;
  setConfirmed(message?: string): void;
  setFailed(message: string, onRetry?: () => void): void;
  setTimeout(onRetry?: () => void): void;
  reset(): void;
}

export function createActionStatus(): ActionStatusHandle {
  const element = document.createElement('div');
  element.className = 'text-sm';
  element.setAttribute('aria-live', 'polite');

  const text = document.createElement('p');
  text.className = 'text-slate-600';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50';
  retry.textContent = 'Retry';
  retry.hidden = true;
  element.append(text, retry);

  const reset = (): void => {
    text.textContent = '';
    text.className = 'text-slate-600';
    retry.hidden = true;
    retry.onclick = null;
  };

  return {
    element,
    setSubmitting(message = 'Submitted, waiting for confirmation…') {
      text.textContent = message;
      text.className = 'text-slate-600';
      retry.hidden = true;
      retry.onclick = null;
    },
    setConfirmed(message = 'Confirmed.') {
      text.textContent = message;
      text.className = 'text-success';
      retry.hidden = true;
      retry.onclick = null;
    },
    setFailed(message, onRetry) {
      text.textContent = message;
      text.className = 'text-danger';
      retry.hidden = !onRetry;
      retry.onclick = onRetry ?? null;
    },
    setTimeout(onRetry) {
      text.textContent = 'This is taking longer than expected (3 minutes). You can retry safely; the same action will not be counted twice.';
      text.className = 'text-warning';
      retry.hidden = !onRetry;
      retry.onclick = onRetry ?? null;
    },
    reset,
  };
}

export async function withActionStatus<T>(
  status: ActionStatusHandle,
  action: () => Promise<T>,
  opts?: { timeoutMs?: number; onRetry?: () => void; confirmedMessage?: string },
): Promise<T> {
  const timeoutMs = opts?.timeoutMs ?? WRITE_TIMEOUT_SECONDS * 1000;
  status.setSubmitting();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('__timeout__')), timeoutMs);
  });
  try {
    const result = await Promise.race([action(), timeoutPromise]);
    status.setConfirmed(opts?.confirmedMessage);
    return result;
  } catch (e) {
    if (e instanceof Error && e.message === '__timeout__') {
      status.setTimeout(opts?.onRetry);
    } else {
      const msg = e instanceof Error ? e.message : 'Something went wrong.';
      status.setFailed(msg, opts?.onRetry);
    }
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
