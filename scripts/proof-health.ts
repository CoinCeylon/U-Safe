import { createConnection } from 'node:net';

/**
 * Proof server health check (M096/D1).
 *
 * Confirms the Midnight proof server (`npm run proof:up`) is accepting TCP
 * connections on `PROOF_SERVER_URL` (default `http://127.0.0.1:6300`).
 * Exits 0 when reachable, 1 otherwise. Never logs secrets.
 */

export const DEFAULT_PROOF_SERVER_URL = 'http://127.0.0.1:6300';

export const parseProofUrl = (url: string): { host: string; port: number } => {
  try {
    const u = new URL(url);
    const port = Number(u.port) || 6300;
    const host = u.hostname || '127.0.0.1';
    return { host, port };
  } catch {
    return { host: '127.0.0.1', port: 6300 };
  }
};

export type TcpConnector = (host: string, port: number) => Promise<void>;

export const tcpConnect: TcpConnector = (host, port) =>
  new Promise((resolve, reject) => {
    const socket = createConnection({ host, port }, () => {
      socket.end();
      resolve();
    });
    socket.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
    socket.setTimeout(2000, () => {
      socket.destroy();
      reject(new Error('timeout'));
    });
  });

export const waitForPort = async (
  host: string,
  port: number,
  opts?: { retries?: number; delayMs?: number; connect?: TcpConnector; sleep?: (ms: number) => Promise<void> },
): Promise<void> => {
  const retries = opts?.retries ?? 30;
  const delayMs = opts?.delayMs ?? 1000;
  const connect = opts?.connect ?? tcpConnect;
  const sleep = opts?.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await connect(host, port);
      return;
    } catch (error) {
      lastError = error;
      if (attempt >= retries) break;
      await sleep(delayMs);
    }
  }
  throw new Error(`proof server at ${host}:${port} not reachable: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
};

export const main = async (): Promise<void> => {
  const url = process.env.PROOF_SERVER_URL ?? DEFAULT_PROOF_SERVER_URL;
  const { host, port } = parseProofUrl(url);
  console.log(`Proof server health check: ${host}:${port}`);
  try {
    await waitForPort(host, port);
    console.log(`Proof server is reachable at ${host}:${port}.`);
  } catch (error: unknown) {
    console.error(`Proof server is NOT reachable at ${host}:${port}.`);
    console.error('Start it with: npm run proof:up');
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
};

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
