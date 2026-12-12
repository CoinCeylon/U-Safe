# Verbatim copy of docs/PROGRESS.md before the tidy. Do not edit.
M001 | done | Monorepo created with npm workspaces, workspace folders, .gitignore and .nvmrc
M002 | done | TypeScript baseline with strict tsconfig.base.json and root typecheck script
M003 | done | ESLint, Prettier, Vitest, root lint/format/test/check scripts and shared smoke test
M004 | done | Shared constants, types and zod schemas implemented
M005 | done | Vite multi-page web app shell with Tailwind configured
M006 | done | Design system primitives and showcase page added
M007 | done | Hash router and portal frame added for all portals
M008 | done | Fastify server skeleton with health endpoint and graceful shutdown
M009 | done | SQLite database with migration runner and 001_init
M010 | done | Root dev orchestration, Vite /api proxy, and project docs
M011 | done | Hash adapter: domain-separated Sha256Adapter with length-prefixed parts, setHashAdapter swap, and unit tests
M012 | done | Student secret derivation via HKDF-SHA256 over a wallet signature (fixed message `U-Safe student secret v1|<universityId>`) with unit tests
M013 | done | Commitments and nullifiers: commitment, supportNullifier, filingNullifier (slots 0/1), inboxKey, each with distinct domain tags; cross-value separation tests
M014 | done | Merkle tree: depth-20 incremental tree with insert, root, proof, static verify; zero-node precomputation; domain-separated inner hashing; tests for 1, 2, 1000 leaves and tampered/wrong proofs
M015 | done | File encryption: AES-256-GCM encryptBytes/decryptBytes (random 96-bit IV prepended), deriveFileKey, encryptFile/decryptFile with 1 MB chunking each with own IV+auth tag; tests include multi-chunk round-trip, tampered byte rejection, wrong-key rejection, out-of-order chunks
M016 | done | Role keypairs and key wrapping: RSA-OAEP 2048 (SHA-256) key pair generation, JWK export/import, wrapKey(aesKey, publicKey), unwrapKey(wrapped, privateKey); wrong private key and tampered wrapped key both rejected
M017 | done | Community key and payload encryption: generateCommunityKey() (AES-256), sealPayload(payload, key) and openPayload(sealed, key) using AES-256-GCM with plain SHA-256 integrity hash; tampering fails and hash matches stored bytes
M018 | done | Image metadata stripping: stripImage(file) re-encodes JPEG/PNG/WebP on canvas (OffscreenCanvas/createImageBitmap), returns stripped File or {file, stripped:false} for non-images/Node; pure JPEG EXIF helpers: hasExifSegment, hasGpsExif, stripExifFromJpegBytes (little-endian TIFF parsing)
M019 | done | Streaming file hash: hashFile(file) reads in 1 MB chunks and returns plain SHA-256 matching sha256sum; used as evidence identifier
M020 | done | Secure local storage: SecureStore class with put/get/delete, values AES-256-GCM encrypted with key derived from student secret; MemoryStorage and IndexedDbStorage backends; exportBackup/importBackup with PBKDF2 + AES-GCM passphrase protection; wrong passphrase and tampering rejected
M021 | done | Anonymity helpers: randomDelayMs(min, max) using crypto.getRandomValues; SubmitQueue class (FIFO, random delay per item, serialize submissions); bucketCount(count, minGroup) returns null below minGroup for small-group protection
M022 | done | Crypto playground page (apps/web/src/dev/crypto.html + crypto.ts): choose file → strip metadata → encrypt (AES-256-GCM, 1 MB chunks) → show SHA-256 hash → wrap AES key with RSA-OAEP 2048 → unwrap & decrypt → download decrypted file; bonus: community key seal/unseal, bucketCount edge cases
M023 | done | Core database schema added via migration 002_core.sql with universities, roster, otp, tickets, blobs, staff, sessions and events tables (emails stored only as salted hashes)
M024 | done | University registry service with create/list/get, GET /api/universities and GET /api/universities/:id routes, plus seed script creating three demo universities
M025 | done | Roster import endpoint POST /api/university/:id/roster parsing CSV, validating emails and domains, rejecting duplicates, storing salted email hashes with per-row error reporting
M026 | done | Mailer interface with ConsoleMailer (writes to git-ignored server/.dev-mailbox, prints only code/path) and SmtpMailer (nodemailer), selected by MAIL_MODE, with tests and .env.example
M027 | done | OTP request/verify routes with hash-only code storage, constant-time comparison, attempt locking, expiry, generic responses and in-memory email/IP rate limits, with tests
M028 | done | Successful verify issues a single-use 15-minute enrollment ticket returned as {ticket, universityId}; atomic consume rejects reuse and expiry, with tests
M029 | done | POST /api/enroll burns the ticket transactionally, checks ceiling, enrolls via a stub ledger and returns leaf index/path/root plus wrapped key without storing the commitment beside the roster row, with tests
M030 | done | Evidence blob store added with POST /api/blobs and GET /api/blobs/:hash, SHA-256 verification, content-type enforcement, 25 MB limit, and disk storage under server/data/blobs
M031 | done | Added requireEnrollmentProof Fastify guard that requires a proof object in the request body and delegates verification to the ledger adapter (stub), returning 401 when missing
M032 | done | Staff auth added with challenge, signature-based login, hashed sessions, requireStaff hook, and DEV_LOGIN dev-login route
M033 | done | Added GET /api/events SSE hub with publish(event) broadcaster for id/type-only events
M034 | done | Added privacy.test.ts scanning server source for forbidden logging patterns and verifying logger redaction
M035 | done | Defined the LedgerAdapter interface and MembershipProof type in packages/chain with input/result types and zod schemas in packages/shared
M036 | done | Added migration 003_mock_ledger.sql with ml_leaves, ml_roots, ml_complaints, ml_nullifiers, ml_history and ml_notes; verified it applies cleanly on a fresh database
M037 | done | Implemented MockLedger (enrollCommitment with Merkle tree, ceiling enforcement and duplicate rejection; getLeaves; getRoots with 14-day grace window) in packages/chain, plus unit tests verifying 50 consistent enrollments and the 51st failing at ceiling 50
M038 | done | Implemented proveMembershipMock (client, packages/crypto) returning a kind:'mock' MembershipProof with Merkle path and context-derived nullifier, and verifyMembershipMock (server) checking grace-window root, Merkle path validity and nullifier uniqueness; MockLedger.verifyMembershipMock wraps it with DB state; unit tests cover valid proofs, forged proofs, unknown roots, reused nullifiers and tampered paths
M039 | done | Implemented MockLedger.fileComplaint: verifies membership proof, rejects reused filing nullifier (2 slots per month enforced by nullifier uniqueness), assigns sequential id, sets deadlineAt from urgency (DEMO_SLA_SECONDS override), stores record with status not_started, writes first history row, returns id; ownerRole set to ugc when staffInvolved; unit tests cover valid filing, duplicate nullifier rejection, two-slot monthly limit, invalid proof, and staff-involved owner role
M040 | done | Implemented MockLedger.supportComplaint: verifies membership proof, checks proof university matches complaint university, rejects reused support nullifier, increments supportCount atomically, publishes complaint.supported event; optional publish callback in constructor; unit tests cover valid support, duplicate nullifier rejection, and other-university rejection
M041 | done | Implemented MockLedger.updateStatus: enforces owner-role ownership (university cannot touch UGC-owned complaints), forward-only transitions (not_started -> pending_investigation -> finished), finished requires non-empty outcomeHash, appends history row, stores outcomeHash, publishes complaint.status event; unit tests cover valid transitions, skipping states, backwards movement, missing outcome, wrong owner role, and non-existent complaint
M042 | done | Implemented MockLedger.markEscalated: escalates complaints that are not_started, not already escalated, and past their deadline; appends a history row with actor 'system' and publishes complaint.escalated event; idempotent; server-side escalation job (server/src/services/escalation.ts) runs once at startup and every 10 seconds, wired into server startup/shutdown; unit tests cover before-deadline (no-op), after-deadline (escalated), idempotency, event publishing, and non-existent complaint
M043 | done | Staff-involved complaints are marked and owned by the UGC, university lists redact them to id/date/category/support count/status, and the staff status route returns 403 when university staff attempt to update a UGC-owned complaint
M044 | done | Development-only demo key seeding creates university and UGC RSA key pairs, passphrase-protected `.dev-keys` backups, per-university community keys, UGC-wrapped and delivery-wrapped community key storage, with idempotent reruns and import tests
M045 | done | Role-aware MockLedger queries implemented for listComplaints, getComplaint, getHistory and getStats; students and universities are scoped to a university, UGC sees all, and staff-involved records are redacted for university detail/list responses
M046 | done | Small-group protection applied to stats totals and category/urgency/status breakdowns, with sub-five groups merged into other, protected counts returned as null, and UGC receiving exact per-university totals
M047 | done | Mock-ledger HTTP routes wired for enrollment proofs, complaint filing/support/status/reopen, role-aware lists/details/stats and university leaves/roots; npm run demo:cli completes the five-student flow with supportCount 4 and status finished even on an existing database, while try:forge and try:duplicate complete Human Test 4's forged-proof and duplicate-support checks
M048 | done | Landing page with plain-language explanation, three portal buttons (Student, University, UGC) and a mock-mode banner that appears only when the server reports mock mode.
M049 | done | Student onboarding wizard with four steps (university/email, OTP code, connect wallet, finish), forward/back navigation, privacy explanation on step 1, and sessionStorage resumption after refresh.
M050 | done | Wallet connection module with Mesh SDK BrowserWallet for Lace (CIP-30 signData) plus a dev FakeWallet (deterministic HMAC-SHA256 from a passphrase, ?fakewallet=1); unit tests verify deterministic signatures.
M051 | done | Secret derivation step: unlockStudent signs `U-Safe student secret v1|<universityId>` via the wallet, derives the 32-byte secret with HKDF-SHA256, holds it in memory only, and can compute the public commitment; re-unlocking is deterministic.
M052 | done | Enrollment completion: step 4 unlocks the secret, computes the commitment, calls POST /api/enroll with the ticket, persists the receipt in SecureStore (IndexedDB), and shows a success screen with friendly ceiling/ticket-error messages.

M053 | done | Credential refresh (MerkleTree credential computation)

M054 | done | Community feed page with SSE live updates, complaint cards, filters, and sorting

M055 | done | Complaint detail page with full description, status timeline, and outcome message

M056 | done | Anonymous support flow: unlock on demand, locally built mock proof, 2–12 s queued submission, optimistic count, quiet duplicate handling, and encrypted local support state

M057 | done | File complaint form with 40–4000 character validation, category, urgency, staff-involved toggle, optional accused details, privacy guidance and filing slots

M058 | done | Evidence attachment picker with up to 5 files, 25 MB each, previews, metadata stripping for images, metadata acknowledgement, and clear rejection messages
M059 | done | Duplicate suggestions: browser-side token-overlap comparison of the typed description with open same-university complaints (threshold 0.5, top 3) surfacing a "Support this one instead" link, with complaint text cached locally in complaint-text.ts until M060/M065 make sealed payload text readable
M060 | done | Submission pipeline with a visible eight-step progress list: encrypted evidence blobs, per-file keys wrapped for the university/UGC, payload sealed with the community key (or a per-complaint UGC-only key when staff are involved), filing-nullifier slot fallback, queued anonymous submission, retry without duplicate uploads, and encrypted local receipts, backed by new community-key delivery and UGC public-key routes
M061 | done | Receipts now carry each per-file key (the student's copy) and the last observed status; the My complaints page lists filed complaints from local receipts only, refreshes statuses live via SSE plus the public complaint endpoint, re-downloads evidence with hash verification, and documents that clearing site data removes the list permanently
M062 | done | Student polish: configurable HELPLINES constant, offline-aware friendly errors with retry (feed reload with SSE reconnect, support, submissions, downloads, wizard), a static Help page with anonymity explanation and emergency guidance, a skip-to-content link, global keyboard focus outlines, online/offline toasts, and friendlier empty/error states

## Audit corrections (2026-11-25)

M001 | fixed | `.aiken/` added to `.gitignore` and a repository test asserts all required ignore patterns
M006 | fixed | showcase test asserts every primitive is exported and rendered and that the page declares a phone viewport; see `docs/DESIGN_SYSTEM_REPORT.md`
M014 | fixed | dedicated zero-node domain tag, `root()` alias, depth-checked `verify` with a two-leaf and empty-path test
M015 | fixed | a real 10 MB encrypt/decrypt round-trip test
M017 | fixed | `sealPayload` hashes the exact sealed bytes and the test recomputes it from stored bytes
M018 | fixed | canvas-less JPEG fallback plus a GPS-EXIF `stripImage` test verified by the byte-level reader
M019 | fixed | playground hashes encrypted bytes and fixed-vector/encrypted-byte tests were added
M020 | partial | reload is tested over a shared backend; real IndexedDB persistence remains a browser human test
M022 | fixed | editable ciphertext box feeds decryption; report in `docs/HUMAN_TEST_2_REPORT.md`
M025 | fixed | roster route is staff-only and 100-row/per-line-error tests were added
M029 | fixed | prepare/commit keeps ticket burn, ceiling, roster and ledger writes in one transaction with a rollback test
M032 | fixed | POST challenge, single-use nonce, Mesh `checkSignature`, replay/expiry/rejection tests
M038 | fixed | commitment+context-bound nullifiers, fixed-depth path, server-side leaf lookup, forged empty-path test
M039 | fixed | sequential ids from a database sequence inside the insert transaction
M040 | fixed | university binding through the verified leaf list and context/complaint id match
M048 | fixed | mock banner lives in the shared frame and is driven by `/api/health`; landing banner bug removed
M050 | partial | fake-wallet passphrase field added; Lace determinism still needs a real-wallet human test
M053 | fixed | leaf index removed from proofs; `watchRoots` wired into the feed
M054 | fixed | feed decrypts sealed descriptions and `complaint.created` is published
M055 | fixed | detail decrypts descriptions and outcomes; all four state summaries are tested
M057 | fixed | slots come from `FILING_LIMIT_PER_MONTH` and local receipts, never a hardcoded 3
M059 | fixed | feed/detail decryption feeds the local duplicate corpus
M060 | done | all three portals show a shared complaint overview and the pipeline test uses two images plus one video; full role portals remain M063+/M073+
M062 | partial | keyboard/accessibility evidence recorded in `docs/ACCESSIBILITY_REPORT.md`; no automated axe run
M063 | done | University staff login with CIP-8 wallet sign-in and dev dropdown, sessionStorage token, seeded registrar/investigator/admin accounts, role-guarded routes, logout and access-denied views
M064 | done | Role key setup: import a .dev-keys backup or generate an RSA-OAEP pair, passphrase-protected storage in IndexedDB, mandatory backup download, PUT /api/university/:id/public-key registration, complaint pages blocked until the key is unlocked
M065 | done | Admin-only Community key screen creates an AES-256 key in the browser, wraps it for the UGC public key, stores a passphrase-protected local backup, posts both copies to the server (delivery copy wrapped under COMMUNITY_DELIVERY_SECRET), and enrollment now delivers the raw community key to newly enrolled students
M065 | fixed | consolidated the duplicate UGC public-key lookup and delivery-secret config, kept the metadata route's JWK as JSON text for the admin screen, parsed the public UGC JWK for student wrapping, and backfilled community-key creation date/academic year in seed:keys
M066 | done | university complaints dashboard with status/category/urgency/overdue filters, sorting, 25-row pagination and redacted "Handled by the UGC" rows (filters and sort combine)
M068 | done | forward-only status control with 20-char outcome modal, confirmation summary, sealed outcome upload/hash/locator post, and student portal shows the new status and decrypted outcome
M037 | fixed | the current Merkle root is always included in the grace-window root list, so students stay able to file and support after 14 days without a new enrollment
M038 | fixed | membership verification now accepts the current root even when its creation timestamp is older than the 14-day window
M039 | fixed | the mock ledger rejects filing proofs whose year-month is not the current UTC month, and the client uses UTC for filing periods so the two-slot monthly limit cannot be bypassed with arbitrary months
M050 | fixed | student Lace detection matches the CIP-30 wallet id (`lace`), not the display name (`Lace`), and the lookup is unit tested
M063 | fixed | the shared university wallet passes Mesh `signData(payload, address)` in the correct order, with a mocked regression test for CIP-8 login
M049 | fixed | onboarding step 1 now states that the university can read complaint text and evidence, that students can read text only, that the UGC can read both, and that staff-involved details are UGC-only
M058 | fixed | image stripping is tracked as an in-flight task and submit waits for it, so a complaint cannot be filed with the original EXIF/GPS-bearing image
M060 | fixed | a normal complaint with evidence now fails with a clear message when the university has not registered its RSA key, instead of filing evidence the university can never decrypt
M056 | fixed | only the exact reused-support-nullifier response is treated as a quiet duplicate; invalid proofs and other 400/409 responses surface as real errors
M007 | fixed | the UGC portal now registers a second placeholder route (`/about`) and a matching navigation entry
M008 | fixed | `DB_PATH` is accepted as an alias for `DATABASE_PATH`, and `.env.example` lists the demo, session, blob, grace-window and chain-test settings
M009 | fixed | migration numbering normalized: the complaint sequence is 006 and the outcome locator is 007
M010 | fixed | the landing page displays `/api/health` online/mode instead of only using it for the mock banner
M033 | fixed | the event publish helper is registered only when `DEV_LOGIN=true`, so normal servers have no unauthenticated broadcast route
M041 | fixed | the mock ledger stores an outcome blob locator (migration 007) and accepts it on status updates
M059 | fixed | duplicate suggestions decrypt open community complaints with the community key, so they no longer depend on the student having visited the feed first
M060 | fixed | every completed pipeline step is marked done, the 26 MB blob allowance fits an encrypted 25 MB evidence file, and a retry recovers an already-filed complaint by payload hash instead of filing twice
M061 | fixed | the My complaints comment now distinguishes local receipts from the public complaint-id/blob-hash status and evidence requests
M062 | fixed | the student help page and onboarding copy disclose that the server operator could decrypt complaint text through the delivered community key
M064 | fixed | public-key registration is admin-only, and non-admin key setup explains that an administrator must register the key
M069 | done | registrar CSV import, row-level error reporting, and automatically refreshed aggregate enrollment/ceiling progress without exposing individual enrollment status
M070 | done | academic-year rollover validates continuing rosters, creates a fresh epoch, resets eligibility, and keeps prior tree roots valid for 14 days
M071 | done | registrar wallet-loss re-issue hashes the roster lookup email, clears enrollment, and limits each eligible entry to one re-issue per UTC semester
M072 | done | university dashboard refreshes on SSE events, alerts on new and newly overdue complaints with a badge/toast, supports optional sound, and reconnects with snapshot reconciliation
M073 | done | UGC officers can sign in separately, load the shared passphrase-protected UGC key, and open the dashboard with their name and role in the header
M074 | done | UGC multi-signature actions: two distinct officers' HMAC approvals execute university registration, suspension and ceiling changes; repeated approvals by one officer do not count
M075 | done | UGC portal screens propose university registration, list approvals with progress, approve or reject actions, and show universities with active/suspended status; suspended universities refuse new complaints and enrollments
M057 | fixed | optional accused-person details are always available on the complaint form and included whenever non-empty
M067 | fixed | university detail reads the submission envelope (hex IV) and USF1 evidence frame with the real hash/wrappedKeys manifest, restoring descriptions, previews and the integrity tick
M067 | tested | Human test 6 passed 8/8 on the human-test branch with isolated student origins; report in docs/HUMAN_TEST_6_REPORT.md
TOOLING | fixed | seed:keys and other tsx helpers switch to Node 20, empty DB_PATH is treated as unset, and try:expire-grace supports the rollover check
TOOLING | blocked | cardano:smoke written with offline tests; live run needs the funded sponsor wallet and a completed deploy:cardano
M076 | done | National summary dashboard: UGC-only GET /api/ugc/summary (MockLedger.getNationalSummary) serves total complaints, active universities, exact status counts, average time to first action, overdue and staff-involved figures, one row per university (complaints, pending, finished, overdue, supporters total) and bucketed category counts; the dashboard renders two hand-written SVG charts (complaints per university, complaints by status) with no chart library
M077 | done | UGC all-complaints list at /complaints: full multi-university list with university, status, category, urgency, escalated-only, UGC-owned-only and minimum-support filters, four sort orders, 25-row pagination, pinned escalated/urgent/UGC-owned rows with badges, and a support-count column with the SUPPORT_ALERT_THRESHOLD marker
M078 | done | UGC complaint detail at /complaints/:id: normal complaints decrypt through the community key copy served wrapped-for-UGC by the new officer-only route, staff-involved complaints open with the per-complaint UGC-only key, evidence unwraps via wrappedKeys.ugc with the integrity tick, plus the outcome message, status history, escalation reason and an (empty until M079) UGC notes section
M079 | done | Reopen (UGC only; sets reopened=true, status back to pending_investigation, history row with actor ugc) and Add note (community-key-sealed blob locator recorded in ml_notes, visible on all three detail pages) with POST /api/complaints/:id/reopen and /api/complaints/:id/notes routes, Reopened badge on student, university and UGC detail and list pages
M080 | done | UGC status controls for staff-involved complaints (forward only, outcome required, dual-sealed with community key and UGC-only key) via POST /api/complaints/:id/status accepting outcomeLocator and outcomeLocatorUgc, with UGC-only outcome rendering on the UGC detail page and redacted rows on the university portal
M081 | blocked | scripts/cardano-ping.ts (`npm run cardano:ping`) connects to Cardano preprod via Koios/Blockfrost and formats sponsor balance, with unit tests in scripts/cardano-ping.test.ts; marked blocked pending a human-funded preprod sponsor wallet (`SPONSOR_MNEMONIC` in `server/.env`, steps in `docs/HUMAN_TODO.md`)
M082 | done | Aiken toolchain (`v1.1.24+bacbeb3`, stdlib `v4.0.0`, Plutus v3) initialized in contracts/aiken with a passing hello_world validator/tests and root `npm run aiken:check` script
M083 | done | Shared Aiken datum/redeemer types in contracts/aiken/lib/usafe/types.ak (RegistryDatum, DeadlineDatum, OverdueDatum, CertificateDatum, RegistryAction, DeadlineAction) mirrored and tested in packages/chain/src/cardano/types.ts
M084 | blocked | scripts/make-ugc-multisig.ts (`npm run cardano:multisig`) builds the 2-of-3 `atLeast` native script and writes `deployments/preprod.json`, with unit tests in scripts/make-ugc-multisig.test.ts; marked blocked pending human-provided officer key hashes in `deployments/ugc-officers.json` (steps in `docs/HUMAN_TODO.md`)
M085 | done | CIP-68 accreditation minting policy in contracts/aiken/validators/accreditation.ak parameterised by the UGC multisig script hash (shared helper in lib/usafe/multisig.ak), enforcing 2-of-3 multisig and valid (100)/(222) pair + RegistryDatum placement with 4 passing Aiken tests
M086 | done | Registry spending validator in contracts/aiken/validators/registry.ak guarding CIP-68 reference UTxOs (shared CIP-68 helpers in lib/usafe/cip68.ak) for UpdateCeiling, Suspend, and Reinstate under UGC multisig with 6 passing Aiken tests
M087 | done | Deadline spending validator in contracts/aiken/validators/deadline.ak enforcing MarkOverdue after deadline (continuing OverdueDatum at same script) and Close by closer key, with 5 passing Aiken tests
M088 | done | Resolution certificate minting policy in contracts/aiken/validators/certificate.ak requiring both registrar signature and UGC multisig, single-token minting named by Blake2b-256(complaint_ref), and inline CertificateDatum output, with 6 passing Aiken tests
M089 | done | All Aiken validators and library modules have >=3 commented tests (32 total checks) and `npm run aiken:check` is wired into root `npm run check`
M095 | done | Midnight ping script written; blocked pending a funded testnet sponsor wallet and node/indexer env vars (steps in docs/HUMAN_TODO.md)
M096 | done | Official Midnight proof server image (midnightntwrk/proof-server:8.1.0) in docker-compose with proof:up/proof:down/proof:health scripts; health check passes on port 6300
M097 | done | Compact hello-world contract (public Counter ledger + increment circuit) in contracts/compact/src/counter.compact; npm run compact:build compiles it into TS bindings under packages/chain/src/midnight/managed/counter; a compact-js local-simulator test passes in npm run check
M098 | done | MidnightHashAdapter over Compact's keccak256 in packages/crypto/src/midnightHash.ts; keccak256M098 Compact circuit; vitest test asserts adapter and circuit digests match for fixed vectors
M099 | done | contracts/compact/DESIGN.md with the Compact ledger state design; buildWitness added to LedgerAdapter/ComplaintLedger, implemented by MockLedger and exposed via GET /api/universities/:id/witness; student portal refreshCredential refactored to fetch the witness instead of building the Merkle path locally
M100 | done | authority.compact with pure authority-check circuits (checkAuthority, registerUniversity, setCeiling, suspendUniversity, reinstateUniversity) returning keccak256(secret)==expectedKey; wrong-secret rejection tested via the pureCircuits simulator bindings
M101 | done | enrollment.compact with canEnrollStudent (registrar authority, active university, ceiling, duplicate leaf) and epochValidUntil (now+14d); simulator tests cover the ceiling, a suspended university and a duplicate leaf
M102 | done | file-complaint.compact with canFileComplaint (membership, epoch current/grace, nullifier unused) and normal/urgent deadline circuits; simulator tests cover nullifier reuse, unknown root, expired epoch and valid filing
M103 | done | support.compact with canSupportComplaint (membership, nullifier unused, university match); simulator tests cover a valid support, a second support with the same secret and a supporter from another university; compact:build now compiles all contracts via scripts/build-compact.sh
M104 | done | status.compact with canUpdateStatus (forward-only, finished needs outcome, owner authority) and nextHistoryIndex; simulator tests cover skipping a state, moving backwards, finishing without an outcome and wrong authority
M105 | done | escalation.compact with canMarkEscalated (not_started, past deadline, not already escalated) and canReopen (UGC authority, finished only); simulator tests cover escalating before/after the deadline, twice, and reopen authority
M106 | done | 40 simulator tests across all Compact circuits including a full lifecycle test (register, enroll five, file, support four times, pending, finished, reopen); npm run test:compact wired into npm run check
M107 | blocked | deploy-midnight.ts (npm run deploy:midnight) deploys the contract, records deployments/midnight-testnet.json and is safe to re-run; blocked pending a funded Midnight testnet sponsor wallet, node/indexer and proof server (steps in docs/HUMAN_TODO.md)
M108 | done | shared LedgerAdapter contract suite (packages/chain/src/__contract__/ledger.contract.test.ts) runs against MockLedger in every npm run check; MidnightLedger adapter skeleton in packages/chain/src/midnight/ledger.ts satisfies the interface and is exercised only when RUN_CHAIN_TESTS=1 (live wiring blocked on the same testnet setup)
M109 | done | MidnightRelayService + POST /api/relay/submit validate a student-proven transaction and submit it fee-balanced by the sponsor wallet (503 until configured), never logging body/IP/identifiers, with unit tests; third-party-balancing throwaway-wallet fallback recorded in docs/DECISIONS.md; live on-chain support verification blocked on the funded testnet (docs/BLOCKERS.md)
M110 | done | indexerEvents.ts translates Midnight indexer changes into the shared SSE event types with burst debouncing and a startIndexerEventBridge wiring helper, with unit tests; live indexer subscription and the 10-second cross-portal check blocked on the funded testnet (docs/BLOCKERS.md)

M090 | done | Aiken blueprint loader in packages/chain/src/cardano/blueprint.ts applies the UGC multisig and accreditation policy parameters with Mesh 1.9.2 to derive the four Plutus V3 script hashes and preprod addresses, exposed through the new @usafe/chain/cardano subpath with offline tests; npm run aiken:build is wired into check before tests
M091 | blocked | transaction builders in packages/chain/src/cardano/tx.ts (tx.registry.ts, tx.deadline.ts, tx.certificate.ts, tx.anchor.ts, tx.common.ts) plus offline tests, exported through @usafe/chain/cardano; the live preprod dry run (npm run cardano:dryrun) is blocked pending a funded sponsor wallet, provider access and deployments/preprod.json (steps in docs/HUMAN_TODO.md)
M092 | blocked | sponsor wallet service in server/src/cardano/sponsor.ts (address, getBalance, submit via wallet.signTx + provider.submitTx, injected wallet/provider for tests), GET /api/admin/sponsor (admin-only, 503 when unconfigured), try:sponsor script; the live try:sponsor run is blocked pending a funded preprod sponsor wallet and provider access (steps in docs/HUMAN_TODO.md)
M093 | blocked | anchor hashes, anchors table with retry/backoff, and worker build/submit/confirm wiring use real sponsor UTxOs and provider confirmation checks (fake UTxO/zero-confirmation wiring removed); offline tests cover retry/confirm/fail, live confirmation still needs funded sponsor + provider confirmations
M094 | blocked | deploy-cardano.ts builds contracts, generates/checks .dev-keys officer mnemonics against deployments/ugc-officers.json, writes UGC multisig + script records into deployments/preprod.json, and (when SPONSOR_MNEMONIC is set) funds the multisig UTxO and mints one CIP-68 accreditation pair per seeded university with 2 officer partial sigs + sponsor fee signature, recording each tx hash immediately; offline plan/merge/idempotency/secret-field tests pass, but the live preprod run is pending a funded sponsor wallet, provider access, and seeded DB (steps in docs/HUMAN_TODO.md)
M111 | done | createLedger(mode) factory selects MockLedger or MidnightLedger, /api/health reports mode plus Midnight/Cardano/sponsor status, and the shared portal banner shows MOCK MODE or TESTNET
M112 | done | student portal selects hash adapter by /api/health mode (Midnight keccak256 on testnet) and routes proof building through a mode-aware dispatch, keeping mock flow unchanged
M113 | done | staff authority key link flow added (browser generates Midnight secret, passphrase-encrypted SecureStore backup, shows public key) with admin registration endpoint and staff record storage for university/UGC portals
M114 | blocked | anchor hooks enqueue filing+deadline_lock on file, status anchors on status change, deadline_overdue on escalation, and deadline_close on finish (queue-only, ANCHOR_HOOKS=0 off switch, migration 015 keeps anchor rows); live explorer/deadline tx confirmation remains blocked on funded sponsor wallet and finished deploy:cardano
M115 | done | reconciliation service/job compares complaints and history to anchors, reports missing/delayed/mismatching rows via GET /api/admin/reconcile and npm run reconcile (report-only)
M116 | blocked | wired actionStatus (submitted/confirmed/failed/timeout+retry, WRITE_TIMEOUT_SECONDS=180) into student filing+support and UGC approvals (retry reuses same prepared proof/slot; nullifier-already-used -> Confirmed); other portal write actions still need the same wrapper and the literal proof-server-mid-action check needs a real proof server
M117 | blocked | UGC approvals now verify real CIP-8 signData (Mesh checkSignature + resolvePaymentKeyHash) against registered officer key hashes with expiry/replay/duplicate/non-officer rejection; 2 distinct approvals execute in mock mode and move to awaiting_tx_signatures + unsigned-tx/witness-merge seam in real mode (offline tests with real ed25519 signatures/fake submit); live "appears on both chains" remains blocked on funded preprod wallet, deployed scripts, Midnight testnet
