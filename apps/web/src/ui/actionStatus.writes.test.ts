import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeEl = {
  className: string; textContent: string; hidden: boolean; type: string; disabled?: boolean;
  onclick: ((e?: unknown) => void) | null;
  setAttribute: (k: string, v: string) => void;
  append: (...nodes: unknown[]) => void;
  children: unknown[];
};

const makeEl = (): FakeEl => ({ className:'', textContent:'', hidden:false, type:'', onclick:null, setAttribute:()=>{}, append: function(...n:unknown[]){this.children.push(...n);}, children:[] });

describe('M116 wrapped write retry semantics', () => {
  const originalDocument = (globalThis as { document?: unknown }).document;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    (globalThis as { document?: unknown }).document = { createElement: () => makeEl() };
  });
  afterEach(() => {
    (globalThis as { document?: unknown }).document = originalDocument;
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('status change retry reuses the same prepared payload (no double seal)', async () => {
    const bodies: string[] = [];
    let calls = 0;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      if (calls === 1) return Promise.resolve(new Response(JSON.stringify({ error: 'boom' }), { status: 500 }));
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });

    const { createActionStatus } = await import('./actionStatus');
    const status = createActionStatus();
    const prepared = { outcomeHash: 'a'.repeat(64), blobHash: 'b'.repeat(64) };
    let lastAttempt: Promise<void> = Promise.resolve();
    const attempt = async (): Promise<void> => {
      status.setSubmitting();
      try {
        const r = await fetch('/api/complaints/c1/status', { method: 'POST', body: JSON.stringify({ outcomeHash: prepared.outcomeHash, outcomeLocator: prepared.blobHash }) });
        if (!r.ok) throw new Error('fail');
        status.setConfirmed('Confirmed.');
      } catch (e) {
        status.setFailed(e instanceof Error ? e.message : 'fail', () => { lastAttempt = attempt(); });
      }
    };
    await attempt();
    const children = (status.element as unknown as FakeEl).children;
    const text = children[0] as FakeEl;
    const btn = children[1] as FakeEl;
    expect(text.textContent).toBe('fail');
    expect(btn.hidden).toBe(false);
    btn.onclick?.();
    await lastAttempt;
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toBe(bodies[1]);
    expect(text.textContent).toBe('Confirmed.');
  });

  it('timeout shows clear message and retry callback (fake clock)', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal as AbortSignal | undefined;
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }));
    const { createActionStatus } = await import('./actionStatus');
    const status = createActionStatus();
    const attempt = async (): Promise<void> => {
      status.setSubmitting();
      const timeoutMs = 180_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('__timeout__')), timeoutMs); });
      try {
        await Promise.race([fetch('/api/x', { method: 'POST', body: '{}' }), timeoutPromise]);
        status.setConfirmed();
      } catch (e) {
        if (e instanceof Error && e.message === '__timeout__') status.setTimeout(() => { void attempt(); });
        else status.setFailed('fail', () => { void attempt(); });
      } finally { if (timer) clearTimeout(timer); }
      return;
    };
    const p = attempt();
    await vi.advanceTimersByTimeAsync(180_001);
    await p;
    const children = (status.element as unknown as FakeEl).children;
    const text = children[0] as FakeEl;
    const btn = children[1] as FakeEl;
    expect(text.textContent).toContain('3 minutes');
    expect(btn.onclick).toBeTypeOf('function');
  });
});
