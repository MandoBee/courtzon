# CourtZon Integration Test Runbook — Disposable Isolated Database (OI-09)

> **Authority:** Owner decision 2026-12-16, OI-09, recorded as **Amendment A1-R1** in [`COURTZON_RELEASE_READINESS_PLAN.md`](../release/COURTZON_RELEASE_READINESS_PLAN.md). Status authority: [`COURTZON_RELEASE_PROGRESS.md`](../release/COURTZON_RELEASE_PROGRESS.md).
> Integration runs only: E2E database access remains **disabled** by the separate CZ-033 E1-R owner policy (2026-12-02).

## 1. Policy and fail-closed guard

- Every integration run targets a **disposable isolated MySQL + Redis environment provisioned fresh for that run** (per-run isolated containers or Testcontainers) and discarded afterward. Never target the persistent local development database `courtzon_v3` @ `127.0.0.1:3307` on the Docker development volume, and never target Live.
- Required environment:
  - `COURTZON_INTEGRATION_DISPOSABLE_DB=1` — explicit owner-authorized disposable-mode opt-in.
  - `DB_HOST=127.0.0.1`, `DB_PORT=3307`, `DB_NAME=courtzon_v3`, `DB_USER`, `DB_PASSWORD` — the shared disposable service inside the isolated test environment. (Existing persistent-style specs pin `127.0.0.1:3307/courtzon_v3` and the test-only password embedded in those specs; the target must be the fresh disposable container, not a persistent database.)
  - `REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`, `REDIS_DB=0` — the disposable Redis service (passwordless or `REDIS_PASSWORD` supplied by the harness).
- `vitest.integration.setup.ts` and `vitest.integration.global-setup.ts` call `assertDisposableIntegrationTarget(...)` before connecting. A run without the marker, with `NODE_ENV=production`, or with `COURTZON_MIGRATION_ENV=production` is refused. No `.env` file is read and no credentials are hard-coded in setup.
- Testcontainers specs (`32` files) start their own disposable MySQL/Redis; helper/direct Testcontainers specs remain isolated by construction. Specs pinned to the loopback target run in the shared disposable container described below. `npm run test:int` with the marker set in an isolated environment covers both categories; GitHub Actions uses ephemeral service containers plus the marker.
- No production secrets, `.env` files, production volumes, or `--network host` are allowed in the test environment. Never delete Docker volumes, backups, retained rollback images, or production containers.

## 2. Authorized Production-host run procedure

Run only on the approved Production host inside isolated containers. The procedure creates one internal Docker network and three disposable containers sharing a network namespace: an anchor, `mysql:8.0` (port 3307, tmpfs data dir, no named/anonymous volume), and `redis:7-alpine` (port 6379), then executes the test runner in the same namespace so `127.0.0.1:3307`/`6379` are the disposable services only. The shared namespace has no host network route; production MySQL/Redis/backend are unreachable.

### 2.1 Prepare isolated repository copy

```bash
# Clean HEAD archive (committed files only), isolated test workdir
mkdir -p /tmp/cz-oi09/{repo,evidence,work}
tar -xf /tmp/cz-oi09-head.tar -C /tmp/cz-oi09/repo
# Optional code changes under test are overlaid explicitly into the isolated copy only.
# Install backend dependencies in a prep container (default bridge for npm registry only;
# no repo secrets/.env mounted); runtime tests then run with isolation below.
docker run --rm --network bridge -v /tmp/cz-oi09/repo/backend:/repo -w /repo \
  node:22-bookworm-slim sh -c 'npm ci --ignore-scripts --no-audit --no-fund'
```

### 2.2 Create disposable isolated MySQL + Redis namespace

```bash
NET=cz-oi09-net
PREFIX=cz-oi09
docker network create --internal "$NET"
docker run -d --name "${PREFIX}-anchor" --network "$NET" --entrypoint sleep \
  node:22-bookworm-slim infinity
# MySQL shares the anchor namespace; listens on 127.0.0.1:3307, tmpfs data (no volume created)
docker run -d --name "${PREFIX}-mysql" --network "container:${PREFIX}-anchor" \
  --tmpfs /var/lib/mysql:rw \
  -e MYSQL_ROOT_PASSWORD='courtzon2026' -e MYSQL_DATABASE='courtzon_v3' \
  mysql:8.0 --port=3307 --bind-address=127.0.0.1 \
  --default-authentication-plugin=mysql_native_password
# Redis shares the anchor namespace; listens on 127.0.0.1:6379 (passwordless, no persistence)
# tmpfs /data prevents the redis image's declared VOLUME from creating an anonymous volume
docker run -d --name "${PREFIX}-redis" --network "container:${PREFIX}-anchor" --tmpfs /data:rw \
  --entrypoint redis-server redis:7-alpine \
  --port 6379 --bind 127.0.0.1 --save '' --appendonly no
```

Wait for MySQL readiness (`docker exec cz-oi09-mysql mysqladmin ping -h 127.0.0.1 -P 3307 -uroot -pcourtzon2026`) and Redis (`docker exec cz-oi09-redis redis-cli -h 127.0.0.1 -p 6379 ping`). The password `courtzon2026` is the test-only credential already embedded in the integration specs; it is not a production secret.

### 2.3 Prove isolation before runtime

From a probe container on the default bridge **and** from a container sharing the internal namespace, attempt TCP connections to production/internal candidates (e.g. `172.17.0.1`, `host.docker.internal`, `mysql`, `redis`, `backend`, production published ports 3307/6379/3000/5173). Require **0 connected** for all prohibited attempts, no sensitive environment keys, and confirm the internal network has no host/external route. Record probe JSON in `/tmp/cz-oi09/evidence/`. Do not start runtime tests if any prohibited connection succeeds.

### 2.4 Initialize only the disposable schema/seeds

Using `docker exec -i cz-oi09-mysql mysql -h 127.0.0.1 -P 3307 -uroot -pcourtzon2026` against the fresh disposable `courtzon_v3` only, import `database/baseline/001_courtzon_v3.sql` and the seed SQL files required by the test selection (or canonical seed flow). No host/local/production database is contacted. Verify baseline table count and that the disposable DB is empty of real data.

### 2.5 Run integration tests inside the isolated namespace

```bash
docker run --rm --network "container:cz-oi09-anchor" \
  -v /tmp/cz-oi09/repo:/repo -w /repo/backend \
  -e NODE_ENV=test \
  -e COURTZON_INTEGRATION_DISPOSABLE_DB=1 \
  -e DB_HOST=127.0.0.1 -e DB_PORT=3307 -e DB_USER=root \
  -e DB_PASSWORD='courtzon2026' -e DB_NAME=courtzon_v3 \
  -e REDIS_HOST=127.0.0.1 -e REDIS_PORT=6379 -e REDIS_DB=0 -e REDIS_PASSWORD='' \
  -e PORT=3000 \
  node:22-bookworm-slim \
  sh -c 'npx vitest run --config vitest.integration.config.ts <selected-spec-files>'
```

- No `--network host`, no Docker socket, no `/data/coolify` mounts, no production environment files/secrets.
- Capture exact stdout/exit code in `/tmp/cz-oi09/evidence/`.
- For an explicit negative guard check, run a wrapper or unit test proving a run without `COURTZON_INTEGRATION_DISPOSABLE_DB=1` (or with `NODE_ENV=production`) is refused before connection.
- Run unit policy/static tests with `--network none` separately in `node:22-bookworm-slim` (mount only the isolated repo).

### 2.6 Teardown (own disposable resources only)

```bash
docker rm -f cz-oi09-redis cz-oi09-mysql cz-oi09-anchor
docker network rm cz-oi09-net
# verify no cz-oi09 containers/network remain; verify production containers/images untouched.
```

Never remove named/anonymous volumes, images, backups, or production resources. Because MySQL used tmpfs, its data disappears with the container; no persistent data is modified. Keep evidence JSON/text under `/tmp/cz-oi09/evidence/` and link results in the OI-09 report.

## 3. Executed evidence (2026-12-16, OI-09 closure)

- **Implementation commit `57363664b14286bfe5a4bf3396296dbdd75fa548`**, deployed via Coolify `1558` (finished `2026-12-16T20:15:59Z`), images healthy, `courtzon-rollback verify` PASS 3/3.
- **Isolation probes:** default bridge **75 TCP attempts / 0 connected**; anchor pre-start **250 attempts / 0 connected**; anchor post-start **250 attempts / 2 connected** exclusively `127.0.0.1:3307` / `127.0.0.1:6379` (0 extra connections); **8 env keys / 0 sensitive** in probe containers.
- **Disposable DB initialization:** fresh `mysql:8.0.46`, 332 baseline tables; baseline + canonical seed SQL (`001`-`003`, `005`-`009`; legacy `004_chart_of_accounts.sql` skipped on fresh empty baseline due known self-referential FK limitation); idempotent data migrations `099_coa_hierarchy`, `118_l4_default_catalog`, `155_revenue_account_separation`; RBAC provisioning `sync-ui-registry.js` + `sync-role-permissions.mjs` against disposable DB only (exit 0, granted=2585, pruned=0).
- **Authorized integration run:** selected `payment.integration.spec.ts`, `upload-routes-rbac.integration.spec.ts`, `pagination.live-db.integration.spec.ts`, `withdrawal-list.integration.spec.ts` → **4 files / 36 tests passed**, exit 0; global setup created platform open accounting period `#6653` in the disposable DB.
- **Production/data safety:** production container snapshot and Docker volume list unchanged before/during/after cleanup; test cleanup left 0 `cz-oi09-*` containers and 0 networks. Full report: `docs/release/OI-09_REMEDIATION_2026-12-16.md`; raw evidence `/tmp/cz-oi09/evidence/`.

## 4. Residual limitations

- The authorized run may target a representative/focused set of integration specs rather than the entire 171-file suite; the exact files/counts and results must be recorded.
- GitHub Actions execution remains **NOT RUN** under the owner CI prohibition; workflow/contract changes are verified statically and by local Production-host test execution.
- E2E database access remains disabled by owner policy and is not exercised by this runbook.

## 5. Dated clarification — 2026-12-17 (P10-F04 accounting seed / L4 authority)

- Legacy `004_chart_of_accounts.sql` is archived at `archive/database/seeds/004_chart_of_accounts.sql` (historical content preserved) and is not discovered by the active seed flow.
- `005_accounting_defaults.sql` is the canonical **seed** source for default global accounts and accounting event mappings.
- Advanced L4 catalog definitions remain migration-owned (`099_coa_hierarchy.sql`, `104_year_close.sql`, `106_tax_accounting.sql`, `117_accounting_mapping_reconciliation.sql`, `118_l4_default_catalog.sql`, `147_subscription_revenue_account.sql`, `155_revenue_account_separation.sql` — in that numeric order). Do not duplicate them into `005`.
- Fresh-bootstrap execution of the L4 data migrations is **BLOCKED**: `backend/docker-entrypoint.sh` stamps the schema migration chain as `baseline_covered` on a fresh baseline and does not execute the data portions; mixed schema/data migrations (`104`, `106`) cannot be replayed directly on the baseline, and account code `5200` has no active source definition. Any fresh disposable setup must not assume L4 accounts exist until an approved migration split closes the blocker. Full analysis: `docs/release/P10_F04_REMEDIATION_2026-12-17.md`.

## 6. External Disposable Services Mode and Test Profiles — 2026-12-17 (P10-F04 remediation)

Owner-approved remediation adds an explicit external-services integration mode that does **not** require a Docker socket or Docker CLI inside the test workload. The outer disposable provisioning remains on the approved Production host; the test workload runs in the same isolated network namespace with loopback-only disposable MySQL/Redis services.

### 6.1 Required explicit settings (no defaults/fallbacks)

```text
COURTZON_INTEGRATION_SERVICES=external-disposable
COURTZON_INTEGRATION_DISPOSABLE_DB=1
COURTZON_INTEGRATION_DB_HOST=<loopback only>
COURTZON_INTEGRATION_DB_PORT=<explicit port>
COURTZON_INTEGRATION_DB_USER=<test-only user>
COURTZON_INTEGRATION_DB_PASSWORD=<test-only password>
COURTZON_INTEGRATION_REDIS_HOST=<loopback only>
COURTZON_INTEGRATION_REDIS_PORT=<explicit port>
COURTZON_INTEGRATION_REDIS_DB=<0-15>
COURTZON_INTEGRATION_REDIS_PASSWORD=<test-only password>
COURTZON_INTEGRATION_RUN_TOKEN=<64 lowercase hex chars>
```

Rules enforced by `e2e/helpers/cleanup-guard.ts`, `vitest.integration.setup.ts`, `vitest.integration.global-setup.ts` and `integration-setup.ts`:

- All settings are required and non-empty; no `DB_*`, `REDIS_*`, `.env` or production fallback is read in external mode.
- Only loopback hosts are accepted; production runtime/migration markers are rejected before connection.
- Testcontainers is imported/started only in the existing Testcontainers branch.
- No Docker socket or Docker CLI is mounted or required in the test workload.
- E2E database restrictions (CZ-033 E1-R) remain unchanged and disabled.

### 6.2 Positive disposable identification marker

Before any destructive/modifying database operation (including fixture database `DROP`/`CREATE`, seeds, migrations, temporary DB DDL), the harness verifies:

```sql
-- provisioned once by the outer disposable environment
CREATE DATABASE courtzon_integration_guard;
CREATE TABLE courtzon_integration_guard.disposable_run_token (
  run_token CHAR(64) NOT NULL PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT INTO courtzon_integration_guard.disposable_run_token (run_token) VALUES ('<same run token>');
```

A missing marker table, missing/extra row, or mismatched token fails closed before any modifying SQL. A database name, port, or loopback address alone is not accepted as proof.

### 6.3 Test runner image / profiles

- The isolated test runner must provide Node.js, `bash`, and a MySQL-compatible CLI (`mysql`); it must not provide/mount the Docker socket.
- `limited-5200` profile: `vitest run --config vitest.limited-5200.config.ts` (limited bootstrap order only; `limited-5200.integration.spec.ts`, `seed-005-parent-validation.integration.spec.ts`, `migration-212-accounting.integration.spec.ts`, `migration-212-post-commit-history.integration.spec.ts`).
- Baseline convergence remains on its independent config: `vitest run --config vitest.baseline-convergence.config.ts` (MySQL CLI direct, same external disposable contract and marker verification, no shared setup hooks).
- `full-l4` profile: `vitest run --config vitest.full-l4.config.ts` (preserves existing Full L4 assertions; each spec explicitly requires a complete approved Full L4 fixture and reports BLOCKED / NOT RUN when unavailable; never run against limited fixture and never used to claim Full L4 equivalence).

### 6.4 Executed evidence — 2026-12-17

- Isolated Production-host run with freshly provisioned disposable `cz-p10f04-*` internal network/anchor/MySQL/Redis (tmpfs, no volumes, no Docker socket/CLI in workload, test-only credentials + run token). Isolation probes: default bridge 75 attempts / 0 connected; anchor pre-start 260 attempts / 0 connected; anchor post-start 260 attempts / 2 connected only `127.0.0.1:3307` and `127.0.0.1:6379`, 0 extra connections, 0 sensitive env keys; outbound non-GET/TCP probe all blocked; marker rows = 1; negative runtime bad-token run refused in global setup with DB diff 0 (no DDL).
- Static test `node --test scripts/tests/fresh-bootstrap-static.test.mjs`: 9/9 PASS.
- Guard unit tests (`integration-setup.spec.ts`, `integration-disposable-policy.spec.ts`, `integration-cleanup-safety.spec.ts`): 3 files / 23 tests PASS.
- Limited-5200 profile: 4 files / 32 tests PASS (`migration-212-accounting` 20 tests, `seed-005-parent-validation` 8 tests, `migration-212-post-commit-history` 1 test, `limited-5200` 5 tests).
- Baseline convergence independent config: 1 file / 11 tests PASS.
- Full-L4 profile: **BLOCKED / NOT RUN** — no complete approved Full L4 fixture available; existing assertions preserved unchanged.
