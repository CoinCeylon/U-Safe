#!/usr/bin/env bash
# Compile every U-Safe Compact contract into TypeScript bindings (M097+).
#
# Uses compactc from PATH when available (for example the containerised
# toolchain), otherwise the copy fetched by `fetch-compactc` into
# contracts/compact/node_modules. Output goes to git-ignored managed/ dirs.
#
# Set COMPACT_SKIP_ZK=1 to pass --skip-zk (skips proving-key generation, which
# needs network access to srs.midnight.network; simulator tests only).
set -euo pipefail

SKIP_ZK_FLAG=""
if [ "${COMPACT_SKIP_ZK:-}" = "1" ]; then
  SKIP_ZK_FLAG="--skip-zk"
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MANAGED="$ROOT/contracts/compact/node_modules/@midnight-ntwrk/midnight-js-compact/managed/0.37.0"
export PATH="$MANAGED:$PATH"

if command -v compactc >/dev/null 2>&1; then
  COMPACT_BIN="compactc"
elif command -v compact >/dev/null 2>&1; then
  COMPACT_BIN="compact"
else
  echo "compactc not found. Run 'cd contracts/compact && npm ci && npx fetch-compactc --version=0.37.0' first." >&2
  exit 1
fi

CONTRACTS=(
  counter
  hash-test
  authority
  enrollment
  file-complaint
  support
  status
  escalation
)

for contract in "${CONTRACTS[@]}"; do
  # Word splitting is intentional: SKIP_ZK_FLAG is either empty or one fixed flag.
  # shellcheck disable=SC2086
  "$COMPACT_BIN" $SKIP_ZK_FLAG "$ROOT/contracts/compact/src/$contract.compact" \
    "$ROOT/packages/chain/src/midnight/managed/$contract"
done
