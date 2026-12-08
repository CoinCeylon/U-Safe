# U-Safe Human TODO

The fixing agent completed the audit fixes without blocking on a human. The
following are verification-only follow-ups that need a real browser or wallet.

## Midnight environment setup (M095)

The Compact toolchain (compiler `compactc` v0.37.0) and the Midnight JS SDK
packages are already installed in this repository (see `docs/DECISIONS.md`).
To run the Midnight milestones against the real testnet, a human must:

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
