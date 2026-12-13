// UGC multi-signature approval screen (M075).
//
// Lists every proposal with its approval progress and lets the signed-in
// officer approve or reject a pending one. The server enforces the 2-of-3
// threshold; the UI only disables buttons after a decision.

import { badge } from '../ui/badge';
import { button } from '../ui/button';
import { toast } from '../ui/toast';
import { createActionStatus } from '../ui/actionStatus';
import { WRITE_TIMEOUT_SECONDS } from '@usafe/shared';
import type { StaffSession } from '../university/auth';
import {
  actionKindLabel,
  actionStatusLabel,
  actionStatusVariant,
  actionSubject,
  approvalNames,
  approvalProgress,
  type UgcActionView,
} from './actionView';

interface ApiResult<T> {
  ok: boolean;
  status: number;
  body: T | null;
}

const request = async <T>(
  path: string,
  token: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown,
): Promise<ApiResult<T>> => {
  try {
    const response = await fetch(path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let responseBody: T | null = null;
    try {
      responseBody = (await response.json()) as T;
    } catch {
      responseBody = null;
    }
    return { ok: response.ok, status: response.status, body: responseBody };
  } catch {
    return { ok: false, status: 0, body: null };
  }
};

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

export const renderUgcActions = async (
  outlet: HTMLElement,
  session: StaffSession,
): Promise<void> => {
  const section = document.createElement('section');
  section.className = 'mx-auto flex w-full max-w-3xl flex-col gap-4';

  const heading = document.createElement('h2');
  heading.className = 'text-xl font-semibold text-slate-900';
  heading.textContent = 'University actions';

  const intro = document.createElement('p');
  intro.className = 'text-sm text-slate-600';
  intro.textContent =
    'A university change needs signatures from two different UGC officers. Proposing counts as your signature, so one more different officer must approve. Approving twice never counts twice.';

  const status = document.createElement('p');
  status.className = 'text-sm text-slate-600';
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'Loading actions…';

  const refresh = button({
    label: 'Refresh',
    variant: 'secondary',
    onClick: () => {
      void load();
    },
  });

  const list = document.createElement('div');
  list.className = 'flex flex-col gap-3';

  section.append(heading, intro, refresh, status, list);
  outlet.replaceChildren(section);

  const getCip30 = async (): Promise<{ signData: (addr: string, payload: string) => Promise<{ signature: string; key: string }>; signTx: (tx: string, partialSign?: boolean) => Promise<string>; getChangeAddress: () => Promise<string> } | null> => {
    const cardano = (globalThis as unknown as { cardano?: Record<string, { enable?: () => Promise<{ getChangeAddress?: () => Promise<string>; getUsedAddresses?: () => Promise<string[]>; signData?: (addr: string, payload: string) => Promise<{ signature: string; key: string }>; signTx?: (tx: string, partialSign?: boolean) => Promise<string> }> }> }).cardano;
    const wallet = cardano?.lace ?? cardano?.nami ?? cardano?.eternl ?? cardano?.yoroi;
    if (!wallet?.enable) return null;
    const api = await wallet.enable();
    const getChangeAddress = async () => (await api.getChangeAddress?.()) ?? (await api.getUsedAddresses?.())?.[0] ?? '';
    if (!api.signData || !api.signTx) return null;
    return { signData: (addr, payload) => api.signData!(addr, payload), signTx: (tx, partial) => api.signTx!(tx, partial), getChangeAddress };
  };

  const getDevWallet = async (): Promise<{ signData: (addr: string, payload: string) => Promise<{ signature: string; key: string }>; signTx: (tx: string, partialSign?: boolean) => Promise<string>; getChangeAddress: () => Promise<string> } | null> => {
    // Dev-only: real ed25519 signing via MeshWallet from a locally-provided mnemonic (e.g. .dev-keys/ugc-officers.json).
    // Mnemonic stays in browser memory/localStorage only; never sent to server.
    const stored = localStorage.getItem('usafe.dev.ugc.mnemonic');
    const mnemonic = stored && stored.trim() ? stored.trim() : (window.prompt('Dev only: paste officer mnemonic (from .dev-keys/ugc-officers.json) to sign') ?? '').trim();
    if (!mnemonic) return null;
    localStorage.setItem('usafe.dev.ugc.mnemonic', mnemonic);
    const { MeshWallet } = await import('@meshsdk/core');
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: mnemonic.split(/\s+/) } });
    await wallet.init();
    const addr = await wallet.getChangeAddress();
    return {
      getChangeAddress: () => Promise.resolve(addr),
      signData: (a: string, payload: string) => wallet.signData(payload, a),
      signTx: (tx: string, partialSign?: boolean) => wallet.signTx(tx, partialSign, false),
    };
  };

  const getSigner = async () => (await getCip30()) ?? (await getDevWallet());

  const decide = async (
    action: UgcActionView,
    decision: 'approve' | 'reject',
    buttons: HTMLButtonElement[],
    actionStatus: ReturnType<typeof createActionStatus>,
  ): Promise<void> => {
    const run = async (): Promise<void> => {
      for (const item of buttons) {
        item.disabled = true;
      }
      actionStatus.setSubmitting('Submitted, waiting for confirmation…');
      status.textContent = '';
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('__timeout__')), WRITE_TIMEOUT_SECONDS * 1000);
      });
      try {
        const result = await Promise.race([
          (async () => {
            const payloadHashBytes = await crypto.subtle.digest(
              'SHA-256',
              new TextEncoder().encode(JSON.stringify(action.payload)),
            );
            const payloadHash = Array.from(new Uint8Array(payloadHashBytes))
              .map((b) => b.toString(16).padStart(2, '0'))
              .join('');
            const message = `usafe:ugc-action:v1|${action.kind}|${payloadHash}|${action.expiresAt ?? ''}`;
            const hex = Array.from(new TextEncoder().encode(message))
              .map((b) => b.toString(16).padStart(2, '0'))
              .join('');
            const signer = await getSigner();
            if (!signer) {
              throw new Error('Connect a Cardano wallet (or provide a dev mnemonic) to sign this approval.');
            }
            const addr = await signer.getChangeAddress();
            if (!addr) throw new Error('Wallet cannot provide an address.');
            const approvalSignature = await signer.signData(addr, hex);
            const approveResult = await request<UgcActionView & { unsignedTx?: string | null }>(
              `/api/ugc/actions/${encodeURIComponent(action.id)}/${decision}`,
              session.token,
              'POST',
              { approvalSignature },
            );
            if (approveResult.ok && approveResult.body && decision === 'approve' && (approveResult.body.status === 'awaiting_tx_signatures' || approveResult.body.unsignedTx)) {
              // Phase (b): co-sign the unsigned tx (partial witness) and submit.
              const actionRes = await request<UgcActionView & { unsignedTx?: string | null }>(`/api/ugc/actions/${encodeURIComponent(action.id)}`, session.token);
              const unsignedTx = actionRes.body?.unsignedTx ?? approveResult.body.unsignedTx ?? null;
              if (unsignedTx) {
                actionStatus.setSubmitting('Approval confirmed. Signing transaction…');
                const witnessSet = await signer.signTx(unsignedTx, true);
                const txRes = await request<UgcActionView>(`/api/ugc/actions/${encodeURIComponent(action.id)}/sign-tx`, session.token, 'POST', { witnessSet });
                return txRes;
              }
            }
            return approveResult;
          })(),
          timeoutPromise,
        ]);
        if (!result.ok || result.body === null) {
          const msg = errorText(
            result.body,
            decision === 'approve'
              ? 'The approval could not be recorded.'
              : 'The rejection could not be recorded.',
          );
          actionStatus.setFailed(msg, () => { void run(); });
          toast(msg, 'danger');
          for (const item of buttons) item.disabled = false;
          return;
        }

        if (decision === 'reject') {
          actionStatus.setConfirmed('Confirmed. Proposal rejected.');
          toast('Proposal rejected.', 'success');
        } else if (result.body.status === 'approved') {
          actionStatus.setConfirmed('Confirmed. Action approved and executed.');
          toast('Action approved and executed.', 'success');
        } else if (result.body.status === 'awaiting_tx_signatures') {
          actionStatus.setConfirmed('Confirmed. Transaction signature recorded. Waiting for other officer signature.');
          toast('Transaction signature recorded.', 'info');
        } else {
          actionStatus.setConfirmed('Confirmed. Approval recorded. Another officer must approve.');
          toast('Approval recorded. Another officer must approve.', 'info');
        }
        await load();
      } catch (error) {
        if (error instanceof Error && error.message === '__timeout__') {
          actionStatus.setTimeout(() => { void run(); });
        } else {
          const msg = error instanceof Error ? error.message : 'The action could not be completed.';
          actionStatus.setFailed(msg, () => { void run(); });
          toast(msg, 'danger');
        }
        for (const item of buttons) item.disabled = false;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    await run();
  };

  const actionCard = (action: UgcActionView): HTMLElement => {
    const article = document.createElement('article');
    article.className =
      'rounded-lg border border-slate-200 bg-surface p-4 shadow-sm';

    const header = document.createElement('div');
    header.className = 'flex flex-wrap items-start justify-between gap-2';
    const title = document.createElement('h3');
    title.className = 'text-base font-semibold text-slate-900';
    title.textContent = `${actionKindLabel(action.kind)} · ${actionSubject(action)}`;
    const statusBadge = badge(
      actionStatusLabel(action.status),
      actionStatusVariant(action.status),
    );
    header.append(title, statusBadge);

    const proposed = document.createElement('p');
    proposed.className = 'mt-2 text-xs text-slate-500';
    proposed.textContent = `Proposed by ${
      action.proposedBy.displayName ?? `officer ${action.proposedBy.id}`
    } on ${action.createdAt.slice(0, 10)}`;

    const progress = document.createElement('p');
    progress.className = 'mt-1 text-sm text-slate-700';
    const names = approvalNames(action);
    progress.textContent =
      names.length === 0
        ? `${approvalProgress(action)} — no signatures yet`
        : `${approvalProgress(action)} — ${names.join(', ')}`;

    article.append(header, proposed, progress);

    if (action.status === 'pending') {
      const actionStatus = createActionStatus();
      const actions = document.createElement('div');
      actions.className = 'mt-3 flex flex-wrap gap-2';
      const approveButton = button({
        label: 'Approve',
        onClick: () => {
          void decide(action, 'approve', [approveButton, rejectButton], actionStatus);
        },
      });
      const rejectButton = button({
        label: 'Reject',
        variant: 'danger',
        onClick: () => {
          void decide(action, 'reject', [approveButton, rejectButton], actionStatus);
        },
      });
      actions.append(approveButton, rejectButton);
      article.append(actions, actionStatus.element);
    } else if (action.status === 'awaiting_tx_signatures') {
      const actionStatus = createActionStatus();
      const actions = document.createElement('div');
      actions.className = 'mt-3 flex flex-wrap gap-2';
      const signBtn = button({
        label: 'Sign transaction',
        onClick: () => {
          void (async () => {
            const run = async (): Promise<void> => {
              signBtn.disabled = true;
              actionStatus.setSubmitting('Submitted, waiting for confirmation…');
              try {
                const signer = await getSigner();
                if (!signer) throw new Error('Connect a Cardano wallet (or provide a dev mnemonic) to sign.');
                const actionRes = await request<UgcActionView & { unsignedTx?: string | null }>(`/api/ugc/actions/${encodeURIComponent(action.id)}`, session.token);
                const unsignedTx = actionRes.body?.unsignedTx ?? null;
                if (!unsignedTx) throw new Error('Unsigned transaction is not available yet.');
                const witnessSet = await signer.signTx(unsignedTx, true);
                const txRes = await request<UgcActionView>(`/api/ugc/actions/${encodeURIComponent(action.id)}/sign-tx`, session.token, 'POST', { witnessSet });
                if (!txRes.ok || !txRes.body) throw new Error(errorText(txRes.body, 'Could not submit transaction signature.'));
                actionStatus.setConfirmed(txRes.body.status === 'approved' ? 'Confirmed. Transaction submitted.' : 'Confirmed. Signature recorded. Waiting for other officer.');
                await load();
              } catch (e) {
                signBtn.disabled = false;
                actionStatus.setFailed(e instanceof Error ? e.message : 'Could not sign transaction.', () => { void run(); });
              }
            };
            await run();
          })();
        },
      });
      actions.append(signBtn);
      article.append(actions, actionStatus.element);
    }

    return article;
  };

  async function load(): Promise<void> {
    status.textContent = 'Loading actions…';
    const result = await request<UgcActionView[]>(
      '/api/ugc/actions',
      session.token,
    );
    if (!result.ok || !Array.isArray(result.body)) {
      status.textContent = '';
      list.replaceChildren();
      const error = document.createElement('p');
      error.className = 'text-sm text-danger';
      error.setAttribute('role', 'alert');
      error.textContent = errorText(
        result.body,
        'The action list could not be loaded.',
      );
      list.append(error);
      return;
    }

    status.textContent =
      result.body.length === 0 ? 'No proposals yet.' : '';
    if (result.body.length === 0) {
      list.replaceChildren();
      return;
    }
    list.replaceChildren(...result.body.map((action) => actionCard(action)));
  }

  await load();
};
