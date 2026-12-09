# Nexora API image. Build from the REPO ROOT (the API depends on packages/*):
#
#   docker build -f apps/api/Dockerfile -t nexora-api .                    # the server (default)
#   docker build -f apps/api/Dockerfile --target migrate -t nexora-api-migrate .
#
# Run:      docker run --env-file apps/api/.env -p 3000:3000 nexora-api
# Migrate:  docker run --env-file apps/api/.env nexora-api-migrate   (uses DATABASE_URL_DIRECT if set)

ARG NODE_VERSION=24.18.0
ARG PNPM_VERSION=12.4.1
ARG TURBO_VERSION=2.11.10

# --- base: Node + pnpm + turbo ------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ARG TURBO_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    TURBO_TELEMETRY_DISABLED=1 \
    CI=true
RUN npm install --global --no-fund --no-audit pnpm@${PNPM_VERSION} turbo@${TURBO_VERSION}

# --- pruner: keep only the API and the workspace packages it depends on ------------------------
FROM base AS pruner
WORKDIR /repo
COPY . .
RUN turbo prune api --docker

# --- builder: install (cached layer), then build the API and its dependencies -------------------
FROM base AS builder
WORKDIR /repo
# Manifests and lockfile first, so dependency installs are cached until they change.
COPY --from=pruner /repo/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
# `api...` = the API *and* everything it depends on (packages/api must have its dist/).
RUN turbo run build --filter=api...
# A standalone copy of the API with production dependencies only; workspace packages are copied
# in (not symlinked), so the folder runs on its own.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm deploy --filter=api --prod /out/api \
 && rm -rf /out/api/dist \
 && cp -r apps/api/dist /out/api/dist

# --- migrate: one-off task that applies Drizzle migrations (needs drizzle-kit, a dev dependency) -
FROM base AS migrate
ENV NODE_ENV=production
WORKDIR /repo/apps/api
COPY --from=builder --chown=node:node /repo /repo
USER node
CMD ["pnpm", "run", "db:migrate"]

# --- runner: the server image (default target) --------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runner
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=builder --chown=node:node /out/api .
USER node
EXPOSE 3000
# GET / is public and does not touch the database. ECS/ALB use their own checks; this one is for
# `docker run` and Compose.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Run node directly (no npm/pnpm wrapper) so it receives SIGTERM and Nest closes the DB pool.
CMD ["node", "dist/main.js"]
