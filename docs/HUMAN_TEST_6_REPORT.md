# Human Test 6 — University Portal (mock mode)

Date: 2026-12-01
Branch: `human-test`
Environment: isolated database, API on port 3001, three separate student
origins on ports 5180/5181/5182
Result: **8 / 8 steps passed** after the M067 reader and M057 form fixes.

## Isolated setup

```sh
DB=/tmp/usafe-ht6b/usafe.db
DATABASE_PATH="$DB" npm run seed
DATABASE_PATH="$DB" COMMUNITY_DELIVERY_SECRET=change-me-dev-delivery-secret \
  DEV_KEYS_DIR=/tmp/usafe-ht6b/.dev-keys npm run seed:keys
DATABASE_PATH="$DB" npm run seed:roster -- moratuwa /tmp/usafe-ht6b/roster.csv

PORT=3001 DATABASE_PATH="$DB" DEV_LOGIN=true \
  COMMUNITY_DELIVERY_SECRET=change-me-dev-delivery-secret npm run dev -w server
VITE_API_TARGET=http://127.0.0.1:3001 \
  npm run dev -w apps/web -- --port 5180 --strictPort
# same for 5181 and 5182, one student per origin
```

The roster held ten `ht6a@mrt.ac.lk` … `ht6j@mrt.ac.lk` addresses. Three
students enrolled through the student portal with the fake wallet. Each student
used a separate origin so their encrypted IndexedDB receipts stayed isolated.

## Step results

| # | Step | Result | Evidence |
|---|---|---|---|
| 1 | Admin dev login, import `.dev-keys/university-moratuwa.json` (`demo`), open dashboard | pass | key fingerprint `ded3a26fe22974a3`, public key registered |
| 2 | Upload ten-email roster, watch progress, enrol three students | pass | `0/10` → `3/10`; ceiling `3/1000`; no individual status shown |
| 3 | Open complaint detail; description, accused, photo/video, green tick | pass | `c-000001`; 1×1 PNG preview, 12-byte WebM player, two **Integrity verified** badges |
| 4 | Move to pending, finish with outcome; short message refused | pass | short “Too short” refused with the 20-character message; real outcome accepted; history complete |
| 5 | Student sees the outcome | pass | student browser decrypted “The student was warned in writing…” |
| 6 | Registrar cannot open complaints; investigator cannot open roster | pass | both show **Access denied** |
| 7 | Staff-involved complaint handled by the UGC | pass | `c-000002` row: **Handled by the UGC**, no detail link |
| 8 | Rollover with five continuing students; re-enrol one; excluded student cannot support after grace | pass | epoch 2, five eligible; `ht6a` re-enrolled and support count became 1; excluded `ht6c` got `401 invalid enrollment proof` after `try:expire-grace` |

The staff-involved complaint (`c-000002`) was filed from a separate student
origin and its receipt was stored successfully. `c-000001` was supported by the
re-enrolled continuing student; the excluded student's support was rejected by
the server after the grace window.

## Fixes verified by this run

1. **Payload reader:** university detail uses `openCommunityEnvelope`
   (`SealedEnvelope`, hex IV) instead of the old base64-IV parser.
2. **Evidence reader:** uses `hash`, `wrappedKeys.university`, `size` and the
   `USF1` frame; verifies the encrypted blob hash, decrypted size and GCM tags.
3. **Accused details:** the optional field is available on every complaint and
   is sealed inside the payload.
4. **Test helpers:** `seed:keys` uses Node 20; empty `DB_PATH` is treated as
   unset; `try:expire-grace` exists for step 8.

## Quality gate

```text
npm run check
Test Files  62 passed (62)
Tests       403 passed (403)
exit 0
```
