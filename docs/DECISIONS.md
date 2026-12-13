# U-Safe Decisions

Record package names, versions and adaptations here.

- Node.js 20 LTS (`.nvmrc`).
- Fastify 5 for the server, `@fastify/cors` for CORS.
- better-sqlite3 for SQLite.
- tsx for running TypeScript server code in development.
- concurrently for running server + web in `npm run dev`.
- Vite proxies `/api` to `http://127.0.0.1:3000` in development.
- Mesh SDK `@meshsdk/core` ^1.9.1 for the Lace (CIP-30 / CIP-8) wallet integration:
  `BrowserWallet.getInstalledWallets()`, `BrowserWallet.enable('lace')`,
  `browserWallet.signData(payload, address?)` returning `DataSignature { signature, key }`,
  and `browserWallet.getUsedAddresses()`. Lace wallet name is `lace`; install URL
  is `https://lace.dev/`.
- Mail: `nodemailer` ^10.6.1 with `@types/nodemailer` ^8.0.2; `MAIL_MODE=dev|smtp`
  selects `ConsoleMailer` or `SmtpMailer`. Dev messages go to `server/.dev-mailbox/`,
  which is git-ignored; the console prints only the OTP code and file path, never the
  recipient address.
- OTP codes are generated with `crypto.randomInt`, stored only as `sha256(salt + code)`
  and compared with `timingSafeEqual`. A successful verify deletes the row. Request
  limits are 5 per email hash and 30 per IP per 10 minutes; verify limits are
  `OTP_MAX_ATTEMPTS` per email hash and 30 per IP. Rate-limit keys use a salted hash of
  the IP, stay in memory, and are never logged. Mail failures are swallowed so the
  response cannot reveal roster membership.
- Enrollment tickets use a 24-byte random hex id and expire after
  `ENROLLMENT_TICKET_EXPIRY_MINUTES` (15). `TicketService.issue` runs only after a
  successful verify and returns only `{ ticket, universityId }`. `consume` burns the
  ticket with a conditional `UPDATE ... WHERE used = 0 AND expires_at > now`, so
  double use and expiry are both rejected; it returns `{ universityId, rosterId }` for
  the later enrollment milestone.
- `POST /api/enroll` runs the ticket burn, enrollment check and roster update in one
  SQLite transaction; errors roll the ticket back so it remains usable. The ceiling is
  the count of enrolled roster rows for the university. The commitment is never written
  to `roster`. `StubLedger` is an in-memory stand-in behind `EnrollmentLedger` until
  M035/M037 define the real adapter; it uses the same length-prefixed domain-separated
  SHA-256 as `@usafe/crypto`, so its paths verify with `MerkleTree.verify`. `communityKeyWrapped`
  currently returns `community_key_wrapped_for_ugc` as the only stored wrapped copy;
  M065 will replace this with the student-delivery wrapping.
- M043 overlaps M045 and M047: it adds only the university list path needed to redact
  staff-involved complaints and the status route needed for its HTTP 403 acceptance
  test. Student and UGC queries, the remaining complaint routes, and the CLI remain in
  M045 and M047. Staff ownership is derived from `staff.university_id`: a null
  university identifies UGC staff, while a non-null university identifies university
  staff. UGC-only payload sealing remains deferred to the portal work in M060.
- M044 stores the UGC demo public key on a single `staff` row (`role='ugc'`,
  `address='ugc-demo-officer'`, null university) and university public keys in
  `universities.public_key_jwk`. The student-delivery copy of each community key is
  stored in the new `universities.community_key_wrapped_for_delivery` column as a
  `SecureStore` backup encrypted with `COMMUNITY_DELIVERY_SECRET`. Existing
  passphrase-protected `.dev-keys` backups are reused, so a second seed run neither
  duplicates rows nor rotates complete demo key sets.
- M045 makes the mock ledger trust the caller-supplied viewer role and university id;
  M047's HTTP hooks will derive those fields from a student query or a staff session.
  Student and university viewers must supply a university id, while UGC viewers omit it to
  see all universities (or supply one for a focused query). `getHistory` remains visible
  for university viewers on staff-involved cases because it contains only status,
  timestamps, actor roles and note hashes allowed by specification section 7.3; the
  detailed complaint record is what gets redacted.
- M046 uses `null` as the API representation of `bucketCount`'s protected result. Portals
  will render that null as the phrase "fewer than 5". Small groups in every category,
  urgency and status breakdown are merged into an `other` bucket; if that merged bucket is
  itself below `MIN_GROUP_SIZE`, it is also null. Student and university scalar totals,
  overdue and staff-involved counts are protected the same way, while UGC viewers receive
  exact global totals and an exact `byUniversity` map plus bucketed breakdowns.
- M047 treats an unauthenticated complaint/list/stats reader as a student, who must supply
  `?university=`. A staff bearer token upgrades that viewer to the staff's university, or to
  UGC when the staff row has no university. The same `MockLedger` instance now backs HTTP
  enrollment and complaint routes. The reopen route is present but returns 501 until the
  reopen behaviour is implemented in M079. `npm run demo:cli` drives `MockLedger` directly
  against `DATABASE_PATH`, prints only non-sensitive demo output, and supports `--no-status`
  so the escalation job can demonstrate a deadline breach. `try:forge` is HTTP-only and
  expects 401; `try:duplicate` keeps its student secret in memory, stores only the commitment,
  files through HTTP, reuses one support proof, expects the second request to fail, and
  confirms the final count stays at 1. The demo CLI uses the leaf indexes returned by
  `enrollCommitment`, so it also works when a university already has earlier enrollments.
- M049 persists non-sensitive onboarding progress (step, university, email) in
  `sessionStorage` so the wizard resumes after a refresh. `SecureStore` is not used yet
  because it requires the student secret, which is derived in M051. Once the secret is
  available, the persisted progress moves into `SecureStore` (encrypted with the secret).
  Sensitive values (OTP code, wallet signature, student secret) are never persisted.

- Student portal blank page fix: `wallet.ts` no longer imports `@meshsdk/core` at module
  level. Mesh is loaded with a dynamic `import('@meshsdk/core')` on first use
  (`connect`, `isLaceInstalled`), because its dependencies reference Node built-ins and
  broke the whole portal module graph at page load. `isLaceInstalled()` is now async.
- Mesh's Node built-in imports (for example `pbkdf2Sync` from `crypto`) are provided by
  `vite-plugin-node-polyfills` ^0.28.0 (devDependency of `@usafe/web`) in `apps/web/vite.config.ts`.
  Without it the production build fails with `"pbkdf2Sync" is not exported by "__vite-browser-external"`.
- `vite` ^6.4.6 is a root devDependency because Vitest declares it as a peer. Vitest is
  ^4.1.12 rather than 5: Vitest 5's optional `@types/node` peer requires `^22 || >=24`,
  which conflicts with the locked Node.js 20 types (`@types/node` ^20.19.43) and makes a
  plain `npm install` fail with ERESOLVE. Vitest 4 accepts `@types/node` ^20 and Node 20,
  so `npm install` succeeds with no flags or `--legacy-peer-deps`.
- `student/main.ts` starts the university request once at module load without awaiting
  it, and the Home route waits on that shared promise. The router renders a first visit
  twice (it sets the hash), and two identical requests in flight left one stuck in the
  browser, so the wizard never appeared. A top-level `await` was also removed; the portal
  renders at once and shows "Loading universities…" until the list arrives.
- `ui/toast.ts` mounts each toast itself in a fixed `#usafe-toast-host` on `document.body`
  and removes it after 6 s (only while it is still mounted there). The student wizard
  ignored the element `toast()` returned, so no wizard message was ever visible.
- M056 builds the support proof directly from the locally cached Merkle path in
  `CachedCredential`. `proveMembershipMock` requires a full leaf list, but the portal
  already refreshed that list locally in M053, so re-downloading it for every support
  would add traffic without adding privacy. The leaf index is never a separate field in
  the request body; it only appears inside the mock proof, which the server verifies
  and discards.
- Supported complaint ids are stored through `SecureStore` (IndexedDB, encrypted with
  the student secret), not `localStorage`. The university id is remembered in
  `sessionStorage` because it is non-sensitive and lets a reloaded portal ask the wallet
  to re-derive the secret.
- A support action is delayed with `SubmitQueue` for a random 2–12 seconds. A repeated
  support response (400/409 nullifier already used) is treated as a quiet success by
  the UI so a double click cannot appear as an error.
- `IndexedDbStorage.getStore()` returns the object store while the transaction is still
  active. Resolving it on `tx.oncomplete` made the store unusable and left enrolment
  stuck at "Saving your enrolment receipt…". The database is opened at its current
  version (not a hard-coded version 1); when another store already exists at that
  version, `openDb` upgrades once so enrolment and supported-id stores can share one
  database without a `VersionError`.
- M058 calls `stripImage` on images when they are added to the form. If the image is
  corrupt or canvas re-encoding fails, the original file is kept and the file is treated
  like a video/document: the metadata acknowledgement checkbox becomes required. A
  failed strip must not break the form or silently claim that metadata was removed.
- M059 must compare a new description with "the open complaints of the same university"
  in the browser, but at this point no description text is readable anywhere: the server
  may never hold plaintext complaint text (locked rule), sealed payloads arrive with the
  M060 submission pipeline, and community-key delivery to students is M065. The chosen
  design keeps the real engine and UI now and a clearly-marked corpus source: the
  comparison runs against descriptions the portal has legitimately read, kept in a
  per-university localStorage cache (`complaint-text.ts`, max 30 entries, finished and
  UGC-owned complaints excluded). M060 should cache the student's own filed text and the
  community-key feed work should cache decrypted text by calling `rememberComplaintText`;
  the suggestion box lights up as soon as those writers exist. The score is the Jaccard
  token overlap after stopword removal; matches must be strictly above 0.5, at most three
  are shown, and "Support this one instead" links to the existing complaint detail page
  (the full support flow of M056 already lives there) rather than re-implementing the
  queued support submission inside the form. Suggestions update debounced (600 ms) while
  typing and once more at submit; they never block filing, because a similar complaint
  can still be a distinct incident.
- The enrolment wizard updates state in place on `input` events (`onChange(next, false)`)
  instead of rebuilding the step DOM. Rebuilding on every keystroke replaced the
  focused field and made students type only one character at a time. Navigation
  validity is refreshed separately; full re-renders remain only for step/status changes.
- M060 adds the community-key delivery route `POST /api/universities/:id/community-key`
  (behind `requireEnrollmentProof`) and `GET /api/ugc/public-key`. The delivery route
  unwraps `universities.community_key_wrapped_for_delivery` with
  `COMMUNITY_DELIVERY_SECRET` (added to the server config) and returns the raw key over
  TLS, matching the documented limitation that "students receive the community key from
  the server". M065's key-creation flow will keep feeding the same column, so this route
  stays unchanged then. The delivery request uses a mock membership proof with context
  `support|community-key-delivery` (nullifier bound to that fixed pseudo id): the server
  verifies membership and discards the proof, so no filing or support slot is consumed.
- The sealed payload blob is a small JSON envelope (`apps/web/src/lib/sealedEnvelope.ts`)
  with `kind` `community` (open with the university community key) or `ugc-only`
  (staff-involved). The ledger's `payloadHash`/`payloadLocator` are the SHA-256 of the
  envelope bytes. The "UGC-only key" of M043/M078 is a fresh random AES-256 key the
  complainant's browser generates per complaint; its copy wrapped for the UGC public key
  rides inside the envelope as `sealedKeyWrapped`, so only the UGC can ever read the
  payload. This keeps the UGC portal (M078) implementable without any new delivery
  channel.
- Staff-involved evidence per-file keys are wrapped for the UGC public key only, not the
  university's, because specification section 6 (staff involvement) states such evidence
  "is encrypted for the UGC only" and M066 never gives university staff a detail view of
  these complaints. Normal complaints wrap each file key for both the university and UGC
  public keys. The M060 milestone text is ambiguous here; the specification resolves it.
- Encrypted evidence blobs use a small binary framing (`serializeEncryptedChunks` in
  `@usafe/crypto`): magic `USF1`, a little-endian chunk count, then per chunk a length
  prefix and `iv || ciphertext`. This keeps the 1 MB chunking of `encryptFile` intact so
  M067 can decrypt streamed, chunk by chunk.
- The submission pipeline (`apps/web/src/student/submit.ts`) keeps encrypted artifacts
  and uploaded blob hashes per pipeline instance, so a retry resumes from the failed step
  and never re-uploads a blob. If the filing request reaches the ledger but the response
  is lost, the retry sees `filing nullifier already used` and searches
  `GET /api/complaints?university=` for a complaint with the same sealed payload hash.
  Finding it recovers that complaint id instead of burning the second monthly slot; only
  a different filing falls through to slot 1.
- Filing receipts are stored through `SecureStore` (IndexedDB, encrypted with the
  student secret) in `apps/web/src/student/filings.ts`; M061 builds the "My complaints"
  page on top of them. Non-staff-involved filed descriptions also feed the M059
  duplicate-suggestion cache via `rememberComplaintText`; staff-involved text never
  does.
- M061's "per-file keys wrapped for the student themselves" are stored as raw base64
  keys inside the receipt: `SecureStore` already encrypts every stored value with a
  key derived from the student secret, and an extra AES wrap with the same root
  secret would add no security. Only the receipts page can read them, and only
  after the wallet re-derives the secret.
- The My complaints page (`my-complaints.ts`) builds its list from local receipts
  only; nothing on the page is stored or sent anywhere new. Statuses refresh through
  the same public, proof-less `GET /api/complaints/:id?university=` endpoint the feed
  and detail pages already use (no student identity is attached), triggered once on
  load and then by `/api/events` SSE messages for receipt ids; the last observed
  status is written back into the receipt so a reload starts from the latest state.
  Evidence re-download (`evidenceDownload.ts`) reads blobs by their public hash,
  verifies the SHA-256 against the receipt before decrypting, and shows
  "Integrity verified" on success. The page states clearly that clearing site data
  removes the receipts permanently and restoring the wallet does not bring them back.
- M062's helpline list lives in `packages/shared` as `HELPLINES` (overridable with the
  `HELPLINES` environment variable, a JSON array of `{name, phone, description?}`).
  It defaults to an **empty** list on purpose: no unverified phone number is ever
  shown to a student. The help page renders generic emergency guidance (campus
  security / police, 119 in Sri Lanka) that is correct without configuration, plus
  a "no helplines configured yet" note when the list is empty.
- Offline detection (M062, `apps/web/src/lib/offline.ts`) treats a `TypeError` from
  `fetch` or `navigator.onLine === false` as "offline" and shows one friendly
  message with a retry path: the feed error state has a Try again button that also
  reconnects the SSE stream (which is closed on error instead of silently dying),
  support clicks and wizard steps show offline wording, and the submission pipeline
  keeps the failed step's cause on `StepError` so its retry screen can say the
  network was the problem. The student portal also shows toasts on browser
  offline/online events.
- Accessibility (M062): a global `:focus-visible` outline lives in
  `styles/app.css` (Tailwind's reset removes browser defaults), and the shared
  `ui/frame.ts` gained a "Skip to main content" link plus a focusable `main`
  landmark — every portal using the frame gets both. All student controls are
  native elements (buttons, links, inputs, selects, radios with labels), the only
  `img` (evidence preview) has alt text, the spinner is `aria-hidden` with a
  screen-reader label, toasts announce through `aria-live="polite"`, and dynamic
  progress areas use `role="status"`. The help page is fully static, so it works
  with no network at all.

## Audit fixes (2026-11-25)

These entries record the changes made in response to the M001-M062 audit. The
fixing agent did not commit anything; all changes are left for human review.

- **M014:** zero-node precomputation now uses its own `merkle-zero` domain tag,
  distinct from `merkle-inner`. `MerkleTree.root()` is an alias for `getRoot()`.
  `MerkleTree.verify(leaf, proof, index, root, adapter, expectedDepth)` now
  rejects any proof whose length is not the expected tree depth; the default is
  `MERKLE_TREE_DEPTH` (20). Tests cover a valid two-leaf proof and an empty-path
  forgery.
- **M017:** `sealPayload` now returns the SHA-256 of the exact sealed bytes
  (`iv || ciphertext`), not the plaintext JSON hash, and `openPayload` verifies
  that hash before decrypting. The test recomputes the digest from the stored
  sealed bytes and asserts it is not the plaintext hash.
- **M018:** when no canvas is available (Node/tests), `stripImage` now removes
  the JPEG APP1 EXIF segment byte-for-byte instead of giving up. A GPS-tagged
  JPEG fixture is run through `stripImage` and checked with the independent
  byte-level EXIF reader. PNG/WebP still rely on the browser canvas path and are
  covered by the recorded human test.
- **M019:** the crypto playground hashes a `File` built from the serialized
  encrypted chunks, and the label now correctly says "SHA-256 of encrypted
  bytes". A fixed SHA-256 vector test (`abc`) and an encrypted-bytes test were
  added.
- **M020:** a reload is modelled by constructing a second `SecureStore` over the
  same storage backend; the value decrypts. Real IndexedDB persistence is still
  browser-only and is covered by the human test report; the unit suite does not
  include a fake IndexedDB implementation.
- **M022:** the playground now has an editable ciphertext textarea. Decryption
  parses the edited hex, so changing one character produces an error (Human Test
  2, step 4). The report is in `docs/HUMAN_TEST_2_REPORT.md`.
- **M025:** `POST /api/university/:id/roster` now runs behind
  `requireStaff(['registrar', 'admin'])`. `requireStaff` accepts a single role
  or an array. Tests cover an unauthenticated rejection, a 100-row import and
  per-line error reporting.
- **M029:** `MockLedger.prepareEnrollment` computes the leaf/path/root without
  writing; `EnrollmentService` then burns the ticket, checks the ceiling, writes
  the leaf/root and marks the roster row in one synchronous SQLite transaction.
  The ticket is peeked (not consumed) only to prepare the ledger. A
  failure-injection test proves that a ledger commit error rolls back the ticket
  and roster row. The old synchronous `StubLedger` test double has no
  `prepareEnrollment`; when it is used the ledger call remains a fallback after
  the transaction, but production (`server/src/index.ts`) always uses
  `MockLedger` and therefore the single-transaction path.
- **M032:** `POST /api/auth/challenge` issues a single-use, five-minute nonce
  kept in memory only. `POST /api/auth/login` consumes it and verifies the CIP-8
  `signData` signature with Mesh's `checkSignature` against the staff wallet
  address. The old `GET` challenge route is gone. Tests cover a wrong signature,
  replay, expiry and `requireStaff` rejection. A full happy-path Lace signature
  still requires a real wallet and is a human test.
- **M038:** mock nullifiers are now derived from the **public commitment** and
  the proof context (`mockNullifier`, tag `mock-nullifier`), so the server can
  recompute them without the student secret. Verification requires exactly
  `MERKLE_TREE_DEPTH` siblings, recomputes the nullifier, rejects unsupported
  contexts and rejects any unbound/fabricated nullifier. The leaf index is no
  longer in the proof; the server looks it up in the public leaf list, which
  also binds the commitment to the claimed university. `try:forge` now also
  sends a real-root/empty-path proof.
- **M039:** complaint ids come from `ml_complaint_sequence` (migration 005)
  inside the insert transaction, giving `c-000001`, `c-000002`, ... instead of
  timestamps. The existing two-slot nullifier rule still enforces the monthly
  limit.
- **M040:** support verification resolves the commitment in the complaint
  university's leaf list, so a caller cannot claim another university's proof.
  The support context id must equal the route's complaint id, and the reused
  support nullifier is rejected with the specific message before proof
  verification so the UI can treat it quietly.
- **M048 / AGENT.md section 6:** the mock banner now lives in the shared
  `ui/frame.ts` and is revealed when `/api/health` reports `mock`. The landing
  page no longer clones a hidden banner, so it appears after health resolves.
  All portals use the frame. The visibility predicate is unit-tested.
- **M050:** the fake-wallet wizard step now has a passphrase field, requires it
  before connecting, and passes it to `connectWallet`. The passphrase stays in
  memory. Lace determinism comes from CIP-8/Ed25519 and still needs a real wallet
  for end-to-end verification.
- **M053:** `leafIndex` was removed from `MockProofData`; the client still keeps
  it locally to build the path, but never sends it. `watchRoots` is wired into
  the feed and refreshes the local credential when the root changes.
- **M054/M055:** the feed and detail pages download the sealed payload blob by
  its `payloadHash`, open it with the community key, and render the description.
  Finished complaints decrypt the outcome blob. `ugc-only` envelopes show the
  UGC-restricted message. Plaintext read by the feed/detail page feeds the M059
  cache. `MockLedger.fileComplaint` publishes `complaint.created`.
- **M057:** the form imports `FILING_LIMIT_PER_MONTH` and derives remaining slots
  from local receipts for the current month (`countFilingsInMonth`), disabling
  submit at zero. It no longer hardcodes 3.
- **M059:** feed and detail decryption call `rememberComplaintText`, so text
  read in one view is available to the duplicate checker. The form still never
  blocks filing on a suggestion.
- **M060:** the university and UGC portals now render a shared, read-only
  complaint overview (`lib/complaintOverview.ts`) instead of placeholders, so a
  newly filed complaint is visible on all three portals with its support count.
  The end-to-end pipeline test now uses two images and one video.
- **Privacy logging:** the `onResponse` hook logs only the pathname (query
  strings removed), status and duration; startup logs only the chain mode. The
  privacy test asserts both.
- **Constants:** `CATEGORIES`, `URGENCIES`, `STATUSES`,
  `NORMAL_DEADLINE_SECONDS` and `URGENT_DEADLINE_SECONDS` are now
  environment-overridable, with the locked values as defaults. `.env.example`
  documents them. Enum overrides are restricted to the known values so zod
  schemas stay valid.
- **M001:** `.aiken/` was added to `.gitignore`; a repository test asserts every
  required ignore pattern.
- **CC-1:** the Tailwind CDN script was removed from `apps/web/crypto.html`; the
  playground imports the self-hosted stylesheet.

## Human Test 5 loop fixes (2026-11-25)

- `apps/web/vite.config.ts` reads `VITE_API_TARGET` so an isolated harness can
  run its own API port and two web origins without changing the default proxy.
  The default remains `http://127.0.0.1:3000`.
- The fake wallet remembers its passphrase in `sessionStorage`
  (`usafe-dev-fake-wallet-passphrase`, development only). `unlockStudent` calls
  `connectWallet()` without options after a refresh, so without this it silently
  fell back to the default passphrase and derived a different commitment.
  `clearFakeWalletSession()` removes it when the wizard starts over.
- `SubmissionPipeline` binds its `fetch` implementation. Calling an unbound
  `window.fetch` as `this.fetchImpl(...)` throws `Illegal invocation` in
  browsers; Node's fetch is forgiving, which is why the unit tests missed it.
- `renderFeed` and `renderDetail` rebuild an empty in-memory credential via
  `refreshCredential()` instead of showing a "not ready" message after a fresh
  enrolment or a module reload.
- The full 10-round run and exact commands are recorded in
  `docs/HUMAN_TEST_5_REPORT.md`.

## Community-key delivery fix (2026-11-26)

- The submission pipeline failed at "Seal the complaint payload" with HTTP 503
  when the dev server was started without `COMMUNITY_DELIVERY_SECRET` in that
  terminal. The repository never loaded `.env`, even though `.env.example`
  documented the variable.
- `dotenv` ^18.0.10 is now a runtime dependency. `server/src/env.ts` loads a
  git-ignored `.env` from both `INIT_CWD` (npm workspace invocation root) and
  the current directory. It is imported by `server/src/config.ts` and by every
  root/server script that reads `process.env` directly. Explicit inline
  environment variables still win because dotenv does not overwrite them.
- A local `.env` was created from the dev defaults with
  `COMMUNITY_DELIVERY_SECRET=change-me-dev-delivery-secret`, matching the
  existing seeded key backups. It is git-ignored.
- `.env.example` now uses `EMAIL_HASH_SALT=dev-email-hash-salt` (the same value
  as the server default) and explains that `DATABASE_PATH` should be left unset
  for the seeded dev database. The previous example values silently created a
  second database for root-level scripts and mismatched existing roster hashes.
- `getCommunityKey()` now includes the server's JSON `error` message in the
  progress-step failure instead of the misleading generic "ask your university
  to create one" text.
- M063 dev login: `POST /api/auth/dev-login` now prefers an explicit `staffId`
  from the dropdown and falls back to the older `{role, universityId}` form from
  M032. The new `GET /api/auth/dev-accounts` (both gated on `DEV_LOGIN=true`)
  lists seeded staff rows joined with university names; `/api/health` reports a
  `devLogin` flag so the portal shows the red "development login" section only
  when the server enables it. `npm run seed` seeds one registrar, one
  investigator and one admin per demo university with placeholder addresses
  (`dev-<role>-<university>`), idempotently by address check. The staff session
  token lives in `sessionStorage` only. Role guards are client-side route rules
  in `university/roles.ts` (`/complaints` investigator+admin, `/roster`
  registrar+admin, `/keys` all roles since M064, because investigators must
  load the university private key before complaint pages open) verified by
  unit tests; server-side route authorization continues to use the M032
  `requireStaff` hook.
- The root `node_modules/vite` had drifted to 8.3.8 while the lockfile pins
  6.4.6, which broke `tsc -p apps/web`. `npm ci` restored the locked tree
  (`npm install` needs `--legacy-peer-deps`, see above).
- M064 stores the university private key as a passphrase-encrypted backup blob
  (`SecureStore.exportBackup`, PBKDF2 100k + AES-256-GCM) in the IndexedDB
  backend of the secure store, not as a `SecureStore` entry keyed by a secret:
  staff have no student secret to derive a storage key from, and the blob is
  already encrypted at rest. The in-memory imported `CryptoKey` is cleared on
  every page refresh, so the portal always asks for the passphrase again; a
  wrong passphrase fails the GCM authentication. The import flow accepts the
  exact `.dev-keys/university-<id>.json` files from `npm run seed:keys`
  (passphrase `demo`). `PUT /api/university/:id/public-key` requires a staff
  session of that university, validates that the JWK is an RSA public key
  without private components, and stores it in
  `universities.public_key_jwk`.
- M065 community key delivery: the admin browser generates a 32-byte AES key with
  `generateCommunityKey`, wraps it for the UGC RSA public key with
  `wrapAesKeyBytes`, and posts `{ wrappedForUgc, communityKey }` as base64 to
  `POST /api/university/:id/community-key`. The server never writes the raw key
  to SQLite: it stores the UGC copy in `community_key_wrapped_for_ugc` and a
  student-delivery copy in `community_key_wrapped_for_delivery`, produced with
  `SecureStore.exportBackup({communityKey}, COMMUNITY_DELIVERY_SECRET)`. The
  endpoint and the metadata `GET` are admin-only and scoped to the admin's own
  university; the UGC public key is read from the seeded `staff` row with no
  university.
- `POST /api/enroll` now returns `communityKey` (base64 raw AES-256) instead of
  the old `communityKeyWrapped`, because the M044 UGC-wrapped copy cannot be
  opened by a student. `EnrollmentService` unwraps the delivery copy at
  enrollment time. When `COMMUNITY_DELIVERY_SECRET` is unset (tests, a server
  without demo keys) enrollment still succeeds and `communityKey` is `null`.
  This replaces the M029/M052 placeholder noted earlier; complaint payload
  reading itself remains M060/M067 work, and the M065 server test verifies the
  delivered key opens a sealed payload.
- The academic year label uses a July boundary (`July 2026 -> 2026/2027`) and is
  recorded by the server when the key is created, alongside an ISO creation
  timestamp in the new `community_key_created_at` and
  `community_key_academic_year` columns. Creating another key replaces the
  current one; the UI warns that a backup of the previous key is needed if older
  complaints must stay readable. The browser keeps its encrypted backup in the
  `usafe-university` IndexedDB database under `communityKeyBackup:<id>` and can
  re-download it.
- M065 API shape: `GET /api/university/:id/community-key` returns
  `ugcPublicKeyJwk` as the stored JSON text because the admin screen parses it
  before wrapping, while `GET /api/ugc/public-key` returns the parsed JWK object
  used by the student submission pipeline. Both routes read the same single
  `getUgcPublicKeyJwk` helper. `npm run seed:keys` now also backfills
  `community_key_created_at` and `community_key_academic_year` so a seeded key is
  shown as current on the M065 screen.
- M039: the filing year-month is now enforced server-side and uses **UTC**
  everywhere (`formatYearMonth` in the submission pipeline,
  `countFilingsInMonth` for the local slots display, and the mock ledger's
  current-month check). A proof context such as `file|1999-01|0` is rejected.
  This keeps the browser's period identical to the server's even on a local
  month boundary.
- M069: registrar counts are served as aggregates only and refreshed by the
  roster page every 2.5 seconds. This keeps individual enrollment state out of
  the UI and API; M072 separately uses SSE for complaint notifications.
- M050/M063: Mesh's `BrowserWallet.getInstalledWallets()` returns both the
  stable CIP-30 `id` and a display `name`; Lace's display name is `Lace`, so
  detection uses `id === 'lace'`. Mesh's `BrowserWallet.signData` signature is
  `signData(payload, address?)`; the shared university module now calls it in
  that order so the CIP-8 challenge, not the address, is the signed payload.
- M049: the onboarding privacy notice now matches specification section 7.3 and
  the M062 help page: the university and UGC can read complaint text and
  evidence, other students can read text only, staff-involved details are
  UGC-only, and no complaint/support/wallet action is linked to the student's
  identity. The copy is exported and covered by a unit test.
- M058: image stripping is asynchronous, so the file form keeps a set of
  in-flight strip promises. Submitting disables the button and awaits every
  pending strip before reading `items[].file`; the same promise updates the
  preview, the warning/acknowledgement state and the displayed size. This
  guarantees the pipeline receives the stripped file, never the original
  EXIF/GPS-bearing one.
- Vitest runs with `testTimeout` and `hookTimeout` of 120 seconds, one worker
  and `fileParallelism: false` (`vitest.config.ts`). The crypto suites hash and
  encrypt multi-megabyte buffers; parallel workers and the default 5-second
  timeout were timing out on a loaded machine even though the tests pass in
  isolation. `vitest.config.ts` is excluded from ESLint's type-aware parser
  because it sits outside any workspace tsconfig.
- M060: a normal complaint that carries evidence must have the university's
  registered RSA public key, because every per-file key must be wrapped for the
  university. If the key is missing the `keys` step now throws a clear message
  and no complaint is filed. Complaints without evidence and staff-involved
  complaints (UGC-only wrapping) are unaffected.
- M056: `postSupport` treats only the server's exact
  `support nullifier already used` message as a quiet duplicate. Any other
  non-2xx response (invalid proof, wrong university, malformed context) is a
  normal error, so the UI no longer marks an invalid support as successful.
- M059: the file form attempts to decrypt open community complaints with the
  community key when the student is unlocked and enrolled, caches each text,
  and falls back to the local cache when the key or network is unavailable.
  Finished and UGC-owned complaints never enter the suggestion corpus.
- M033: `/api/events/publish` exists only when `DEV_LOGIN=true`; it is a
  human-test helper, not a production broadcast endpoint. The read-only SSE
  `/api/events` stream remains public and carries only ids and event types.
- M041: `ml_complaints.outcome_locator` stores the off-chain outcome blob
  locator. `updateStatus` accepts an optional locator and falls back to the
  outcome hash, so M068 can pass the sealed blob hash either way.
- M008/M009: `DB_PATH` is accepted as an alias for `DATABASE_PATH`, and the
  migration sequence is now 001–007 (the previous duplicate 005 files are
  005_community_key_meta, 006_complaint_sequence and 007_outcome_locator).
- M060 retry: after a lost response, the retry looks for the same sealed
  payload hash in the public university complaint list and reuses that id.
  It only tries slot 1 when the used slot belongs to a different filing.
- Blob size: `MAX_BLOB_SIZE` is 26 MB, one megabyte above the 25 MB plaintext
  evidence limit, so encrypted framing/IV/tag overhead cannot reject a valid
  maximum-size file.
- M070: rollover CSVs are validated completely against the existing hash-only
  roster before any epoch changes; one invalid row stops the operation so a
  typo cannot silently exclude a continuing student. Re-enrollment reuses the
  existing OTP flow and wallet-derived secret rather than linking a commitment
  to a roster identity, preserving the no-identity-pairing rule.
- M071: a semester is a UTC calendar half-year (January–June or July–December).
  Re-issue stores the last timestamp on the hashed roster entry and refuses a
  second request in that semester. It clears roster eligibility for enrollment
  only; the previous anonymous leaf is not revoked or linked to the roster.
- M072: the dashboard consumes the public type/id-only SSE stream, then reloads
  its staff-scoped complaint list before showing an alert. EventSource handles
  reconnects; each reconnect also reconciles a fresh snapshot to catch events
  missed while offline. Sound is optional, session-scoped, and generated with
  the browser Web Audio API.
- M073: UGC officers share the existing passphrase-protected `.dev-keys/ugc.json`
  backup in a separate `usafe-ugc` IndexedDB namespace. Each portal keeps its
  own sessionStorage key; the UGC key is loaded in memory per tab and must be
  unlocked again after refresh.
- M074: mock-mode UGC approval signatures are HMAC-SHA256 values over
  `ugc-action-v1|actionId|kind|payloadJson|officerId`, keyed with
  `UGC_ACTION_SECRET` (falling back to `EMAIL_HASH_SALT` when unset). The server
  creates them on approval; the client never sees the key. This is an
  interactive stand-in, not a real signature, and M117 replaces it with CIP-30
  `signData` verification against each officer's registered key hash.
  Proposing records the proposer's signature as the first approval, so one
  more distinct officer executes the action (the Human test 7 flow); no single
  officer can ever execute one. The primary key on `(action_id, officer_id)`
  makes a repeated approval a no-op. The threshold is
  `UGC_ACTION_APPROVALS_REQUIRED` (default 2).
- M074: `register_university` derives a URL-safe university id from the name and
  appends `-2`, `-3`, … on collision. The approved registrar email stays in the
  action's `payload_json` as the contact for the new university; it is not
  paired with any student, commitment or complaint.
- M075: rejecting a pending UGC action takes one officer and is final; the
  action executes nothing and later approvals cannot revive it. Approving still
  needs `UGC_ACTION_APPROVALS_REQUIRED` distinct officers. The rejecting
  officer's id is kept in the action's `result_json`.
- M075: suspension is enforced where new state is created:
  `EnrollmentService.enroll` and `MockLedger.prepareEnrollment` refuse new
  enrollments, and `MockLedger.fileComplaint` refuses new complaints. The public
  university list still includes suspended universities with their status;
  the student onboarding list keeps only active ones.
- M075: the UGC portal adds `/universities` and `/actions`. They only need an
  officer session, not the shared UGC decryption key; the key remains required
  for reading complaint contents on the dashboard.
- M076: the national summary lives behind a new UGC-only route
  `GET /api/ugc/summary` backed by `MockLedger.getNationalSummary()` (route
  guarded by the M074 `requireUgcOfficer` hook plus the null-university
  check). Exact per-university rows (complaints, pending, finished, overdue,
  supporters total) and exact national status counts are acceptable there
  because UGC viewers already receive exact per-university totals and exact
  global totals from `getStats` (M046); the category breakdown stays bucketed
  through the same `protectBreakdown` helper. "Time to first action" is the
  earliest `ml_history` row with actor `university` or `ugc` minus the
  complaint's `created_at`, averaged over complaints that have one (filing
  rows are actor `student` and deadline escalations are actor `system`, so
  neither counts); `null` means no staff action has happened yet.
- M076: the two charts are hand-written inline SVG built from pure geometry
  functions in `apps/web/src/ugc/charts.ts` (no chart library). All label text
  is XML-escaped, each rect carries an `aria-label`, and bar labels are
  truncated for 375px screens. The UGC dashboard route `/` now shows the
  summary without requiring the decryption key (aggregates only); the M060
  shared complaint overview stays reachable at `/complaints` (key required)
  until M077 replaces it with the full all-complaints list.
- M077: the all-complaints list reuses the public `GET /api/complaints` with
  the UGC officer token (no new server route): a null-university staff token
  already resolves to the `ugc` viewer and receives every complaint
  unredacted, and the public `GET /api/universities` supplies the university
  names. Filtering, sorting, pinning and 25-row pagination run in the browser
  (mirroring the M066 university dashboard) rather than extending
  `ListComplaintsFilter`, because the UGC viewer already downloads the entire
  national list. University names are never sent back to the server; the
  client maps `universityId` to a name locally.
- M077: pins are defined in `apps/web/src/ugc/complaintsView.ts` — a complaint
  is pinned when it is escalated, urgent, or UGC-owned (staff-involved). Each
  group is sorted by the chosen order and the pinned group is placed before
  the rest, so pins stay at the top under every sort. The support column
  shows a "Reached N" marker (SUPPORT_ALERT_THRESHOLD) purely as an
  informational badge; M118 turns it into a real alert with an `alerted`
  flag. The list needs no decryption key: rows carry only record fields,
  never complaint text.
- M078: the UGC reads complaint payloads through a new officer-only route
  `GET /api/ugc/universities/:id/community-key` that serves the stored
  `community_key_wrapped_for_ugc` base64 copy. The server can never unwrap
  it; the browser unwraps with the shared UGC private key
  (`apps/web/src/ugc/payloadOpen.ts`). UGC-owned complaints skip that route
  entirely and recover the per-complaint AES key from the envelope's
  `sealedKeyWrapped`. `openUgcComplaintPayload` returns the unwrapped
  community key for normal complaints so the outcome message (sealed with
  the community key, M068) reuses it; a UGC-only outcome that cannot be
  opened falls back to the plain "Outcome recorded." note (M080 defines the
  dual-sealed outcome).
- M078: evidence per-file keys use `wrappedKeys.ugc`, which the manifest
  always carries — including on staff-involved complaints where the
  university copy is absent — so the UGC detail page reuses the M067
  evidence helpers (`university/evidenceCrypto.ts`) unchanged, with the UGC
  private key and the same "Integrity verified" tick. The escalation reason
  is rendered from the record (deadline lapsed, pinned on the list); the
  UGC notes section shows an empty state until the M079 flow records notes.
  The M077 list rows now link to `#/complaints/:id`, and the detail route
  requires the shared UGC key because it decrypts content.


- M067: the university detail page reads the `SealedEnvelope` written by the
  submission pipeline (hex IV and `kind`) through `openCommunityEnvelope`, not
  the older base64-IV `parseSealedPayloadBlob` outcome helper. Evidence uses the
  real manifest (`hash`, `wrappedKeys.university`, `size`) and the `USF1` frame;
  the encrypted blob hash, decrypted size and GCM tags are checked before the
  green integrity tick.
- M057: the optional accused-person details field is shown on every complaint,
  not only when the staff-involved box is ticked. The value is sealed in the
  complaint payload and never appears on the ledger.
- Tooling: root scripts that run `tsx` against SQLite (`seed:keys`, `demo:cli`,
  `try:forge`, `try:duplicate`, `try:expire-grace`) switch to Node 20 with the
  same nvm wrapper as `dev`, `test` and `check`. Empty `DATABASE_PATH`/`DB_PATH`
  values are treated as unset, so `seed:keys` uses `server/data/usafe.db`.

## Group 9: Midnight / Compact (M095 to M110)

- **Compact compiler:** `@openzeppelin/compact-cli` ^0.3.1 (devDependency of
  `contracts/compact`), which wraps the upstream `compactc` binary. The
  `compactc` v0.37.0 binary (Compact language 0.29.0, Compact runtime 0.22.0,
  Midnight ledger 9) is fetched at build time via the CLI's `fetch-compactc`
  command into `contracts/compact/node_modules/@midnight-ntwrk/midnight-js-compact/managed/0.37.0/`
  and exposed on PATH as `compact` for `npm run compact:build`.
- **Invocation deviation:** the current `compactc` is invoked as
  `compact <source-pathname> <target-directory-pathname>` (no `compile`
  subcommand), contrary to some older public examples that use `compact compile`.
- **Compact runtime:** `@midnight-ntwrk/compact-runtime` ^0.22.0. Its v0.22.0
  API is lower-level than the published Compact examples (which target a newer
  runtime): there is no high-level `Contract` class in the runtime itself; the
  `Contract` class, `ledger()`, `ImpureCircuits`, etc. are generated by the
  compiler into `managed/<contract>/contract/index.js`. `createCircuitContext`
  takes an object argument `{ circuitId, contractAddress,
  coinPublicKeyOrZswapState, contractState, privateState, ... }`.
- **Midnight JS SDK (v6.0.0, hoisted to root node_modules):**
  `@midnightntwrk/midnight-js`, `-contracts`, `-compact`,
  `-indexer-public-data-provider`, `-http-client-proof-provider`,
  `-node-zk-config-provider`; `@midnight-ntwrk/midnight-js-network-id`;
  `@midnightntwrk/compact-js` (local execution / test harness).
- **Compact source:** `.compact` files under `contracts/compact/src/`
  (e.g. `counter.compact`); `npm run compact:build` compiles
  `contracts/compact/src/counter.compact` into
  `packages/chain/src/midnight/managed/counter/`. Generated `managed/`
  directories are git-ignored build output.
- **Contract language:** uses `pragma language_version >= 0.20;`,
  `import CompactStandardLibrary;`, `export ledger <name>: Counter;` and
  `export circuit <name>(): [] { ... }` (Compact language 0.29.0).

- **M098 hash compatibility:** Compact's `sha256` is not exported as a callable
  function by `@midnight-ntwrk/compact-runtime` v0.22.0, so commitments and
  nullifiers use `keccak256` instead (exported by both the Compact language and
  the v0.22.0 runtime, 32-byte digest). `MidnightHashAdapter` in
  `packages/crypto/src/midnightHash.ts` implements `HashAdapter` over
  `keccak256(new CompactTypeBytes(len), data)` with the same 8-byte big-endian
  length-prefix layout as `Sha256Adapter`. A `keccak256M098` Compact circuit
  (`contracts/compact/src/hash-test.compact`) hashes fixed vectors, and a
  vitest test asserts the adapter and circuit digests match.

- **M099 witness abstraction:** `buildWitness(universityId, commitment)` was
  added to `LedgerAdapter` (`packages/chain/src/ledger.ts`) and to the server's
  `ComplaintLedger` (`server/src/services/ledger.ts`), implemented by
  `MockLedger` (path in the university's current tree) and exposed through a
  new `GET /api/universities/:id/witness?commitment=` route. The student
  portal's `refreshCredential` now fetches this witness instead of downloading
  all leaves and building the path locally, so the leaf index is never sent as
  a separate proof field. `computeCredential` is retained (and unit-tested) as
  the pure local path-building helper.

- **M100 authority circuits:** `contracts/compact/src/authority.compact`
  implements pure authority-check circuits
  (`checkAuthority`, `registerUniversity`, `setCeiling`, `suspendUniversity`,
  `reinstateUniversity`) where each returns
  `keccak256(secret witness) == expectedKey`, so a wrong secret key is
  rejected. Compact v0.29 has no generic `State<T>` ledger type (only specific
  types such as `Counter`), so the expected authority key is modelled as a
  circuit input parameter rather than read from on-chain state; the
  state-modifying effects are applied by the caller once the check passes.
  Circuits are directly callable through the generated `pureCircuits` bindings
  and tested with a simulator test in
  `packages/chain/src/midnight/authority.test.ts`.

- **M101 enrollment circuit:** `contracts/compact/src/enrollment.compact`
  implements `canEnrollStudent` (registrar authority + active + `memberCount <
  ceiling` + no duplicate leaf) and `epochValidUntil(now)=now+1209600`.
  Tests cover the ceiling, a suspended university, a duplicate leaf, a wrong
  registrar key and the grace deadline. `++` byte concatenation and top-level
  `const` are not supported in Compact v0.29, so `enrollmentLeaf` /
  `startEpoch` state effects are applied by the caller.

- **M102 file-complaint circuit:** `contracts/compact/src/file-complaint.compact`
  implements `canFileComplaint(membershipValid, epochCurrent, epochWithinGrace,
  nullifierUnused)` and `normalDeadline`/`urgentDeadline` (now + 7 days / 24 h).
  Tests cover a reused nullifier, an unknown root, an expired epoch and a valid
  filing. The private witnesses (secret, Merkle path, leaf index) are verified
  off-circuit and only the combined result plus public record fields reach the
  ledger; the caller applies the state change.

- **M103 support circuit:** `contracts/compact/src/support.compact` implements
  `canSupportComplaint(membershipValid, nullifierUnused, universityMatches)`.
  Tests cover a valid support, a second support with the same secret (reused
  nullifier) and a supporter from another university. The caller increments
  `supportCount` atomically once the check passes.

- **M104 status circuit:** `contracts/compact/src/status.compact` implements
  `canUpdateStatus(currentStatus, newStatus, hasOutcome, authorityOk)`
  (forward-only `newStatus == currentStatus + 1`, finished needs an outcome,
  owner authority) and `nextHistoryIndex` (append-only status-change counter).
  Tests cover skipping a state, moving backwards, finishing without an outcome
  and the wrong authority. Statuses are `Uint<8>` (0/1/2).

- **M105 escalation/reopen circuits:** `contracts/compact/src/escalation.compact`
  implements `canMarkEscalated(isNotStarted, now, deadline, alreadyEscalated)`
  (anyone may escalate after the deadline, once) and
  `canReopen(authorityOk, isFinished, alreadyReopened)` (UGC authority only).
  Tests cover escalating before/after the deadline, escalating twice, and the
  reopen authority.

- **M106 contract test suite:** the `packages/chain/src/midnight/*.test.ts`
  files provide 40 simulator tests across every circuit (counter, hash,
  authority, enrollment, file-complaint, support, status, escalation) plus a
  full lifecycle test (`lifecycle.test.ts`: register, enroll five, file, support
  four times, pending, finished, reopen). `npm run test:compact`
  (`vitest run packages/chain/src/midnight`) is invoked by `npm run check`.

- **M108 shared contract suite + MidnightLedger:** the generic
  `packages/chain/src/__contract__/ledger.contract.test.ts` suite exercises
  enroll / leaves / roots / witness / duplicate rejection / empty stats against
  any `LedgerAdapter`. It runs against `MockLedger` (via `mockContext.ts`) in
  every `npm run check`, and against `MidnightLedger` only when
  `RUN_CHAIN_TESTS=1`. `packages/chain/src/midnight/ledger.ts` provides the
  `MidnightLedger` adapter (satisfies the full `LedgerAdapter` interface; live
  indexer reads and circuit writes are reported as not wired until the funded
  testnet environment is configured — the same blocker as M107).

- **M109 relay submission:** `server/src/services/relay.ts` +
  `POST /api/relay/submit` accept a student-proven transaction and submit it
  fee-balanced with the sponsor wallet, returning a transaction hash. The
  student wallet never pays or signs. The relay validates input, reports 503
  when the sponsor/testnet is not configured, and never logs the body, IP
  address or identifiers (the privacy lint enforces this). Third-party fee
  balancing is the intended path; if the Midnight SDK cannot balance a
  student-proven transaction on behalf of another wallet, the fallback is to
  fund a fresh throwaway wallet per action from the sponsor so wallet addresses
  cannot be linked across actions. Live on-chain verification is blocked on the
  funded testnet setup (docs/BLOCKERS.md).

- **M110 indexer events to SSE:** `server/src/services/indexerEvents.ts`
  translates indexer state changes into the shared id/type-only SSE events
  (`complaint.created`, `complaint.supported`, `complaint.status`,
  `complaint.escalated`), coalesces bursts of duplicate changes within a
  debounce window, and wires a subscription to the bridge via
  `startIndexerEventBridge`. Translation and debouncing are unit-tested without
  a chain. The live indexer subscription (WebSocket/HTTP via the Midnight SDK)
  and the "complaint appears in all portals within 10 seconds" check need the
  funded testnet environment (docs/BLOCKERS.md).

## Group 8: Cardano / Aiken (M081 to M094)

- M081 uses `@meshsdk/core` 1.9.2 (declared `^1.9.1`, already used for CIP-8).
  `BlockfrostProvider(projectId | baseUrl)` and `KoiosProvider('preprod', token?)`
  are the real constructors. `KoiosProvider` in this version has `get()` but no
  `fetchLatestBlock`, so the ping script calls `get('tip')` and maps
  `hash`, `abs_slot`, `epoch_no` and `block_no`. Hosted blockfrost.io stopped
  taking new sign-ups on 2026-12-01, so the default provider is public Koios
  preprod when `BLOCKFROST_KEY` and `BLOCKFROST_URL` are empty.
  `MeshWallet` with `networkId: 0` and `key: { type: 'mnemonic', words }` derives
  CIP-1852 account 0 / address 0, which is the first Lace receive address.
  The mnemonic is read from `server/.env` then the root `.env` and is never logged.
- M082: Aiken toolchain installed via `aikup` `0.0.11` (`aiken v1.1.24+bacbeb3`),
  project `usafe/aiken` initialized in `contracts/aiken` targeting `plutus = "v3"`,
  with `aiken-lang/stdlib` pinned at `v4.0.0` in `contracts/aiken/aiken.toml`
  and `contracts/aiken/aiken.lock`. Root script `npm run aiken:check` runs
  `aiken check contracts/aiken`.
- M084: `scripts/make-ugc-multisig.ts` uses Mesh `resolveNativeScriptHash` and
  `serializeNativeScript(script, undefined, 0)` (preprod `networkId = 0`,
  since `resolveNativeScriptAddress` is marked deprecated in `@meshsdk/core`)
  to build the 2-of-3 `atLeast` native script and write `ugcMultisig` into
  `deployments/preprod.json`.
- M090: `packages/chain/src/cardano/blueprint.ts` loads the Aiken blueprint and
  derives the four scripts with the real `@meshsdk/core` 1.9.2 APIs:
  `applyParamsToScript(compiledCode, params)` (default `type: "Mesh"`, so a
  byte-array parameter is a hex string), `resolveScriptHash(appliedCode, "V3")`
  for the 56-hex script hash / policy id, and
  `serializePlutusScript({ code, version: "V3" }, undefined, 0)` for preprod
  script addresses (`resolvePlutusScriptAddress` is deprecated in this
  version). Validator titles are the generated blueprint titles
  `accreditation.accreditation.mint`, `registry.registry.spend`,
  `deadline.deadline.spend` and `certificate.certificate.mint`; the duplicate
  `.else` entries are ignored. Parameter order is accreditation first
  (multisig hash), then registry (multisig hash, accreditation policy id);
  deadline takes none and certificate takes the multisig hash.
- M090: `plutus.json` stays a git-ignored Aiken build artifact. Root
  `npm run aiken:build` runs `aiken build` inside `contracts/aiken` and is
  inserted into `npm run check` before `npm run test`, so the blueprint tests
  always see a fresh file. A clean checkout must also have the generated
  Compact bindings (`npm run compact:build`) before typecheck, as before.
- M090: the web bundle must never pull Mesh or Node file access, so
  `blueprint.ts` is exposed only through the new `@usafe/chain/cardano`
  subpath export (`packages/chain/src/cardano/index.ts`); the package root
  re-exports nothing from `cardano/` except the existing `types`.
- M091: transaction builders live in packages/chain/src/cardano/tx.ts with one
  responsibility per file: tx.common.ts (validation, UTxO/asset helpers,
  typed TxBuildError), tx.registry.ts, tx.deadline.ts,
  tx.certificate.ts and tx.anchor.ts. They are re-exported from
  packages/chain/src/cardano/index.ts only (not from the package root), so the
  web bundle still never imports Mesh or Node file access.
- M091: builders only build and return the unsigned transaction hex; no
  builder signs or submits. Signing/submission is left to the M092 sponsor
  wallet service.
- M091: builder construction is shared via createBuilder(ctx) with an
  injected fetcher/evaluator (tests pass `evaluator: null` so fixed redeemers
  are used and script evaluation is skipped; params come from
  DEFAULT_PROTOCOL_PARAMETERS). Mesh 1.9.2 ships `OfflineFetcher`
  (@meshsdk/provider, re-exported by @meshsdk/core) and it is sufficient for
  offline tests.
- M091: real Mesh 1.9.2 APIs used: MeshTxBuilder (marked deprecated in favor
  of TxBuilder but usable; chainable txIn/txOut/mintPlutusScriptV3/
  mintRedeemerValue/spendingPlutusScriptV3/txOutInlineDatumValue/
  txInRedeemerValue/requiredSignerHash/txInCollateral/changeAddress/
  selectUtxosFrom/invalidBefore/metadataValue/complete), OfflineFetcher,
  DEFAULT_PROTOCOL_PARAMETERS, serializeNativeScript, slotToBeginUnixTime,
  unixTimeToEnclosingSlot, pubKeyAddress + serializeAddressObj for bech32
  address fixtures. Mesh differences: the `cst` namespace re-export cannot be
  resolved by typescript-eslint (unsafe-* rules), so blake2b digests are
  computed through a pinned signature adapter in tx.common.ts and bech32
  address fixtures use the top-level pubKeyAddress/serializeAddressObj.
- M091: `invalidBefore` sets an inclusive lower bound, and
  `interval.is_entirely_after` needs a strictly later timestamp, so
  preprodSlotAfter returns the slot after the one containing the deadline.
- M091: anchor metadata under label 8433 holds only a record type string and a
  32-byte hash as 64 hex characters (record type is capped at 64 UTF-8
  bytes). Label is ANCHOR_METADATA_LABEL = 8433.
- M092: the sponsor service is built from the config (`SPONSOR_MNEMONIC`) and
  returns null when it is empty, so the server starts in mock mode without a
  sponsor. Wallet/provider construction mirrors scripts/cardano-ping.ts
  (MeshWallet with networkId 0 and key type 'mnemonic', provider from
  selectProvider/createProvider). `sponsorSubmit` signs with
  wallet.signTx(unsignedTx) then submits the signed tx with
  provider.submitTx, returning the tx hash.
- M092: pure helpers (selectProvider, parseMnemonic, formatAda, safeError)
  are imported from scripts/cardano-ping.ts rather than duplicated.
  safeError scrubs provider tokens (Bearer ...) and never echoes the mnemonic.
- M092: the low-balance warning uses SPONSOR_LOW_BALANCE_ADA
  (packages/shared/src/constants.ts, default 500, env overridable) and is
  throttled to once per 5 minutes via an in-memory timestamp.
- M092: the /api/admin/sponsor route (requireStaff(["admin"])) returns
  {address, lovelace, ada}; a missing sponsor answers 503. The route uses
  the sponsor service through buildApp's dependency injection (optional
  sponsorService parameter).
- M093: anchor hash encoding: `filingAnchorHash(complaintId, payloadHash)` =
  `Sha256Adapter.hash('usafe/anchor/filing', utf8(complaintId), payloadHashBytes)`
  and `statusAnchorHash(complaintId, status, historyIndex)` =
  `Sha256Adapter.hash('usafe/anchor/status', utf8(complaintId), utf8(status), historyIndexBytes)`
  where historyIndex is 8-byte big-endian. Both outputs are 32 bytes / 64 hex.
- M093: the anchors table stores hashes only; `last_error` is redacted (Bearer
  tokens, SPONSOR_MNEMONIC= lines) and truncated to 300 characters.
- M093: exponential backoff is `next_attempt_at = now + base * 2^attempts`
  with `base = ANCHOR_BACKOFF_BASE_SECONDS` (default 60); `createAnchorRepository`
  takes an injectable clock for tests.
- M093: the worker confirms a submitted anchor only when
  `ANCHOR_REQUIRED_CONFIRMATIONS` (default 2) confirmations are reported; the
  loop interval is unref'd so it never keeps the process alive.
- M094: `scripts/deploy-cardano.ts` (`npm run deploy:cardano`, Node-20 nvm wrapper like `deploy:midnight`) is idempotent and refuses to run unless `CARDANO_NETWORK` is preprod. Order: `aiken build` (via `npm run aiken:build`), officer dev keys, UGC multisig info, script bindings, then live minting when a sponsor wallet is configured.
- M094: officer demo mnemonics are stored as a JSON array of 24-word strings in git-ignored `.dev-keys/ugc-officers.json` (generated only when missing). Mesh 1.9.2 has no `MeshWallet.brew()`; mnemonic generation uses `AppWallet.brew()` from `@meshsdk/wallet` (returns `string[]`). Payment key hashes are derived with `new MeshWallet({networkId:0,key:{type:'mnemonic',words}}).getUsedAddress().toBech32()` then `deserializeAddress(...).pubKeyHash` (confirmed Mesh 1.9.2 API). Public hashes only are written to `deployments/ugc-officers.json` (`{keyHashes:[...]}`) when missing; if it exists with different hashes than the local dev keys, the script stops with a clear error and does not overwrite.
- M094: per university mint builds `registerUniversity` (M091) with `universityId` = UTF-8 id hex, `nameHash` = plain SHA-256 hex of the university name (`node:crypto`, never the plain name on chain), `enrollmentCeiling` from the DB row or `1000000` default when missing/zero, and `registrarAddress` = sponsor address for the demo (real registrar wallets are later work). The multisig witness UTxO is funded by sending 5 ADA from the sponsor to the multisig address when none exists. Mint signing: two officer wallets sign with `signTx(tx, true)` (partial vkey witnesses) then the sponsor co-signs with `signTx(tx, true)` as fee payer, then `submitTx`; the tx hash is recorded into `deployments/preprod.json` immediately after submit before confirmation waiting. Re-runs skip any university with a recorded `mintTxHash` and skip an existing funded multisig UTxO.
- M094: the script writes planned university records (null `mintTxHash`) and script bindings into `deployments/preprod.json` via targeted merge (existing keys preserved). Live minting is skipped with a clear message when `SPONSOR_MNEMONIC` is not configured; offline pure-logic tests cover planning, merge, idempotent re-run, dev/public hash mismatch rejection, and secret-field absence.
- M094: `cardano:smoke` (Human test 8, roadmap steps 6-7) is not assigned to any M-number; it is intentionally not built here.
- M111: `createLedger()` lives in `@usafe/chain` and returns `MockLedger` for
  `mode: 'mock'` (db + publish) or `MidnightLedger` for `mode: 'testnet'`
  (Midnight node/indexer/proof/contract config). `server/src/index.ts` selects
  the mode from `CHAIN_MODE`; mock-only DB escalation is started only in mock
  mode because it mutates `ml_*` tables. `/api/health` reports `mode`,
  `midnight` (configured/indexer/node/proofServer/contract/sponsor config),
  `cardano` (provider status + sponsor address/balance when configured) and
  `sponsorBalances`. Midnight indexer status is a 3 s GraphQL `__typename`
  probe when configured; Midnight sponsor balance is `null` until a live
  Midnight wallet balance path is wired. The shared web frame banner shows
  `MOCK MODE: anonymity is simulated` or `TESTNET: connected to real chains`
  based on `/api/health`.
- M112: the student portal reads chain mode from `/api/health` (cached) and
  calls `setHashAdapter(MidnightHashAdapter)` before computing any commitment in
  testnet mode; mock mode uses `Sha256Adapter`. `buildSupportProof` /
  `buildFileProof` dispatch by mode. The testnet dispatch is a single hook
  point (`apps/web/src/student/proofTestnet.ts`) for the M109 browser proving
  flow (proof server + relay submit). Browser Midnight SDK proving is not wired
  in this environment (no funded testnet / no browser SDK integration), so the
  testnet hook fails with a clear message while mock mode remains unchanged.
  Students enrolled in mock mode are NOT migrated to testnet: their commitments
  were computed with SHA-256 and their receipts/roots belong to the mock DB, so
  they must re-enroll on a fresh testnet deployment.
- M113: a Midnight authority secret is a random 32-byte value generated in the
  browser; its public key is `keccak256(secret)` (Compact runtime, matching the
  M100 authority circuit). The secret is stored only as a passphrase-encrypted
  SecureStore backup (`authorityKeyBackup:*`) in IndexedDB; the server stores
  only the 32-byte hex public key on `staff.authority_public_key` via
  `PUT /api/admin/staff/:id/authority-key` (admin-only). University/UGC key
  setup pages expose the one-time "Authority key (Midnight)" link/generate
  flow. Real on-chain registration/calls remain blocked by unfunded Midnight
  testnet wiring; mock-mode role enforcement remains the source of status
  permissions.
- M114: filing and status routes enqueue domain-separated anchor hashes via
  `createAnchorHooks` + `createAnchorRepository` (M093). On-chain deadline UTxO
  lock and markOverdue/closeDeadline transactions are not submitted here because
  they require deployed Cardano scripts, a funded sponsor, and live UTxO
  selection; the hook points exist and are no-ops when unconfigured.
- M115: reconciliation computes expected filing/status anchor hashes from
  `ml_complaints` and `ml_history` (rowid order) and compares them to the
  `anchors` table. It reports missing, delayed (>5 min, not confirmed), and
  mismatching anchor rows; it never auto-fixes. Runs every 5 minutes in the
  server and on demand via `npm run reconcile` / `GET /api/admin/reconcile`.
- M093 repair: removed fake anchor UTxO/zero-confirmation wiring from server
  startup. Anchor worker now fetches real sponsor UTxOs via
  `SponsorService.getUtxos()` and checks confirmations via
  `SponsorService.getConfirmations()` (best-effort provider `fetchTxInfo`,
  falls back to 0). Live anchor confirmation still requires funded preprod
  sponsor and a provider that reports tx confirmations.

## M114 - Cardano deadline anchoring hooks

- Reused existing `@usafe/chain/cardano` M091 builders confirmed in source:
  `lockDeadline`, `markOverdue`, `closeDeadline` (`packages/chain/src/cardano/tx.deadline.ts`)
  and `buildScripts`/`readUgcMultisigHash` (`packages/chain/src/cardano/blueprint.ts`).
  No new Mesh/Midnight API names were invented.
- Migration `015_anchor_deadline_kinds.sql` rebuilds `anchors` to extend the
  `kind` CHECK to `deadline_lock|deadline_overdue|deadline_close` (SQLite cannot
  alter CHECK) while copying all existing rows and preserving the unique
  `(kind, ref_hash)` index.
- Added `deadline_utxos` table keyed by complaint reference hash (64-hex
  filing anchor ref) with `deadline_ms`, `closer_key_hash` (56-hex), `tx_hash`,
  `output_index`, `state`, timestamps. Values are hashes/public key hash/public
  timing only; no plaintext, no emails, no complaint ids.
- Hooks enqueue only (`createAnchorHooks`), wrapped in try/catch with no
  identifiers logged; queue/DB failures never fail student actions.
  `ANCHOR_HOOKS=0` disables hook enqueueing (empty in `.env.example`).
- `onComplaintFiled` enqueues `filing` + `deadline_lock` and upserts pending
  deadline UTxO metadata when `deadlineAt` and closer key hash are available.
  `onStatusChanged` enqueues one status anchor per change. `onEscalated`
  enqueues `deadline_overdue` with `next_attempt_at` at the deadline instant.
  `onFinished` enqueues `deadline_close`.
- Escalation hook is wired in `services/escalation.ts` via an optional callback
  passed from `index.ts` (mock escalation path); finish hook is called from the
  status route in `app.ts`. Filing hook now reads `deadline_at` from the mock
  complaint row so the deadline datum is available.
- Anchor worker enforces one in-flight transaction at a time (confirms submitted
  first; skips new submission while any anchor is `submitted`) to avoid UTxO
  selection races. It supports build results with `outputIndex` and optional
  `onSubmitted`/`onFailed` bookkeeping for `deadline_utxos` state.
- Live Cardano deadline tx build in `index.ts` is best-effort/wired for real
  deployment (loads scripts from `deployments/preprod.json` + blueprint and uses
  M091 builders). It remains blocked for live explorer confirmation until a
  funded sponsor wallet and finished `deploy:cardano` provide real script/UTxO
  context.

## M116 - Pending/failure states for write actions

- Added `WRITE_TIMEOUT_SECONDS` (default 180, env-overridable) to
  `packages/shared/src/constants.ts`; `apps/web/src/ui/actionStatus.ts` uses it
  as the default timeout.
- Wired `createActionStatus` into student support (`student/detail.ts`),
  student filing flow (`student/file-complaint.ts`), and UGC approval decisions
  (`ugc/actions.ts`) to show Submitted / Confirmed / Failed / Timeout with Retry.
- Support retry reuses the same prepared proof object (same derived nullifier);
  `DuplicateSupportError` / reused-nullifier-after-success is rendered as
  Confirmed (not an error). Filing retry reuses the same `SubmissionPipeline`
  instance (cached encrypted blobs/uploads/payload and same slot/nullifier
  derivation path); pipeline already detects a lost-success by payload hash.
- Student actions remain login-free; no nullifier/commitment is logged or shown.
- Remaining portal write actions (roster import/rollover/reissue, community key
  creation, university/UGC status-change modals, note/reopen, enrollment UI
  calls) still need the same actionStatus wrapping; the literal proof-server-
  mid-action check remains blocked on a real proof server.

## M117 - Real UGC multi-signature approvals

- Verified Mesh APIs in installed types before use:
  - `checkSignature(data, {key, signature}, address?)` and `signData(data, signer)` /
    `resolvePaymentKeyHash(bech32)` from `@meshsdk/core` / `@meshsdk/core-cst`
    (`node_modules/@meshsdk/core-cst/dist/index.d.ts`: `checkSignature` returns
    `Promise<boolean>`, `signData` takes `(data, signer: {address, key})`, `resolvePaymentKeyHash` takes bech32).
  - `MeshWallet` supports `new MeshWallet({networkId, key:{type:'mnemonic',words}})`,
    `init()`, `getChangeAddress()`, `signData(payload, address?)` (used for real
    ed25519 CIP-8 signatures in offline tests/dev vectors).
  - Partial signing/witness merge APIs exist (`MeshWallet.signTx` partial, core-cst
    `addVKeyWitnessSetToTransaction`), but live tx merge/submit is left behind a
    tested seam because funded preprod multisig UTxO + deployed scripts are required.
- Phase (a) approval: officer signs canonical message
  `usafe:ugc-action:v1|<kind>|<sha256(canonicalPayloadJson)>|<expiresAt>` via
  CIP-8 signData. Server verifies with `checkSignature` against the officer
  staff address and checks `resolvePaymentKeyHash(address)` is in registered
  officer key hashes (`deployments/preprod.json` ugcMultisig.keyHashes; dev/test
  fallback derives allowed hashes from registered UGC officer staff addresses
  when no deployment file exists). Rejects non-officer, invalid signature,
  replay/duplicate (same officer), and expired actions.
- Phase (b) transaction: after two distinct valid approvals, mock mode executes
  the existing mock action (register/suspend/set_ceiling) so mock keeps working.
  Real mode transitions to `awaiting_tx_signatures` and stores unsigned tx from
  an injected builder; `submitUgcTxSignature` records officer witness sets and
  only calls merge+submit after the required distinct approvals' witnesses exist
  (tested with fake provider). No officer private keys stored.
- HTTP surface kept (`/api/ugc/actions`, propose/approve/reject) with minimal
  body extension (`approvalSignature`, optional `expiresAt`); web UGC approval
  calls CIP-30 `signData` when a wallet is available.
- UGC_ACTION_SECRET remains in config for compatibility but is no longer used by
  the UGC approval verification path.

## TOOLING - cardano:smoke (Human test 8)

- Verified Mesh/script APIs from existing code and installed types before use:
  `MeshWallet` (`getUsedAddress().toBech32()`, `signTx(tx, true)`, `submitTx`),
  `resolvePaymentKeyHash` (`@meshsdk/core`), and M091 builders
  `lockDeadline`/`markOverdue`/`closeDeadline`/`mintCertificate` plus
  `buildScripts` (`@usafe/chain/cardano`). No new Mesh/Midnight API names invented.
- Smoke script (`scripts/cardano-smoke.ts`, `npm run cardano:smoke`) refuses
  unless `CARDANO_NETWORK=preprod` and `deployments/preprod.json` exists. It
  uses sponsor + `.dev-keys/ugc-officers.json` wallets (local signing only) and
  prints only addresses/hashes/tx ids/PASS/FAIL (no mnemonics/keys/signatures/tokens).

## M117-fix - Web build Wasm handling + lazy Midnight load

- Added web dev deps (verified in `apps/web/package.json`): `vite-plugin-wasm@^3.6.0`, `vite-plugin-top-level-await@^1.6.0`.
- `apps/web/vite.config.ts`: added `vite-plugin-wasm` to plugins (handles `.wasm` ESM integration for `@midnight-ntwrk/onchain-runtime-v4` pulled by compact-runtime). Did NOT keep `vite-plugin-top-level-await` in the final config because it failed production build with `@swc/core` `printSync` "missing field `type"`; instead set `build.target = 'es2022'` (supported by the app's Vite/ Rollup target) so top-level await emitted by wasm deps is valid.
- Moved Midnight/WASM-backed exports (`MidnightHashAdapter`, `generateAuthoritySecret`, `authorityPublicKey`, `toHex`, `fromHex`) out of `@usafe/crypto` main entry into new subpath `@usafe/crypto/midnight` (`packages/crypto/src/midnight.ts`, package export `./midnight`). This prevents mock-mode web bundles from eagerly importing compact-runtime WASM.
- Web loads midnight only via dynamic `import('@usafe/crypto/midnight')`: student `ensureProofMode()` when `/api/health` reports `testnet`; university/UGC authority-key generate/load only when the staff member uses the "Link my authority key" step. Mock mode never loads it.

## PROGRESS tidy (M1-M117 status honesty)

- `docs/PROGRESS.md` rewritten to one line per milestone (`Mxxx | status | sentence`) in numeric/grouped order; full pre-tidy history kept verbatim in `docs/PROGRESS_ARCHIVE.md` (owner-authorised full rewrite of PROGRESS.md only).
- Status normalization: `fixed`/`tested` -> `done`; last status wins per milestone; if a milestone had multiple lines the sentence is the original `done` line (or first line if none) and `(later corrections: see docs/PROGRESS_ARCHIVE.md)` is appended.
- Status meaning (documented in file header): `done` = Done-when met; `blocked` = code and offline tests complete, only a human-supplied live step missing; `partial` = something missing that is not only a human-supplied step.
- Overrides applied for honesty: M095, M108, M109, M110 -> `blocked` (live testnet/indexer/relay/contract verification still human-blocked). M020/M050/M062 kept `partial`; M081/M084/M091/M092/M093/M094/M107/M114/M116/M117 kept as-is.
- `TOOLING` entries collapsed by the same one-per-id rule (archive retains both original lines).

## M116 - remaining write-action wrappers

- Wrapped remaining named web write actions with the existing `createActionStatus` pattern (submitted/confirmed/failed/timeout + Retry): university status/outcome, roster import/rollover/reissue, university key registration + authority-key registration; UGC status/outcome, reopen, internal note (sealed once, same blob/hash reused on retry), register-university proposal. Student filing/support and UGC approval were already wrapped.
- Retry keeps the already-prepared payload (same sealed outcome/note blob hash/text, same request body/file text/email). No nullifier/commitment is logged or shown.
- Added a guard test (`apps/web/src/ui/actionStatus.guard.test.ts`) that fails if a new POST/PUT/PATCH/DELETE web call is added outside the allowlisted/wrapped set.
- "Stop the proof server mid-action" remains blocked (needs real proof server); timeout/failure+retry covered by fake-clock/offline tests.

## M117 wiring - tx co-signing and submit (web/server)

- Confirmed Mesh APIs (node_modules): `MeshWallet.signTx(unsignedTx, partialSign?, returnFullTx?)` and `signTxWitnesses(tx, keyHashes?)` in `@meshsdk/wallet` types; `addVKeyWitnessSetToTransaction(txHex, vkeyWitnessSet)` in `@meshsdk/core-cst` (export confirmed). Web uses CIP-30 `signTx(tx, true)` for partial witness; dev fallback uses `MeshWallet` (real ed25519) from a locally provided mnemonic (never sent to server).
- Server stores only unsigned tx hex/hash and witness sets; verifies approver is one of the phase-(a) approving officers and structurally validates witness merge via `addVKeyWitnessSetToTransaction` for real hex txs. Merge = officer witness sets merged + sponsor `signTx`/submit (sponsor key only).
- Real unsigned-tx build uses M091 builders (`registerUniversity` etc.) through `server/src/services/ugcTxBuilder.ts` when deployments/provider/UTxOs exist; fails closed when context missing (live blocked).

## D1 - Docker workflow for Midnight proof server

- Kept pinned image `midnightntwrk/proof-server:8.1.0` and existing compose command/port (127.0.0.1:6300) unchanged; I could not verify the tag/arm64 availability against official Midnight docs in this environment, so no `platform:` was added and the image/tag was not changed. Record/verify against official Midnight proof-server docs before live testnet use.
- `proof:up` uses `docker compose -f infra/proof-server/docker-compose.yml up -d --wait` (confirmed supported by local `docker compose up --help`). Added `proof:logs`, `proof:status`, and `docker:check` (injectable command runner, no Docker required for tests).
- Browser proof-server path: CORS preflight for the proof server image was not verified here, so dev uses a Vite proxy `/proof` -> `PROOF_SERVER_URL` (default `http://127.0.0.1:6300`) and web code has one configurable value `VITE_PROOF_SERVER_URL` (default `/proof`) in `apps/web/src/lib/proofServer.ts`. Production behavior unchanged (no proxy in built static output).
- `/api/health` proofServer now reports reachability (`ok`/`error`/`disabled`/`unconfigured`) via a short TCP probe with a 30s cache (`server/src/services/proofServerStatus.ts`); it never reports URL credentials.

## D2 - Containerised toolchain and Docker hardening (owner-authorised)

- The owner authorised Docker infrastructure changes for this task (Dockerfile,
  compose files, nginx config, .dockerignore, helper scripts and docs) as an
  exception to AGENT.md section 5. No application logic was changed; the only
  application-side edits are `apps/web/vite.config.ts` and
  `scripts/build-compact.sh` as explicitly requested.
- `toolchain` in the root Dockerfile is based on `deps` and pins Aiken v1.1.24
  and Compact `compactc` v0.37.0. Asset names were verified against the GitHub
  release API: `aiken-{x86_64,aarch64}-unknown-linux-musl.tar.gz` with published
  `.sha256` files, and `compactc_v0.37.0_{x86_64,aarch64}-unknown-linux-musl.zip`.
  `TARGETARCH` selects the pair for amd64/arm64 and the build fails for other
  architectures.
- Aiken checksums are the published release checksums. Compact publishes no
  checksum asset, so the pinned SHA-256 values were computed once from the two
  v0.37.0 zips (trust on first use). They are ARGs in the Dockerfile; a changed
  upstream artifact fails the build checksum check.
- The image reuses the Node image's non-root `node` user instead of creating a
  second user. `USER_UID`/`USER_GID` build args (default 1000) adjust that user
  so Linux bind mounts are not root-owned. Non-default GIDs must not collide
  with an existing image group; a collision fails the build loudly.
- `scripts/ensure-generated.sh` now skips `npm ci`/`fetch-compactc` when
  `compactc` is already on PATH, so the container uses the pinned compiler and
  does not call the GitHub API at setup time. Native behaviour is unchanged when
  `compactc` is absent.
- Named volumes keep Linux `node_modules` separate from the host's macOS
  modules: root, `apps/web`, `contracts/compact`, plus the npm cache.
- `COMPACT_SKIP_ZK=1` passes Compact's verified `--skip-zk` flag. It skips
  proving-key generation (which needs `srs.midnight.network`) and is intended
  for simulator tests only; the default remains full key generation.

## D2b - Existing Docker wiring fixes

- The proof server now has one definition in
  `infra/proof-server/docker-compose.yml` (with its healthcheck). Both root
  compose files import it with Compose `include:` and add the `testnet` profile
  to the imported `proof-server` service. The installed Compose v5.5.1 supports
  `include:` with service overrides; this was checked with `docker compose
  config` for both root files, with and without the profile.
- The server dev service's old `usafe-data:/app` mount was corrected to
  `/app/data`; the previous mount shadowed the bind-mounted source. This landed
  with the Part 1 volume changes.
- `infra/docker/nginx.conf` resolves the optional proof server through Docker's
  embedded DNS with a variable so nginx still starts in mock mode when the
  testnet profile is not running. The `/proof/` location rewrites the prefix
  away, and `/api/events` disables buffering with a long read timeout for SSE.
  `client_max_body_size 30m` leaves headroom over the 25 MB evidence limit.
- Production compose requires `EMAIL_HASH_SALT`, `SESSION_SECRET`,
  `COMMUNITY_DELIVERY_SECRET` and `UGC_ACTION_SECRET` via `${VAR:?...}` and sets
  `DEV_LOGIN` to false by default. The server currently treats
  `COMMUNITY_DELIVERY_SECRET` and `UGC_ACTION_SECRET` as optional and does not
  read `SESSION_SECRET`; requiring them follows the owner's instruction and
  keeps production-like deployments explicit. Dev compose defaults are
  unchanged.
- `apps/web/vite.config.ts` treats empty `VITE_API_TARGET` /
  `PROOF_SERVER_URL` values as unset and only enables `server.watch.usePolling`
  when `VITE_USE_POLLING=1` (set by the compose web service). Native defaults are
  unchanged. No `tsx watch`/Chokidar polling variable was added because it was
  not verified as needed or supported in this environment.
- `.dockerignore` now also excludes Aiken/Compact build output, generated
  Midnight bindings, `:memory:*` files and local logs. `scripts/gitignore.test.ts`
  checks both ignore files, including the required secret entries.
