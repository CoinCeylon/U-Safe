# U-Safe Demo Script

## Overview
This document provides a 3-minute walkthrough script for the U-Safe demo, suitable for judges and evaluators. The demo covers the three university portals and key features of the system.

## Time / Screen / Clicks / Lines

| Time | Screen | Clicks / Actions | Lines from Script |
|------|--------|-----------------|-------------------|
| 0:00 | Landing Page | Visit `http://localhost:5173` | "Welcome to U-Safe" |
| 0:30 | Login Page | Click "University Portal", select "Moratuwa" | University selection |
| 1:00 | Moratuwa Dashboard | Observe complaint list, note statuses | "12 complaints across 3 universities" |
| 1:30 | Moratuwa Detail | Click first complaint (c-000001) | Verify complaint details |
| 2:00 | Peradeniya Portal | Switch university via dropdown | "Moratuwa, Peradeniya, Colombo" |
| 2:30 | Peradeniya Detail | Click complaint c-000005 | Observe pending_investigation status |
| 3:00 | Colombo Portal | Switch university via dropdown | Cycle through universities |
| 3:30 | Summary View | Overview of all 3 universities, complaint states | Escalated/finished/staff/reopened summary |
| 4:00 | Exit | Navigate away | Demo complete |

## Key Demo Points

### Complaint State Mix (12 complaints, 3 universities)

| # | University | Category | Status | Escalated | Reopened | Staff-Involved | Outcome Hash | Supports |
|---|-----------|----------|--------|-----------|----------|----------------|--------------|----------|
| 1 | Moratuwa | Verbal | not_started | No | No | No | – | 0 |
| 2 | Moratuwa | Cyber | pending_investigation | No | No | No | – | 3 |
| 3 | Moratuwa | Sexual | **finished** | No | No | No | **outcome-hash-2** | 5 |
| 4 | Moratuwa | Cyber | not_started | **Yes** | No | No | – | 1 |
| 5 | Peradeniya | Financial | pending_investigation | No | No | No | – | 2 |
| 6 | Peradeniya | Physical | not_started | No | No | No | – | 7 |
| 7 | Peradeniya | Verbal | pending_investigation | No | No | No | – | 4 |
| 8 | Peradeniya | Cyber | not_started | No | No | No | – | 0 |
| 9 | Peradeniya | Financial | not_started | No | No | No | – | 6 |
| 10 | Colombo | Sexual | pending_investigation | No | **Yes** | No | – | 8 |
| 11 | Colombo | Verbal | **finished** | No | No | **Yes** | – | 2 |
| 12 | Colombo | Cyber | pending_investigation | No | No | No | – | 9 |

### Verified States
- **1 escalated** (c-000004, Moratuwa, overdue)
- **1 finished with outcome** (c-000003, Moratuwa, outcome-hash-2)
- **1 staff-involved** (c-000011, Colombo, staff_involved=1)
- **1 reopened** (c-000010, Colombo, reopened=1)
- Rest: not_started / pending_investigation

### Roster Composition
- **50 students per university** total
- **40 demo students** (enrolled, with `enrolled_at` set)
- **5 original students** (student1@mrt.ac.lk etc., intentionally un-enrolled per AGENT.md rules)
- Email format: `demo-student-XXX@mrt.ac.lk`, `pdemo-student-XXX@pdn.ac.lk`, `cdemo-student-XXX@cmb.ac.lk`

### Self-Hosted Fonts
- **Poppins** (weights 400/500/600/700) self-hosted via @fontsource/poppins
- All `@import` statements in `apps/web/src/styles/app.css`
- No third-party web assets loaded during demo
- Verified: font files return HTTP 200, `noThirdParty.test.ts` passes

### Navigation
- Moratuwa: `http://localhost:5173` (or configured port)
- Peradeniya: separate portal instance
- Colombo: separate portal instance