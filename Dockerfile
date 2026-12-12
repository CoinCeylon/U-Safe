# syntax=docker/dockerfile:1

# -----------------------------------------------------------------------------
# Base: Node 20 for the U-Safe monorepo (mock-mode demo default)
# -----------------------------------------------------------------------------
FROM node:20-bookworm-slim AS base
WORKDIR /app
# better-sqlite3 needs a native build toolchain
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ ca-certificates bash \
  && rm -rf /var/lib/apt/lists/*
ENV npm_config_fund=false npm_config_audit=false

# -----------------------------------------------------------------------------
# Deps: install workspace dependencies (cached by manifest files)
# -----------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY server/package.json ./server/package.json
COPY scripts/package.json ./scripts/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/crypto/package.json ./packages/crypto/package.json
COPY packages/chain/package.json ./packages/chain/package.json
# contracts have package.json files (not npm workspaces) - copy if present
COPY contracts/aiken/package.json ./contracts/aiken/package.json
COPY contracts/compact/package.json ./contracts/compact/package.json
RUN npm ci

# -----------------------------------------------------------------------------
# Dev image (source is bind-mounted by docker-compose.yml)
# -----------------------------------------------------------------------------
FROM deps AS dev
COPY . .
# Create runtime dirs (can be overridden by volumes)
RUN mkdir -p /app/data /app/server/data /app/.dev-mailbox /app/.dev-keys
ENV NODE_ENV=development
EXPOSE 3000 5173

# -----------------------------------------------------------------------------
# Build web static assets
# -----------------------------------------------------------------------------
FROM deps AS web-build
COPY . .
ARG VITE_API_TARGET=http://localhost:3000
ARG VITE_PROOF_SERVER_URL=/proof
ENV VITE_API_TARGET=$VITE_API_TARGET
ENV VITE_PROOF_SERVER_URL=$VITE_PROOF_SERVER_URL
# web build can be memory-hungry
ENV NODE_OPTIONS=--max-old-space-size=6000
RUN npm run build -w apps/web

# -----------------------------------------------------------------------------
# Production server (runs TS via tsx; no secrets baked in)
# -----------------------------------------------------------------------------
FROM base AS server-prod
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json
COPY --from=deps /app/package-lock.json ./package-lock.json
COPY --from=deps /app/apps/web/package.json ./apps/web/package.json
COPY --from=deps /app/server/package.json ./server/package.json
COPY --from=deps /app/scripts/package.json ./scripts/package.json
COPY --from=deps /app/packages ./packages
COPY packages ./packages
COPY server ./server
COPY scripts ./scripts
COPY contracts ./contracts
COPY tsconfig.base.json ./tsconfig.base.json
# Runtime dirs (mount volumes here)
RUN mkdir -p /data /blobs /mailbox /devkeys && chown -R node:node /app /data /blobs /mailbox /devkeys
USER node
ENV HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/usafe.db \
    BLOB_DIR=/blobs
EXPOSE 3000
WORKDIR /app/server
CMD ["npx", "tsx", "src/index.ts"]

# -----------------------------------------------------------------------------
# Production web (static files served by nginx; /api proxied to server)
# -----------------------------------------------------------------------------
FROM nginx:1.27-alpine AS web-prod
COPY infra/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
