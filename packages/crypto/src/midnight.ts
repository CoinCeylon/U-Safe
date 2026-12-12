// Midnight/WASM-backed crypto (lazy-load via "@usafe/crypto/midnight").
// Kept out of the main "@usafe/crypto" entry so mock-mode web builds don't
// eagerly pull @midnight-ntwrk/compact-runtime WASM.
export { MidnightHashAdapter } from './midnightHash';
export { generateAuthoritySecret, authorityPublicKey, toHex, fromHex } from './authority';
