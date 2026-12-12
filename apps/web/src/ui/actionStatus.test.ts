import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeEl = {
  className: string;
  textContent: string;
  hidden: boolean;
  type: string;
  onclick: ((e?: unknown) => void) | null;
  setAttribute: (k: string, v: string) => void;
  append: (...nodes: unknown[]) => void;
  children: unknown[];
};

const makeEl = (): FakeEl => ({
  className: '',
  textContent: '',
  hidden: false,
  type: '',
  onclick: null,
  setAttribute: () => {},
  append: function (...nodes: unknown[]) { this.children.push(...nodes); },
  children: [],
});

describe('actionStatus (M116)', () => {
  const originalDocument = (globalThis as { document?: unknown }).document;

  beforeEach(() => {
    (globalThis as { document?: unknown }).document = {
      createElement: () => makeEl(),
    };
  });

  afterEach(() => {
    (globalThis as { document?: unknown }).document = originalDocument;
    vi.useRealTimers();
  });

  it('transitions submitting -> confirmed', async () => {
    const { createActionStatus } = await import('./actionStatus');
    const s = createActionStatus();
    s.setSubmitting();
    const text = (s.element as unknown as FakeEl).children[0] as FakeEl;
    expect(text.textContent).toContain('Submitted, waiting for confirmation');
    s.setConfirmed('Confirmed.');
    expect(text.textContent).toBe('Confirmed.');
    expect(text.className).toContain('text-success');
  });

  it('transitions to failed with retry and timeout state', async () => {
    const { createActionStatus } = await import('./actionStatus');
    const s = createActionStatus();
    const retry = vi.fn();
    s.setFailed('boom', retry);
    const [text, btn] = (s.element as unknown as FakeEl).children as [FakeEl, FakeEl];
    expect(text.textContent).toBe('boom');
    expect(text.className).toContain('text-danger');
    expect(btn.hidden).toBe(false);
    expect(btn.onclick).toBe(retry);

    s.setTimeout(retry);
    expect(text.textContent).toContain('3 minutes');
    expect(text.className).toContain('text-warning');
    expect(btn.hidden).toBe(false);
  });

  it('withActionStatus times out with fake clock and allows retry callback', async () => {
    vi.useFakeTimers();
    const { createActionStatus, withActionStatus } = await import('./actionStatus');
    const s = createActionStatus();
    const retry = vi.fn();
    const never = new Promise<void>(() => {});
    const p = withActionStatus(s, () => never, { timeoutMs: 10, onRetry: retry });
    const assertion = expect(p).rejects.toThrow('__timeout__');
    await vi.advanceTimersByTimeAsync(11);
    await assertion;
    const [text, btn] = (s.element as unknown as FakeEl).children as [FakeEl, FakeEl];
    expect(text.textContent).toContain('3 minutes');
    expect(btn.onclick).toBe(retry);
  });
});
