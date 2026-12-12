# U-Safe Blockers

## M107 — Midnight testnet deployment (blocked on a human)

`scripts/deploy-midnight.ts` (`npm run deploy:midnight`) is written and safe to
re-run, but the actual deployment, registration of seeded universities/UGC
authority, and the "indexer shows the contract" acceptance check need a funded
Midnight testnet sponsor wallet, a reachable node/indexer, and a running proof
server. Exact steps are in `docs/HUMAN_TODO.md` (Midnight deployment). The
script reports the missing variables and exits cleanly until they are set.

## M109 / M110 — Browser proving relay and indexer-to-SSE (blocked on a human)

These need the same funded testnet environment plus the proof server. Their
code is present; live on-chain verification is gated behind the human setup in
`docs/HUMAN_TODO.md` and `RUN_CHAIN_TESTS=1`.

## M091 — Transaction builders live dry run (blocked on a human)

The transaction builders and their offline tests are complete, but the live
preprod dry run (`npm run cardano:dryrun`) has not been executed. It needs a
funded sponsor wallet (`SPONSOR_MNEMONIC` in `server/.env`), a reachable
preprod provider (M081) and `deployments/preprod.json` (M084). Exact steps are
in `docs/HUMAN_TODO.md` (M091).

## M094 — Deployment script live run (blocked on a human)

`scripts/deploy-cardano.ts` (`npm run deploy:cardano`) is implemented with offline
tests, but the live preprod deployment has not been executed here. It needs a
funded preprod sponsor wallet (`SPONSOR_MNEMONIC` in `server/.env`), a reachable
preprod provider, and a seeded local DB (`npm run seed:all`). The exact command
order and verification steps are in `docs/HUMAN_TODO.md` (M094). Until then
`deployments/preprod.json` will not contain live mint transaction hashes per
university and the M094 "done" gate (live run + second run skips everything) is
not met.

## M114 — Cardano deadline anchoring live explorer check (blocked on a human)

Hook/queue/worker/migration code is implemented and `npm run check` passes, but
the live preprod confirmation is blocked. It needs a funded sponsor wallet
(`SPONSOR_MNEMONIC`, `SPONSOR_KEY_HASH`), a reachable preprod provider, and a
finished Cardano deployment (`deployments/preprod.json` + compiled blueprint) so
the worker can build/submit `deadline_lock`, `markOverdue`, and `closeDeadline`
transactions. Exact steps are in `docs/HUMAN_TODO.md` (M114).

## M116 — Proof-server-mid-action (blocked on a human)

Action status helper/timeout constant is in place and key student/UGC actions
show submitted/confirmed/failed/timeout with retry. The literal "stop the proof
server mid-action" done-when requires a running real Midnight proof server and a
testnet proving flow; cannot be completed offline. Steps in
`docs/HUMAN_TODO.md` (M116).

## M117 — Real UGC multisig on-chain execution (blocked on a human)

Server verifies real CIP-8 `signData` approvals (Mesh `checkSignature` +
`resolvePaymentKeyHash`) and has a tested awaiting-tx-signatures/witness-merge
seam. "Appears on both chains" is blocked on funded preprod wallet, deployed
scripts, real officer CIP-30 wallets/keys matching `deployments/preprod.json`,
and Midnight testnet. Steps in `docs/HUMAN_TODO.md` (M117).

## TOOLING — cardano:smoke live run (blocked on a human)

`cardano:smoke` script and offline tests are in place, but live run is blocked
on a funded preprod sponsor wallet, provider config, and a completed
`deploy:cardano` (for `deployments/preprod.json` and `.dev-keys/ugc-officers.json`).
Steps in `docs/HUMAN_TODO.md` (TOOLING - cardano:smoke).

## M116 — literal proof-server-mid-action check (blocked on a human)

Write-action actionStatus wrapper is wired in web portals with retry-same-payload and offline tests/guard. The literal "stop the proof server mid-action" recovery check requires a real running proof server (testnet). Steps in `docs/HUMAN_TODO.md` (M116).

## M117 — tx sign/submit wiring live (blocked on a human)

Web/server tx co-sign routes and merge+submit wiring are implemented (offline tests). Live "appears on both chains" is blocked on funded preprod wallet/provider, deployed Cardano scripts/UTxOs (`deploy:cardano`), officer CIP-30 wallets matching `deployments/preprod.json` key hashes, and Midnight testnet. Steps in `docs/HUMAN_TODO.md` (M117 live).
