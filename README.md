# U-Safe : Report without fear.

![U-Safe project banner](public/banner.png)

![Cardano](https://img.shields.io/badge/cardano-%230133AD.svg?style=for-the-badge&logo=cardano&logoColor=white)
![Midnight](https://img.shields.io/badge/midnight-purple?style=for-the-badge)
![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg?style=for-the-badge)

U-Safe is a blockchain-oriented platform being built for university students to report ragging and harassment confidentially. It is designed around Cardano for public, tamper-evident records and Midnight for privacy-preserving data protection. Three portals — **Student**, **University** and **UGC** — share one codebase and a small server intended to act as a trusted-but-blind helper.

> **Prototype status (read this first).** The current build is a complete three-portal prototype in **mock mode** (`CHAIN_MODE=mock`), where complaints and supports are recorded in a SQLite mock ledger. **Mock mode is not anonymous**; it exists for development and as a safe demo fallback. The Midnight Compact circuits are implemented and simulator-tested, but live deployment to the Midnight testnet is **blocked** on a funded sponsor wallet and testnet access (see [`docs/BLOCKERS.md`](docs/BLOCKERS.md)). The Cardano/Aiken path is implemented and offline-tested: four product validators (accreditation, registry, deadline and certificate) with 32 Aiken checks, blueprint bindings, transaction builders, a sponsor wallet service, anchor queue and reconciliation, plus deployment and smoke scripts. No live Cardano preprod run has been verified, and no Cardano transaction occurs in the default mock demo; live preprod and Midnight runs remain **blocked** on funded wallets, providers and testnet access. Details and limitations are documented below.

## Contents

- [Overview](#overview)
- [Problem statement and proposed solution](#problem-statement-and-proposed-solution)
- [What works today](#what-works-today)
- [Features](#features)
- [Technology stack](#technology-stack)
- [Cardano and Midnight integration](#cardano-and-midnight-integration)
- [System architecture](#system-architecture)
- [Repository structure](#repository-structure)
- [Installation and setup](#installation-and-setup)
- [Configuration](#configuration)
- [Usage guide](#usage-guide)
- [Testing and verification](#testing-and-verification)
- [Roadmap and milestones](#roadmap-and-milestones)
- [Security, privacy and known limitations](#security-privacy-and-known-limitations)
- [Sustainability and real-world adoption](#sustainability-and-real-world-adoption)
- [Team and acknowledgements](#team-and-acknowledgements)
- [License](#license)

- [Demo script](docs/DEMO_SCRIPT.md)
- [Demo checklist](docs/DEMO_CHECKLIST.md)
- [FAQ for judges](docs/FAQ_JUDGES.md)

## Overview

U-Safe is a closed-network complaint system for university ragging. It is intended for three kinds of participants, each with a dedicated portal:

- **Students** who need a safer way to report ragging and harassment, follow their own cases, and support complaints filed by other students at the same university.
- **Universities** — registrars, investigators and administrators — who receive complaints, investigate them and record status changes and outcomes.
- **The University Grants Commission (UGC)** — the national regulator — which oversees complaints across universities, tracks overdue cases and can reopen or annotate cases.

The central design goal is that the university and the UGC can verify that an action (a complaint or a support) comes from a genuinely enrolled student of that university, without learning which student it was. In the intended design this is achieved with zero-knowledge membership proofs and nullifiers on Midnight, while Cardano records only public, non-sensitive facts such as accreditation, deadlines and fingerprints of records. The current prototype implements the workflow and the accountability rules; the privacy guarantees depend on the live Midnight deployment described below.

**Why confidential reporting matters:** students may avoid reporting ragging or harassment because they fear retaliation, because they do not trust the institution to act, or because they are afraid of being identified. A confidential channel with verifiable participation can lower those barriers, while deadlines, escalation and independent oversight make it harder for an institution to ignore a case. This project does not claim that any real institution has adopted it, or that reporting is guaranteed anonymous.

## Problem statement and proposed solution

**The problem.** Ragging and harassment are difficult to report inside a university. A complainant may need to trust the same institution that is named in, or responsible for handling, the complaint. Fear of retaliation, social pressure and weak follow-up can keep cases silent. Universities may lack a consistent audit trail, and a regulator may have no reliable national view of how cases are handled.

**The proposed solution.** U-Safe provides one shared workflow across three role-based portals:

1. A student proves they are enrolled and files a complaint without creating a student login session.
2. Complaint text and optional evidence are encrypted before leaving the browser; only the intended readers receive the corresponding keys.
3. Students at the same university can support a complaint; the count is designed to be verifiable while keeping supporters unlinkable.
4. The university investigates, reads the decrypted details and moves the case through a forward-only status history.
5. A deadline job marks untouched complaints as escalated. The UGC sees overdue, urgent and escalated cases and can reopen or annotate them.
6. Public blockchain records are intended to make history tamper-evident without exposing complaint content.

In the current mock build, steps 1–5 are fully demonstrable. Step 6 is designed and partially scaffolded, but live Cardano recording is not yet implemented.

## What works today

Use this table to distinguish implemented work from planned work. The source of truth is [`docs/PROGRESS.md`](docs/PROGRESS.md), which records completed milestones, and [`docs/BLOCKERS.md`](docs/BLOCKERS.md).

| Area | Status | Notes |
| --- | --- | --- |
| Monorepo, tooling and shared libraries | **Implemented** | npm workspaces, strict TypeScript, ESLint, Prettier, Vitest |
| Client crypto library | **Implemented** | SHA-256, HKDF-SHA256, AES-256-GCM, RSA-OAEP 2048, Merkle depth 20, keccak256 adapter |
| Backend services | **Implemented** | OTP, hashed rosters, encrypted blob store, staff auth, SSE, escalation job, relay scaffolding, sponsor wallet, anchor queue/worker, reconciliation and health reporting |
| Student portal | **Implemented (mock mode)** | Onboarding, wallet unlock, file, support, feed, detail, My complaints, help |
| University portal | **Implemented (mock mode)** | Staff auth, key setup, community key, dashboard, decryption, status changes, roster tools |
| UGC portal | **Implemented (mock mode)** | Officer login/key, approvals, national summary, all-complaints list/detail, reopen/notes |
| Mock ledger | **Implemented** | Full `LedgerAdapter` implementation in SQLite; mock mode is explicitly not anonymous |
| Midnight Compact circuits | **Implemented, simulator-tested** | Authority, enrollment, file, support, status and escalation checks; 40 simulator tests |
| Midnight testnet deployment | **Blocked** | Needs a funded Midnight sponsor wallet, node/indexer and proof server |
| Cardano / Aiken validators | **Implemented, offline-tested; live run blocked** | Accreditation, registry, deadline and certificate validators (32 Aiken checks), blueprint bindings, transaction builders, sponsor/anchor services and deployment/smoke scripts; live preprod needs a funded wallet and provider |
| Cardano anchoring and reconciliation | **Implemented, offline-tested** | Hooks enqueue filing/status/deadline hashes with retry/backoff; `GET /api/admin/reconcile` and `npm run reconcile` report missing, delayed or mismatching rows; live confirmation is blocked on a funded sponsor |
| Chain-mode health | **Implemented** | `/api/health` reports the chain mode plus Midnight, Cardano, proof-server and sponsor status; mock mode remains the default |
| Pending and failure states | **Implemented** | `actionStatus` shows submitted, confirmed, failed and timeout states with a same-payload Retry button |
| UGC approvals and signatures | **Implemented, offline-tested; live tx blocked** | Two distinct CIP-8 wallet approvals are required; mock mode executes at the threshold, real mode waits for officer transaction witnesses and sponsor submission |
| Containerised toolchain | **Implemented** | Node 20 + Aiken v1.1.24 + Compact 0.37 image, dev/prod compose and proof server; `toolchain:check` was verified from a clean generated state |
| Advanced features (support alert, mailbox, certificates, response index) | **Planned** | Roadmap M118–M124 |
| Hardening, production deployment and demo kit | **Planned** | Roadmap M125–M137 |

## Features

### Student portal (`apps/web/src/student`)

- Four-step onboarding: choose a university, verify a university email with a one-time code, connect a wallet, then enroll.
- Wallet-derived student secret and public commitment; the secret stays in memory and is never written to storage.
- Complaint form with a mandatory description (40–4000 characters), category, urgency, a staff-involved toggle and optional accused-person details.
- Evidence attachment: up to five files of 25 MB each; images are re-encoded to strip EXIF metadata; other file types carry a metadata warning.
- Client-side encryption of the payload and evidence, with per-file keys wrapped for the university and UGC, and local encrypted receipts.
- Community feed with filters, sorting and live updates, plus a complaint detail page with status history and outcome.
- **Support this complaint** with nullifier-based duplicate protection, a randomised submission delay and optimistic UI.
- Duplicate-incident suggestions based on a browser-side token-overlap comparison.
- **My complaints** built from local receipts only, with evidence re-download and hash verification.
- Help page, offline-aware error handling, keyboard focus support and friendly empty states.

### University portal (`apps/web/src/university`)

- Staff sign-in with a CIP-8 wallet challenge or, when `DEV_LOGIN=true`, a clearly labelled development-login dropdown.
- Role guards for `registrar`, `investigator` and `admin`, with a logout action.
- Role-key setup using either a development key backup or a newly generated RSA-OAEP key pair, protected by a passphrase.
- Community-key administration: an AES-256 key is created in the browser, wrapped for the UGC and delivered to newly enrolled students.
- Complaints dashboard with status, urgency, support count, age, deadline countdown and an overdue badge; live updates over SSE.
- Complaint detail with decrypted description, accused details and evidence previews, plus a SHA-256 integrity check.
- Forward-only status changes; finishing requires an outcome message, which is sealed and uploaded as a blob.
- Registrar tools: CSV roster import with row-level errors, aggregate enrollment progress, academic-year rollover and wallet-loss re-issue.
- Staff-involved complaints appear as redacted “Handled by the UGC” rows.

### UGC portal (`apps/web/src/ugc`)

- Officer sign-in and access to the shared, passphrase-protected UGC encryption key.
- Two-of-three officer approvals for registering a university, suspending it or changing its enrollment ceiling. Each officer signs a canonical action message with CIP-8 `signData`; the server verifies the signature against the registered officer key hash. In mock mode the action executes once two distinct valid approvals exist. In real mode it moves to `awaiting_tx_signatures`, then collects officer `signTx` witnesses and submits through the sponsor wallet.
- National summary dashboard with exact status counts, average time to first action, overdue and staff-involved totals, and hand-written SVG charts.
- All-complaints list across universities with filters, sorting, pagination and pinned escalated/urgent/UGC-owned rows.
- Complaint detail for both normal and staff-involved cases, including evidence integrity checks and escalation reasons.
- Reopen cases and add notes; UGC status controls for staff-involved complaints.

### Platform and infrastructure

- One-time-code email flow with hashed codes and attempt locking; a development mailbox writes messages to `server/.dev-mailbox/`.
- Encrypted evidence blob store with SHA-256 verification and a 25 MB per-file limit.
- Server-Sent Events (`GET /api/events`) carrying only event ids and types.
- Escalation job that marks untouched complaints overdue and emits events.
- Privacy lint that scans server source for forbidden logging patterns.
- Midnight proof-server Docker configuration, relay submission endpoint and indexer-to-SSE bridge scaffolding.
- Cardano sponsor wallet service with `GET /api/admin/sponsor`, a queued anchor worker with retry/backoff, and a report-only reconciliation service (`GET /api/admin/reconcile`, `npm run reconcile`).
- Action status reporting across portal writes: submitted, confirmed, failed and timeout states with same-payload retry.
- Health reporting for the chain mode, Midnight indexer/node/proof server, Cardano provider and sponsor balance.
- Containerised Node 20 + Aiken + Compact toolchain with dev and production-like Compose files.
- Development scripts for seeding, demo flows, forged-proof checks, duplicate-support checks, Cardano/Midnight dry runs and smoke checks.

### Planned features (not operational)

The following are designed in the specification and roadmap but are **not implemented** in the current build:

- Live Midnight testnet deployment, browser proving and on-chain support verification.
- Live Cardano preprod confirmation of deadline, certificate and anchor transactions (the offline builders and tests exist).
- Support-threshold alerts, the anonymous two-way mailbox, the resolution-certificate flow and the university response index.
- Automated end-to-end browser tests, the production deployment guide and the demo rehearsal kit.

## Technology stack

| Layer | Technologies (verified in the repository) |
| --- | --- |
| Language and tooling | TypeScript with `strict`, Node.js 20 LTS, npm workspaces, ESLint, Prettier, Vitest, `tsx`, `concurrently` |
| Frontend | Vite 6 multi-page app, plain TypeScript and DOM (no React/Vue), Tailwind CSS 3, hash router, Server-Sent Events |
| Wallets | Lace via CIP-30 `signData`, CIP-8 message signing, Mesh SDK (`@meshsdk/core`); a development fake wallet for testing |
| Backend | Fastify 5, `better-sqlite3`, `zod` validation, `nodemailer`, SQLite migrations |
| Client crypto | WebCrypto: SHA-256, HKDF-SHA256, AES-256-GCM, RSA-OAEP 2048; depth-20 Merkle tree; keccak256 for Midnight compatibility |
| Blockchain (Midnight) | Compact language 0.29 / `compactc` 0.37, Midnight JS SDK, Compact runtime, local proof server in Docker |
| Blockchain (Cardano) | Aiken v1.1.24 (Plutus V3) validators, Mesh SDK 1.9.x, blueprint bindings, transaction builders, sponsor wallet and anchor services, preprod deployment/smoke scripts; live preprod runs are **blocked** on a funded wallet |
| Storage | SQLite for metadata and the mock ledger; encrypted blobs on the local filesystem |
| Deployment tooling | Docker toolchain image (Node 20, Aiken v1.1.24, Compact 0.37), dev and production-like Compose files, nginx, proof server; native `npm run dev` orchestration |

## Cardano and Midnight integration

### The intended split

Cardano is a fully public ledger, while Midnight is designed for confidential data. The project therefore separates responsibilities:

- **Midnight** is intended to hold sensitive or private state: enrolment membership, complaint records, support counts, status, outcome references and nullifiers.
- **Cardano** is intended to hold only public, non-sensitive facts: accredited universities, enrollment ceilings, deadlines, hashes (fingerprints) of records and resolution certificates.
- **Evidence files** never go on any chain. They are encrypted in the browser and stored off-chain; only hashes are recorded.

A hash reveals nothing about content, but it can show that a record existed at a point in time and was not changed. This is why both chains are part of the design: Midnight for privacy, Cardano for public trust and accountability rules.

### What is actually implemented

- **Cardano validators** live in `contracts/aiken/validators/`: `accreditation`, `registry`, `deadline` and `certificate`, plus a hello-world test validator. Shared datum/redeemer types, CIP-68 helpers and multisig helpers are under `contracts/aiken/lib/usafe/`. `npm run aiken:check` currently reports 32 checks with no errors or warnings.
- **Blueprint bindings and hashes:** `packages/chain/src/cardano/blueprint.ts` loads `plutus.json` and derives the four parameterised Plutus V3 script hashes and preprod addresses. Filing anchors use the domain-separated `H(complaintId, payloadHash)`; status anchors use `H(complaintId, status, historyIndex)` with an 8-byte big-endian history index.
- **Cardano transactions:** `packages/chain/src/cardano/` contains builders for registry, deadline, certificate and anchor transactions. The deadline flow locks a UTxO on filing, allows `markOverdue` only after the deadline and closes it when the case finishes. Offline tests cover the builders; the live `cardano:dryrun` run is blocked on a funded preprod sponsor and `deployments/preprod.json`.
- **Sponsor, anchors and reconciliation:** `server/src/cardano/sponsor.ts` provides the sponsor address, balance and submit path. Anchor hooks enqueue filing, status and deadline hashes; the worker retries with backoff and requires provider confirmations. `server/src/cardano/reconcile.ts`, `GET /api/admin/reconcile` and `npm run reconcile` compare complaints/history with anchor rows and report missing, delayed or mismatching entries.
- **Cardano scripts:** `cardano:ping`, `cardano:multisig`, `deploy:cardano`, `cardano:smoke` and `try:sponsor` implement the preprod setup and smoke flows. Their offline tests pass; live runs need a funded wallet, provider access and (for deployment) officer key hashes and a seeded database.
- **Compact circuits** live in `contracts/compact/src/`: `authority`, `enrollment`, `file-complaint`, `support`, `status`, `escalation`, plus a `hash-test` and a hello-world `counter` contract. The circuits implement the verification predicates for authority, enrollment limits, membership/epoch/nullifier checks, support, forward-only status changes and escalation/reopen. They are covered by 40 simulator tests (`npm run test:compact`).
- **Hash compatibility:** `MidnightHashAdapter` in `packages/crypto/src/midnightHash.ts` uses keccak256 to match the Compact runtime. A `keccak256M098` circuit checks fixed vectors.
- **Adapters:** `LedgerAdapter` is defined in `packages/chain/src/ledger.ts`. `MockLedger` is a complete SQLite implementation used by the portals. `MidnightLedger` exists as an adapter skeleton for the real contract.
- **Proof server:** `infra/proof-server/docker-compose.yml` runs the Midnight proof server image (`midnightntwrk/proof-server:8.1.0`), with `npm run proof:up`, `proof:down` and `proof:health`.
- **Submission relay:** `POST /api/relay/submit` accepts a student-proven transaction and is intended to submit it fee-balanced by a sponsor wallet; it reports `503` until the testnet is configured.
- **Indexer events:** `server/src/services/indexerEvents.ts` translates Midnight indexer changes into the same SSE event types used by the mock ledger.

### What is not implemented yet

- **No live Cardano preprod run has been verified.** The validators, blueprint bindings, transaction builders, sponsor service, anchor queue and scripts are implemented and offline-tested, but there is no verified preprod deployment or explorer link. Live runs need a funded sponsor wallet (`SPONSOR_MNEMONIC`), a provider, officer key hashes and a seeded database. See [`docs/HUMAN_TODO.md`](docs/HUMAN_TODO.md) and [`docs/BLOCKERS.md`](docs/BLOCKERS.md).
- **Live Midnight deployment is blocked.** The deployment script (`npm run deploy:midnight`) and adapter skeletons exist, but there is no live contract address. The blocker is a funded Midnight testnet sponsor wallet, reachable node/indexer and proof server. See [`docs/HUMAN_TODO.md`](docs/HUMAN_TODO.md) and [`docs/BLOCKERS.md`](docs/BLOCKERS.md).
- **No on-chain transaction is produced by the default demo.** The default `CHAIN_MODE=mock` keeps the whole product runnable in SQLite; live Cardano and Midnight confirmation still require the environments above.

### What is public, private, encrypted or off-chain

In the implemented mock workflow:

- Complaint text, accused details and the evidence manifest are sealed client-side into an encrypted payload; evidence blobs are encrypted separately.
- Normal complaint text can be read by the university (community key) and the UGC; same-university students can read the complaint text in the feed. Evidence is readable by the university and the UGC.
- Staff-involved cases are sealed for the UGC, and the university sees only a redacted row.
- The server stores encrypted blobs and metadata, never a plaintext complaint or a student secret. It never stores an email next to a commitment.
- In mock mode, the mock membership proof contains the commitment and Merkle path so the server can check membership; the server verifies and discards it. This is **not anonymous** and is labelled in the UI.

In the intended live design, only hashes, counters, nullifiers and public registry facts would reach the chains; complaint content and evidence stay off-chain and encrypted. Those on-chain guarantees are not demonstrated in the current build.

<!-- Diagram: privacy and data flow (public/privacy-workflow.png). Update it if the live privacy design changes. -->
![U-Safe privacy and data-flow diagram](public/privacy-workflow.png)

## System architecture

U-Safe is an npm workspace monorepo:

- **Web app** (`apps/web`): a Vite multi-page app with a landing page and three portal entry points. It contains the UI primitives, hash router, portal frame, student/university/UGC logic and a crypto playground.
- **Server** (`server`): a Fastify app with SQLite migrations, OTP and roster services, encrypted blob storage, staff authentication, SSE events, the escalation job, the mock ledger, the Midnight relay/indexer bridge, the Cardano sponsor and anchor services, reconciliation and health reporting.
- **Shared** (`packages/shared`): constants, types, zod schemas and shared ledger types.
- **Crypto** (`packages/crypto`): browser/Node crypto helpers for hashing, secrets, nullifiers, Merkle proofs, file encryption, key wrapping, payload sealing, metadata stripping, secure local storage and anonymity timing.
- **Chain** (`packages/chain`): the `LedgerAdapter` interface, the mock ledger, the shared adapter contract test suite, the Midnight adapter/circuit bindings, Cardano blueprint bindings and transaction builders.
- **Contracts** (`contracts/compact`, `contracts/aiken`): Compact circuits, Aiken validators and shared libraries, and the generated blueprints/bindings used by the chain package.
- **Infrastructure and scripts** (`infra`, `scripts`): the toolchain/development/production Docker files, nginx and proof-server configuration, generated-artifact helpers, seed/demo scripts and Cardano/Midnight smoke, deployment and reconciliation helpers.

### How information moves

1. The browser talks to the Fastify server through `/api` routes; Vite proxies `/api` to the API in development.
2. Enrollment uses a one-time email code, a single-use ticket and a client-generated commitment. The server burns the ticket and adds the commitment through the ledger adapter.
3. Filing seals the payload in the browser, uploads encrypted blobs and submits only metadata plus a membership proof through the ledger adapter.
4. Supports submit a membership proof and a per-complaint nullifier; the adapter enforces the university match and rejects duplicates.
5. Status changes are checked for ownership and forward-only transitions; each change appends to history and publishes an SSE event.
6. The default `CHAIN_MODE=mock` routes all of this to `MockLedger`; the intended `CHAIN_MODE=testnet` routes it to the Midnight adapter once the testnet setup is complete.

<!-- Diagram: system architecture (public/system-architecture.png). Update it when the live chain wiring changes. -->
![U-Safe system architecture](public/system-architecture.png)

## Repository structure

```text
usafe/
  apps/web/                Vite multi-page app: landing, student, university, UGC, dev pages
  packages/shared/         types, constants, zod schemas
  packages/crypto/         client-side crypto (hashing, merkle, AES, RSA, stripping)
  packages/chain/          LedgerAdapter interface, mock ledger, Midnight adapter and tests
  server/                  Fastify app, SQLite migrations, services and mock ledger
  contracts/compact/       Compact circuits and design notes
  contracts/aiken/         Aiken validators, shared libraries, tests and blueprint
  deployments/             preprod deployment records (git-ignored) and officer key example
  infra/docker/            nginx configuration for the production-like web image
  infra/proof-server/      single Midnight proof-server Compose definition
  scripts/                 seed, demo, Cardano/Midnight, reconcile and generated-artifact helpers
  docs/                    architecture, decisions, progress, blockers, Docker and human TODO
  Dockerfile               toolchain, dev, web build and production server images
  docker-compose.yml       dev services, tools profile and testnet include
  docker-compose.prod.yml  production-like server/web and required secrets
  .dockerignore            keeps secrets, node_modules and generated output out of images
  public/                  project banner
  refs/                    specification and build roadmap
```

## Installation and setup

### Prerequisites

- **Node.js 20 LTS** (see `.nvmrc`; the npm scripts switch to Node 20 when `nvm` is available) and **npm** with workspace support for the native path.
- **Aiken v1.1.24** on `PATH` (for example `$HOME/.aiken/bin`) for native Aiken builds/checks.
- The **Compact toolchain** (`compactc` 0.37.0) is needed to rebuild the Midnight bindings; `npm run setup` can fetch it when it is missing and network access is available.
- **Docker** with Compose v2.20+ for the containerised toolchain, dev/prod-like Compose stacks and the Midnight proof server. The Docker path needs no host Node, Aiken or Compact installation.
- **Git**.
- **Lace wallet** (optional) for real wallet flows; a development fake wallet is available with `?fakewallet=1`.

### Steps

1. **Clone the repository and install dependencies**

   ```bash
   git clone <repository-url> U-Safe
   cd U-Safe
   npm install
   ```

2. **Create a local environment file**

   ```bash
   cp .env.example .env
   ```

   The example file contains development placeholders only. Replace the placeholder secrets for any non-local use and never commit `.env`. The server reads a root `.env` and also accepts `server/.env`.

3. **Seed the development data**

   ```bash
   npm run seed:all
   ```

   This creates the three demo universities, development key backups in `.dev-keys/`, and demo rosters. If you prefer separate steps:

   ```bash
   npm run seed
   npm run seed:keys
   npm run seed:demo-roster
   ```

   Keep `COMMUNITY_DELIVERY_SECRET` consistent between key seeding and the running server so newly enrolled students can receive the community key.

4. **Build Compact and Aiken contracts**

   ```bash
   npm run compact:build     # build Compact circuits into TypeScript bindings
   npm run aiken:build       # build Aiken validators and generate blueprint
   ```

5. **Run quality checks**

   ```bash
   npm run check             # typecheck + lint + Vitest + Compact simulator tests
   ```
## License

U-Safe is licensed under the **Apache License 2.0**. See the [`LICENSE`](LICENSE) file for the full text. This matches the UniHack submission requirement for an open-source public repository under Apache 2.0; no license change was made as part of this README update.

## Further reading

- [Product specification](refs/U-Safe-spec.md)
- [Build roadmap](<refs/U-Safe Build Roadmap Agent Milestones.md>)
- [Architecture](docs/ARCHITECTURE.md)
- [Decisions](docs/DECISIONS.md)
- [Progress](docs/PROGRESS.md)
- [Blockers](docs/BLOCKERS.md)
- [Human verification TODO](docs/HUMAN_TODO.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Demo checklist](docs/DEMO_CHECKLIST.md)
- [FAQ for judges](docs/FAQ_JUDGES.md)
- [Progress](docs/PROGRESS.md)
- [Blockers](docs/BLOCKERS.md)
- [Human verification TODO](docs/HUMAN_TODO.md)
