import { defineConfig } from 'vitest/config';

// The chain workspace runs the Compact simulator tests and the shared
// LedgerAdapter contract suite. Hash/encrypt and simulator work is heavier than
// the defaults tolerate on a loaded machine, so run one file at a time with
// generous limits (mirrors the root vitest config).
export default defineConfig({
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    maxWorkers: 1,
    minWorkers: 1,
    fileParallelism: false,
  },
});
