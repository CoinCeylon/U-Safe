import { createConnection } from 'node:net';

export type ProofServerStatus = 'disabled' | 'unconfigured' | 'ok' | 'error';

export interface ProofStatusCache {
  status: ProofServerStatus;
  checkedAt: number;
}

export const parseProofPort = (url: string): number => {
  try {
    const p = Number(new URL(url).port);
    return p > 0 ? p : 6300;
  } catch {
    return 6300;
  }
};

export const probeTcp = (host: string, port: number, timeoutMs: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = createConnection({ host, port }, () => {
      socket.end();
      resolve(true);
    });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.on('error', () => done(false));
    socket.setTimeout(timeoutMs, () => done(false));
  });

export const createProofServerStatusChecker = (opts: {
  getUrl: () => string | undefined;
  getMode: () => string;
  now?: () => number;
  probe?: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
  cacheMs?: number;
  timeoutMs?: number;
}) => {
  let cache: ProofStatusCache | null = null;
  const now = opts.now ?? (() => Date.now());
  const probe = opts.probe ?? probeTcp;
  const cacheMs = opts.cacheMs ?? 30_000;
  const timeoutMs = opts.timeoutMs ?? 2_000;

  return async (): Promise<{ status: ProofServerStatus }> => {
    if (opts.getMode() !== 'testnet') return { status: 'disabled' };
    const url = opts.getUrl()?.trim();
    if (!url) return { status: 'unconfigured' };
    const t = now();
    if (cache && t - cache.checkedAt < cacheMs) return { status: cache.status };
    const port = parseProofPort(url);
    let host = '127.0.0.1';
    try { host = new URL(url).hostname || '127.0.0.1'; } catch { /* keep default */ }
    const ok = await probe(host, port, timeoutMs);
    const status: ProofServerStatus = ok ? 'ok' : 'error';
    cache = { status, checkedAt: t };
    return { status };
  };
};
