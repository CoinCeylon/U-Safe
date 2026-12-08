import { createConnection } from 'node:net';

/**
 * Proof server health check (M096).
 *
 * Confirms the Midnight proof server (`npm run proof:up`) is accepting TCP
 * connections on `PROOF_SERVER_URL` (default `http://127.0.0.1:6300`). The
 * proof server's own compose healthcheck is a TCP connect to port 6300; this
 * script mirrors that from the host so a human can verify the service is up.
 *
 * Exits 0 when the port is reachable, 1 otherwise. Never logs secrets.
 */

const PROOF_SERVER_URL =
  process.env.PROOF_SERVER_URL ?? 'http://127.0.0.1:6300';

const parsePort = (url: string): number => {
  try {
    return Number(new URL(url).port) || 6300;
  } catch {
    return 6300;
  }
};

const host = '127.0.0.1';
const port = parsePort(PROOF_SERVER_URL);
const retries = 30;
const delayMs = 1000;

const waitForPort = (
  attempt: number,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const socket = createConnection({ host, port }, () => {
      socket.end();
      resolve();
    });
    socket.on('error', () => {
      socket.destroy();
      if (attempt >= retries) {
        reject(new Error(`proof server at ${host}:${port} not reachable`));
        return;
      }
      setTimeout(() => void waitForPort(attempt + 1).then(resolve, reject), delayMs);
    });
    // Give up waiting for this attempt after the timeout.
    setTimeout(() => {
      socket.destroy();
    }, 2000);
  });

const main = async (): Promise<void> => {
  console.log(`Proof server health check: ${PROOF_SERVER_URL} (${host}:${port})`);
  try {
    await waitForPort(1);
    console.log(`Proof server is reachable at ${host}:${port}.`);
  } catch (error: unknown) {
    console.error(
      `Proof server is NOT reachable at ${host}:${port}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    console.error('Start it with: npm run proof:up');
    process.exit(1);
  }
};

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
