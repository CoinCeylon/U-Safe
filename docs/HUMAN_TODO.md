# U-Safe Human TODO

The fixing agent completed the audit fixes without blocking on a human. The
following are verification-only follow-ups that need a real browser or wallet.

## Generated contract artifacts

`npm run check` and `npm test` call `scripts/ensure-generated.sh` first. It
builds only missing artifacts:

- `packages/chain/src/midnight/managed/` via `npm run compact:build`.
- `contracts/aiken/plutus.json` via `npm run aiken:build`.

On a fresh clone the Compact step runs `npm ci` and `fetch-compactc` in
`contracts/compact`. That needs network access, including
`srs.midnight.network` for the Compact ZK parameters. Aiken v1.1.24 must be on
`PATH` (`$HOME/.aiken/bin` is added automatically). If a tool or the network is
unavailable the script stops with a plain message; install the missing tool and
run `npm run setup` to retry.

## Midnight environment setup (M095)

The Compact toolchain (compiler `compactc` v0.37.0) and the Midnight JS SDK
packages are fetched on demand into git-ignored tool directories by
`npm run setup` (see `docs/DECISIONS.md`). To run the Midnight milestones
against the real testnet, a human must:

1. Install Docker (used by the M096 proof server).
2. Create a sponsor wallet on the Midnight testnet (Lace or the Midnight CLI)
   and fund it from the Midnight testnet faucet with enough test Midnight to
   pay contract deployment and circuit-call fees (including any resource token
   the network requires).
3. Set these values in the git-ignored `server/.env` (never commit them):
   - `MIDNIGHT_NODE_URL` — Midnight testnet node JSON-RPC URL
   - `MIDNIGHT_INDEXER_URL` — Midnight testnet indexer REST URL
   - `MIDNIGHT_INDEXER_WS_URL` — Midnight testnet indexer WebSocket URL
   - `PROOF_SERVER_URL` — URL of the locally running proof server (M096)
   - `MIDNIGHT_SPONSOR_SEED` — sponsor wallet mnemonic/seed (funded above)
   - `MIDNIGHT_CONTRACT_ADDRESS` — set automatically by M107 deployment
4. Run `npm run midnight:ping`. It must print the network status and a
   positive sponsor balance. Until a funded sponsor wallet is configured,
   M095 is blocked — write the exact steps above into this file and do not
   proceed past M095's blocked state without a human.

### Midnight deployment (M107)

After the sponsor wallet above is funded and the proof server is running
(`npm run proof:up`):

1. Deploy the compiled contract with the Midnight JS SDK using the funded
   sponsor wallet, then set `MIDNIGHT_CONTRACT_ADDRESS` in `server/.env`.
2. Run `npm run deploy:midnight`. It records `deployments/midnight-testnet.json`
   (contract address, network, deployment time) and is safe to re-run.
3. Run the registration circuit for each seeded university and for the UGC
   authority (test authority keys live in `.dev-keys/`).
4. Confirm the contract appears in the Midnight testnet indexer.

Until this is done, M107 is blocked (the script exists and reports what is
missing). M109 (browser proving / relay submission) and M110 (indexer events to
SSE) also need the funded testnet environment.

## Audit verification (2026-11-25)

1. **Real Lace CIP-8 login (M032/M063).** The server now verifies signatures with
   Mesh `checkSignature`, but the happy path needs a real Lace wallet on preprod.
   Request `POST /api/auth/challenge`, sign the nonce with CIP-30 `signData`, and
   post `{address, key, signature, nonce}` to `/api/auth/login`. Wrong signature,
   replay and expiry are already unit-tested.
2. **Real IndexedDB reload (M020).** The unit suite models a reload over a shared
   storage backend. Open the student portal, enrol, close and reopen the tab, and
   confirm the encrypted receipt is still readable after re-unlocking.
3. **Accessibility pass (M062).** Run an axe-core browser extension or similar on
   the student portal at 375px and record any critical issues. The keyboard
   walkthrough is in `docs/ACCESSIBILITY_REPORT.md`.
4. **Design showcase at 375px (M006).** Open `/src/ui/dev.html` at 375×812 and
   confirm no horizontal overflow; see `docs/DESIGN_SYSTEM_REPORT.md`.

## M081 — Cardano preprod environment

The ping script is `npm run cardano:ping`. It reads `server/.env` first, then
the repo-root `.env`. It prints the latest preprod block, the sponsor address
and the balance. It never prints the mnemonic or a provider key.

1. **Provider.** Do one of these:
   - Leave `CARDANO_PROVIDER` empty. The script uses public Koios preprod and
     needs no key. Optional: set `KOIOS_TOKEN` if you have one from
     https://koios.rest/.
   - Or create a Blockfrost-compatible preprod key. Hosted blockfrost.io
     sign-ups closed on 1 December 2026. A Demeter Blockfrost port
     (https://console.demeter.run, network `cardano-preprod`) works: put the
     project id in `BLOCKFROST_KEY`, or the full API URL in `BLOCKFROST_URL`,
     and set `CARDANO_PROVIDER=blockfrost`.
2. **Sponsor wallet.** Install Lace (https://www.lace.io/) and switch it to
   the Cardano **preprod** network. Create a new wallet. This wallet pays
   fees later; it is not a student wallet.
3. **Fund it.** Copy the first receive address (`addr_test1...`). Open
   https://docs.cardano.org/cardano-testnets/tools/faucet, choose **preprod**,
   action **Receive test ADA**, paste the address, and request funds. Repeat
   until the wallet holds at least **10,000 test ADA**.
4. **Save the mnemonic.** In `server/.env` (create the file; it is git-ignored)
   set one line, 12, 15 or 24 words, nothing else on the line:

   `SPONSOR_MNEMONIC=word1 word2 ... word24`

   Do not commit this file. Do not put the mnemonic in chat logs if you can
   avoid it; a local `server/.env` is enough for `npm run cardano:ping`.
5. Run `npm run cardano:ping`. It must print `balance:` with a positive ADA
   amount. A zero balance means the faucet transfer has not arrived yet.

## M084 — UGC multi-signature officer key hashes

1. Provide three distinct Cardano preprod payment verification key hashes
   (56-character hex Blake2b-224 hashes) for the three UGC officers in
   `deployments/ugc-officers.json` (see `deployments/ugc-officers.example.json`):

   ```json
   {
     "keyHashes": [
       "<officer-1-56-hex-key-hash>",
       "<officer-2-56-hex-key-hash>",
       "<officer-3-56-hex-key-hash>"
     ]
   }
   ```

2. Run `npm run cardano:multisig` (`tsx scripts/make-ugc-multisig.ts`). It writes
   the `atLeast 2` native script, `policyId`/`scriptHash`, `address`,
   `scriptCbor`, and `keyHashes` into `deployments/preprod.json`.

## M091 — Cardano preprod dry run (blocked)

1. Set `SPONSOR_MNEMONIC` in `server/.env` (12, 15 or 24 words) and configure a
   preprod provider (`CARDANO_PROVIDER=koios` with `KOIOS_TOKEN`, or
   `BLOCKFROST_KEY`/`BLOCKFROST_URL`) as for M081.
2. Provide `deployments/preprod.json` with the UGC multisig
   (`npm run cardano:multisig` first, M084).
3. Run `npm run cardano:dryrun`. It reads the real preprod sponsor UTxOs and
   prints only `name: ok (<bytes> bytes)` for each of the eight builders and
   `anchorHash`. It never signs or submits and never prints key material.

## M092 — Sponsor wallet setup

1. Set `SPONSOR_MNEMONIC` in `server/.env` (12, 15 or 24 words) and configure a
   preprod provider (`CARDANO_PROVIDER=koios` with `KOIOS_TOKEN`, or
   `BLOCKFROST_KEY`/`BLOCKFROST_URL`) as for M081.
2. Run `npm run try:sponsor`. It builds a test `anchorHash` transaction
   (M091), submits it through the sponsor wallet service and prints only the
   transaction hash.

## M093 live confirmation

The Done-when (retry, then confirm after 2 confirmations) is covered by
`server/src/cardano/anchorWorker.test.ts`. A live confirmation run needs the
funded sponsor wallet (M092) and a provider that reports transaction
confirmations.

## M094 — Cardano deployment (blocked, live preprod run)

Prereqs (from M081/M084): `server/.env` has a funded preprod `SPONSOR_MNEMONIC`
and a reachable provider (`CARDANO_PROVIDER=koios` with `KOIOS_TOKEN`, or
`BLOCKFROST_KEY`/`BLOCKFROST_URL`). The Cardano network must be preprod.

Exact command order (from a clean repo with Node 20 available):

1. `npm install`
2. `npm run seed:all`                    # creates the seeded DB/universities used for mint planning
3. `npm run deploy:cardano`              # builds Aiken, generates .dev-keys officer mnemonics if missing,
                                         # writes deployments/ugc-officers.json + deployments/preprod.json,
                                         # funds the multisig UTxO, mints one accreditation pair per seeded university
4. Re-run `npm run deploy:cardano`       # must print "skipped (exists)" for every finished step/university

Notes:
- The script refuses to run unless `CARDANO_NETWORK` is preprod.
- `.dev-keys/ugc-officers.json` contains demo officer mnemonics (git-ignored). Do not commit it.
- `deployments/ugc-officers.json` contains public key hashes only. If it already exists with different hashes than the local dev keys, the script stops (it will not overwrite).
- The registrar (CIP-68 user token recipient) is the sponsor address for this demo; real registrar wallets are later work.
- Verify on a preprod explorer: each university has a recorded mint tx hash in `deployments/preprod.json`, the accreditation/reference tokens exist, and on-chain metadata contains hashes only (no personal data).

## M114 - Cardano deadline anchoring live check (blocked)

Code is complete and offline tests pass (`npm run check`). The remaining
blocker is a live Cardano preprod confirmation.

Needed from a human (secrets stay local, never committed):

1. Fund/configure a preprod sponsor wallet and set local env (do not commit):
   - `SPONSOR_MNEMONIC` (24 words)
   - `SPONSOR_KEY_HASH` (56-hex sponsor/closer payment key hash)
   - provider settings (`CARDANO_PROVIDER` / `BLOCKFROST_KEY` or Koios settings)
   - keep `ANCHOR_HOOKS` unset/empty (or not `0`) so hooks enqueue.
2. Finish Cardano deployment so deadline script context exists:
   - run `npm run aiken:build` if needed
   - run the deploy flow that produces `deployments/preprod.json` and compiled
     blueprint context (`npm run deploy:cardano` / project deploy instructions)
   - confirm `deployments/preprod.json` contains the UGC multisig hash and the
     built scripts are loadable.
3. Start server in testnet mode with DB migrations applied (`015_anchor_deadline_kinds.sql`).
4. File a complaint (mock/student flow as supported by the environment), then
   wait for the anchor worker to process.
5. Verify on preprod explorer:
   - a filing anchor tx is confirmed (anchors row kind `filing` confirmed)
   - a `deadline_lock` tx is confirmed and a deadline script UTxO exists with
     datum containing the complaint reference hash and deadline
6. Trigger escalation and finish flows, then verify `deadline_overdue`
   (`markOverdue`) and `deadline_close` (`closeDeadline`) txs are confirmed.
7. Record tx hashes / explorer links in PROGRESS/notes (no secrets, no
   identifiers). If any step fails, capture only path/status/duration and a
   sanitized error.

## M116 - Proof-server-mid-action check (blocked)

Code/UX wiring is partial and offline tests pass for actionStatus transitions.
The literal "stop the proof server mid-action" check needs a real Midnight
proof server.

1. Start the real proof server and run the web app in testnet mode.
2. Begin a student write action that requires proving (file/support as wired for
   testnet proving).
3. Stop the proof server mid-action.
4. Confirm the UI shows a clear failure/timeout message and a Retry button.
5. Restart the proof server and click Retry; confirm the same prepared action is
   reused (same nullifier/slot) and the action ends as Confirmed or the
   already-used-nullifier case shows Confirmed (no double count).
6. Record result (no nullifiers/commitments/secrets).

## M117 - Real UGC multisig appears on both chains (blocked)

Code/offline tests are complete for phase (a) CIP-8 approval verification and
phase (b) tx-signature merge seam. Live on-chain execution needs real setup.

1. Provide funded preprod sponsor wallet + provider config (no secrets in git).
2. Ensure `deployments/preprod.json` contains real `ugcMultisig.keyHashes` and
   deployed script refs; officer staff addresses must correspond to those keys.
3. Connect real officer Cardano wallets (Lace/CIP-30) for two distinct UGC
   officers.
4. Propose a UGC action; each officer approves via wallet `signData` (canonical
   action message). Confirm server accepts only registered officer keys and
   rejects non-officer/duplicate/replay/expired.
5. After 2 distinct approvals, confirm action becomes `awaiting_tx_signatures`
   and server builds the correct unsigned tx (register/suspend/set_ceiling).
6. Each approving officer co-signs with CIP-30 `signTx` (partial). Server merges
   witness sets + sponsor fee signature and submits; confirm tx hash on Cardano
   preprod explorer.
7. Confirm matching Midnight circuit call/result through the real testnet ledger
   (mock mode already executes locally). Record only tx hashes/public IDs.

## TOOLING - cardano:smoke live run (Human test 8, blocked)

Code/offline tests are complete. Live run needs a funded sponsor wallet and a
completed `deploy:cardano`.

Prereqs (local, never commit secrets): `CARDANO_NETWORK=preprod`,
`SPONSOR_MNEMONIC` (funded), provider config (`CARDANO_PROVIDER`/Blockfrost or
Koios), completed `npm run deploy:cardano` so `deployments/preprod.json` and
`.dev-keys/ugc-officers.json` exist.

1. Default (deadline) smoke:
   - Run `npm run cardano:smoke`
   - Expect: lock tx id printed; immediate `markOverdue` attempt is rejected and
     script prints `PASS: early MarkOverdue was rejected`; countdown waits past
     deadline (no busy loop); retry prints `markOverdue` tx id and
     `PASS: MarkOverdue succeeded after deadline`; close tx id and
     `PASS: closeDeadline succeeded`. Exit code 0.
2. Certificate smoke:
   - Run `npm run cardano:smoke -- --certificate`
   - Expect: only-registrar signature attempt rejected with
     `PASS: mintCertificate with only registrar signature was rejected`; then
     registrar + 2 officer signatures succeeds with certificate tx id and
     `PASS: mintCertificate succeeded with registrar + 2 officer signatures`.
3. Record only addresses/hashes/tx ids (no mnemonics/keys/signatures/provider tokens).

## Docker setup (Midnight proof server)

The container path needs only Docker. Native development still works unchanged
(see `docs/DOCKER.md` for both paths).

1. Install Docker Desktop (macOS) and confirm: `docker --version`
2. Start Docker Desktop and confirm the daemon: `docker info`
3. Check prerequisites: `npm run docker:check` (PASS means Docker is ready)
4. Optional containerised toolchain (Node 20, Aiken v1.1.24, Compact 0.37.0):
   `npm run toolchain:build`, then `npm run toolchain:setup`. Run checks with
   `npm run toolchain:check`; open a shell with `npm run toolchain:shell`.
5. Dev stack: `docker compose up --build` (web on 5173, API on 3000).
   Seed with `docker compose exec server sh -lc "cd /app && npm run seed:all"`.
6. Prod-like stack: create `.env` with `EMAIL_HASH_SALT`, `SESSION_SECRET`,
   `COMMUNITY_DELIVERY_SECRET` and `UGC_ACTION_SECRET` (no weak defaults), then
   `docker compose -f docker-compose.prod.yml up --build` (web on 8080).
7. Start proof server (waits until healthy): `npm run proof:up`
8. Verify: `npm run proof:health` (expect `Proof server is reachable...`)
9. Useful: `npm run proof:status`, `npm run proof:logs`, stop with `npm run proof:down`

The proof server has one definition in
`infra/proof-server/docker-compose.yml`; the root compose files include it under
the `testnet` profile. Do not run the profile and `proof:up` at the same time:
both use container name `usafe-proof-server` and host port 6300.

Expected first pull: the pinned image `midnightntwr/proof-server:8.1.0` may be several GB; the first `proof:up` can take a while. Its arm64 support was not verified here.

Troubleshooting:

| Symptom | What to do |
|---|---|
| `docker:check` says not installed | Install Docker Desktop, reopen terminal, rerun `npm run docker:check` |
| Docker daemon not running | Start Docker Desktop, then `docker info` should succeed |
| Port 6300 already in use | Stop the other process/container using 6300, or change the host port mapping in `infra/proof-server/docker-compose.yml` (keep PROOF_SERVER_URL in sync) |
| Port 3000, 5173 or 8080 already in use | Stop the conflicting process or change the host port mapping in the relevant compose file |
| Image pull failure | Check network/VPN; retry `npm run proof:up`; confirm the pinned image tag exists in official Midnight docs/images |
| Healthcheck never turns healthy | Run `npm run proof:logs` and `npm run proof:status`; confirm port 6300 is listening; retry `npm run proof:down` then `npm run proof:up` |
| Build out of memory | Raise Docker Desktop's memory allocation (at least 6 GB); rebuild the toolchain image |
| Stale Linux `node_modules` after a lockfile change | `docker compose run --rm toolchain npm ci`, then rerun `npm run toolchain:check` |
| Evidence upload returns 413 | Keep nginx `client_max_body_size` above the API's 25 MB limit (currently 30m), or upload a smaller file |
| Live updates are empty | Check the `testnet` profile and that nginx `/api/events` disables buffering; see `docs/DOCKER.md` |
| Apple Silicon (arm64) note | The toolchain image builds arm64 Aiken/Compact assets. If the proof-server image has no arm64 build, add `platform: linux/amd64` only after verifying (slower under emulation). Current compose leaves platform unset because the proof-server image was not verified here. |

## M116 - literal "stop the proof server mid-action" check (blocked)

Code/offline tests are complete (actionStatus wrapper + guard + retry/timeout tests). The literal mid-action proof-server failure needs a real proof server.

1. Run the real proof server and the app in testnet mode (`npm run proof:up`, `npm run proof:health`).
2. Start a student filing/support action that requires proving.
3. Stop the proof server mid-action: `docker stop usafe-proof-server`. Confirm the UI shows a clear failure/timeout message and a Retry button (no nullifier/commitment shown).
4. Restart the proof server: `docker start usafe-proof-server` (wait until healthy: `npm run proof:health`). Press Retry; confirm the same prepared action completes (same nullifier/slot/payload) and the effect happens exactly once (no double count).

## M117 - live "appears on both chains" (blocked)

Code/routes/web wiring/offline tests are in place. Live execution still needs human setup.

1. Fund preprod sponsor wallet and configure provider env (`CARDANO_NETWORK=preprod`, provider key, `SPONSOR_MNEMONIC`) — never commit secrets.
2. Run `deploy:cardano` so `deployments/preprod.json` has real `ugcMultisig` script hash/cbor/address and registry scripts/utxos.
3. Ensure two UGC officer CIP-30 wallets correspond to `deployments/preprod.json` `ugcMultisig.keyHashes` (or dev mnemonics from `.dev-keys/ugc-officers.json` for dev mode).
4. Start app in real/testnet mode. Propose a UGC action; officer A approves (CIP-8 signData). Officer B approves (CIP-8 signData) — action becomes `awaiting_tx_signatures` with unsigned tx.
5. Officer A signs tx via wallet `signTx` (partial) and submits witness to `POST /api/ugc/actions/:id/sign-tx`; officer B does the same. Server merges witness sets + sponsor fee signature and submits.
6. Confirm Cardano tx hash on preprod explorer and matching Midnight effect on Midnight testnet (real ledger). Record only tx hashes/public IDs.
