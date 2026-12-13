# Docker

This page covers the two supported development paths and the Docker helpers for
U-Safe. Mock mode is the default; no funded Midnight/Cardano wallet is required.

## Two paths: native or containerised toolchain

| Path | Use it when | Commands |
| --- | --- | --- |
| Native | Node 20, Aiken v1.1.24 and the Compact compiler are installed on the host. | `npm ci`, `npm run setup`, `npm run check` |
| Container toolchain | You only have Docker; you want the pinned Linux toolchain. | `npm run toolchain:build`, `npm run toolchain:setup`, `npm run toolchain:check` |
| Dev compose | You want the server and Vite dev server running in containers. | `docker compose up --build` |
| Prod-like compose | You want the static web build behind nginx and the API in containers. | `docker compose -f docker-compose.prod.yml up --build` |

The native workflow is unchanged. The container workflow bind-mounts the source
and keeps Linux `node_modules` in named volumes so macOS modules never shadow
them. Generated Compact bindings and the Aiken blueprint are written to the
bind-mounted repository.

## Prerequisites

- Docker Desktop or Docker Engine with Compose v2.20 or newer (`docker compose version`).
- Docker Desktop should have at least 6 GB of memory allocated; the web build
  and Vitest can be memory-hungry.
- On Apple Silicon the toolchain image builds the arm64 Aiken/Compact assets
  (verified on this repository's development machine). The optional Midnight
  proof-server image's arm64 support has not been verified here; see the
  proof-server note below.
- No host Node/npm/Aiken/Compact installation is needed for the container path.

## Toolchain commands

```bash
npm run toolchain:build   # build the pinned Node 20 + Aiken v1.1.24 + Compact 0.37.0 image
npm run toolchain:setup   # run npm ci, then build only missing generated artifacts
npm run toolchain:check   # run the full `npm run check` inside the container
npm run toolchain:test    # run `npm test` inside the container
npm run toolchain:shell   # interactive shell in the toolchain container
```

`toolchain:setup` runs `npm ci` every time so a changed lockfile is picked up.
`toolchain:check` runs `scripts/ensure-generated.sh` first: if the Compact
bindings or `contracts/aiken/plutus.json` are missing, it builds them with the
compiler already on the image's PATH. This was verified from a state with those
generated artifacts deleted.

To rebuild the artifacts with the simulator-only shortcut:

```bash
docker compose --profile tools run --rm -e COMPACT_SKIP_ZK=1 toolchain npm run compact:build
```

`COMPACT_SKIP_ZK=1` passes `--skip-zk` to `compactc`. It skips proving-key
generation (which needs `srs.midnight.network`) and is suitable for simulator
tests only. The default is full key generation.

## Dev compose

```bash
docker compose up --build
```

- Web (Vite): http://localhost:5173
- API: http://localhost:3000 (health: http://localhost:3000/api/health)

The compose file bind-mounts the repository at `/app`. Named volumes hold the
root, web and Compact `node_modules`, plus the npm cache. The web service sets
`VITE_USE_POLLING=1` so Vite notices edits through Docker bind mounts, and
`PROOF_SERVER_URL=http://proof-server:6300` for its `/proof` proxy.

Stop the stack with `docker compose down` (keeps volumes) or
`docker compose down -v` (deletes the local database, mailbox, dev keys and
Linux `node_modules`).

## Prod-like compose and required secrets

Create a local `.env` (git-ignored) with at least:

```dotenv
EMAIL_HASH_SALT=replace-me
SESSION_SECRET=replace-me
COMMUNITY_DELIVERY_SECRET=replace-me
UGC_ACTION_SECRET=replace-me
```

These four are required by `docker-compose.prod.yml` via
`${VAR:?set VAR in .env}`; startup/`config` fails loudly when one is missing.
`DEV_LOGIN` defaults to `false` in the prod-like file. Do not commit `.env`, and
do not pass secrets as image build args.

```bash
docker compose -f docker-compose.prod.yml up --build
```

- Web (nginx): http://localhost:8080
- API: internal to compose, proxied through nginx at `/api`
- nginx also proxies `/proof` to the proof server and streams `/api/events`.
- Uploads up to 30 MB are accepted by nginx; the API's evidence limit is 25 MB.

## Testnet profile and proof server

The proof server is not needed in mock mode. It has one definition, including
its healthcheck, in `infra/proof-server/docker-compose.yml`. Both root compose
files import it with Compose `include:` and expose it under the `testnet`
profile.

```bash
# Start it through the root dev or prod compose file
docker compose --profile testnet up -d proof-server
docker compose -f docker-compose.prod.yml --profile testnet up -d proof-server

# Or use the dedicated helper (same container name and port)
npm run proof:up
npm run proof:health
npm run proof:status
npm run proof:logs
npm run proof:down
```

Do not run the root profile and `npm run proof:up` at the same time: both use
container name `usafe-proof-server` and host port `127.0.0.1:6300`.

The pinned image is `midnightntwrk/proof-server:8.1.0`. Its arm64 availability
was not verified here; if Docker reports no matching manifest on Apple Silicon,
verify the official Midnight image before adding a `platform:` override.

## Seeding

Inside the dev or prod-like stack:

```bash
docker compose exec server sh -lc "cd /app && npm run seed:all"
docker compose -f docker-compose.prod.yml exec server sh -lc "cd /app && npm run seed:all"
```

Seeds are idempotent for local demos. To reset, remove the volumes with
`docker compose down -v`.

## Logs

```bash
docker compose logs -f server
docker compose logs -f web
docker compose -f docker-compose.prod.yml logs -f
```

API request logs contain only path, status code and duration. Do not enable
additional body/header logging.

## Clean up

```bash
docker compose down -v
docker compose -f docker-compose.prod.yml down -v
docker compose --profile testnet down -v   # if the profile was used
```

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| `Cannot connect to the Docker daemon` | Start Docker Desktop and confirm `docker info` succeeds. |
| Port 3000, 5173, 8080 or 6300 already in use | Stop the conflicting process/container, or change the host port mapping. |
| Build runs out of memory | Raise Docker Desktop's memory limit (at least 6 GB); the web build already sets `NODE_OPTIONS=--max-old-space-size=3200` in the toolchain service. |
| `node_modules` platform mismatch / native module errors (for example `better-sqlite3`) | Rebuild after removing the Linux volumes: `docker compose down -v`, then `docker compose up --build`. Do not bind-mount host `node_modules`. |
| Stale `node_modules` after a lockfile change | `docker compose run --rm toolchain npm ci`, then rerun `toolchain:check`. |
| HTTP 413 on an evidence upload | Keep nginx's `client_max_body_size 30m` above the API's 25 MB evidence limit; check the request is not larger than the configured maximum. |
| Live updates are empty or buffered | Ensure `/api/events` is proxied by nginx with `proxy_buffering off` and a long `proxy_read_timeout`; do not put another buffering proxy in front. |
| Vite does not notice host edits | Keep `VITE_USE_POLLING=1` for the web service on Docker bind mounts. |
| Server cannot find the proof server | Start the `testnet` profile; nginx and Vite proxy `/proof` to `proof-server:6300`. |
| `npm run check` says a tool is missing (native path) | Install Aiken v1.1.24 and/or run `npm run setup`; the container path already pins both. |
