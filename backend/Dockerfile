FROM node:22-alpine AS builder

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./
COPY packages/ /packages/
RUN npm ci --ignore-scripts

COPY backend/tsconfig.json ./
COPY backend/src/ src/
COPY backend/scripts/ scripts/
# Frontend registry must be available at build time for prebuild artifact generation
COPY frontend/src/i18n/translation-keys.registry.ts ./registry.ts
RUN npm run build

FROM node:22-alpine AS runner

WORKDIR /app

RUN apk add --no-cache tini su-exec netcat-openbsd mysql-client bash

# CZ-032 — Alpine 3.24.4 base ships OpenSSL 3.5.9-r0 (CVE-2026-124709);
# upgrade only the two affected runtime libraries, fail closed if the fix is absent.
RUN apk add --no-cache --upgrade 'libcrypto3>=3.5.9-r2' 'libssl3>=3.5.9-r2'

# CVE-2026-140044 — Upgrade BusyBox and its runtime subpackages.
# Fail closed if the fixed Alpine packages are unavailable.
RUN apk add --no-cache --upgrade \
  'busybox>=1.37.0-r32' \
  'busybox-binsh>=1.37.0-r32' \
  'ssl_client>=1.37.0-r32'

# Copy frontend registry for translation key sync at startup
COPY frontend/src/i18n/translation-keys.registry.ts ./frontend-registry.ts

COPY backend/package.json backend/package-lock.json ./
COPY packages/ /packages/
# Install production dependencies, then remove the npm CLI from the runtime
# image. The backend starts and runs its maintenance scripts with `node` only
# (see docker-entrypoint.sh), so npm/npx are build-time tooling. Removing them
# also removes npm's bundled dependency tree — CZ-SEC-001: CVE-2026-140252 in
# the tar 7.5.22 bundled by npm 12.2.3 — and keeps the runtime surface minimal.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx

COPY --from=builder /app/dist/ dist/
COPY --from=builder /app/generated/ dist/generated/
COPY backend/scripts/ scripts/
COPY database/ database/
# Canonical migration + seed engines (mysql CLI for DELIMITER/triggers).
COPY scripts/migrate.sh /app/scripts/migrate.sh
COPY scripts/seed.sh /app/scripts/seed.sh
RUN chmod +x /app/scripts/migrate.sh /app/scripts/seed.sh
RUN test -f database/baseline/001_courtzon_v3.sql || test -f database/migrations/.gitkeep || echo "No baseline or migrations found"

# Create the backup mountpoint BEFORE the chown below so a newly initialized
# named volume (backend_backups mounted at /app/backups) inherits
# appuser:appgroup from the image. An already-initialized volume keeps its
# existing ownership; docker-entrypoint.sh corrects that at startup.
RUN mkdir -p /app/backups

RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Build metadata — single layer for all runtime-generated files.
# SOURCE_COMMIT is the canonical value: it is the per-deploy revision the CI/CD
# platform (e.g. Coolify) supplies for the exact commit being built. GIT_COMMIT
# is retained only as a backwards-compatible fallback for direct builds that
# still pass it; it is never preferred over SOURCE_COMMIT, so a stale manually
# maintained value can no longer overwrite the real one.
ARG SOURCE_COMMIT=unknown
ARG GIT_COMMIT=unknown
RUN date -u +"%Y-%m-%dT%H:%M:%SZ" > /app/build-time.txt \
  && node -e "console.log(require('./package.json').version)" > /app/version.txt \
  && _commit="unknown" \
  && if [ -n "$SOURCE_COMMIT" ] && [ "$SOURCE_COMMIT" != "unknown" ]; then _commit="$SOURCE_COMMIT"; \
     elif [ -n "$GIT_COMMIT" ] && [ "$GIT_COMMIT" != "unknown" ]; then _commit="$GIT_COMMIT"; fi \
  && printf '%s' "$_commit" > /app/git-commit.txt \
  && (ls -1 database/migrations/*.sql 2>/dev/null | sort | tail -1 | xargs -I{} basename {} .sql | sed 's/^0*//' > /app/expected-migration.txt || echo "0" > /app/expected-migration.txt) \
  && chown -R appuser:appgroup /app

# Entrypoint runs as root, fixes bind-mounted uploads permissions at startup,
# then drops privileges to appuser via su-exec.
# USER is deliberately NOT set here — the entrypoint handles the switch.

ENV NODE_ENV=production
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health/live',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{const j=JSON.parse(d);process.exit(j.status==='ok'?0:1)}catch{process.exit(1)}})}).on('error',()=>process.exit(1))"

ENTRYPOINT ["tini", "--", "docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
