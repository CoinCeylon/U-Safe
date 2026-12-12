# Docker (full project)

This runs the U-Safe monorepo (web + API + SQLite) in Docker. The default is **mock mode** (no funded Midnight/Cardano wallets required).

## Prerequisites

- Docker Desktop / Docker Engine with Docker Compose v2 (`docker compose version`)
- No local Node/npm required for the Docker path

## Quick start (dev, recommended for demos)

From the repo root:

```bash
# 1) Build and start (web + server)
docker compose up --build
```

Services:
- Web (Vite): http://localhost:5173
- API: http://localhost:3000 (health: http://localhost:3000/api/health)

The dev compose uses bind mounts for source (hot reload) and named volumes for data.

### Seed data (inside Docker)

In a second terminal:

```bash
docker compose exec server sh -lc "cd /app && npm run seed:all"
```

This seeds universities/rosters and demo keys (same as the non-Docker flow). Seeds are idempotent enough for local demo; to reset completely see “Clean up”.

### Manual demo flow (same as local)

1. Open http://localhost:5173
2. Student portal: `student1@eng.pdn.ac.lk` (OTP appears in `.dev-mailbox/` on the mailbox volume; in dev you can also use the normal dev-mail flow shown in server logs / dev mailbox)
3. University portal (DEV_LOGIN): `registrar@eng.pdn.ac.lk` / `investigator@eng.pdn.ac.lk`
4. UGC portal (DEV_LOGIN): `officer@ugc.ac.lk`

To view the dev mailbox (OTP emails):

```bash
docker compose exec server sh -lc "ls -lt /app/.dev-mailbox | head"
docker compose exec server sh -lc "cat /app/.dev-mailbox/<file>.json"
```

### Logs

```bash
docker compose logs -f server
docker compose logs -f web
```

### Stop / clean up

```bash
docker compose down          # stop containers (keeps volumes/data)
docker compose down -v       # stop and delete volumes (resets SQLite/mailbox/keys)
```

## Environment / config

- Compose loads `.env` from the repo root if present (`env_file`, optional).
- Defaults are set for a local mock demo: `CHAIN_MODE=mock`, `DEV_LOGIN=true`, `MAIL_MODE=dev`, `HOST=0.0.0.0`.
- Do **not** put real mnemonics/private keys/provider keys in images or commit them. Use `.env` (git-ignored) or shell env vars.
- Important vars: see `.env.example` (same names as non-Docker). `DATABASE_PATH`/`BLOB_DIR` are set to container volume paths by compose.

## Optional Midnight proof server

The proof server is not required for mock mode. To start it (profile):

```bash
docker compose --profile testnet up --build
```

Or use the existing dedicated compose:

```bash
npm run proof:up
```

## Production-like (simple)

A standalone production compose builds the server image and a static web image (nginx, proxies `/api` to server):

```bash
docker compose -f docker-compose.prod.yml up --build
```

- Web: http://localhost:8080
- API: internal to compose (proxied via web `/api`); server health is checked internally.
- Uses volumes for `/data` (SQLite) and `/blobs`.

To seed in prod compose:

```bash
docker compose -f docker-compose.prod.yml exec server sh -lc "cd /app && npm run seed:all"
```

## Troubleshooting

- **Port already in use (3000/5173/8080/6300):** stop the conflicting process or change the host port mapping in compose.
- **Permission errors on volumes:** `docker compose down -v` to reset volumes (demo only); avoid running as root on host-mounted dirs.
- **Native module/better-sqlite3 errors:** rebuild image (`docker compose build --no-cache server`).
- **Server unhealthy on startup:** check `docker compose logs server`; ensure `HOST=0.0.0.0` and DB path is writable (volume).
- **Web can’t reach API:** in dev, Vite proxies `/api` using `VITE_API_TARGET=http://server:3000`; in prod, nginx proxies `/api`.
- **Reset everything:** `docker compose down -v` then `docker compose up --build`.
