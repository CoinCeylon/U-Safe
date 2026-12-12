#!/usr/bin/env bash
# Compile every U-Safe Compact contract into TypeScript bindings (M097+).
#
# Uses the pinned Compact toolchain fetched by `fetch-compactc` into
# contracts/compact/node_modules. Output goes to git-ignored managed/ dirs.
set -euo pipefail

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
  "$COMPACT_BIN" "$ROOT/contracts/compact/src/$contract.compact" \
    "$ROOT/packages/chain/src/midnight/managed/$contract"
done
