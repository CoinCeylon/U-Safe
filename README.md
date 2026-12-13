# U-Safe : Report without fear.

A three-portal complaint system for university students, built as a UniHack 2026 (CoinCeylon) prototype.

## Quick links

- [Demo script](docs/DEMO_SCRIPT.md)
- [Demo checklist](docs/DEMO_CHECKLIST.md)
- [FAQ for judges](docs/FAQ_JUDGES.md)
- [Progress & decisions](docs/PROGRESS.md) • [DECISIONS.md](docs/DECISIONS.md) • [Blockers](docs/BLOCKERS.md)

## What it does

U-Safe provides a shared workflow across three role-based portals (Student, University, UGC) for filing and managing ragging/harassment complaints. Students prove enrollment without revealing their identity; universities investigate; the UGC oversees national summary and can reopen cases.

**Status**: Mock-mode prototype with SQLite mock ledger. Full Cardano/Midnight deployment is blocked on funded sponsor wallets and testnet access (see `docs/BLOCKERS.md`).

## Team

- **M131 Team** — UniHack 2026 CoinCeylon cohort
- (Names and roles to be added per final team formation)

## Demo video

_A 2–4 minute public demo video is a UniHack submission item. URL to be added when available._

## Configuration

| Variable | Purpose | Default/Value |
|---|---|---|
| `CHAIN_MODE` | `mock` (default) or `testnet` | `mock` |
| `DEV_LOGIN` | Show development-login dropdown | `false` |
| `MAIL_MODE` | `dev` or `smtp` | `dev` |
| `PORT` | Server HTTP port | `3000` |
| `HOST` | Server bind address | `127.0.0.1` |
| `WEB_ORIGIN` | Allowed web origin for API | `http://localhost:5173` |
| `DATABASE_PATH` | SQLite database path | `./data/usafe.db` |
| `EMAIL_HASH_SALT` | Salt for email hashing | `demo-email-hash-salt` |
| `COMMUNITY_DELIVERY_SECRET` | Community key delivery (dev) | placeholder |
| `CARDANO_NETWORK` | Cardano network name | — |
| `CARDANO_PROVIDER` | Blockchain provider URL | — |
| `SPONSOR_MNEMONIC` | Funded sponsor wallet seed | — not set (deployment blocked) |
| `MIDNIGHT_NODE_URL` | Midnight node endpoint | — |
| `MIDNIGHT_INDEXER_URL` | Midnight indexer endpoint | — |
| `MIDNIGHT_CONTRACT_ADDRESS` | Deployed contract address | — |
| `PROOF_SERVER_URL` | Proof server URL | — |

## What works today (mock mode)

- Three university portals (Moratuwa, Peradeniya, Colombo) with full CRUD on complaints
- Student onboarding, complaint filing, support counting, status changes
- Roster import, enrollment tracking, 5 original + 40 demo students per university
- 12 complaints with verified state mix (escalated/finished/staff/reopened)
- Self-hosted Poppins fonts (weights 400/500/600/700, SIL OFL 1.1)
- Escalation job, SSE events, health reporting
- `npm run check` passes (typecheck/lint/Vitest)

## Limitations (honest)

- Mock mode is **not anonymous** (mock proof reveals commitments)
- No real blockchain state (Cardano/Midnight deployment blocked on sponsor/wallet/testnet)
- Two-chain simulation is educational, not functional
- Small group sizes reduce anonymity sets
- Not production-ready; intended for demo and development only

## Getting started

```bash
npm install
cp .env.example .env
npm run demo:reset       # seed universities, roster, and 12 complaints
npm run dev              # start: web at http://localhost:5173, API at http://127.0.0.1:3000
npm run check            # verify quality gates
```

See `docs/DEMO_SCRIPT.md` for a 3-minute walkthrough script and `docs/DEMO_CHECKLIST.md` for a tick-box pre-recording checklist.

## License

Apache License 2.0. See `LICENSE`.