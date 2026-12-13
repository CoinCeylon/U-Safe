import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import wasm from 'vite-plugin-wasm';

const html = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// The dev server normally proxies to the default API port. The override lets
// isolated test harnesses run their own server/database and multiple web
// origins without disturbing a developer's running instance.
const apiTarget = process.env.VITE_API_TARGET?.trim() || 'http://127.0.0.1:3000';
// Midnight proof server (D1). Proxied in dev to avoid CORS uncertainty with the
// proof-server image; browser code should use /proof as the default dev URL.
const proofTarget = process.env.PROOF_SERVER_URL?.trim() || 'http://127.0.0.1:6300';
// Docker bind-mount notifications are unreliable on macOS/Windows; opt in with
// VITE_USE_POLLING=1. Native dev keeps Vite's default watcher.
const usePolling = process.env.VITE_USE_POLLING === '1';

export default defineConfig({
  // The Mesh SDK (Lace wallet) uses Node built-ins (crypto, Buffer, process).
  plugins: [nodePolyfills(), wasm()],
  server: {
    ...(usePolling ? { watch: { usePolling: true } } : {}),
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      // Dev-only proof server proxy (D1). Avoids CORS preflight uncertainty.
      '/proof': {
        target: proofTarget,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/proof/, ''),
      },
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        landing: html('./index.html'),
        student: html('./student/index.html'),
        university: html('./university/index.html'),
        ugc: html('./ugc/index.html'),
        ui: html('./src/ui/dev.html'),
        crypto: html('./crypto.html'),
      },
    },
  },
});
