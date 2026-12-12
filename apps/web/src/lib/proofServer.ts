/**
 * Midnight proof server URL for browser proving (D1).
 *
 * Dev default is `/proof` which Vite proxies to PROOF_SERVER_URL (see
 * apps/web/vite.config.ts) to avoid CORS preflight uncertainty.
 * Override with VITE_PROOF_SERVER_URL for non-proxied environments.
 */
export const PROOF_SERVER_URL: string =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_PROOF_SERVER_URL ?? '').trim() || '/proof';
