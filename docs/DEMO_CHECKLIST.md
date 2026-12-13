# U-Safe Demo Checklist

## Pre-Demo Preparation

### Environment Setup
- [ ] Run `npm run demo:reset` to seed fresh demo data
- [ ] Verify `npm run check` exits 0 (typecheck/lint pass)
- [ ] Start server: `npm run dev -w server`
- [ ] Access three portal instances at configured ports

### Data Verification
- [ ] Roster count: 50 rows per university (40 demo + 5 original)
- [ ] Original 5 students per university NOT enrolled (`enrolled_at` is NULL)
- [ ] 40 demo students per university ARE enrolled (`enrolled_at` is set)
- [ ] 12 complaints seeded across 3 universities
- [ ] Complaint state mix verified:
  - [ ] 1 escalated (overdue)
  - [ ] 1 finished with outcome (outcome-hash-2)
  - [ ] 1 staff-involved
  - [ ] 1 reopened
  - [ ] Rest: not_started / pending_investigation

### Visual Verification
- [ ] Poppins fonts rendering correctly (no fallback)
- [ ] No third-party web assets loading (check browser console)
- [ ] Font files returning HTTP 200 in Network tab

## Demo Script Walkthrough

### 3-Minute Script (follow DEMO_SCRIPT.md)
- [ ] Open Moratuwa portal, observe complaint list
- [ ] Navigate to Peradeniya portal, verify different data
- [ ] Navigate to Colombo portal, verify different data
- [ ] Point out key complaint states (escalated/finished/staff/reopened)
- [ ] Highlight self-hosted fonts (Poppins)
- [ ] Mention roster composition (5 original + 40 demo per uni)

### Tick-Box Confirmation
- [ ] Demo started on time
- [ ] All three universities visible
- [ ] 12 complaints counted correctly
- [ ] Escalated complaint identified (c-000004)
- [ ] Finished-with-outcome identified (c-000003, outcome-hash-2)
- [ ] Staff-involved identified (c-000011)
- [ ] Reopened identified (c-000010)
- [ ] Fonts confirmed self-hosted
- [ ] No external asset warnings
- [ ] Demo completed within 3 minutes

## Post-Demo

### Data Cleanup
- [ ] Run `npm run demo:reset -- --force` for fresh demo
- [ ] Commit seed script changes if any
- [ ] Update PROGRESS.md if needed

### Known Limitations
- [ ] Two-chain simulation (Ethereum + Solana noted)
- [ ] Anonymity: demo data is fictional
- [ ] MockLedger status transitions bypassed (direct DB inserts)