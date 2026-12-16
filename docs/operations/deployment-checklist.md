# Production Deployment Checklist (v1)

> Run before EVERY production deployment. Store with deployment docs.

## Pre-Deploy

- [ ] **Backup DB**: `mysqldump -u root -p courtzon_v3 > backup_$(date +%Y%m%d_%H%M%S).sql`
- [ ] **Verify backup**: Check file size > 0 and `grep -c "CREATE TABLE"` matches expected table count
- [ ] **Check migrations**: Compare `ls database/migrations/*.sql | sort | tail -1` with `SELECT filename FROM migration_history ORDER BY id DESC LIMIT 1`
- [ ] **Git status**: `git status` — must be clean, on master, up to date with origin
- [ ] **Environment validation**: Verify `.env` has all required variables (compare with `.env.example`)
- [ ] **Build metadata (Coolify)**: backend app → **Advanced → Build → Source commit availability** = **Available during build** (required so the image bakes the real commit); no stale `GIT_COMMIT` variable defined

## Gateway Validation

- [ ] **DNS resolution**: From the server, verify `accept.paymob.com` resolves
- [ ] **HTTPS reachable**: `curl -I https://accept.paymob.com` returns HTTP response
- [ ] **Credentials present**: `PAYMOB_API_KEY`, `PAYMOB_SECRET`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_MERCHANT_ID`, `PAYMOB_HMAC_SECRET` all set
- [ ] **Webhook URL**: `WEBHOOK_BASE_URL` is publicly accessible (test from external network)

## Deploy

- [ ] **Build**: `SOURCE_COMMIT=$(git rev-parse HEAD) docker compose build backend frontend`
- [ ] **Deploy**: `docker compose up -d`
- [ ] **Wait for healthy**: `docker compose ps` shows all services `(healthy)`

## Post-Deploy Verification

- [ ] **/health/live**: `curl /health/live | jq .status` → `"ok"`
- [ ] **/health/version**: `curl /health/version | jq '{gitCommit, gitCommitSource, gitCommitConsistent, gitCommitMismatch, imageGitCommit, platformGitCommit}'` → `gitCommit` matches the deploy SHA, `gitCommitConsistent` is `true`, `gitCommitMismatch` is `false`. Under the current Coolify configuration expect `gitCommitSource: "image"`, `imageGitCommit` equal to the deploy SHA, and `platformGitCommit: "unknown"` (runtime platform metadata is not available)
- [ ] **/payments/health**: `curl /payments/health` (with admin token)
  - `gatewayConfigured` → `true`
  - `gatewayConnectivity` → `"ok"`
  - `migrationSynced` → `true`
  - `staleOver15min` → `0`
- [ ] **Frontend**: `curl /` returns HTTP 200 with valid HTML
- [ ] **Webhook endpoint**: `curl -X POST /payments/webhook -d '{}'` returns 401 (HMAC active)
- [ ] **API reachable**: `curl /sports` returns data
- [ ] **Auth working**: `curl -X POST /auth/login` with test credentials returns token

## Smoke Tests

- [ ] **Create booking**: `POST /bookings` with valid payload → returns intent ID + payment URL
- [ ] **Create order**: `POST /marketplace/orders` with valid cart → returns order ID + payment URL
- [ ] **Payment health**: No stale payments (>15 min), no unexpected failed intents
- [ ] **Sync cron**: `docker compose logs backend | grep "sync_pending_payments"` → shows completion

## Rollback Validation (OI-05)

- [ ] **Immutable rollback manifest verified**: `sudo /usr/local/sbin/courtzon-rollback verify` → `PASS` (current + 2 previous successful deployments; retained tags/image IDs/RepoDigests match; host prune guard safe)
- [ ] **Selected previous pair verified**: `sudo /usr/local/sbin/courtzon-rollback select --role previous` shows one deployment id/commit plus exact retained frontend/backend refs, image IDs and RepoDigests
- [ ] **Previous image compatibility verified**: backend baked commit, `expected-migration`, TLS/migration/security scripts passed; see [`ROLLBACK_RUNBOOK.md`](../operations/ROLLBACK_RUNBOOK.md)
- [ ] **Rollback command ready (no rebuild)**: `sudo /usr/local/sbin/courtzon-rollback restore --role previous` dry-run validates exact retained images and merged Compose config; `--apply` uses `--no-build`/`pull_policy: never` and only recreates frontend/backend
- [ ] **DB rollback NOT needed**: migrations are additive-only; restoration sets `COURTZON_SKIP_STARTUP_DB_SYNC=1` and does not touch MySQL/Redis/volumes
- [ ] **Host prune guard safe**: `/etc/cron.d/docker-image-prune` is dangling-only (`docker image prune -f`, never `-a/--all`); `/etc/cron.d/courtzon-rollback-sync` is active
- [ ] **Drill/evidence**: isolated drill PASS evidence recorded; periodic monthly drill scheduled per runbook

## Sign-Off

- [ ] All checks passed
- [ ] Deployer: _______________ Date: _______________
