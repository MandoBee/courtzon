# Troubleshooting Guide

Common issues encountered while setting up and running CourtZon-V3, along with their solutions.

---

## MySQL Connection Refused

### Symptom

```
ECONNREFUSED 127.0.0.1:3306
Error: connect ECONNREFUSED
Backend fails to start — cannot connect to database
```

### Causes & Solutions

**1. MySQL is not running**

```bash
# Docker MySQL
docker compose ps mysql
docker compose logs mysql

# Local MySQL (Windows)
net start MySQL80
# or via Services GUI

# Check port
netstat -ano | findstr :3306
```

**2. Port conflict (Docker MySQL vs local MySQL)**

If you have a local MySQL on port 3306, use the Docker MySQL on port 3307:

```env
MYSQL_PUBLISH_PORT=3307
DB_PORT=3307
```

**3. Wrong hostname inside Docker**

Inside a Docker container, the backend must use the service name `mysql`, not `localhost`:

```env
DB_HOST=mysql    # inside Docker
DB_HOST=localhost # local development
```

**4. MySQL container not healthy**

The backend waits for MySQL to be healthy before starting. Check:

```bash
docker compose ps mysql
# STATUS should show "(healthy)"
```

If the container keeps restarting, check logs:

```bash
docker compose logs mysql --tail 50
```

**5. Authentication plugin issues**

The MySQL container starts with `--default-authentication-plugin=mysql_native_password`. If using a managed MySQL, ensure the backend user uses `mysql_native_password` or `caching_sha2_password`:

```sql
ALTER USER 'courtzon_app'@'%' IDENTIFIED WITH mysql_native_password BY 'password';
```

---

## Migration Failures

### Symptom

```
Migration script exits with errors
migration_history table shows FAIL
```

### Causes & Solutions

**1. Syntax error in migration SQL**

Check the migration file for typos. Test locally before running in production:

```bash
# Test the SQL directly (dry run on a test DB)
mysql -u root -p test_db < database/migrations/043_my_migration.sql
```

**2. Already-applied migration hash mismatch**

If the migration file was modified after being applied, the hash won't match. Check status:

```bash
node backend/scripts/migrate.js --status
```

Failed or rolled-back migrations require explicit operator review; the runner does not
retry them automatically.

```bash
# Roll back a migration (records a down event; does not delete up history)
node backend/scripts/migrate.js --rollback 042_broken_migration.sql
```

**3. Permission denied**

The migration user lacks `ALTER` or `CREATE` privileges:

```sql
GRANT ALTER, CREATE, DROP, INDEX, ALTER ROUTINE, CREATE ROUTINE ON courtzon_v2.* TO 'courtzon_migrator'@'%';
FLUSH PRIVILEGES;
```

**4. Foreign key constraint fails**

If a migration adds a foreign key but the referenced table/data doesn't exist yet. Ensure migrations are ordered correctly, or add the FK constraint after the data is in place.

---

## Docker Container Crashes

### Symptom

```
Container exits immediately after starting
docker compose ps shows "restarting" or "exited"
```

### Causes & Solutions

**1. Missing environment variables**

The backend container validates required env vars on startup. Missing `SESSION_SECRET` is the most common cause:

```bash
docker compose logs backend --tail 50
# Look for: "SESSION_SECRET is required in production"
```

**2. Port already in use**

```bash
# Check if port 3000 is already in use
netstat -ano | findstr :3000

# On Linux/Mac
lsof -i :3000

# Change the port in .env:
PORT=3001
```

**3. Out of memory**

```bash
docker stats --no-stream
# Check memory usage

# Increase memory limit in docker-compose.yml or Docker settings
```

**4. Health check failing**

If the health check fails, Docker will restart the container after `retries` attempts:

```bash
# Check health status
docker inspect courtzon-backend | jq '.[].State.Health'

# View health check logs
docker inspect --format='{{json .State.Health}}' courtzon-backend
```

**5. Docker Desktop on Windows**

Docker Desktop on Windows can hang or behave unexpectedly:

- Restart Docker Desktop
- Ensure WSL 2 backend is configured
- Increase resource limits (Settings → Resources → Advanced)

---

## Frontend Can't Reach Backend

### Symptom

```
Frontend loads but shows errors in the console:
Failed to load resource: net::ERR_CONNECTION_REFUSED
/api/some-endpoint 502 Bad Gateway
```

### Causes & Solutions

**1. Vite proxy not configured (local dev)**

The Vite dev server proxies `/api/*` to the backend. Check `frontend/vite.config.ts`:

```ts
const backend = process.env.BACKEND_URL || 'http://127.0.0.1:3000'
```

Ensure the backend is running on port 3000.

**2. CORS error (production)**

The backend rejects requests from unknown origins. Check `CORS_ORIGINS` in `.env`:

```env
CORS_ORIGINS=https://courtzon.com,https://www.courtzon.com
```

**3. Wrong API URL (Docker frontend)**

The Docker frontend is a static Nginx build. It uses `VITE_API_URL` which is baked in at **build time**. Rebuild if the URL changes:

```bash
VITE_API_URL=https://api.courtzon.com docker compose build frontend
```

**4. Backend not healthy**

Check:

```bash
curl http://localhost:3000/health/live
# Must return {"status":"ok","uptime":...}
```

**5. Nginx proxy misconfiguration**

In production, if using a custom reverse proxy, ensure:
- The proxy forwards `/` to the frontend container
- The proxy forwards `/api/` to the backend container
- WebSocket support is enabled (if needed)
- SSL termination is configured

---

## Paymob Integration Issues

### Symptom

```
Payment fails with "Invalid API key" or "Signature mismatch"
Webhook not received
Payment not reflected after successful checkout
```

### Causes & Solutions

**1. Wrong payment mode**

```env
# Development
PAYMENT_GATEWAY_PROVIDER=mock

# Staging (test Paymob)
PAYMENT_GATEWAY_PROVIDER=paymob
PAYMOB_SANDBOX=true

# Production
PAYMENT_GATEWAY_PROVIDER=paymob
PAYMOB_SANDBOX=false
```

**2. HMAC signature mismatch**

The `PAYMOB_HMAC_SECRET` must match exactly what's configured in the Paymob dashboard → Account → HMAC Secret.

**3. Wrong webhook URL**

Set `WEBHOOK_BASE_URL` to the publicly accessible API URL:

```env
WEBHOOK_BASE_URL=https://api.courtzon.com
```

Paymob sends the transaction callback to: `{WEBHOOK_BASE_URL}/payments/webhook/paymob`

Verify the endpoint is reachable from the internet:

```bash
curl -X POST https://api.courtzon.com/payments/webhook/paymob \
  -H "Content-Type: application/json" \
  -d '{"test": true}'
```

**4. API key permissions**

Ensure the Paymob API key has the correct permissions:
- **API Key** (Accept): For refunds and transaction queries
- **Secret Key** (`sk_`): For Intention API authentication
- **Public Key** (`pk_`): For Unified Checkout URL (browser-facing)
- **HMAC Secret**: For webhook signature verification

**5. Sandbox vs Live keys**

Paymob provides different keys for sandbox and live modes. Ensure you're using the correct set:

| Mode | Key prefix | URL |
|---|---|---|
| Sandbox | `pk_test_...`, `sk_test_...` | `https://accept.paymobsandbox.com` |
| Live | `pk_live_...`, `sk_live_...` | `https://accept.paymob.com` |

The CSP in `frontend/nginx.conf` allows both:

```
connect-src 'self' https://accept.paymob.com https://accept.paymobsandbox.com;
frame-src https://accept.paymob.com https://accept.paymobsandbox.com;
```

**6. Missing `VITE_PAYMOB_PUBLIC_KEY`**

For the frontend build, the Paymob public key is passed as a build argument:

```bash
docker compose build --build-arg VITE_PAYMOB_PUBLIC_KEY=pk_live_... frontend
```

---

## Redis Connection Issues

### Symptom

```
Error: connect ECONNREFUSED 127.0.0.1:6379
BullMQ: Error connecting to Redis
```

### Causes & Solutions

**1. Redis not running**

```bash
docker compose ps redis
docker compose logs redis --tail 20
```

**2. Wrong hostname**

```env
# Inside Docker
REDIS_HOST=redis

# Local development
REDIS_HOST=localhost
```

**3. Redis authentication failures (ACL SHA-256 hash)**

`REDIS_PASSWORD` (local development) or `REDIS_PASSWORD_FILE` (production) is
required. The Redis initialization and the backend fail closed when neither is
configured; the backend exits in production when the resolved value is absent.

At start, Redis derives a SHA-256 hash from the password, writes an ACL file
(`user default on #<hash> ...`, mode `0600`) under `/run/courtzon-redis`
(tmpfs `0700`), and starts with `--aclfile`. The plaintext password is never
passed to Redis.

**a) Missing or blank password**

```bash
docker compose logs redis --tail 50
docker exec <redis-container> sh -c 'env | cut -d= -f1 | sort | grep REDIS'
docker exec <redis-container> sh -c 'test -r /run/secrets/redis_password && echo READABLE || echo MISSING'
```

Add `REDIS_PASSWORD` to the local `.env`, or provision
`REDIS_PASSWORD_FILE` in production, then recreate Redis and the backend
together. Never print the value.

**b) ACL file or permission failure**

```bash
docker compose logs redis --tail 50
docker exec <redis-container> sh -c 'ls -ld /run/courtzon-redis /run/courtzon-redis/users.acl'
docker exec <redis-container> sh -c 'grep -E "^(Uid|Gid):" /proc/1/status'
```

Expect `drwx------ redis redis` (`0700`) and `-rw------- redis redis` (`0600`),
and Redis PID 1 running as `999`/`1000` (not `0`). The ACL file contains only
the 64-character hash. The initialization shell runs as root only to create and
hand over the ACL; the official image entrypoint then drops privileges via
`setpriv`. It also corrects ownership of existing AOF/RDB files under `/data`
before the drop.

If the ACL directory or file is still owned by root, Redis cannot read it and
exits. Do not "fix" this with ad-hoc `chown` on a running production container;
correct the Compose startup script and redeploy. Never print environment values
or the password.

**c) Backend/BullMQ authentication failures**

Symptoms: `NOAUTH Authentication required`, `WRONGPASS`, `invalid password`.

- Redis and the backend must resolve the **same** value (same file in
  production, or the same local env var).
- After changing it, recreate both:

  ```bash
  docker compose up -d redis backend
  ```

- Verify readiness without printing secrets:

  ```bash
  curl -fsS http://localhost:3000/health/ready
  docker exec <redis-container> sh -c 'REDISCLI_AUTH="$(cat /run/secrets/redis_password 2>/dev/null || printf "%s" "$REDIS_PASSWORD")" redis-cli ping'
  ```

  Never use `redis-cli -a`; it exposes the password in `ps`/argv.

**d) Password rotation**

Rewrite the file value **in place** (or update the local env var), update the
backend's copy of the same value, then recreate Redis and the backend in the
same deployment (`docker compose up -d redis backend`). The `redis_data` AOF
volume is preserved; do not delete volumes or run `FLUSHALL` to "fix"
authentication.

**e) Persistence errors after the privilege drop**

Redis now runs as `redis` (`UID 999`/`GID 1000`) instead of root. The official
entrypoint chowns any root-owned AOF/RDB files under `/data` before dropping
privileges, so existing data remains writable. If Redis reports a permission
error on `/data`, inspect ownership:

```bash
docker exec <redis-container> sh -c 'ls -ln /data'
```

Do not delete or truncate AOF/RDB files; fix the startup ownership path and
redeploy.

**f) File-based backend, MySQL, Paymob, monitoring and optional feature secrets (CZ-035-B)**

Production mounts `${COURTZON_SECRET_ROOT}/<service>:/run/secrets:ro`. The
backend entrypoint resolves `*_FILE` variables before migrations and before
dropping privileges; MySQL uses `MYSQL_ROOT_PASSWORD_FILE`, Prometheus uses
`/run/secrets/metrics_token` via `credentials_file`, and Grafana uses
`GF_SECURITY_ADMIN_PASSWORD__FILE`.

Feature files are required when the feature is enabled:
`STORAGE_PROVIDER=s3|r2` requires `S3_SECRET_KEY_FILE`;
`MAIL_TRANSPORT=smtp` requires `MAIL_PASS_FILE`;
`ENABLE_API_DOCS=true` requires `API_DOCS_TOKEN_FILE`;
`CZ_SECRET_BACKUP_ENABLED=1` (default) requires
`BACKUP_ENCRYPTION_KEY_FILE` and `DB_BACKUP_PASSWORD_FILE`.
`SUPER_ADMIN_PASSWORD_FILE` is required only through the bootstrap wrapper
(`CZ_BOOTSTRAP_MODE=1`). Use `CZ_PREFLIGHT_FULL_SECRET_SET=1` with
`scripts/preflight-secret-files.sh` to validate the complete inventory even
when a feature is disabled.

Required mode rejects direct secret variables by name; remove them from
Coolify/.env. A missing/empty `*_FILE`, empty file, CR-containing file or
whitespace-only file fails closed. Do not create placeholder values in the
repository. Coolify `.env` cleanup and `Config.Env` verification remain
mandatory separate steps.

Node CLI consumers validate the file directly at the point of consumption
(`backend/scripts/secret-file.js`). `*_FILE_LOADED` environment markers are
not trusted and cannot be used to bypass required mode. Files must have the
expected basename and be strictly inside the canonical `COURTZON_SECRET_ROOT`;
`..`, symlinked files/parents, outside-root paths and non-regular files fail.
The file is opened with `O_NOFOLLOW` where supported and read from the same
descriptor. U+00A0 and U+2003 are rejected; other Unicode is preserved. The
protected CLI scripts support `--check-secrets-only` for a startup-only check.
Dev/E2E/seed scripts reject required mode before `.env` or connection work.

If startup reports `SESSION_SECRET is required`, `DB_PASSWORD is required`,
`REDIS_PASSWORD is required`, or a Paymob key is missing:

- Confirm `CZ_REQUIRE_FILE_SECRETS=1` in production.
- Confirm the expected file exists and is readable, without printing it:
  `docker exec <container> sh -c 'test -r /run/secrets/<name> && echo READABLE || echo MISSING'`.
- Confirm the service mount is read-only and comes from the intended
  per-service directory (`docker inspect` shows the mount metadata, not values).
- Recreate the affected service after fixing the file. Never print secret
  values, and never put them back into the shared Coolify `.env`.

**4. Redis port conflict**

If another service uses port 6379, change the Redis port:

```env
REDIS_PORT=6380
REDIS_PUBLISH_PORT=6380
```

---

## Slow Queries

### Symptom

```
API endpoints take >2 seconds to respond
High database CPU usage
Page load times >5 seconds
```

### Causes & Solutions

**1. Missing indexes**

Identify slow queries:

```sql
-- MySQL slow query log
SET GLOBAL slow_query_log = 'ON';
SET GLOBAL long_query_time = 1;

-- View slow queries
SHOW VARIABLES LIKE 'slow_query_log_file';
```

**2. N+1 queries**

Check backend logs for repeated identical queries. Ensure the backend code uses batch loading or eager loading instead of lazy loading in loops.

**3. Large result sets**

Ensure all list endpoints are paginated. The frontend should use React Query with proper pagination.

**4. Missing connection pool**

The backend uses `mysql2/promise` with a connection pool. Check pool settings in `backend/src/database/mysql.ts`. Increase `connectionLimit` if hitting the ceiling.

**5. Redis cache misses**

If a query is frequently executed but not cached, add caching:

- Use Redis for read-heavy data (sports, amenities, product listings)
- Cache API responses with TTL
- Invalidate cache on relevant mutations

**6. Full table scans**

Use `EXPLAIN` to check query plans:

```sql
EXPLAIN SELECT * FROM bookings WHERE status = 'pending';
```

Ensure indexed columns are used in `WHERE` clauses.

---

## Disk Space / Backup Issues

### Symptom

```
Backup script fails with "No space left on device"
MySQL crashes with "table is full"
Docker containers paused
```

### Causes & Solutions

**1. Backup directory full**

Backups accumulate in `backups/` with 30-day retention. If the drive is full:

```bash
# Check disk usage
df -h

# Check backup directory size
du -sh backups/

# Manual cleanup
rm backups/courtzon_2026_05_*.sql.gz*
```

**2. MySQL data directory too large**

The MySQL Docker volume grows with data and binary logs:

```bash
# Check volume size
docker exec courtzon-mysql du -sh /var/lib/mysql

# Purge binary logs (if not needed for replication)
docker exec courtzon-mysql mysql -e "PURGE BINARY LOGS BEFORE NOW() - INTERVAL 3 DAY;"
```

**3. Docker overlay disk full**

Docker stores images, containers, and volumes in its own directory:

```bash
# Clean up unused images and volumes
docker system prune -a --volumes

# Check Docker disk usage
docker system df
```

**4. Backup encryption consumes space**

Encrypted backups (`*.sql.gz.enc`) have similar size to the compressed backups. If both encrypted and unencrypted backups are kept, disk usage doubles. Ensure your retention policy handles both.

**5. Uploads directory growing**

The `backend/uploads/` directory can grow large with user uploads:

- Configure S3/R2 storage for production
- Set up lifecycle policies in your S3 provider
- Use the `scripts/backup-cron.sh` to sync uploads to remote storage and optionally clean local files

---

## Generic Container Troubleshooting

```bash
# View logs for a specific service
docker compose logs backend
docker compose logs backend --tail 100 -f

# Inspect a running container
docker exec -it courtzon-backend sh

# Check environment variable NAMES inside the container (never values)
docker exec courtzon-backend sh -c 'env | cut -d= -f1 | sort'

# Restart a service
docker compose restart backend

# Full rebuild and restart
docker compose build backend && docker compose up -d backend
```

> Environment values may contain secrets (for example `REDIS_PASSWORD`). Print
> variable names only, and never paste environment values into logs or shared
> reports. Docker still stores the configured values in the container's
> `Config.Env`; printing names does not remove or hide them from the container
> configuration.

---

## Getting Help

If an issue persists:

1. Check the logs: `docker compose logs [service] --tail 100`
2. Verify environment variable names only: `docker exec [container] sh -c 'env | cut -d= -f1 | sort'`
3. Check health endpoints: `curl http://localhost:3000/health`
4. Review the [AGENTS.md](../AGENTS.md) for automated agent rules
5. Open an issue in the repository with:
   - The exact error message
   - Steps to reproduce
   - Relevant logs
   - Docker version and OS
