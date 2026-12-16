# OI-09 Remediation — Disposable Isolated Integration Database (2026-12-16)

| Field | Value |
|---|---|
| Issue | **OI-09 — High**: Integration test isolation vs Amendment A1 (governance conflict; no product defect) |
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — owner decision recorded as **Amendment A1-R1** (2026-12-16) |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` §97 |
| Final status | **RESOLVED/CLOSED — 2026-12-16** — all three official closure criteria **MET** |
| Official closure criteria (from `TECHNICAL_DEBT.md` P8-09 OI-09 inventory) | Owner-documented decision/amendment; test configuration/guards aligned to decision; authorized integration run executes cleanly under chosen model |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2`; branch `fix/courtzon-live-phase1`; remote `origin` `https://github.com/MandoBee/courtzon.git` |
| Pre-task HEAD / remote | `d066deb19f87dc0a58e929296d004071d7e48dd4` (matched; unrelated working-tree changes preserved) |
| Implementation commit | **`57363664b14286bfe5a4bf3396296dbdd75fa548`** — `fix(test): resolve OI-09 with disposable isolated integration database mode`; parent `d066deb19f87dc0a58e929296d004071d7e48dd4` |
| Push | `d066deb1..57363664` to `origin/fix/courtzon-live-phase1`; `git ls-remote` verified `57363664b14286bfe5a4bf3396296dbdd75fa548` |
| Production deployment | **Coolify `1558`** (UUID `ydorivnnvbj5qc1kqmcydzti`), commit `57363664b14286bfe5a4bf3396296dbdd75fa548`, `is_webhook=t`, created `2026-12-16T20:11:50Z`, finished `2026-12-16T20:15:59Z` |
| Runbook | `docs/operations/INTEGRATION_TEST_RUNBOOK.md` |
| Evidence location | Production host `/tmp/cz-oi09/evidence/` and `/tmp/cz-oi09/work/`; local copy of key evidence under the session temporary directory |

---

## 1. Authoritative review and exact OI-09 definition

Before implementation the following were reviewed: `COURTZON_RELEASE_READINESS_PLAN.md` (Amendment A1, §10, Phase 8/9 criteria), `COURTZON_RELEASE_PROGRESS.md`, `E2E_SCENARIO_MATRIX.md`, `OUTSTANDING_ISSUES.md` OI-09, `TECHNICAL_DEBT.md` TD-03 and P8-09 inventory, `DEPLOYMENT_GOVERNANCE.md`, `INTEGRATION_SAFETY_ASSESSMENT.md`, `docs/local_development.md`, integration Vitest config/setup/global-setup/helper, `e2e/helpers/cleanup-guard.ts`, CI workflow and contract tests, and the full 171-file integration spec inventory plus prior P7/P8 evidence.

The official OI-09 record in `OUTSTANDING_ISSUES.md` / `TECHNICAL_DEBT.md` was:

- **Definition:** Integration test isolation vs Amendment A1 — `backend/vitest.integration.config.ts` registers `globalSetup: ./vitest.integration.global-setup.ts`, which hard-coded `127.0.0.1:3307/courtzon_v3` with embedded credentials and inserted a platform accounting period; most integration specs targeted that persistent local database while Testcontainers helpers started ephemeral MySQL/Redis for the remainder. Amendment A1 mandated existing `courtzon_v3` only; the recommendation to never run integration tests against a persistent development database conflicted with A1.
- **Severity:** **High** (release-governance/test-safety blocker before any integration run, not a product defect).
- **Recommendation:** Owner to choose **(a)** keep Amendment A1 with guarded cleanup path or **(b)** authorize a disposable isolated database for integration runs.
- **Closure criteria:** (1) owner-documented decision/amendment; (2) test configuration/guards aligned to decision; (3) authorized integration run executes cleanly under chosen model.
- **Historical facts preserved:** B9/P7-02 cleanup-script remediation (commit `9cc990b6`) and E2E database access permanently disabled by owner policy CZ-033 E1-R (2026-12-02) remain unchanged; E2E database access was not reopened.

## 2. Root cause and owner decision

**Root cause (confirmed):** The integration runner's setup, global setup, and CI workflow assumed the persistent local `courtzon_v3` database (hard-coded address/credentials in global setup; `.env` read for Redis password; no explicit disposable-mode opt-in). Although P7-02 added fail-closed target/cleanup guards, the repository still lacked an owner-authorized test-database model that matched the isolated-container execution requirements and removed the persistent-database default. The governance conflict itself required an explicit owner decision rather than a code-only change.

**Owner decision (2026-12-16, OI-09):** The project owner explicitly chose **option (b) — authorize a disposable isolated database for integration runs**. This decision was recorded in the release plan as **Amendment A1-R1** (preserving the original Amendment A1 text for audit). The amendment applies to **integration tests only**; E2E database access remains disabled by the separate CZ-033 E1-R policy. Phase order, the 100-item checklist denominator, phase acceptance criteria, and progress percentages were not changed by the amendment.

## 3. Implementation summary

| File (absolute path) | Change |
|---|---|
| `C:\Users\mniaz\Desktop\CourtZon-V2\e2e\helpers\cleanup-guard.ts` | Added `INTEGRATION_DISPOSABLE_MODE_ENV='COURTZON_INTEGRATION_DISPOSABLE_DB'`, `isDisposableIntegrationMode()`, and `assertDisposableIntegrationTarget()`; requires exact opt-in value `"1"`, refuses `NODE_ENV=production` and `COURTZON_MIGRATION_ENV=production`, retains the loopback:3307/`courtzon_v3` address allowlist inside the disposable environment, and keeps E2E DB policy permanently fail-closed. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\vitest.integration.setup.ts` | Requires the disposable guard before connecting; reads `DB_HOST/DB_PORT/DB_NAME` from env; removes `.env`/`node:fs` read and hard-coded DB password; sets Redis env without reading repository secrets. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\vitest.integration.global-setup.ts` | Removed hard-coded `LOCAL_TEST_DB` credentials; reads `DB_*` from the test environment; requires `assertDisposableIntegrationTarget()` before connecting; keeps only the controlled platform accounting-period creation in the disposable database; preserves no-destructive-SQL and connection teardown semantics. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\vitest.integration.config.ts` | Updated isolation comments to describe shared disposable target vs Testcontainers disposable DB per Amendment A1-R1. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\tests\integration-cleanup-safety.spec.ts` | Added static assertions that global setup uses the disposable guard, contains no hard-coded credentials, and no `LOCAL_TEST_DB`. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\tests\integration-disposable-policy.spec.ts` | New focused regression tests (7 tests) for exact opt-in, approved/refused targets, production refusal, static guard/no-`.env`/no-hardcoded-credentials alignment, and CI workflow marker. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\.github\workflows\test.yml` | `test-integration` job's `Run integration tests` step now sets `COURTZON_INTEGRATION_DISPOSABLE_DB: "1"`; comment records ephemeral GitHub service containers as the disposable pair. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\scripts\tests\ci-workflow-execution-contract.test.mjs` | P7-01 contract now additionally asserts the integration job explicitly enables the disposable marker. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\docs\operations\INTEGRATION_TEST_RUNBOOK.md` | New executable isolated-run runbook (owner decision, guard behavior, disposable MySQL/Redis network namespace, isolation proof, teardown restrictions, limitations). |

No application/business/schema/migration/seed code was changed. No database schema or business-data modification was made on production or persistent development databases.

## 4. Tests and verification executed (Production host, isolated containers only)

All tests/builds/runtime checks executed on the approved Production host inside containers; local Windows/WSL/builds were not run.

| Check | Environment | Result |
|---|---|---|
| Red regression test against original HEAD `d066deb1` + new test file | `node:22-bookworm-slim --network none`, isolated copy `/tmp/cz-oi09/red/repo` | **RED: 1 test file failed / 7 tests failed** (exit 1) — captured `/tmp/cz-oi09/evidence/red-unit.txt` |
| Final focused policy/guard regression suite | `node:22-bookworm-slim --network none`, isolated copy `/tmp/cz-oi09/green/repo` | **9 files passed / 101 tests passed** (exit 0): new disposable policy test, cleanup-safety, e2e-cleanup-guard, d1-target-policy, integration-setup helper, e2e-write-policy, e2e-session-gate, e2e-node-fetch-gate, e2e-write-transport |
| Backend build/type-check | `node:22-bookworm-slim --network none`, isolated copy | **`npm run build` exit 0** |
| CI workflow/typecheck contract tests | `node:22-bookworm-slim --network none`, isolated copy | **15 tests passed / 0 failed** (exit 0) |
| Negative guard check — missing marker | `vitest --config vitest.integration.config.ts` on selected spec, `--network none`, no marker | **exit 1 before connection**: `Integration test run refused: ... requires an explicitly authorized disposable isolated database...` |
| Negative guard check — production env | same with `NODE_ENV=production` and marker present | **exit 1 before connection**: `Integration test run refused: production runtime/migration environment detected...` |
| Authorized isolated integration run | `node:22-bookworm-slim` in shared isolated internal namespace on Production host (see §5) | **4 files passed / 36 tests passed** (exit 0); global setup created platform accounting period in disposable DB |

Exact test output summaries: red `Tests 7 failed (7)`; green `Test Files 9 passed (9) / Tests 101 passed (101)`; integration `Test Files 4 passed (4) / Tests 36 passed (36)`; build `FINAL_BUILD_EXIT=0`; CI contract `# tests 15 # pass 15 # fail 0`.

## 5. Authorized isolated integration run (objective evidence)

- **Network/isolation design:** fresh internal Docker network `cz-oi09-net` (`--internal`), anchor `cz-oi09-anchor`, disposable `mysql:8.0` and `redis:7-alpine` sharing the anchor's network namespace (`--network container:cz-oi09-anchor`) with loopback-only ports 3307/6379 and tmpfs data (`--tmpfs /var/lib/mysql:rw`, `--tmpfs /data:rw`; `docker inspect` mounts `[]` for both, no volume created). The test runner also ran with `--network container:cz-oi09-anchor`, no `--network host`, no Docker socket, no production mounts/secrets/.env. Production MySQL/Redis/backend remain bound to host loopback `127.0.0.1` and are unreachable from the isolated namespace.
- **Isolation probes before runtime (node probe JSON):**
  - Default bridge probe: **75 TCP attempts / 0 connected**, 8 env keys / 0 sensitive.
  - Anchor namespace pre-start probe: **250 TCP attempts / 0 connected** (including internal service names and candidate gateway IPs), 8 env keys / 0 sensitive.
  - Anchor namespace post-start probe: **250 attempts / 2 connected**, exactly `127.0.0.1:3307` (disposable MySQL) and `127.0.0.1:6379` (disposable Redis); `poststart_extra_connections=[]`; 8 env keys / 0 sensitive.
  - Internal network inspect `Internal=true`; evidence `/tmp/cz-oi09/evidence/network.json`, `anchor-network.txt`, `probe-default-bridge.json`, `probe-anchor-prestart.json`, `probe-anchor-poststart.json`.
- **Disposable DB initialization:** fresh MySQL 8.0.46 (`@@hostname=b53bbd03d99c`, container-local disposable identity; 332 baseline tables) from `database/baseline/001_courtzon_v3.sql` + canonical seed SQL files (`001_baseline`, `002_academy_programs`, `003_player_demo`, `005_accounting_defaults`, `006_account_templates`, `007_tournament_translations`, `008_arabic_translation_pack`, `009_refund_translations`; legacy `004_chart_of_accounts.sql` is skipped on a fresh empty baseline due its known self-referential FK limitation) + idempotent data migrations `099_coa_hierarchy.sql`, `118_l4_default_catalog.sql`, `155_revenue_account_separation.sql`; canonical RBAC provisioning `node scripts/sync-ui-registry.js` + `sync-role-permissions.mjs --confirm-host=127.0.0.1 --confirm-port=3307 --confirm-db=courtzon_v3` against the disposable DB only (**exit 0; granted=2585, pruned=0**; organisation-scoped roles skipped). No persistent/local/production database was contacted.
- **Authorized integration run:** env `NODE_ENV=test`, `COURTZON_INTEGRATION_DISPOSABLE_DB=1`, `DB_HOST=127.0.0.1`, `DB_PORT=3307`, `DB_USER=root`, `DB_NAME=courtzon_v3`, `REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`, `REDIS_DB=0`; `npx vitest run --config vitest.integration.config.ts` selected specs:
  - `src/modules/payment/__tests__/payment.integration.spec.ts`
  - `src/modules/upload/__tests__/upload-routes-rbac.integration.spec.ts`
  - `src/shared/utils/pagination.live-db.integration.spec.ts`
  - `src/modules/wallet/__tests__/withdrawal-list.integration.spec.ts`
  - Result: **4 test files passed / 36 tests passed / 0 failed**, exit 0 (`/tmp/cz-oi09/evidence/integration-run.txt`); global setup logged `created platform open accounting period #6653 for 2026-12-16 ... in the disposable test database`, proving the guarded global setup executed against the disposable DB.
- **Production/data safety verification:** filtered production container snapshot identical before/during/after cleanup (`prod_containers_unchanged=true`, `prod_containers_unchanged_after_cleanup=true`); Docker volumes list identical before/during/after (`volumes_unchanged=true`; final successful run created none); test leftovers `leftover_containers=0`, `leftover_network=0`; cleanup removed only our `cz-oi09-*` containers and internal network.
- **Evidence files:** `/tmp/cz-oi09/evidence/integration-run-summary.txt`, `integration-run.txt`, `db-init.txt`, `db-sync.txt`, `disposable-db-identity.txt`, `mysql-mounts.json`, `redis-mounts.json`, `probe-*.json`, `prod-containers-*.txt`, `volumes-*.txt`, `verify-deploy.json`, plus `red-unit.txt`, `final-unit.txt`, `final-build.txt`, `final-ci-contract.txt`.

## 6. Deployment and post-deployment verification

- **Implementation commit:** `57363664b14286bfe5a4bf3396296dbdd75fa548` (8 files staged; `git diff --check` clean; no unrelated files staged); pushed `d066deb1..57363664` to `origin/fix/courtzon-live-phase1`; remote HEAD matched.
- **Coolify deployment `1558`:** UUID `ydorivnnvbj5qc1kqmcydzti`, commit `57363664b14286bfe5a4bf3396296dbdd75fa548`, webhook, created `2026-12-16T20:11:50Z`, **finished `2026-12-16T20:15:59Z`**.
- **New images:**
  - frontend `k10fyzmeoemrg9agnrr90zfk_frontend:57363664b14286bfe5a4bf3396296dbdd75fa548` — ID `sha256:12e4d5a8872964931bd5e751450b93389134adb0c1a1541f66f1f49eda593d3b`, created `2026-12-16T20:15:30Z`; retained tag `predeploy-20261216T201559Z-57363664b142` verified.
  - backend `k10fyzmeoemrg9agnrr90zfk_backend:57363664b14286bfe5a4bf3396296dbdd75fa548` — ID `sha256:d906147bdf6edc6e071a8526a431bc0e324d9b9d8f8dba88c130ba496bf97ed6`, created `2026-12-16T20:13:52Z`; baked commit `57363664b14286bfe5a4bf3396296dbdd75fa548`; expected migration `211_inventory_p1_permissions_grants`; retained tag `predeploy-20261216T201559Z-57363664b142` verified.
  - mysql `k10fyzmeoemrg9agnrr90zfk_mysql:57363664b14286bfe5a4bf3396296dbdd75fa548` — ID `sha256:cb16ec251f3139af3619bd10de88be65b1263a5359eb1f867c4604263010b0d7`; redis `7-alpine` unchanged.
- **OI-05 rollback mechanism preserved:** `courtzon-rollback verify` at `2026-12-16T20:16:43Z` returned **PASS 3/3** (current `1558`/`57363664`, previous `1557`/`d066deb1`, previous_2 `1556`/`4c245d87`); host prune guard safe; cron auto-updated `/var/lib/courtzon/rollback/manifest.json` at `20:16:08Z` with retained `predeploy-20261216T201559Z-57363664b142` tags; no retained images deleted/pruned.
- **Containers/health:** `frontend/backend/redis/mysql-k10fyzmeoemrg9agnrr90zfk-20261216T201204` all healthy; internal backend `/health` HTTP 200 (`status:ok`, database ok 4 ms, redis ok 2 ms, memory 29.78%); public `https://courtzon.cloud/` 200; `https://api.courtzon.cloud/health/live` 200; `https://api.courtzon.cloud/health/ready` 200.

## 7. Official closure criteria — final assessment

| Official OI-09 criterion | Status | Evidence |
|---|---|---|
| Owner-documented decision/amendment | **MET** | Owner explicitly selected option (b) on 2026-12-16; recorded as **Amendment A1-R1** in `COURTZON_RELEASE_READINESS_PLAN.md` (original A1 preserved; §10 revision note; §13/§14); progress §97, issue/debt registers, governance and runbook updated. |
| Test configuration/guards aligned to decision | **MET** | `vitest.integration.setup.ts` + `vitest.integration.global-setup.ts` now require `COURTZON_INTEGRATION_DISPOSABLE_DB=1`, reject production runtime/migration env, read DB/view env without hard-coded credentials or `.env`; guard/address allowlist enforced by pure tests; CI workflow sets marker and contract asserts it; negative guard checks exit 1 before connecting; red 7 failed -> green 9 files/101 tests passed; build exit 0; CI contract 15/15 pass. |
| Authorized integration run executes cleanly under chosen model | **MET** | Isolated Production-host disposable MySQL/Redis namespace (internal network, tmpfs no volumes, no host network/Docker socket/production secrets); probes 75/0 default bridge, 250/0 pre-start anchor, post-start 250 attempts with only disposable 127.0.0.1:3307/6379 connected and 0 extra; DB initialized from baseline + seeds + canonical RBAC sync; selected integration run **4 files / 36 tests PASS** exit 0; global setup period #6653 created in disposable DB; production containers/volumes unchanged; 0 leftovers. |

## 8. Register counts and governance

- **OI-09:** `OPEN/High` -> **`RESOLVED/CLOSED - 2026-12-16`**; **TD-03** residual governance resolved with same owner decision/OI-09 closure (cleanup-script P7-02 remediation preserved). Historical facts/history preserved.
- **Active canonical items:** before **72** (Critical 0, High 1 [OI-09], Medium 40, Low 30, Informational 1) -> after closing OI-09 (High): **71 active** (**Critical 0**, **High 0**, **Medium 40**, **Low 30**, **Informational 1**). Legacy TD/OI family **10 active** (was 11; OI-09/Legacy governance excluded; historical P8-09 snapshot 13 preserved); A11Y6 12 active, BRF 10 active unchanged; historical snapshots 79/78/77/76/74/73/72 preserved.
- **Unchanged closures:** BRF-01, A11Y6-01, A11Y6-02, A11Y6-03, A11Y6-16, OI-05/TD-08 remain RESOLVED/CLOSED. No other issue was closed or altered.
- **Phase 8 / progress:** all 10 Phase 8 tasks remain **DONE (10/10, 100% task completion)**; phase state **`IN_PROGRESS`**; **acceptance NOT MET** (remaining 40 Medium/30 Low active items and Phase 8 acceptance criteria not yet fully demonstrated; no transition authorized/recorded by evidence for remaining debt); overall **80/100 (80%)** unchanged; Phase 9 remains **GATED / TODO**; denominators/task order/acceptance criteria unchanged. Closing OI-09 does not change phase/progress percentages.
- **Remaining limitations:** The authorized run was a representative 4-file/36-test integration run, not the full 171-file suite; Testcontainers specs remain isolated by construction and were not run on the Production host (no Docker socket exposed); GitHub Actions execution remains **NOT RUN** under owner CI prohibition (workflow/contract verified statically); legacy `004_chart_of_accounts.sql` fresh-empty-baseline limitation was avoided in disposable setup; E2E database access remains disabled by policy. Two empty anonymous Docker volumes were created by Redis `/data` during initial failed setup attempts before the tmpfs mount fix; they were left in place per the no-volume-deletion restriction and are not used by production. Final successful runs used tmpfs and created no new volumes.
- **Safety / Git:** no schema/migration/seed/business-data change; no production DB/Redis/Paymob/payment/secret exposure; no image/volume/backup deletion/prune; no force-push; unrelated pre-existing working-tree changes preserved. Implementation commit deployed through Coolify; documentation commit follows separately.
