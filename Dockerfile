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
# Toolchain: Node 20 deps plus the pinned Aiken and Compact compilers.
# Used directly by the `toolchain` compose service and inherited by `dev`.
# -----------------------------------------------------------------------------
FROM deps AS toolchain
ARG TARGETARCH
ARG AIKEN_VERSION=1.1.24
ARG COMPACT_VERSION=0.37.0
# Official release checksums (aiken publishes .sha256 assets; Compact publishes
# no checksum asset, so these were computed once from the pinned release zips
# and are recorded in docs/DECISIONS.md).
ARG AIKEN_SHA256_AMD64=c378acccdaf9533f3375ea623c948d3dcb21f7e8c5ecbb741162c53653470b13
ARG AIKEN_SHA256_ARM64=faea24b60ca753c3efe65ff1bd1db62622088575e1702349c5b84a75ab26b4bc
ARG COMPACT_SHA256_AMD64=883166d4f9aff4eca22173728335d6697dc5ff00ca447892905b57d903391f27
ARG COMPACT_SHA256_ARM64=2bbf25b02256821893c7a027ae4af24ab6e48943c4bac9b3060b0b4dffa163d2
ARG USER_UID=1000
ARG USER_GID=1000
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip \
  && rm -rf /var/lib/apt/lists/*
RUN set -eux; \
  case "${TARGETARCH:-amd64}" in \
    amd64) \
      AIKEN_ARCH=x86_64-unknown-linux-musl; \
      AIKEN_SHA256="$AIKEN_SHA256_AMD64"; \
      COMPACT_ARCH=x86_64-unknown-linux-musl; \
      COMPACT_SHA256="$COMPACT_SHA256_AMD64" ;; \
    arm64) \
      AIKEN_ARCH=aarch64-unknown-linux-musl; \
      AIKEN_SHA256="$AIKEN_SHA256_ARM64"; \
      COMPACT_ARCH=aarch64-unknown-linux-musl; \
      COMPACT_SHA256="$COMPACT_SHA256_ARM64" ;; \
    *) echo "Unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; \
  esac; \
  curl -fsSL -o /tmp/aiken.tar.gz "https://github.com/aiken-lang/aiken/releases/download/v${AIKEN_VERSION}/aiken-${AIKEN_ARCH}.tar.gz"; \
  echo "${AIKEN_SHA256}  /tmp/aiken.tar.gz" | sha256sum -c -; \
  mkdir -p /tmp/aiken; \
  tar -xzf /tmp/aiken.tar.gz -C /tmp/aiken; \
  install -m 0755 /tmp/aiken/aiken-*/aiken /usr/local/bin/aiken; \
  curl -fsSL -o /tmp/compactc.zip "https://github.com/midnightntwrk/compact/releases/download/compactc-v${COMPACT_VERSION}/compactc_v${COMPACT_VERSION}_${COMPACT_ARCH}.zip"; \
  echo "${COMPACT_SHA256}  /tmp/compactc.zip" | sha256sum -c -; \
  mkdir -p "/usr/local/lib/compactc-${COMPACT_VERSION}"; \
  unzip -q /tmp/compactc.zip -d "/usr/local/lib/compactc-${COMPACT_VERSION}"; \
  for bin in compactc compactc.bin fixup-compact format-compact zkir-v3; do \
    ln -sf "/usr/local/lib/compactc-${COMPACT_VERSION}/${bin}" "/usr/local/bin/${bin}"; \
  done; \
  rm -rf /tmp/aiken /tmp/aiken.tar.gz /tmp/compactc.zip; \
  aiken --version; \
  compactc --version
# Reuse the image's non-root `node` user, but let Linux hosts override its
# numeric UID/GID so bind-mounted files are not root-owned.
RUN if [ "$(id -g node)" != "${USER_GID}" ]; then groupmod -g "${USER_GID}" node; fi; \
  if [ "$(id -u node)" != "${USER_UID}" ]; then usermod -u "${USER_UID}" node; fi; \
  mkdir -p /app/node_modules /app/apps/web/node_modules /app/contracts/compact/node_modules; \
  chown -R node:node /home/node /app/node_modules /app/apps/web/node_modules /app/contracts/compact/node_modules
ENV npm_config_cache=/home/node/.npm
USER node

# -----------------------------------------------------------------------------
# Dev image (source is bind-mounted by docker-compose.yml)
# -----------------------------------------------------------------------------
FROM toolchain AS dev
USER root
COPY . .
# Create runtime dirs (can be overridden by volumes)
RUN mkdir -p /app/data /app/server/data /app/.dev-mailbox /app/.dev-keys \
  && chown -R node:node /app
USER node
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
