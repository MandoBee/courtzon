# P10-F04 Source-Level Remediation Evidence — 2026-12-17

Status: **P10-F04 remains OPEN — Medium governance/CI debt (source-level remediation implemented; runtime/CI acceptance evidence not yet executed).**
Phase 10 acceptance remains **MET — 2026-12-17**; no Phase 10 status, denominator, percentage, or historical acceptance record was changed.

## 1. Authority and safety boundaries

- Authorized scope: source-level A (accounting seed authority + L4 migration responsibility), B (isolated CI Compose + workflow + static tests), C (G4 log retrieval attempt only), D (read-only governance audit).
- **Not performed:** database connection/writes, SQL seeds/migrations/imports, Production/Coolify changes, container/Redis/queue operations, payment calls, workflow dispatch/rerun, GitHub settings changes, local builds/tests/Docker runtime, deletion of Docker assets, commit/push.
- Branch: `fix/courtzon-live-phase1`; base HEAD: `f0c859d582680504b31a7c21fde6e450c067e6d9`.
- Pre-existing working-tree changes (7 modified + 20 untracked) preserved; no unrelated file modified.

## 2. Workstream A — accounting seed authority and L4 migration analysis

### 2.1 Approved architecture

- `database/seeds/005_accounting_defaults.sql` is the canonical **seed** source for default global accounting accounts and event mappings.
- Advanced L4 Chart of Accounts definitions and the extended accounting catalog remain **migration-owned**.
- Legacy `database/seeds/004_chart_of_accounts.sql` is archived at `archive/database/seeds/004_chart_of_accounts.sql`; exact historical bytes preserved (LF-normalized SHA-256 `56d394dd7b07099f92bc2423035047d95e71286ea81f2b3a86815e61d39d10fb`).
- No silent skip logic was added to `scripts/seed.sh`; active seed execution remains fail-fast via `set -euo pipefail` and `seed_file` returning non-zero on SQL error.

### 2.2 Source-level dependency map for referenced L4 codes

| Code / structural item | Defined by | Executed on populated DB chain? | Required by | Parent relationship | Fresh-bootstrap status |
|---|---|---|---|---|---|
| `REVENUE-COURT` | `database/migrations/099_coa_hierarchy.sql:63-65` | Yes when 099 runs | migrations 118/147/155, `006_account_templates.sql` | child of `REVENUE-OPERATING` | Not executed by empty-DB entrypoint; blocker below |
| `3100` | `database/migrations/104_year_close.sql:18-22` | Yes when 104 runs | 005 `year_close` mapping; year-close service | `EQUITY-RETAINED` / `EQUITY-STANDARD` / `EQUITY` | Not executed by empty-DB entrypoint; blocker below |
| `1161` | `database/migrations/118_l4_default_catalog.sql:48-50` | Yes when 118 runs | 005 mappings (COD/settlement/academy), runtime org books | `ASSETS-RECEIVABLES` | Not executed by empty-DB entrypoint; blocker below |
| `2201` | `database/migrations/118_l4_default_catalog.sql:56-58` | Yes when 118 runs | 005 booking coach mappings | `LIABILITIES-PAYABLES` | Not executed by empty-DB entrypoint; blocker below |
| `2202` | `database/migrations/118_l4_default_catalog.sql:59-61` | Yes when 118 runs | 005 marketplace/settlement mappings, code defaults | `LIABILITIES-PAYABLES` | Not executed by empty-DB entrypoint; blocker below |
| `4110` | `database/migrations/118_l4_default_catalog.sql:75-77`; renamed by `155_revenue_account_separation.sql:26-28` | Yes when 118/155 run | 005 booking commission mappings, code defaults | `REVENUE-COURT` | Not executed by empty-DB entrypoint; blocker below |
| `4160` | `database/migrations/118_l4_default_catalog.sql:90-92`; renamed by `155:30-32` | Yes when 118/155 run | 005 marketplace commission mappings, code defaults | `REVENUE-COURT` | Not executed by empty-DB entrypoint; blocker below |
| `4170` | `database/migrations/118_l4_default_catalog.sql:93-95` and `147_subscription_revenue_account.sql:14-17` | Yes when 118/147 run | 005 subscription mappings, code defaults | `REVENUE-COURT` | Not executed by empty-DB entrypoint; blocker below |
| `4191` | `database/migrations/155_revenue_account_separation.sql:38-41` | Yes when 155 runs | 005 academy commission mappings, code defaults | `REVENUE-COURT` | Not executed by empty-DB entrypoint; blocker below |
| `5270` | `database/migrations/118_l4_default_catalog.sql:130-132` | Yes when 118 runs | 005 `booking_coach_*` expense mappings | `EXPENSES-GENERAL` | Not executed by empty-DB entrypoint; blocker below |
| `INPUT-TAX` | `database/migrations/106_tax_accounting.sql:41-45` | Yes when 106 runs (mixed schema/data migration) | 005 purchase-invoice mappings | `ASSETS-RECEIVABLES` | Not executed by empty-DB entrypoint; blocker below |
| `5200` | **No active definition found** in `database/seeds/*`, `database/migrations/*`, or `database/baseline/001_courtzon_v3.sql` | N/A — unresolved | 005 `referee_payout`/`provider_payout` mappings; migration 117/130 references; `accounting-source-segregation.integration.spec.ts` expects referee/provider expense → `5200` | Unknown/not established | **UNRESOLVED SOURCE GAP — do not invent name/parent** |

Additional relevant migration data: `117_accounting_mapping_reconciliation.sql`, `148_marketplace_accounting_mapping.sql`, `153_org_settlement_receipt.sql`, and `155_revenue_account_separation.sql` reconcile event mappings to stable account codes; they are data-only and depend on the L4 account definitions above.

### 2.3 Fresh-bootstrap execution analysis — exact blocker

Source inspection confirms the previous suspicion:

1. `backend/docker-entrypoint.sh:141-169` detects an empty database, imports `database/baseline/001_courtzon_v3.sql`, then applies the canonical seed list only.
2. `backend/docker-entrypoint.sh:170-284` creates `migration_history`, records baseline provenance with `content_sha256`, and marks every guard-eligible migration file as `baseline_covered` using `SHA2(filename, 256)` **without executing any migration SQL**.
3. The populated-database branch (`backend/docker-entrypoint.sh:285-323`) calls `node /app/scripts/migrate.js`; the fresh branch does **not** call the canonical migration runner.
4. The baseline is schema-only for `chart_of_accounts` (`database/baseline/001_courtzon_v3.sql:1110-1161`; no account `INSERT`s), so the L4 accounts above are absent on a fresh Docker bootstrap unless an operator separately applies data migrations.
5. Replaying the full migration chain over the baseline is unsafe and would break existing fail-closed contracts:
   - `backend/docker-entrypoint.sh:182-189` records that replaying additive migrations (e.g. `061` renames, `138` drops) over a baseline-hydrated DB is destructive.
   - `106_tax_accounting.sql` contains non-idempotent `ALTER TABLE ... ADD COLUMN` statements (`:7-36,58-61`) whose columns already exist in the baseline (`tax_rates` at baseline `:5473-5490`; `invoice_items` columns already present); replay would fail.
   - `104_year_close.sql` mixes data inserts with `CREATE TABLE IF NOT EXISTS`/trigger DDL (`:24-69`).
   - Fresh-stamping semantics are locked by `backend/src/infrastructure/migrations/__tests__/docker-entrypoint-stamping.spec.ts:168-250` and `baseline-convergence.integration.spec.ts`; no allowlist of data-only migrations exists.
6. No safe source-only patch can execute the required L4 data without an approved architectural split (data-only migration artifacts or bootstrap manifest/allowlist) and resolution of the `5200` source definition gap. **L4 fresh-bootstrap execution is BLOCKED**; no unsafe execution workaround was introduced.

### 2.4 Active references updated

- `database/seeds/004_chart_of_accounts.sql` → `archive/database/seeds/004_chart_of_accounts.sql` (moved unchanged).
- `backend/docker-entrypoint.sh` fresh seed list now `001, 002, 003, 005, 006`.
- `backend/src/modules/organisations/__tests__/subscription-cash-accounting.integration.spec.ts` no longer applies 004 directly.
- `backend/src/tests/helpers/integration-setup.ts` fresh seed list now `001, 002, 003, 005, 006` (comment corrected); `backend/src/tests/helpers/integration-setup.spec.ts` updated to match.
- `scripts/tests/fresh-bootstrap-static.test.mjs` now asserts canonical seeds, archived 004 hash/absence, ordered migration-owned L4 source list, and explicit 5200/fresh-bootstrap blocker documentation.
- Active docs updated: `AGENTS.md`, `docs/operations/INTEGRATION_TEST_RUNBOOK.md` (dated clarification appended), `docs/HANDOVER_CURRENT/02_SYSTEM_ARCHITECTURE.md`, `03_PROJECT_STRUCTURE.md`, `11_ACCOUNTING_SYSTEM.md`, `37_HANDOVER_CHECKLIST.md`, `docs/enterprise-library/TECH-ARCH-05_Data_Architecture.md`, `docs/enterprise-library/VOLUME_02_ARCHITECTURE.md`.
- Historical evidence documents were not rewritten to alter old observations; dated clarification added where needed.

## 3. Workstream B — isolated CI Compose

### 3.1 Files

- New `docker-compose.ci.yml`: standalone CI-only configuration, project name `courtzon-ci`, services `ci-mysql`, `ci-redis`, `ci-backend`, `ci-frontend`; synthetic credentials only; payment provider `mock`; no `.env`, no `env_file`, no `/etc/courtzon/secrets`, no host volumes, no production network/services.
- `.github/workflows/ci.yml`: `docker-build` job updated to validate/build/start/verify/cleanup with `docker compose -f docker-compose.ci.yml`; all prior jobs/triggers/permissions unchanged.
- New `scripts/tests/compose-ci-isolation.test.mjs`: static isolation contract test.

### 3.2 Healthcheck and startup

- `ci-mysql`: healthcheck `MYSQL_PWD=$$MYSQL_ROOT_PASSWORD mysqladmin ping -h localhost -u root --silent`.
- `ci-redis`: healthcheck uses `REDISCLI_AUTH` synthetic value and `redis-cli ping`.
- `ci-backend`: explicit `healthcheck` calls real app endpoint `GET /health/ready`, requires HTTP 200 and JSON `status === 'ok'`, with interval 5s, timeout 5s, retries 24, start_period 20s; no credentials in command.
- `ci-frontend`: `depends_on: ci-backend: condition: service_healthy`; frontend health uses existing Dockerfile `HEALTHCHECK` (`curl -f http://localhost/`).
- Workflow verifies backend readiness and frontend HTTP separately, prints diagnostics (`ps` + tailed Compose logs for CI-only services) only on failure, and always runs `docker compose -f docker-compose.ci.yml down -v --remove-orphans` scoped to the `courtzon-ci` project.

### 3.3 Production Compose preservation

`docker-compose.yml`, `docker-compose.production-like.yml`, `scripts/preflight-secret-files.sh`, and `scripts/compose-with-preflight.sh` are unchanged. Production literal secret mounts and `create_host_path: false` remain intact; `env_file: .env` remains on production backend.

## 4. Workstream C — G4 historical logs

- `gh` CLI: unavailable (`gh: command not found`); `GH_TOKEN`/`GITHUB_TOKEN`: absent.
- Public GitHub API logs for runs `49893821675` and `49855834409`: `HTTP 403` — `{"message":"Must have admin rights to Repository.","documentation_url":"https://docs.github.com/rest/actions/workflow-runs#download-workflow-run-logs","status":"403"}`.
- Confirmed from public jobs metadata only:
  - Run `49893821675` (`57363664...`): job `G4 Node and shell tests` (`153761625908`) failed at step 5 `Run G4 Node tests as the default runner user`; backup job succeeded; root-only step skipped.
  - Run `49855834409` (`4c245d87...`): job `G4 Node and shell tests` (`153627158359`) failed at same step 5; backup job succeeded; root-only step skipped.
- Exact failing test file/name/assertion/exception and runner environment remain unknown. No G4 code/workflow change was made and no speculative fix applied. Minimum required access: authenticated GitHub account/token with repo read + Actions log download permission (or owner-provided sanitized logs).

## 5. Workstream D — governance (read-only audit)

- Public repo `MandoBee/courtzon`, default branch `master` (`bbb76671...`), 10 branches all `protected=False`; `/rulesets=[]`; `/rules/branches/*=[]`; classic protection detail and `/actions/permissions` return `HTTP 401` unauthenticated.
- `master` is 234 commits behind `fix/courtzon-live-phase1` (`0 234`); releases `0`; remote tags 33, zero on HEAD; `VERSION=v1.0.0` vs historical tags.
- 9 active workflows; only `e2e-smoke.yml` and `g4-linux-verification.yml` have top-level `permissions: contents: read`; `security-scan.yml` has job-level `contents: read` only on `secrets-scan`; other workflows rely on inaccessible repository defaults.
- Most actions pinned to mutable `@v4` tags; only TruffleHog pinned to full SHA (`4ef51f69ca6347aaa76a5e64a87eac9c0c909f71`).
- Triggers: `migration-validation.yml` only `master/main`; `restore-validation.yml` schedule/manual; G4 path-filtered on feature branch; Test/CI/Lint/Build/Security/Smoke on feature branch push.
- Forking allowed (`allow_forking=true`), no `pull_request_target`; deployment traceability (`daa608b4`, Coolify 1564) is documented in release evidence but not represented by a GitHub tag/release.
- No GitHub settings/policies/workflows were changed by workstream D.

## 6. Static/source checks

Executed (source-level only; no DB/Docker/network/build/application tests):

- `node --check scripts/tests/fresh-bootstrap-static.test.mjs` — PASS (exit 0).
- `node --check scripts/tests/compose-ci-isolation.test.mjs` — PASS (exit 0).
- YAML parse via backend `yaml` package: `docker-compose.ci.yml` (services `ci-mysql,ci-redis,ci-backend,ci-frontend`), `docker-compose.yml`, `.github/workflows/ci.yml`, `.github/workflows/test.yml` — PASS.
- `node --test scripts/tests/compose-ci-isolation.test.mjs scripts/tests/fresh-bootstrap-static.test.mjs scripts/tests/deployment-config-consistency.test.mjs scripts/tests/ci-workflow-execution-contract.test.mjs` — **29 tests, 29 pass, 0 fail** (static-only tests; first attempt exposed one test-regex false positive on a comment mentioning `.env`, corrected test to ignore comment lines; final run green).
- `bash -n backend/docker-entrypoint.sh` / `bash -n scripts/seed.sh` — **NOT RUN** (Windows WSL `bash` executable failed with `execvpe(/bin/bash)`; no syntax claim).
- TypeScript compile / application Vitest / backend tests / local builds / Docker runtime / GitHub Actions execution — **NOT RUN** under task boundaries.

Runtime requirements remain unverified: fresh-database seed/bootstrap execution, L4 migration execution, CI Compose startup/health/cleanup, and GitHub Actions workflow pass. P10-F04 remains OPEN until required runtime/CI/log evidence is obtained.

## 7. Implementation Addendum — Limited 5200 Integration Gate Remediation (2026-12-17)

**Status:** implementation + limited-5200 runtime verification complete; **P10-F04 remains OPEN**; Phase 10 DONE 10/10, Acceptance MET, Overall 100/100, 5200 Integration Gate remains subject to formal closure governance; **Full L4 profile BLOCKED / NOT RUN** (no complete Full L4 fixture); no Full L4 equivalence claimed.

### 7.1 Source remediation implemented

- `database/seeds/005_accounting_defaults.sql`: replaced the unvalidated null-parent repair block with fail-closed procedure `seed_005_repair_coa_parents` (transactional `START TRANSACTION`/`COMMIT`, rollback + `RESIGNAL` on SQL exception). It validates the intended global parent exists once, is active, and has the expected hierarchy depth before repairing null parents globally (`organisation_id IS NULL`, `parent_id IS NULL`). Existing non-null parents are preserved; conflicting global parents fail closed and roll back; organisation-specific rows are untouched. It repairs exactly the owner-approved 12 accounts (`1100,1130,1140,1150,1160,2100,2200,2300,4100,4200,4300,5100`) plus pre-existing structural/1120/2600/5220 repairs. **`5300` remains excluded/unmodified; `2400` is not created.**
- `scripts/tests/fresh-bootstrap-static.test.mjs`: updated static fragments and added assertions for the 12 approved mappings, 5300/2400 exclusion, global/null-only conditions, and fail-closed conflict guard.
- `e2e/helpers/cleanup-guard.ts`: added external disposable services contract (`COURTZON_INTEGRATION_*` explicit settings, no fallbacks, loopback only, production refusal, 64-hex run token, derived fixture DB names, positive marker verification `courtzon_integration_guard.disposable_run_token`). Existing Testcontainers/shared guards and E2E-disabled policy preserved.
- `backend/src/tests/helpers/integration-setup.ts`: full `TestContext`, dynamic Testcontainers import (external mode never starts/imports it), external marker verification before context/DDL, explicit credentials/database through schema setup, environment pool close without stopping external services, Testcontainers cleanup preserved, `assertFullL4Fixture` guard added.
- `backend/vitest.integration.setup.ts` / `vitest.integration.global-setup.ts`: external mode config validation + marker verification before accounting-period writes; shared pinned guard preserved for non-external mode.
- `backend/src/infrastructure/migrations/__tests__/migration-212-accounting.integration.spec.ts`: refactored to `TestContext` (no hardcoded host/user/password/database); test 21 corrected to verify 212 preserves payables from post-130 state (migration 130 itself maps `coach_payable` to 2200) while restoring the five target mappings.
- `backend/src/infrastructure/migrations/__tests__/baseline-convergence.integration.spec.ts`: removed `docker exec`/container constants/hardcoded credentials; uses MySQL CLI directly with explicit external disposable configuration, marker verification before any temp DB DDL, preserved independent config/temp allowlist/cleanup and all provenance/SHA-256/stamping/idempotency assertions.
- `backend/src/infrastructure/migrations/__tests__/migration-212-post-commit-history.integration.spec.ts` (new): deterministic temporary-trigger injection rejects only `up/content_sha256` history insert after SQL COMMIT; verifies `failed/attempt_started` remains, no `up` recorded, SQL state committed exactly once, second runner invocation refuses re-execution with `STOP`, append-only manual reconciliation preserves the failed row, and third run skips without executing SQL or changing IDs/mappings.
- `backend/src/infrastructure/migrations/__tests__/seed-005-parent-validation.integration.spec.ts` (new): 8 regression tests covering missing parent, multiple active matching parent rows, non-unique global parent code (inactive duplicate), existing correct non-null parent unchanged, conflicting non-null parent rejected without overwrite, org-specific row unchanged, all 12 repaired parents, 5300 untouched / 2400 absent.
- `backend/src/modules/accounting/__tests__/limited-5200.integration.spec.ts` (new): limited bootstrap acceptance for 5200/5270 exactness, 12 repaired parents, five mappings exact/active/unique, relevant booking/subscription/invoice/coach/referee/provider mappings, 5300/2400 constraints.
- Profiles added: `backend/vitest.limited-5200.config.ts` and `backend/vitest.full-l4.config.ts`; existing full-L4 specs (`coa-catalog`, `accounting-source-segregation`, `accounting-mapping-integrity`) preserve all assertions and now explicitly require a complete Full L4 fixture via `assertFullL4Fixture`.
- `docs/operations/INTEGRATION_TEST_RUNBOOK.md`: added external disposable services contract, marker/provisioning requirements, profiles, and executed evidence section.

### 7.2 Executed verification evidence (isolated Production host)

- **Isolation:** fresh `cz-p10f04-*` internal network (`Internal=true`)->anchor<-tmpfs MySQL (`8.0.46`) + tmpfs passworded Redis (`7-alpine`) sharing anchor network namespace; workload `cz-p10f04-runner:local` (Node 22.24.0, MariaDB client 10.11.19, bash 5.2; `NO_DOCKER_CLI`, `NO_DOCKER_SOCKET`), no Docker socket/CLI, no `--network host`, no production secrets/mounts. Probes: default bridge 75 TCP attempts / 0 connected; anchor pre-start 260 attempts / 0 connected; anchor post-start 260 attempts / 2 connected exclusively `127.0.0.1:3307` + `127.0.0.1:6379` (0 extra), 0 sensitive env keys; outbound non-GET/TCP probe all blocked (`EAI_AGAIN`/`ENETUNREACH`); run-token marker rows = 1 and verified by harness before DDL; negative runtime bad-token run failed closed in global setup with DB diff 0 (no DDL). Mounts inspected: no volumes (tmpfs only). Production volume/image snapshots unchanged before/during/after cleanup; the same four production containers stayed healthy with identical IDs/images/names/ports (only uptime status text changed); own containers/network/image/workdir cleaned up with 0 leftovers. TypeScript typecheck (`tsc --noEmit -p tsconfig.json`) exit 0 in isolated runner.
- **Static gate:** `node --test scripts/tests/fresh-bootstrap-static.test.mjs` — 9 tests, 9 pass, 0 fail.
- **Guard unit gate:** `integration-setup.spec.ts`, `integration-disposable-policy.spec.ts`, `integration-cleanup-safety.spec.ts` — 3 files / 23 tests PASS.
- **Limited-5200 profile:** `vitest run --config vitest.limited-5200.config.ts` — **4 files / 32 tests PASS**:
  - `migration-212-accounting.integration.spec.ts` — 20 tests PASS.
  - `seed-005-parent-validation.integration.spec.ts` — 8 tests PASS.
  - `migration-212-post-commit-history.integration.spec.ts` — 1 test PASS (attempt_started preserved, retry blocked, append-only reconciliation, third run skip/no duplicate).
  - `limited-5200.integration.spec.ts` — 5 tests PASS.
- **Baseline convergence:** `vitest run --config vitest.baseline-convergence.config.ts` — **1 file / 11 tests PASS** (all provenance/SHA-256/stamping/schema head 212/idempotency assertions preserved).
- **Full-L4 profile:** **BLOCKED / NOT RUN** — no complete approved Full L4 fixture available; all existing Full L4 assertions preserved and guarded; not run against limited fixture; no Full L4 equivalence claimed.

### 7.3 Remaining Source Gaps / open decisions

- `5300 Salary Expense`: parent intentionally not inferred or assigned; remains `parent_id NULL` under limited fixture pending authoritative owner-approved parent evidence.
- `2400 Accounts Payable`: intentionally outside current implementation and not created/seeded/mapped; remains independent accounting source gap.
- Full L4 convergence (104/106/115/117/148/155 and related historical dependencies) remains out of the limited scope and **BLOCKED / NOT RUN** until an approved complete Full L4 fixture exists.
- P10-F04 remains OPEN; no release acceptance/progress records changed; no Production DB contents modified.
