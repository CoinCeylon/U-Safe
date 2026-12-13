#!/usr/bin/env bash
# Build generated contract artifacts only when they are missing.
#
# The Compact bindings under packages/chain/src/midnight/managed/ and the Aiken
# blueprint contracts/aiken/plutus.json are git-ignored build outputs. Building
# them needs the pinned Compact toolchain and Aiken, so skip instantly when the
# artifacts already exist and give a plain message when a tool is unavailable.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.aiken/bin:$PATH"

MANAGED_DIR="packages/chain/src/midnight/managed"
BLUEPRINT="contracts/aiken/plutus.json"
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

fail() {
  echo "$1" >&2
  exit 1
}

compact_missing=0
for contract in "${CONTRACTS[@]}"; do
  if [ ! -f "$MANAGED_DIR/$contract/contract/index.js" ]; then
    compact_missing=1
    break
  fi
done

aiken_missing=0
if [ ! -f "$BLUEPRINT" ]; then
  aiken_missing=1
fi

if [ "$compact_missing" -eq 0 ] && [ "$aiken_missing" -eq 0 ]; then
  exit 0
fi

if [ "$compact_missing" -eq 1 ]; then
  echo "Generated Compact bindings are missing; building them now."
  if ! command -v compactc >/dev/null 2>&1; then
    (
      cd contracts/compact
      npm ci
    ) || fail "Could not install the Compact toolchain. Check network access and run 'cd contracts/compact && npm ci' manually."
    (
      cd contracts/compact
      npx fetch-compactc --version=0.37.0
    ) || fail "Could not download compactc 0.37.0. compactc needs network access to srs.midnight.network for the ZK parameters; check your connection and retry."
  fi
  npm run compact:build || fail "Could not compile the Compact contracts. compactc 0.37.0 needs network access to srs.midnight.network for the ZK parameters."
fi

if [ "$aiken_missing" -eq 1 ]; then
  echo "Generated Aiken blueprint is missing; building it now."
  command -v aiken >/dev/null 2>&1 || fail "aiken v1.1.24 must be on PATH to build contracts/aiken/plutus.json (for example \$HOME/.aiken/bin)."
  npm run aiken:build || fail "Could not build the Aiken blueprint. Install aiken v1.1.24 on PATH and retry."
fi
