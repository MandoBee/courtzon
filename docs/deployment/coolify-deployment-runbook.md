# CourtZon V3.0.0 — Coolify Deployment Runbook

**Date:** 2026-06-25
**Target:** Coolify (self-hosted or cloud)
**Duration:** ~45 minutes (first deployment)
**Prerequisites:** Coolify server running, domains DNS propagated

---

## Before You Begin

### Required Values — Fill In Before Starting

Generate these and place the secret values in the per-service files described
in §4.4.2 (not in the shared Coolify environment). Non-secret values may be
copied into the environment field.

```bash
# Generate with: openssl rand -hex 32, then write to the service file.
# Do not paste the value into the shared Coolify environment.
SESSION_SECRET_FILE=/run/secrets/session_secret
BACKUP_ENCRYPTION_KEY_FILE=/run/secrets/backup_encryption_key

# Database passwords (create unique strong passwords; write to files)
MYSQL_ROOT_PASSWORD_FILE=/run/secrets/root_password
DB_USER=courtzon_app
DB_PASSWORD_FILE=/run/secrets/db_password
DB_MIGRATION_USER=courtzon_migration
DB_MIGRATION_PASSWORD_FILE=/run/secrets/db_migration_password
DB_BACKUP_USER=courtzon_backup
DB_BACKUP_PASSWORD_FILE=/run/secrets/db_backup_password
SUPER_ADMIN_PASSWORD_FILE=/run/secrets/super_admin_password  # one-time bootstrap
# CZ-035: app DML, migration DDL and backup are separate least-privilege accounts.
# The read-only account password lives outside the application mount.
# CZ_SECRET_BACKUP_ENABLED=1 (default); set 0 only to disable backups explicitly.

# Trusted reverse-proxy peers for X-Forwarded-For (comma-separated IP/CIDR).
# Never set to true. Production uses the internal Coolify/Docker network CIDR.
TRUST_PROXY=172.16.2.0/24

# Paymob live credentials (write values to the files; these are paths)
PAYMOB_API_KEY_FILE=/run/secrets/paymob_api_key
PAYMOB_SECRET_FILE=/run/secrets/paymob_secret
PAYMOB_PUBLIC_KEY_FILE=/run/secrets/paymob_public_key
PAYMOB_MERCHANT_ID_FILE=/run/secrets/paymob_merchant_id
PAYMOB_HMAC_SECRET_FILE=/run/secrets/paymob_hmac_secret

# S3/R2 storage
S3_ENDPOINT="https://________________"
S3_BUCKET="________________"
S3_ACCESS_KEY="________________"
S3_SECRET_KEY_FILE=/run/secrets/s3_secret_key
S3_PUBLIC_URL="https://uploads.courtzon.cloud"

# SMTP
MAIL_HOST="________________"
MAIL_PORT="587"
MAIL_USER="________________"
MAIL_PASS_FILE=/run/secrets/mail_pass
MAIL_FROM="CourtZon <noreply@courtzon.cloud>"

# SEC-001 / SEC-002 tokens (independent, no fallback)
# Generate two independent cryptographically random values (run the command twice, once per token):
#   openssl rand -hex 32
# Each execution produces a separate 64-hex-character value.
# Backend production validation: required token must be >= 32 chars after trim and not a known placeholder.
# Backend validation does NOT verify cryptographic randomness/entropy; cryptographic randomness is operator responsibility.
# Write METRICS_TOKEN to backend/metrics_token and prometheus/metrics_token.
# Write API_DOCS_TOKEN to backend/api_docs_token only when ENABLE_API_DOCS=true.
# Do not put either value in the shared Coolify environment or repository files.
```

### Prerequisites Checklist

- [ ] Coolify server installed and accessible
- [ ] Repository pushed to GitHub/GitLab (Coolify needs to clone it)
- [ ] Domains DNS A/AAAA records pointed to Coolify server IP:
  - `courtzon.cloud`
  - `www.courtzon.cloud`
  - `api.courtzon.cloud`
  - `admin.courtzon.cloud`
- [ ] S3-compatible bucket created for uploads (R2, Wasabi, DigitalOcean Spaces)
- [ ] Paymob live account activated
- [ ] SMTP credentials ready

---

## SEC-001 / SEC-002 Operational Reference

This section is the canonical operational reference for SEC-001/SEC-002 documentation. Other docs should link here instead of duplicating long procedures.

### Responsibilities

- `METRICS_TOKEN`: protects `GET /metrics` only. Bearer header only. Query-string token is rejected.
- `API_DOCS_TOKEN`: protects `/docs` and `/openapi.json` only when `ENABLE_API_DOCS=true` in production. Bearer header only. Query-string token is rejected.
- Tokens are independent; there is no fallback between them.

### Generation and validation

- Generate two independent cryptographically random values (run the command twice, once per token):
  - `openssl rand -hex 32`
- Each execution generates a separate value (64 hexadecimal characters).
- Backend production validation checks: required token is present, non-empty after trim, not a known placeholder, and `>= 32` characters after trim.
- Backend production validation does **not** verify cryptographic randomness/entropy. Cryptographic randomness is the operator’s responsibility.
- Never reuse the same value for both tokens. Never commit real tokens. Never paste real tokens into docs/chat/issues/screenshots/command history unnecessarily. Store each token in the appropriate production secret-management location.

### Prometheus secret file (repository Compose monitoring profile)

- Backend uses `METRICS_TOKEN` loaded from `${COURTZON_SECRET_ROOT}/backend/metrics_token`.
- Prometheus uses the same value through the read-only `${COURTZON_SECRET_ROOT}/prometheus` mount.
- Host source path: `${COURTZON_SECRET_ROOT}/prometheus/metrics_token`
- Container mount path: `/run/secrets/metrics_token`
- Prometheus configuration reference: `authorization.credentials_file: /run/secrets/metrics_token`
- Prometheus/Grafana host ports bind to `127.0.0.1` only. Do not expose monitoring publicly.

Operator procedure (only where the repository Compose monitoring profile is used):

1. Generate/configure `METRICS_TOKEN` in backend production secret management.
2. Provision `${COURTZON_SECRET_ROOT}/prometheus/metrics_token` on the host that runs the Compose monitoring profile with the same value.
3. Ensure the file is non-empty, has no CR, and contains the token value only.
4. Set directory `0755` and file `0444` (root:root) so the Prometheus process can read it; the preflight validates these modes.
5. Verify the file exists and the preflight passes before starting the monitoring profile.
6. After rotation, update the backend file and the Prometheus file, then reload/restart Prometheus by the approved procedure.

### Not verified / do not assume

- **Coolify provisioning:** repository configuration does not establish that Coolify automatically provisions or mounts `${COURTZON_SECRET_ROOT}/prometheus/metrics_token` at the expected host path. Confirm the actual Coolify deployment configuration. If Coolify cannot provide the file-backed secret at the expected path, a separately approved deployment-side secret provisioning mechanism is required; do not assume or implement it here.
- **Docker Compose runtime behavior:** missing-file failure mode, mount behavior, and scrape success are not runtime-verified by this documentation.
- **Prometheus UID/GID and file permissions/readability:** effective container UID/GID and required mode/ownership are not verified. Do not assume a specific UID/GID or mode. Validate in an explicitly authorized non-production/staging environment before production reliance.

---

> **Current supported deployment:** CourtZon is deployed as the repository
> Docker Compose stack (`docker-compose.yml`). Do not create separate standalone
> MySQL, Redis, backend, or frontend services in Coolify.
>
> **Legacy / Historical — Do Not Use for New Deployments:** the per-service
> steps below (Steps 1–8) are retained for historical reference only.
> **Exception:** §4.4 and §4.4.1 are current and apply to the Compose
> deployment even though they are located inside Step 4.
>
> The supported procedure is the Compose stack; the authoritative environment
> and Redis requirements are in §4.4/§4.4.1.

## Legacy / Historical — Do Not Use for New Deployments

## Step 1 — Create MySQL Service

### 1.1 Create Service
1. In Coolify, navigate to your project
2. Click **+ New Service**
3. Select **Database**
4. Choose **MySQL**

### 1.2 Configure

| Field | Value |
|-------|-------|
| Name | `courtzon-db` |
| Image | `mysql:8.0` |

### 1.3 Environment Variables

```
MYSQL_ROOT_PASSWORD=<YOUR_MYSQL_ROOT_PASSWORD>
MYSQL_DATABASE=courtzon_v3
```

### 1.4 Health Check

```json
{
  "test": ["CMD", "mysqladmin", "ping", "-h", "localhost", "-u", "root", "-p${MYSQL_ROOT_PASSWORD}"],
  "interval": 10,
  "timeout": 5,
  "retries": 10,
  "start_period": 30
}
```

### 1.5 Storage
Add persistent volume:
| Mount Path | Capacity |
|------------|----------|
| `/var/lib/mysql` | 20 GB |

### 1.6 Command (optional)
If Coolify supports command overrides, add:
```
--default-authentication-plugin=mysql_native_password --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
```

### 1.7 Deploy
Click **Deploy**. Wait for status **Healthy** before proceeding.

---

## Step 2 — Redis Service (provided by Docker Compose)

Redis is provisioned by the repository's Docker Compose configuration
(`docker-compose.yml`, service `redis`). Do **not** create a separate standalone
Redis service in Coolify.

- Service DNS name: `redis` (Compose supplies `REDIS_HOST: redis` to the
  backend; do not set a conflicting `REDIS_HOST`).
- Host port: published only on `127.0.0.1:${REDIS_PORT:-6379}:6379` (loopback).
- Authentication is mandatory (`REDIS_PASSWORD_FILE` in production); Redis starts with an ACL file
  on a dedicated tmpfs and its healthcheck authenticates with `REDISCLI_AUTH`.
- Persistence: the `redis_data` volume mounted at `/data` is preserved.

The authoritative configuration and acceptance checks are in
**4.4.1 Redis authentication (ACL SHA-256 hash) and privilege drop**.

---

## Step 3 — Import Database

MySQL must be **Healthy** before continuing (Redis is started by the Compose stack).

### 3.1 Access MySQL Terminal
In Coolify, open the terminal for the `courtzon-db` service.

### 3.2 Download Schema File
From the terminal, download the baseline schema:
```bash
# Option A: copy-paste from a local file
# Open database/baseline/001_courtzon_v3.sql on your machine,
# copy the entire contents, and paste into the terminal.

# Option B: wget from a URL (if you've hosted the file)
wget https://raw.githubusercontent.com/<your-repo>/master/database/baseline/001_courtzon_v3.sql
```

### 3.3 Import Schema
```bash
mysql -u root -p"<YOUR_MYSQL_ROOT_PASSWORD>" courtzon_v3 < 001_courtzon_v3.sql
```

**Expected:** 163 tables created. Verify:
```bash
mysql -u root -p"<YOUR_MYSQL_ROOT_PASSWORD>" -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='courtzon_v3' AND TABLE_TYPE='BASE TABLE';"
# Output: 163
```

### 3.4 Import Seed Data
```bash
# Download and import seed data
mysql -u root -p"<YOUR_MYSQL_ROOT_PASSWORD>" courtzon_v3 < 001_baseline.sql
```

**Expected:** Reference data loaded. Verify:
```bash
mysql -u root -p"<YOUR_MYSQL_ROOT_PASSWORD>" -e "SELECT COUNT(*) FROM courtzon_v3.users; SELECT COUNT(*) FROM courtzon_v3.roles; SELECT COUNT(*) FROM courtzon_v3.permissions;"
# Output: 3, 9, 555
```

### 3.5 Create Database Users
```bash
# Paste the contents of backend/scripts/setup-db-users.sql
mysql -u root -p"<YOUR_MYSQL_ROOT_PASSWORD>"

# Then set actual passwords:
SET PASSWORD FOR 'courtzon_app'@'%' = '<YOUR_DB_PASSWORD>';
SET PASSWORD FOR 'courtzon_migration'@'%' = '<YOUR_MIGRATION_PASSWORD>';
SET PASSWORD FOR 'courtzon_backup'@'%' = '<YOUR_BACKUP_PASSWORD>';
SET PASSWORD FOR 'courtzon_readonly'@'%' = '<YOUR_READONLY_PASSWORD>';
FLUSH PRIVILEGES;
EXIT;
```

### 3.6 Verify Users
```bash
mysql -u root -p"<YOUR_MYSQL_ROOT_PASSWORD>" -e "SELECT user, host FROM mysql.user WHERE user LIKE 'courtzon_%';"
```
**Expected:** 4 users (courtzon_app, courtzon_migration, courtzon_backup, courtzon_readonly).

---

## Step 4 — Create Backend Service

### 4.1 Create Service
1. Click **+ New Service**
2. Select **Application**
3. Choose **Dockerfile** as source type

### 4.2 Configure — Source

| Field | Value |
|-------|-------|
| Repository URL | `<your-github-repo-url>` |
| Branch | `master` |
| Build Pack | **None** (Dockerfile-based) |
| Dockerfile Path | `backend/Dockerfile` |
| Build Context | `/` (repository root) |

### 4.3 Configure — General

| Field | Value |
|-------|-------|
| Name | `courtzon-backend` |
| Ports | `3000:3000` |

> **Current:** this subsection applies to the supported Compose deployment; the
> surrounding Step 4 service-creation steps are legacy.

### 4.4 Environment Variables

Copy-paste the entire block into Coolify's environment variable field:

```
NODE_ENV=production
LOG_LEVEL=info
PORT=3000

# Database
DB_HOST=courtzon-db
DB_PORT=3306
DB_NAME=courtzon_v3
DB_USER=courtzon_app
# CZ-035-B: file path, not the value.
DB_PASSWORD_FILE=/run/secrets/db_password
# CZ-035: dedicated migration account (consumed only by the migration runner).
DB_MIGRATION_USER=courtzon_migration
DB_MIGRATION_PASSWORD_FILE=/run/secrets/db_migration_password

# Redis
REDIS_PORT=6379
REDIS_PASSWORD_FILE=/run/secrets/redis_password
REDIS_DB=0

# CZ-035-B: per-service secret files (paths are not secrets).
COURTZON_SECRET_ROOT=/etc/courtzon/secrets   # host/preflight root
COURTZON_CONTAINER_SECRET_ROOT=/run/secrets # in-container root for CLI validation
CZ_REQUIRE_FILE_SECRETS=1
MYSQL_ROOT_PASSWORD_FILE=/run/secrets/root_password

# URLs
APP_URL=https://api.courtzon.cloud
WEBHOOK_BASE_URL=https://api.courtzon.cloud
CORS_ORIGINS=https://courtzon.cloud,https://www.courtzon.cloud,https://admin.courtzon.cloud

# Security
SESSION_SECRET_FILE=/run/secrets/session_secret
# CZ-035: trust X-Forwarded-* only from the reverse-proxy network. Never true.
TRUST_PROXY=172.16.2.0/24
# JWT_SECRET has no consumer in the repository. Do not add a file for it until
# an external consumer is verified.
ENABLE_API_DOCS=false

# Migration environment — MUST be explicitly 'production' on Hostinger.
# The full chain 001–162 is now PRODUCTION_SAFE (Phase 0 / Group 3 promoted the
# Academy G2–G8 migrations after verifying Hostinger at migration 162). Any
# FUTURE LOCAL_DOCKER_ONLY migration is skipped and never recorded unless
# COURTZON_MIGRATION_ENV=local; unset is UNKNOWN (fail-closed).
COURTZON_MIGRATION_ENV=production

# Storage (S3-compatible)
STORAGE_PROVIDER=s3
S3_ENDPOINT=<YOUR_S3_ENDPOINT>
S3_BUCKET=<YOUR_S3_BUCKET>
S3_ACCESS_KEY=<YOUR_S3_ACCESS_KEY>
S3_SECRET_KEY_FILE=/run/secrets/s3_secret_key
S3_REGION=auto
S3_PUBLIC_URL=<YOUR_S3_PUBLIC_URL>

# Paymob (live)
PAYMENT_GATEWAY_PROVIDER=paymob
PAYMOB_API_KEY_FILE=/run/secrets/paymob_api_key
PAYMOB_SECRET_FILE=/run/secrets/paymob_secret
PAYMOB_PUBLIC_KEY_FILE=/run/secrets/paymob_public_key
PAYMOB_MERCHANT_ID_FILE=/run/secrets/paymob_merchant_id
PAYMOB_HMAC_SECRET_FILE=/run/secrets/paymob_hmac_secret
PAYMOB_SANDBOX=false

# Email (SMTP)
MAIL_TRANSPORT=smtp
MAIL_HOST=<YOUR_MAIL_HOST>
MAIL_PORT=<YOUR_MAIL_PORT>
MAIL_USER=<YOUR_MAIL_USER>
MAIL_PASS_FILE=/run/secrets/mail_pass
MAIL_FROM=<YOUR_MAIL_FROM>

# Monitoring / docs tokens (SEC-001/SEC-002) — see "SEC-001 / SEC-002 Operational Reference"
# Bearer only; no query token; no fallback between METRICS_TOKEN and API_DOCS_TOKEN.
# Backend production validation: required token >= 32 chars after trim and not a known placeholder.
# Cryptographic randomness is operator responsibility; generate two independent values.
# Configure METRICS_TOKEN and API_DOCS_TOKEN in approved secret management; do not commit real values.
# API_DOCS_TOKEN is required in production only when ENABLE_API_DOCS=true.
METRICS_TOKEN_FILE=/run/secrets/metrics_token
# API_DOCS_TOKEN_FILE=/run/secrets/api_docs_token

# Backup
BACKUP_ENCRYPTION_KEY_FILE=/run/secrets/backup_encryption_key
DB_BACKUP_PASSWORD_FILE=/run/secrets/db_backup_password

# NOTE: every active runtime secret above is file-based when its feature is
# enabled. The shared .env must contain only non-secret configuration and
# `*_FILE` paths. S3_ACCESS_KEY is an identifier; S3_SECRET_KEY remains a
# file-backed secret. Required mode rejects direct secret values.
```

> The backend's Redis host is supplied by Compose as `REDIS_HOST: redis`
> (`docker-compose.yml`), so it is intentionally not part of this list. The
> Compose service DNS name `redis` is authoritative for this deployment; do not
> set a conflicting `REDIS_HOST` in Coolify.

### 4.4.1 Redis authentication (ACL SHA-256 hash) and privilege drop

> **File-based update (CZ-035-B):** production provides the password through
> `REDIS_PASSWORD_FILE=/run/secrets/redis_password` (see §4.4.2). The
> `REDIS_PASSWORD` environment variable is a local-development fallback only.
>
> **Current:** applies to the supported Compose deployment.
>
> **Image caveat:** `redis:7-alpine` is a floating tag. The UID/GID, entrypoint,
> and ownership behavior described below are expected for the current image and
> must be re-verified after any image update. Pinning a digest is a separate
> change and is not performed here.

Redis authentication is mandatory: startup fails closed when
`REDIS_PASSWORD_FILE` is missing or unreadable (or the local `REDIS_PASSWORD`
fallback is blank).

At container start, the initialization shell runs as root **only** to prepare
the ACL file:

1. reads `REDIS_PASSWORD_FILE` (or the local fallback) and verifies it is non-empty,
2. computes SHA-256 over the exact password bytes (`printf "%s"` — no trimming,
   no re-encoding),
3. creates `/run/courtzon-redis` on the dedicated tmpfs, sets ownership to
   `redis:redis` and mode `0700`,
4. writes `user default on #<sha256> ~* &* +@all` to `users.acl`, sets
   ownership to `redis:redis` and mode `0600`,
5. unsets `REDIS_PASSWORD`,
6. executes the official `/usr/local/bin/docker-entrypoint.sh` with
   `redis-server` as the first argument.

Because the entrypoint receives `redis-server` as `$1` while still root, its
upstream privilege-drop path is **expected** to run: it corrects ownership of
existing root-owned AOF/RDB files under `/data`, then re-executes itself via
`setpriv --reuid redis --regid redis --clear-groups`. The Redis process is
**expected** to run as UID 999 / GID 1000, not root, and finally run
`redis-server ... --aclfile /run/courtzon-redis/users.acl`. This is expected
configuration, not runtime-verified by this document.

The plaintext password is never part of Redis argv (only the ACL path is); the
ACL file contains only the SHA-256 hash. The hash is not a usable credential,
but use a random 32-byte hex value (`openssl rand -hex 32`) so offline brute
force is infeasible.

Remaining exposure: the secret **file** is readable by root on the host and by
the container process that mounts it. `docker inspect .Config.Env` shows only
the path (and the local fallback if set). Anyone with Docker/root access can
read the file or the fallback; protect host access accordingly.

Provisioning in Coolify:

- Provision `REDIS_PASSWORD_FILE` as a **runtime** file mount (never "Available
  during build", never a build argument).
- Deploy Redis and the backend in the same deployment so both receive the same
  value.
- Do not edit the generated Compose file on the server.

Acceptance checks (after an authorized deployment):

- `grep -E '^(Uid|Gid):' /proc/1/status` inside the Redis container is expected
  to show `999` / `1000` (not `0`); confirm at runtime.
- `docker top <redis>` and `/proc/1/cmdline` do **not** expose the password.
  Redis may rewrite its visible process title via `setproctitle`; the title can
  be just `redis-server *:6379`. The absence of `--aclfile` there is **not**
  evidence that ACL configuration is missing.
- `docker inspect .Config.Cmd` shows the configured command reading
  `/run/secrets/redis_password`; it contains no secret value. Do not print
  `Config.Env`; it contains the path (and the local fallback, if set).
- Where operational access is authorized, `redis-cli CONFIG GET aclfile`
  (authenticated, subject to ACL command permissions) is a **diagnostic check**
  for the active ACL file path. Its behavior and required permissions must be
  validated in the authorized runtime environment; this document does not
  establish runtime success.
- `docker exec <redis> sh -c 'ls -ld /run/courtzon-redis /run/courtzon-redis/users.acl'`
  shows `redis redis` ownership with `0700`/`0600`; the file contains only a
  64-character hash.
- Existing `/data` files are expected to be owned by `redis` after startup
  (the official entrypoint is expected to correct ownership before dropping
  privileges). Verify at runtime.
- Unauthenticated `redis-cli ping` returns `NOAUTH`; with `REDISCLI_AUTH` it
  returns `PONG`.
- Backend `/health/ready` returns 200 and BullMQ processes jobs; AOF/RDB writes
  continue after the privilege drop.
- Logs contain no password or hash-to-password material.

tmpfs compatibility with Coolify has **not** been verified yet. During the
first authorized deployment, confirm the tmpfs mount exists and has mode
`0700`; if the platform does not preserve `tmpfs`, stop and re-plan (the
startup script would fall back to the container writable layer, which is still
`0600` but not memory-backed).

To rotate the password, rewrite the value in the mounted file (or update the
local `REDIS_PASSWORD` fallback), update the backend's copy of the same value,
and redeploy Redis and the backend together; the `redis_data` volume (AOF) is
preserved.

### 4.4.2 File-based production secrets (CZ-035-B)

Coolify 4.7.10 injects the shared `.env` into every Compose service. The
supported design keeps **no runtime secret values** in that file. Each service
receives only its own read-only secret directory, mounted from
`${COURTZON_SECRET_ROOT}/<service>:/run/secrets:ro`.

**Host layout (owner-provided, outside the repository):**

```
/etc/courtzon/secrets/
  backend/   session_secret db_password redis_password paymob_api_key
             paymob_secret paymob_hmac_secret paymob_public_key
             paymob_merchant_id metrics_token
             s3_secret_key backup_encryption_key db_backup_password
             db_migration_password api_docs_token mail_pass super_admin_password
  mysql/     root_password
  redis/     redis_password
  prometheus/ metrics_token
  grafana/   admin_password
  readonly/  db_password   (host-only; not bind-mounted into any container)
```

`S3_SECRET_KEY`, `BACKUP_ENCRYPTION_KEY`, `DB_BACKUP_PASSWORD`,
`DB_MIGRATION_PASSWORD`, `API_DOCS_TOKEN` and `MAIL_PASS` are feature secrets. Their enablement is
explicit: `STORAGE_PROVIDER=s3|r2`, `MAIL_TRANSPORT=smtp`,
`ENABLE_API_DOCS=true`, and `CZ_SECRET_BACKUP_ENABLED=1` (default). When a
feature is enabled, its file is mandatory in required mode even if its `*_FILE`
variable is empty. A disabled feature needs no file; `CZ_SECRET_BACKUP_ENABLED=0`
is the explicit backup opt-out. `DB_MIGRATION_PASSWORD` is required when
`DB_MIGRATION_USER` is set; both must be configured together. The backend
entrypoint unsets the migration password, its file path and descriptor before
starting the application server, so only the migration runner receives it.
`SUPER_ADMIN_PASSWORD` is a one-time bootstrap secret loaded only through
`with-bootstrap-secrets.sh` with `CZ_BOOTSTRAP_MODE=1`; it is not a backend
startup requirement.

The host/preflight path and the in-container path are distinct:
`COURTZON_SECRET_ROOT` is the host directory used for mounts and host
preflight; `COURTZON_CONTAINER_SECRET_ROOT` defaults to `/run/secrets` and is
the root validated by in-container Node/shell CLI consumers. The bind source
is still `${COURTZON_SECRET_ROOT}/<service>`; the container path is
`/run/secrets`.

In required mode (`CZ_REQUIRE_FILE_SECRETS=1`) the loader rejects direct secret
variables by name, including `SESSION_SECRET`, `DB_PASSWORD`,
`DB_MIGRATION_PASSWORD`, `REDIS_PASSWORD`, Paymob private keys,
`METRICS_TOKEN`, optional feature secrets, `MYSQL_ROOT_PASSWORD`,
`MYSQL_PASSWORD`, `GRAFANA_PASSWORD`, `SUPER_ADMIN_PASSWORD`, `JWT_SECRET` and
`SECRET_KEY`. Use `*_FILE` only.
Direct values must be removed from Coolify/.env before required mode is enabled.
MySQL and Redis startup wrappers also reject direct `MYSQL_ROOT_PASSWORD` /
`REDIS_PASSWORD` in required mode; Prometheus, Grafana and Frontend still rely
on external Coolify `.env` cleanup for Config.Env exposure because they have no
custom secret-loader entrypoint.

- Parent directory: `0700 root:root`.
- Backend (`appuser` UID 101/GID 102), MySQL (`mysql` UID 999/GID 999) and
  Redis (`redis` UID 999/GID 1000) read their files as root before dropping
  privileges: per-service directory `0700`, files `0400 root:root`.
- Prometheus runs as `nobody` (UID/GID 65534): directory `0755`, file `0444`.
- Grafana runs as UID 472 (GID 0): directory `0755`, file `0444`.
- Write files with `printf '%s'` (no trailing newline) and never echo values.
  The backend loader and Redis both remove exactly one trailing newline; the
  provisioning contract avoids adding any.
- The MySQL wrapper (`database/docker-entrypoint-wrapper.sh`) makes a non-empty
  `MYSQL_ROOT_PASSWORD_FILE` authoritative during migration: it unsets the
  legacy `MYSQL_ROOT_PASSWORD` instead of letting the official entrypoint fail
  on both being set.

**Privilege-drop hand-off (CLI consumers).** The backend entrypoint validates
and loads every secret as root, then hands the *validated descriptor* of each
file to the command it is about to run as `appuser` (`cz_export_secret_fds` in
`backend/scripts/load-file-secrets.sh`). A CLI such as `docker compose run
backend node scripts/seed.js` therefore consumes an already-open descriptor
instead of reopening a root-only `0400` file. The environment variable
`CZ_SECRET_FD_<KEY>` only *names* a descriptor; `backend/scripts/secret-file.js`
re-derives its identity from the kernel (`fstat` plus the resolved
`/proc/self/fd` path) and rejects anything that is not the expected regular file
inside `COURTZON_SECRET_ROOT`. An environment variable alone cannot forge this:
without root access the caller cannot obtain an open descriptor to the file.
The long-running server does not receive descriptors; it uses the loaded values.
The entrypoint re-executes itself under bash because dynamic descriptor
allocation needs bash; without bash the export is a no-op and unprivileged CLI
consumers fail closed.

Descriptor inheritance into the delegated shell is **explicit**: the Node CLI
(`backend/scripts/secret-fd-handoff.js`) validates every `CZ_SECRET_FD_<KEY>`
descriptor, builds a `stdio` array that maps the parent descriptors to child
fds starting at 3 in sorted-key order, and rewrites the child environment to
those child fd numbers. Unknown `CZ_SECRET_FD_*` names are rejected in required
mode. A caller may pass an explicit key allowlist; descriptors outside that
allowlist are closed by the planner and removed from the child environment.
Mapped descriptors remain owned by the trusted entrypoint and are not closed by
the planner. `stdio: 'inherit'` is used only when no descriptor is mapped at all
(the normal no-descriptor path); it is not used as the secret handoff. This path
is Linux-only and is exercised by the `secret-fd-handoff` and
`cli-shell-secret-handoff` tests.

**Redis and MySQL secret reads.** Redis startup and its healthcheck, and the
MySQL healthcheck, no longer use check-then-`cat`. They open the file once with
the shell (`exec 3<file`), verify the kernel-resolved `/proc/self/fd/3` path
equals the expected file (which also rejects a swapped symlink), confirm it is a
regular file through the descriptor, and read from the descriptor. The password
is never placed in a process argument list (`REDISCLI_AUTH` / `MYSQL_PWD` only)
and never printed. Prometheus and Grafana read their own mounted files through
their native `credentials_file` / `__FILE` mechanisms; they have no repository
code path to harden and remain dependent on the `0444` provisioning contract.

Docker runs a healthcheck with the container's configured user, which is not the
uid the service drops to. Both services therefore pin `user: "0:0"` in
`docker-compose.yml`: the short-lived init/entrypoint and the healthcheck run as
root, while `redis-server` still drops to `redis` and `mysqld` still drops to
`mysql`. This removes any dependency on undocumented image defaults and does not
widen the secret-file modes (`0700` directory, `0400` file).

Because the root start is required for both, an explicit `user: "0:0"` is the
repository-established contract rather than an assumption about image metadata.

The CLI wrappers (`seed.js`, `migrate.js`) delegate to the POSIX shell engines
(`scripts/seed.sh`, `scripts/migrate.sh`). The wrappers remove every direct
secret value from the child environment (`backend/scripts/secret-env-keys.js`)
so the shell direct-secret guard keeps rejecting untrusted input, and the shell
loader resolves the inherited descriptor itself through the same trusted reader
(`read-secret-value.js --fd`). `--check-secrets-only` exercises that handoff, so
a broken delegation is detected without opening a database connection.

The backend enforces root ownership of its secret files
(`CZ_SECRET_ENFORCE_ROOT_OWNER=1`, set by `docker-compose.yml`) in addition to
the `0400` mode check. Host-side CLI tooling keeps the mode check only, because
it may legitimately run under the deploying account; host ownership is enforced
by `scripts/preflight-secret-files.sh`.

**Required operational entry point — production-like validation:**

Use the launcher, not a direct `docker compose` command:

```bash
COURTZON_SECRET_ROOT=/etc/courtzon/secrets \
  sh scripts/compose-with-preflight.sh \
  -f docker-compose.yml -f docker-compose.production-like.yml up -d
```

The launcher runs `scripts/preflight-secret-files.sh` first and stops before
Compose if it fails. It preserves every Compose argument and the final Compose
exit code. A direct `docker compose` invocation **bypasses this gate**; Docker
itself does not enforce it. Coolify does not invoke this launcher, so a
**manual host-side preflight is mandatory** before every deployment. Keep
auto-deploy disabled during the migration.

For a complete inventory check (including optional feature secrets), run the
preflight with `CZ_PREFLIGHT_FULL_SECRET_SET=1` and the same optional `*_FILE`
variables that the deployment uses.

**Monitoring detection:** the launcher parses `--profile`/`--profiles` and
`COMPOSE_PROFILES` from the actual Compose invocation and sets the internal
`CZ_PREFLIGHT_MONITORING` flag. Do not set that flag manually. Monitoring secret
checks run only when the monitoring profile is selected; otherwise they are
skipped.

**Local development:**

```bash
sh scripts/compose-with-preflight.sh up -d
```

In local mode the launcher creates only the empty
`./.courtzon-secrets/{backend,mysql,redis,prometheus,grafana}` directories so
the `create_host_path: false` mounts have a source. It never creates secret
files. Services continue to use the direct `.env` fallback
(`CZ_REQUIRE_FILE_SECRETS=0`). A direct `docker compose` invocation can fail if
those directories are missing.

`docker-compose.production-like.yml` sets `CZ_REQUIRE_FILE_SECRETS=1` for
`mysql`, `redis` and `backend`. Do not use it on a workstation without the
owner-provisioned files.

**Symlinks and missing sources:** the preflight rejects symlinked secret roots,
service directories and files. Secret mounts use long bind syntax with
`read_only: true` and `create_host_path: false`, so a missing host directory
fails instead of being created silently. Direct Compose invocations bypass both
protections.

**Production Redis volume identity (owner-only):**

The local repository Compose uses the project-scoped `redis_data` volume. The
production Coolify artifact (previously observed at
`/data/coolify/applications/k10fyzmeoemrg9agnrr90zfk/docker-compose.yaml`)
declares the existing volume explicitly:

```yaml
k10fyzmeoemrg9agnrr90zfk_redis-data:
    name: k10fyzmeoemrg9agnrr90zfk_redis-data
```

The Redis service mounts the same explicit key at `/data`. Do **not** add this
name to the local Compose file or to any local override: local validation must
use the local `redis_data` volume. Before a production deployment, the owner
must confirm the regenerated Coolify artifact still contains the explicit
`name:` declaration above. If it resolves to a different name, stop and
re-plan; do not deploy, rename, or migrate the existing volume.

**Coolify variables (owner-only):**

```
COURTZON_SECRET_ROOT=/etc/courtzon/secrets   # host/preflight root
COURTZON_CONTAINER_SECRET_ROOT=/run/secrets # in-container root for CLI validation
CZ_REQUIRE_FILE_SECRETS=1
MYSQL_ROOT_PASSWORD_FILE=/run/secrets/root_password
# CZ-035 least-privilege database identities:
DB_USER=courtzon_app
DB_MIGRATION_USER=courtzon_migration
DB_MIGRATION_PASSWORD_FILE=/run/secrets/db_migration_password
DB_BACKUP_USER=courtzon_backup
DB_BACKUP_PASSWORD_FILE=/run/secrets/db_backup_password
# Trusted reverse-proxy network only; never true.
TRUST_PROXY=172.16.2.0/24
# Feature paths (required only when the feature is enabled):
# S3_SECRET_KEY_FILE=/run/secrets/s3_secret_key
# BACKUP_ENCRYPTION_KEY_FILE=/run/secrets/backup_encryption_key
# API_DOCS_TOKEN_FILE=/run/secrets/api_docs_token
# MAIL_PASS_FILE=/run/secrets/mail_pass
# SUPER_ADMIN_PASSWORD_FILE=/run/secrets/super_admin_password (bootstrap only)
# CZ_SECRET_BACKUP_ENABLED=1
```

Remove the runtime secret values from Coolify's shared environment once the
files are in place: `SESSION_SECRET`, `DB_PASSWORD`, `DB_MIGRATION_PASSWORD`,
`REDIS_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `PAYMOB_API_KEY`, `PAYMOB_SECRET`,
`PAYMOB_HMAC_SECRET`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_MERCHANT_ID`,
`METRICS_TOKEN`, `S3_SECRET_KEY`, `BACKUP_ENCRYPTION_KEY`,
`DB_BACKUP_PASSWORD`, `API_DOCS_TOKEN`, `MAIL_PASS`, `GRAFANA_PASSWORD`,
`SUPER_ADMIN_PASSWORD`, `JWT_SECRET`, `SECRET_KEY`.

`JWT_SECRET` and `SECRET_KEY` have no active internal consumer and must not be
described as required. `GRAFANA_PASSWORD` is legacy; Grafana uses
`GF_SECURITY_ADMIN_PASSWORD__FILE`. The Compose MySQL service explicitly sets
`MYSQL_USER` and `MYSQL_PASSWORD` to empty, so an injected pair cannot create an
application DB user.

**CZ-035 least-privilege database accounts:** `database/scripts/setup-db-users.sql`
and `backend/scripts/setup-db-users.sql` are identical. Provision four accounts
with unique passwords written to the files above: `courtzon_app` (DML only),
`courtzon_migration` (DDL/DML for migrations only), `courtzon_backup` (dump
privileges) and `courtzon_readonly` (SELECT/SHOW VIEW; host-only credential).
`courtzon_app` must never hold DDL privileges; the migration runner uses
`DB_MIGRATION_USER`/`DB_MIGRATION_PASSWORD_FILE` and the entrypoint removes that
credential before starting the app server. `DB_USER=root` is retired and must not
be used in production.

**Independent backend commands:** the main entrypoint loads all files before
starting the server. Commands invoked separately inside the backend image must
use the same loader explicitly, for example:

```bash
sh /app/scripts/with-file-secrets.sh node /app/scripts/migrate.js --status
sh /app/scripts/with-file-secrets.sh node /app/scripts/backup.js
```

In required mode these wrappers open validated secret descriptors and remove
the direct managed values from the exported environment before starting the
command; the command resolves secrets through `CZ_SECRET_FD_*`. Local mode
keeps the legacy direct-value fallback.

The host backup/restore scripts source the same loader when
`COURTZON_SECRET_ROOT` is set and required mode is enabled, and they refuse to
run without the secret root. Do not copy secret values into command arguments,
shell history, or process argv.

**Node CLI trust boundary:** `backend/scripts/secret-file.js` validates
`*_FILE` paths directly at the point of consumption. In required mode it
canonicalizes `COURTZON_SECRET_ROOT`, enforces the expected basename for each
key, rejects files outside the root, `..`, symlinked files/parents, symlink
escapes, non-regular files, group/world modes (Linux), empty/CR/whitespace-only
content, and U+00A0/U+2003. It opens with `O_NOFOLLOW` where supported, validates
via `fstat`, and reads from the same descriptor; a `*_FILE_LOADED` marker is
never trusted.

The CLI guard covers `verify-production.mjs`, `validate-payment-flow.mjs`,
`backfill-time-columns.mjs`, `final-simulation.mjs`, `migrate.js`, `seed.js`,
`backup.js`, `bootstrap-admin.js`, and `scripts/verify-production.sh`. The Node
entrypoints support a `--check-secrets-only` startup-only mode. `loadFileEnv`
reads `DB_PASSWORD_FILE` directly in required mode; `sync-ui-registry.js` and
`sync-translation-keys.js` use it and no longer read host `.env` in required
mode.

**Dev/E2E boundary:** seed-academy, seed-match/sport/tournament, e2e-*,
verify-match-migration and migrate-active-matches explicitly reject
`CZ_REQUIRE_FILE_SECRETS=1` before `.env` reads or service connections. They
must not be used as production maintenance entrypoints.

**One-time Super Admin bootstrap:** write the password to
`${COURTZON_SECRET_ROOT}/backend/super_admin_password` and run the bootstrap
through the dedicated wrapper, never by exporting the password:
```bash
sh /app/scripts/with-bootstrap-secrets.sh node /app/scripts/bootstrap-admin.js ...
```
The wrapper sets `CZ_BOOTSTRAP_MODE=1`; in required mode it requires the file
and rejects a direct `SUPER_ADMIN_PASSWORD`.

**Rotation:** write the new value in place, update the copies used by the
backend (`backend/redis_password`, `backend/metrics_token`) and the owning
service, then recreate the affected containers. Do not restore compromised
values during rollback; fix forward and keep the data volumes.

**Config.Env cleanup (mandatory deployment prerequisite):** local code cannot
remove values that Coolify injects through `.env`. After removing direct secret
values from Coolify, verify Docker `Config.Env` by **names only**: every service
must contain only `*_FILE` paths and non-secret configuration. A startup guard
rejects direct secret names in required mode, but the Docker metadata exposure
must still be cleaned externally.

**Validation:** inspect environment variable **names only** (never values),
confirm `/run/secrets` exists read-only in the intended service, and verify
`/health/ready`, Redis `NOAUTH`/authenticated `PONG`, MySQL health, Paymob
Sandbox payment and BullMQ processing. Frontend must have no `/run/secrets`
mount and no backend secret variables.

**Rollback:** the secret files and Redis/MySQL volumes persist across container
recreation. Roll back application code only; never restore the exposed
credential values. Follow the verified immutable image restoration procedure in
[`ROLLBACK_RUNBOOK.md`](../operations/ROLLBACK_RUNBOOK.md) (OI-05): no rebuild,
no `latest` retag, no database rollback; restoration sets
`COURTZON_SKIP_STARTUP_DB_SYNC=1`.

### 4.5 Health Check
In Coolify, set health check endpoint:
| Field | Value |
|-------|-------|
| Path | `/health/live` |
| Port | `3000` |
| Expected Status | `200` |
| Interval | `30s` |
| Timeout | `10s` |
| Start Period | `30s` |
| Retries | `5` |

### 4.6 Storage
Add persistent volume:
| Mount Path | Capacity |
|------------|----------|
| `/app/uploads` | 10 GB |
| `/app/backups` | 10 GB |

### 4.7 Deploy
Click **Deploy**. Wait for status **Healthy** before proceeding.

---

## Step 5 — Create Frontend Service

### 5.1 Create Service
1. Click **+ New Service**
2. Select **Application**
3. Choose **Dockerfile** as source type

### 5.2 Configure — Source

| Field | Value |
|-------|-------|
| Repository URL | `<your-github-repo-url>` |
| Branch | `master` |
| Build Pack | **None** (Dockerfile-based) |
| Dockerfile Path | `frontend/Dockerfile` |
| Build Context | `./frontend` |

### 5.3 Build Arguments

```
VITE_PAYMOB_PUBLIC_KEY=<YOUR_PAYMOB_PUBLIC_KEY>
```

### 5.4 Configure — General

| Field | Value |
|-------|-------|
| Name | `courtzon-frontend` |
| Ports | `80:80` |

### 5.5 Health Check

| Field | Value |
|-------|-------|
| Path | `/` |
| Port | `80` |
| Expected Status | `200` |
| Interval | `30s` |
| Timeout | `5s` |
| Start Period | `10s` |
| Retries | `3` |

### 5.6 Deploy
Click **Deploy**. Wait for status **Healthy** before proceeding.

---

## Step 6 — Configure Domains & SSL

### 6.1 Backend Domains
In the `courtzon-backend` service, add domain:

| Domain | Port |
|--------|------|
| `api.courtzon.cloud` | `3000` |

Enable **Force HTTPS**.

### 6.2 Frontend Domains
In the `courtzon-frontend` service, add domains:

| Domain | Port |
|--------|------|
| `courtzon.cloud` | `80` |
| `www.courtzon.cloud` | `80` |
| `admin.courtzon.cloud` | `80` |

Enable **Force HTTPS** for all.

### 6.3 SSL Verification
Wait 5-10 minutes for Let's Encrypt certificates. Verify:
```bash
curl -I https://courtzon.cloud
# Should return HTTP/2 200 with strict-transport-security header

curl -I https://api.courtzon.cloud/health
# Should return HTTP/2 200
```

---

## Step 7 — Production Smoke Test

### 7.1 Health Endpoints

Run each command and check the response:

```bash
# 1. Backend health
curl https://api.courtzon.cloud/health
# Expected: {"status":"ok","service":"courtzon-v2-backend",...}

# 2. Liveness
curl https://api.courtzon.cloud/health/live
# Expected: {"status":"ok"}

# 3. Readiness (includes DB + Redis checks)
curl https://api.courtzon.cloud/health/ready
# Expected: {"status":"ok","database":"connected","redis":"connected"}

# 4. Database connectivity
curl https://api.courtzon.cloud/health/database
# Expected: {"status":"ok","database":"connected","tables":163,...}

# 5. Redis connectivity
curl https://api.courtzon.cloud/health/redis
# Expected: {"status":"ok"}

# 6. Frontend
curl https://courtzon.cloud/
# Expected: 200 OK, HTML containing "CourtZon"

# 7. WWW redirect
curl -I https://www.courtzon.cloud/
# Expected: 200 OK

# 8. Admin panel
curl https://admin.courtzon.cloud/
# Expected: 200 OK (same SPA, route-based admin)
```

**☐ All 8 endpoints return 200**

### 7.2 First Login

Initial Super Admin credentials are provisioned through the approved secure
initialization process and are **never recorded in this document**.

1. Obtain the initial credential from the approved secret manager (or the
   owner-approved provisioning procedure).
2. Sign in through the UI or `POST /auth/login`, supplying the credential at
   runtime; never paste it into shell history or documentation.
3. Change the password immediately after the first login and store the new value
   in the approved secret manager.

**Expected response:** `200` with a `super_admin` user object and session
metadata.

> **Security warning:** any credential that was ever committed or published in
> this repository must be treated as compromised until it has been rotated
> through an authorized process. Redacting it from documentation does not make
> it safe. Production rotation has **not** been performed by this change.

### 7.3 Protected Endpoint Access

```bash
# Extract session token from the Set-Cookie header above, or use as Bearer token:
TOKEN="<session_token_from_login_response>"

# Test protected endpoint
curl -H "Authorization: Bearer $TOKEN" https://api.courtzon.cloud/roles
# Expected: 200 with 9 roles

curl -H "Authorization: Bearer $TOKEN" https://api.courtzon.cloud/admin/users
# Expected: 200 with 3 users

curl -H "Authorization: Bearer $TOKEN" https://api.courtzon.cloud/organisations
# Expected: 200 with 1 organisation
```

**☐ All 3 protected endpoints return 200**

### 7.4 Failed Auth Test

```bash
# Wrong password
curl -X POST https://api.courtzon.cloud/auth/login \
  -H "Content-Type: application/json" \
  -d '{"phoneNumber":"<REDACTED_PHONE>","countryCode":"+20","password":"wrong"}'
# Expected: 401

# No auth
curl https://api.courtzon.cloud/roles
# Expected: 401
```

**☐ Both return 401**

### 7.5 Public Endpoints

```bash
curl https://api.courtzon.cloud/public/theme
# Expected: 200

curl https://api.courtzon.cloud/public/languages
# Expected: 200

curl https://api.courtzon.cloud/sports
# Expected: 200

curl https://api.courtzon.cloud/public/translations/en
# Expected: 200
```

**☐ All 4 public endpoints return 200**

### 7.6 Security Headers

```bash
curl -I https://courtzon.cloud/ 2>&1 | grep -iE "x-frame|x-content|x-xss|referrer-policy|content-security-policy|permissions-policy"
```

**Expected output must include ALL of:**
```
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
X-XSS-Protection: 0
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(self "https://accept.paymob.com" "https://accept.paymobsandbox.com")
Content-Security-Policy: default-src 'self';...
```

**☐ All 6 security headers present**

### 7.7 SSL Verification

```bash
curl -I https://courtzon.cloud/ 2>&1 | grep -i "strict-transport-security"
# Expected: Strict-Transport-Security: max-age=31536000; includeSubDomains; preload

curl -I https://api.courtzon.cloud/health 2>&1 | grep -i "strict-transport-security"
# Expected: same HSTS header
```

**☐ HSTS header present on both frontend and backend**

---

## Step 8 — Post-Deployment Configuration

### 8.1 Change Super Admin Password (IMPORTANT)

Login to the admin panel at `https://admin.courtzon.cloud`, navigate to profile settings, and change the password from `<REDACTED_PASSWORD>` to a strong password immediately.

### 8.2 Configure Backup Schedule

In Coolify, add a scheduled backup for the `courtzon-db` service:
- **Schedule:** Daily at `01:00 UTC`
- **Retention:** 30 backups
- **Format:** SQL dump, compressed

### 8.3 Verify Backups

After the first backup runs, verify:
```bash
# List backup files in the backend container
# (accessible via Coolify terminal for courtzon-backend service)
ls -la /app/backups/
```

### 8.4 Enable Monitoring (Optional)

If using Prometheus/Grafana, configure the scrape endpoint:

```text
https://api.courtzon.cloud/metrics
Header: Authorization: Bearer <METRICS_TOKEN>
```

- Use `METRICS_TOKEN` only for `/metrics`; do not use `API_DOCS_TOKEN`.
- Bearer header only; query-string token is rejected.
- If using the repository Compose monitoring profile, provision the same `METRICS_TOKEN` value in `${COURTZON_SECRET_ROOT}/prometheus/metrics_token` on the host running that profile before startup.
- See **“SEC-001 / SEC-002 Operational Reference”** for the canonical procedure and non-verified limitations (Coolify provisioning, Docker Compose runtime behavior, Prometheus UID/GID and file permissions/readability).

---

## End of Legacy / Historical Reference

> The supported procedure is the Compose deployment described in the
> architecture note at the top of this runbook.

## Quick Verification Summary

After completing all steps, every box should be checked:

```
☐ Step 1 — MySQL Healthy
☐ Step 2 — Redis Healthy
☐ Step 3 — 163 tables, seed data imported, 4 DB users created
☐ Step 4 — Backend Healthy
☐ Step 5 — Frontend Healthy
☐ Step 6 — SSL active for all 4 domains
☐ Step 7.1 — 8/8 health endpoints → 200
☐ Step 7.2 — Login → 200 with super_admin
☐ Step 7.3 — 3/3 protected endpoints → 200
☐ Step 7.4 — 2/2 failed auth → 401
☐ Step 7.5 — 4/4 public endpoints → 200
☐ Step 7.6 — 6/6 security headers present
☐ Step 7.7 — HSTS on frontend + backend
☐ Step 8.1 — Super admin password changed
☐ Step 8.2 — Backup schedule configured
```

---

## First-Login Credentials

Initial Super Admin credentials are **not documented in this repository**.
Obtain them through the approved secure initialization process, then change the
password immediately and store the new value in the approved secret manager.

> Previously published credentials must be treated as compromised until they
> have been rotated through an authorized process. Production rotation has
> **not** been performed by this documentation change.

---

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Backend won't start | Verify MySQL + Redis are Healthy. Check DB_HOST=courtzon-db matches MySQL service name. |
| Frontend blank page | Verify VITE_PAYMOB_PUBLIC_KEY build arg is set. Rebuild after changing. |
| SSL certificate error | DNS may not have propagated. Wait 10 min, redeploy proxy. |
| Login returns 500 | Verify seed data imported. Check `SELECT * FROM users WHERE id=1;`. |
| Uploads fail | Verify S3 credentials. Check STORAGE_PROVIDER=s3. |
| Email not sending | Verify SMTP credentials. Default is `MAIL_TRANSPORT=log` (console only). |
| 401 on /api/ through frontend | Normal — auth requires direct API call. Use nginx proxy path `/auth/login`. |
| Container restarting | Check Coolify logs. Most common: missing SESSION_SECRET or DB_HOST wrong. |

---

**Runbook complete.** If all steps pass, CourtZon V3.0.0 is live in production.
