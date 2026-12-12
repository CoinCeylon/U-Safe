#!/usr/bin/env bash
# Compile every U-Safe Compact contract into TypeScript bindings (M097+).
#
# Uses the pinned Compact toolchain fetched by `fetch-compactc` into
# contracts/compact/node_modules. Output goes to git-ignored managed/ dirs.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MANAGED="$ROOT/contracts/compact/node_modules/@midnight-ntwrk/midnight-js-compact/managed/0.37.0"
export PATH="$MANAGED:$PATH"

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
  compact "$ROOT/contracts/compact/src/$contract.compact" \
    "$ROOT/packages/chain/src/midnight/managed/$contract"
done
