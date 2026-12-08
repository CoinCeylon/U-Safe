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
