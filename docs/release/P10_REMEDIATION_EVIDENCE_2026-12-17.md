# Phase 10 Remediation Evidence — P10-F01, P10-F02, P10-F03, P10-06, OI-10 and P10-F04 Investigation (2026-12-17)

| Field | Value |
|---|---|
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — Phase 10 (*GitHub and Final Release Readiness*) |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` (§102 update) |
| Scenario authority | `docs/release/E2E_SCENARIO_MATRIX.md` |
| Owner authorization | Explicit owner authorization for Phase 10 remediation scope: P10-F01 frontend image vulnerabilities, P10-F02 Vite advisory, P10-F03 BullMQ/semver advisory, P10-06 dependency audit sign-off, OI-10 frontend lint, P10-F04 CI investigation/documentation; authorized commit/push and Coolify deployment after required gates pass; safeguards from standing policy apply. |
| Baseline commit | `dc795991aa1b5a9f3e73a5e4fa13ce2d5329bd7c` (parent `c19f710f1bbf320a9551828b6b2f049b1fcf9328`; branch `fix/courtzon-live-phase1`; local = remote at start) |
| Baseline deployment | Coolify `1563`/`c19f710f` finished `2026-12-16T22:03:20Z`; images frontend `sha256:9435853b...` (Trivy 3 CRITICAL/77 HIGH), backend `sha256:30f004ae...` (Trivy 0) |
| Remediation implementation commit | **`daa608b454aef0d4317bd38f4ccd6b5e4ab16756`** (parent `dc795991...`; 11 files; pushed `dc795991..daa608b4` fast-forward to `origin/fix/courtzon-live-phase1`) |
| Deployment | Coolify **`1564`** (UUID `wvecwmzdxzokrisepsc24lid`), commit `daa608b454aef0d4317bd38f4ccd6b5e4ab16756`, created `2026-12-16T23:58:42Z`, finished `2026-12-17T00:03:20Z` |
| Environment | Approved Production host `srv1776860.hstgr.cloud`; all dependency resolution/builds/tests/scans in isolated Docker containers; no local Windows/WSL/local-Docker execution; no `--network host`; no production secrets in test workloads; no Docker socket mounted for scanners; no database writes/seed/migration; no Redis/queue operations; no Paymob/payment calls; no deletions of images/volumes/backups/rollback artifacts |
| Result | **P10-F01, P10-F02, P10-F03, OI-10 RESOLVED/CLOSED; P10-06 SIGNED OFF; P10-F04 investigated/documented (OPEN governance debt)**. Phase 10 acceptance **MET — 2026-12-17** (all official criteria satisfied: gates verified, push authorized/performed, report delivered). |

---

## 1. P10-F01 — Frontend production image vulnerabilities — RESOLVED/CLOSED 2026-12-17

### 1.1 Root cause and evidence
- Baseline deployed frontend image `k10fyzmeoemrg9agnrr90zfk_frontend:c19f710f...` (`sha256:9435853b2cdbbb4f4af3bdd2bd6055f50bc3fe179a387310170968a0303f39ce`) used `FROM nginx:1.27-alpine` (Alpine 3.21.3 base) without applying latest Alpine security updates.
- Baseline Trivy 0.76.2 scan (`HIGH,CRITICAL --exit-code 1`) of the exact saved deployed image tar: **3 CRITICAL / 77 HIGH** (80 findings). Critical examples: `brotli-libs` CVE-2026-111497; `libcrypto3`/`libssl3` CVE-2026-31789. High findings in busybox/curl/libcurl/c-ares/libexpat/libpng/libxml2/libxslt/musl/nghttp2/pcre2/ssl_client/tiff/zlib; fixes available. Evidence `/tmp/cz-p10/evidence/p10-04-trivy-frontend.json`/`p10-04-trivy-summary.json`.

### 1.2 Remediation
- `frontend/Dockerfile`: changed runner base `nginx:1.27-alpine` → supported **`nginx:1.29-alpine`** (pulled digest `sha256:5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de`), added `RUN apk upgrade --no-cache` before installing curl/app user.
- No application behavior or nginx config change; no deletion of old images/rollback tags/backups/volumes.
- Candidate isolated build on Production host from exact updated source/lock context (no node_modules/context secrets):
  - Image: `cz-p10r-frontend:candidate` (**`sha256:09b9e474e82530a8b55f9674dc727e0807cb15abc6cc3d7d5653c0662c141e64`**, 41,672,708 B, created `2026-12-16T23:46:17Z`).
  - Runtime base check: Alpine `3.23.8`, nginx `1.29.8`; `nginx -t` exit 0 (syntax ok/test successful).
  - Candidate Trivy 0.76.2 HIGH/CRITICAL scan on exact saved image tar: **exit 0, 0 findings (0 CRITICAL / 0 HIGH)**. Evidence `/tmp/cz-p10r/evidence/p10r-trivy-frontend-candidate.json`, `p10r-trivy-candidate-summary.json`, `p10r-candidate-images.txt`, `p10r-frontend-configtest.txt`.
- Official Coolify deployment `1564` built from commit `daa608b4...`:
  - Image: `k10fyzmeoemrg9agnrr90zfk_frontend:daa608b454aef0d4317bd38f4ccd6b5e4ab16756` (**`sha256:f4c2ed74e0a9ac9bfc7e033fac62e67ca3b681865c73f092972faf21f8112417`**, 41,682,737 B, created `2026-12-17T00:02:34Z`); runtime Alpine `3.23.8` / nginx `1.29.8`; assets `assets/index-B92tOnJm.css`, `assets/index-DXWtdSR4.js`.
  - Official deployed exact image tar Trivy 0.76.2 HIGH/CRITICAL scan: **exit 0, 0 findings (0 CRITICAL / 0 HIGH)**. Evidence `/tmp/cz-p10r/evidence/p10r-trivy-deployed-frontend.json`, `p10r-trivy-deployed-summary.json`, `p10r-postdeploy-images.txt`.
- Backend official deployed image (`sha256:3a3f4a6bbd6ce02b10e24118aeffab2158f5b3d902508e82b714ce2825295f0d`) Trivy HIGH/CRITICAL: **exit 0, 0 findings**.
- Closure criteria: zero HIGH/CRITICAL on exact resulting deployed image — **MET**. Issue **RESOLVED/CLOSED 2026-12-17**.

---

## 2. P10-F02 — Vite critical advisory — RESOLVED/CLOSED 2026-12-17

### 2.1 Root cause and evidence
- Baseline frontend full `npm audit --audit-level=high --json`: **1 critical** `vite@8.3.5`, advisory GHSA-p4f5-76q4-ffq7 ("Vite: Network-exposed development server permits remote code execution", range `>=8.3.0 <8.3.7`), 18 moderate, 2 low; production tree (`--omit=dev`) 0; frontend full exit 1. Evidence `/tmp/cz-p10/evidence/p10-06-audit-high-frontend_full.json`.

### 2.2 Remediation
- `frontend/package.json`: `"vite": "^8.3.5"` → **`"vite": "^8.3.7"`**; lockfile updated on isolated Production host to resolved **vite 8.3.7** (smallest patched version; advisory fixed ≥8.3.7). Vite 8.3.7 required/supported dependency resolution changes recorded in `frontend/package-lock.json` (27 package entries including Vite 8.3.7, rolldown 1.2.19, postcss 8.5.35/source-map-js 1.3.0 satisfying Vite 8.3.7 dependency ranges; no other direct dependency upgraded). No broad/uncontrolled upgrade.
- Verification (isolated Production host, `--network none` after isolated public-registry install):
  - `npm ci --ignore-scripts` exit 0 (741 packages); `npm run typecheck` exit 0; `npm run build` exit 0 (entry `assets/index-CosDYZeA.js` 417.11 kB, PWA precache 678 entries).
  - Targeted tests: `src/pages/player/WalletPage.test.tsx` (6), `src/pages/booking/BookingFormPage.test.tsx` (19), `src/pages/org/OrgAccountingPeriodsPage.test.tsx` (4) = **3 files / 29 tests PASS**.
  - Full frontend suite: **202 files / 1,806 tests PASS** (`npm test`, 342.03 s, exit 0). Evidence `/tmp/cz-p10r/evidence/p10r-frontend-full-suite.txt`.
  - Frontend full `npm audit --audit-level=high`: **exit 0; 0 critical / 0 high / 18 moderate / 2 low**; frontend prod: 0; root: 0. Evidence `/tmp/cz-p10r/evidence/p10r-audit-*.json`, `p10r-audit-summary.json`.
- Official Coolify deployment `1564` built frontend from exact commit/lock and post-deploy browser smoke passed (see §7).
- Closure criteria: patched compatible Vite version; build/typecheck/tests PASS; critical/high advisory gone; `npm audit --audit-level=high` frontend exit 0 — **MET**. Issue **RESOLVED/CLOSED 2026-12-17**.

---

## 3. P10-F03 — BullMQ / semver advisory — RESOLVED/CLOSED 2026-12-17

### 3.1 Root cause and evidence
- Baseline backend production audit: 2 moderate:
  - `semver` range `>=7.0.0 <7.8.6`, advisory GHSA-rfgr-cjwv-66j6 (node-semver ReDoS in range parsing);
  - `bullmq@5.76.10` affected via its pinned `semver@7.8.0` dependency (`bullmq` advisory range `5.66.1 - 6.7.0`; npm audit suggested major `bullmq@6.7.15`).
  - `sharp@0.35.5` nested `semver@7.8.5` also within vulnerable range.
  - Baseline backend full: 11 moderate / 0 high / 0 critical; backend prod 2 moderate / 0 high / 0 critical.
- Minimal compatible remediation chosen: **pin transitive `semver` to patched `7.8.6` via npm override** in `backend/package.json` (`"overrides": { "semver": "7.8.6" }`), leaving `bullmq@5.76.10` and queue API/contracts unchanged. `backend/package-lock.json` updated on isolated Production host: root `node_modules/semver` 7.8.0→7.8.6; nested `node_modules/sharp/node_modules/semver` removed (resolved by 7.8.6); only 2 lock package entries changed + override manifest entry. No BullMQ major version jump, no queue configuration/code change, no Redis/BullMQ operations.
- Verification (isolated Production host):
  - Backend `npm ci --ignore-scripts` exit 0 (448 packages); `npx tsc --noEmit --pretty false` exit 0; `npm run build` exit 0 (2,927 translation keys).
  - Queue/notification regression set: `queue.service.remove-job.spec.ts`, `subscriber.worker.spec.ts`, `brf-01-digest-feedback.spec.ts`, `digest-scheduler.service.spec.ts`, `digest-scheduler.spec.ts`, `notification-worker-audit-failure.spec.ts`, `notification.worker.recipient.spec.ts` = **7 files / 31 tests PASS** (2.10 s, exit 0).
  - `npm audit --audit-level=high`: **backend production 0 vulnerabilities** (0 crit/high/mod/low); backend full **9 moderate / 0 high / 0 critical** (dev/test-only packages: archiver, archiver-utils, dockerode, glob, minimatch, protobufjs, testcontainers, uuid, zip-stream); backend full exit 0. Evidence `/tmp/cz-p10r/evidence/p10r-audit-summary.json`.
- Official backend image built/deployed in Coolify `1564`: baked commit `daa608b4...`, migration `211_inventory_p1_permissions_grants`, build time `2026-12-17T00:00:38Z`; Trivy 0 HIGH/CRITICAL; health endpoints 200.
- Closure criteria: smallest compatible remediation preserving queue behavior/contracts; semver/bullmq advisory cleared; production audit 0; build/typecheck/queue tests PASS — **MET**. Issue **RESOLVED/CLOSED 2026-12-17** (residual dev/test moderate advisories documented under P10-06 sign-off).

---

## 4. P10-06 — Dependency audit sign-off — DONE / SIGNED OFF 2026-12-17

Re-run complete relevant audits on committed lockfiles/tree (Production host isolated container, public npm registry, `--audit-level=high`):

| Scope | Command | Exit | Critical | High | Moderate | Low | Total | Sign-off status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Backend production | `npm audit --audit-level=high --omit=dev` | 0 | 0 | 0 | 0 | 0 | **0** | PASS |
| Backend full | `npm audit --audit-level=high` | 0 | 0 | 0 | 9 | 0 | 9 | PASS — dev/test-only moderate |
| Frontend production | `npm audit --audit-level=high --omit=dev` | 0 | 0 | 0 | 0 | 0 | **0** | PASS |
| Frontend full | `npm audit --audit-level=high` | 0 | 0 | 0 | 18 | 2 | 20 | PASS — dev/build-time moderate/low |
| Root | `npm audit --audit-level=high` | 0 | 0 | 0 | 0 | 0 | **0** | PASS |

- **Zero critical and zero high findings remain in all scopes**; all `npm audit --audit-level=high` gates exit 0. Never marked unresolved critical/high as resolved: P10-F02 critical Vite advisory verified removed (vite 8.3.7); P10-F03 bullmq/semver moderate cleared (backend production 0).
- Residual findings documented (non-critical/high):
  - Backend full 9 moderate (dev/test-only): `archiver`, `archiver-utils`, `dockerode`, `glob`, `minimatch`, `protobufjs`, `testcontainers`, `uuid`, `zip-stream`.
  - Frontend full 18 moderate + 2 low (dev/build/test-only): `@babel/core:low`, `@eslint/config-array`, `@typescript-eslint/*`, `@vitest/coverage-v8`, `@vitest/mocker`, `eslint`, `glob`, `minimatch`, `postcss-selector-parser`, `semver`, `serialize-javascript:low`, `terser`, `typescript-eslint`, `vite-plugin-pwa`, `vitest`, `workbox-build`.
- Sign-off rationale: production runtime dependency trees have **0 vulnerabilities**; full-tree residual moderate/low findings are dev/build/test-only, documented with names/severity, with in-range or major-reviewed remediation candidates to be scheduled under separate dependency maintenance; no critical/high remains unresolved. Build/typecheck/lint/tests PASS; remediation commit `daa608b4...` pushed; official images Trivy 0 HIGH/CRITICAL. **Dependency audit signed off 2026-12-17.**

---

## 5. OI-10 — Frontend lint gate baseline drift — RESOLVED/CLOSED 2026-12-17

### 5.1 Investigation of the eight reported differences
Baseline gate before remediation (`npm run lint:gate`): 786 files, 3,471 findings (3,388 errors/83 warnings), 8 baseline differences:
1. **New violations (1):** `src/pages/player/WalletPage.test.tsx` → `@typescript-eslint/no-explicit-any:error` (+6) — test file added after baseline with 6 explicit `any` uses.
2. **Increased violations (4):** `src/pages/admin/accounting/AccountingPeriodsPage.tsx` 11→12 (new `onSuccess: (r: any)` in generate mutation, commit `ff524d35`); `src/pages/booking/BookingFormPage.test.tsx` 3→7 (4 new `(call[1] as any)` idempotency key assertions); `src/pages/booking/BookingFormPage.tsx` 12→13 (new `(err as any)` code extraction); `src/pages/org/OrgAccountingPeriodsPage.tsx` 10→11 (new `onSuccess: (r: any)`).
3. **Disappeared violations (3):** `ExportPanel.tsx` 1→0, `ProfilePage.tsx` 52→51, `socket-client.ts` 1→0 — genuine prior PLF-03 source fixes (console calls removed); baseline not yet deliberately updated.

### 5.2 Source fixes (safe, typed, no behavior change)
- `frontend/src/pages/player/WalletPage.test.tsx`: replaced 6 explicit `any` with `unknown[]` mock args, typed auth selector state, typed `PaymobPixelCard`/`PaymentStatusPoller` mock props, typed idempotency key cast.
- `frontend/src/pages/admin/accounting/AccountingPeriodsPage.tsx`: typed generate mutation response `{ data?: { data?: { created: number; existing: number } } }` with `{ created: 0, existing: 0 }` fallback.
- `frontend/src/pages/org/OrgAccountingPeriodsPage.tsx`: same typed response/fallback.
- `frontend/src/pages/booking/BookingFormPage.tsx`: replaced `(err as any)` code extraction with typed response shape `{ response?: { data?: { code?: string } } } | null | undefined`.
- `frontend/src/pages/booking/BookingFormPage.test.tsx`: replaced 4 `(call[1] as any)` with typed `{ idempotencyKey?: string } | undefined`.
- No ESLint rules weakened/disabled; zero new eslint-disable directives added.

### 5.3 Gate evidence and deliberate baseline refresh
- After source fixes, `npm run lint:gate` showed **only 3 disappeared differences** (ExportPanel 1→0, ProfilePage 52→51, socket-client 1→0); **zero new/increased violations**. Output preserved `/tmp/cz-p10r/evidence/p10r-lint-gate-before-baseline.txt`.
- Deliberately refreshed baseline via `npm run lint:baseline` (`--update`) on isolated Production host: 786 files, **3,458 findings (3,375 errors/83 warnings)**, 7 files with suppression directives (unchanged). Baseline diff verified programmatically: **added=0, increased=0, decreased=3, removed files=0, directives diff empty**; config hash/file inventory refreshed for existing clean files. Evidence `/tmp/cz-p10r/evidence/p10r-lint-baseline-update.txt`, local `frontend/lint-baseline.json`.
- Final `npm run lint:gate`: **PASS exit 0** (`786 files, 3458 findings (3375 errors, 83 warnings); PASS: ESLint findings and coverage match the committed baseline`). Evidence `/tmp/cz-p10r/evidence/p10r-lint-gate-after.txt`.
- Gate self-test `npm run lint:gate:selftest`: **6/6 scenarios PASS** (unchanged baseline pass; new existing-file violation fail; new-file violation fail; clean new file pass; removed/ignored baseline file fail; new eslint-disable directive fail) — gate remains sensitive, not weakened. Evidence `/tmp/cz-p10r/evidence/p10r-lint-gate-selftest.txt`.
- Frontend typecheck/build/202-file 1,806-test full suite PASS (see §2).
- Closure criteria: drift fixed/deliberately baselined with evidence; `npm run lint:gate` exits 0 and remains sensitive — **MET**. **OI-10 RESOLVED/CLOSED 2026-12-17**; historical Phase 8 acceptance snapshot (67 active items) preserved; current Phase 8-lineage active count 66 + separate P10-F04 open item.

---

## 6. P10-F04 — GitHub Actions failures investigation — OPEN governance debt (documented, no workflow/settings change)

No workflow was manually triggered; no repository Actions setting, workflow file, trigger, or branch protection/ruleset was changed; no workflow pass is claimed as Phase 10 gate evidence.

### 6.1 Historical failure causes (investigated on baseline commit `c19f710f`/earlier)
- **Lint Frontend (`lint:gate`)** — failed due OI-10 baseline drift (now fixed; see §5; on new commit `daa608b4` the automatic `Lint` workflow run completed `success` including `Lint Frontend`, observed via GitHub API, not manually triggered).
- **Security Scan — Docker Image Scan (frontend)** — failed due P10-F01 Alpine 3.21.3 CVEs (now fixed; new commit automatic run `Security Scan` run `49936798223` completed `success` across frontend/backend Trivy, dependency scans, secrets detection, typechecks).
- **Security Scan — Dependency Vulnerability Scan (frontend)** — failed due P10-F02 Vite critical advisory (now fixed; new commit automatic run `Security Scan` success).
- **Test — Backend Tests / Backend Integration Tests failed at `Seed database (canonical seed mechanism)`** — root cause: workflow `test.yml` runs `node scripts/seed.js` against a fresh empty baseline, which applies all `database/seeds/*.sql` including legacy `004_chart_of_accounts.sql`. That seed uses parent_id references assuming pre-existing chart-of-accounts IDs and fails its self-referential FK on a fresh empty baseline (documented OI-09 limitation; OI-09 disposable runbook intentionally skipped 004 on fresh DB). Remains failing on new commit automatic run (`49936794692`: Frontend Tests success; Backend Tests/Integration fail at seed step). **No workflow/seed change made (not authorized).**
- **CourtZon CI — Docker Build failed at `docker compose up -d`** — root cause: `docker-compose.yml` CZ-035-B changed Compose to mount literal host secret paths `/etc/courtzon/secrets/{mysql,redis,backend}` with `create_host_path:false` and backend file-secret env (`DB_PASSWORD_FILE` etc.), while `ci.yml` `docker-build` job only sets `REDIS_PASSWORD` and does not provision secret directories/files or a local non-secret Compose override; on a fresh GitHub runner `docker compose up -d` fails (missing bind sources/required secret files; local plaintext mode incompatible). Remains failing on new commit automatic run (`49936794618`: Lint/Backend job success; Docker Build fail step `Run docker compose up -d`). **No workflow/Compose change made (not authorized).**
- **G4 Linux Verification — `G4 Node and shell tests` failed at step 5 `Run G4 Node tests as the default runner user`** (historical runs `49893821675`/`49855834409`); exact GitHub job log unavailable via unauthenticated API (403). Isolated Production-host reproduction of the same Node test commands in `node:22-bookworm-slim --network none`: as non-root user `node` — **96 tests: 93 pass / 0 fail / 3 skipped** and **46 tests: 42 pass / 0 fail / 4 skipped**; as root — **95 pass / 1 skip / 0 fail** and **46 pass / 0 fail**. Reproduction passes in isolated Linux; exact runner-specific cause not reproduced/confirmed (root cause/uncertainty recorded; owner/Actions log access needed). No workflow change made.

### 6.2 Observed automatic runs on remediation commit `daa608b4` (read-only public API; no manual trigger)
- `Security Scan` run `49936798223`: **success** (all 7 jobs: backend/frontend dependency scans, frontend/backend Trivy image scans, secrets detection, backend/frontend typechecks).
- `Lint` run `49936794544`: **success** (backend/frontend lint + static contracts/architecture).
- `Build` run `49936794659`: **success** (frontend/backend builds + Docker Image Build).
- `Frontend Smoke` run `49936794750`: **success**.
- `CourtZon CI` run `49936794618`: **failure** (only `Docker Build` job `Run docker compose up -d`; lint/typecheck/backend tests jobs success).
- `Test` run `49936794692`: **failure** (Frontend Tests success; Backend Tests/Integration fail at seed step due legacy `004` fresh-baseline limitation described above).
- Status: P10-F04 remains **OPEN — governance/CI debt (Medium)**, owner decision required for authorized workflow/Compose/seed repair vs trigger policy change. It does not represent an unresolved critical/high security gate on Production evidence (Production-host isolated gates/audits/scans pass; new automatic Lint/Security/Build/Smoke runs also success; remaining CI failures are workflow-configuration debt).

---

## 7. Post-Deployment Verification (Coolify `1564` / `daa608b4`)

- **Coolify deployment:** `1564` UUID `wvecwmzdxzokrisepsc24lid`, commit `daa608b454aef0d4317bd38f4ccd6b5e4ab16756`, status `finished`, created `2026-12-16T23:58:42Z`, finished `2026-12-17T00:03:20Z`. Previous `1563`/`c19f710f` and `1562`/`7beeefb9` retained.
- **Containers (all healthy, restarts 0):**
  - `frontend-k10fyzmeoemrg9agnrr90zfk-20261216T235853` (`a4099a5bf5f8`) — image `sha256:f4c2ed74...`
  - `backend-k10fyzmeoemrg9agnrr90zfk-20261216T235853` (`6e501ad8886a`) — image `sha256:3a3f4a6b...`
  - `redis-k10fyzmeoemrg9agnrr90zfk-20261216T235853` (`87c9e4b97ad1`) — `redis:7-alpine` unchanged
  - `mysql-k10fyzmeoemrg9agnrr90zfk-20261216T235853` (`b2cb5e47a2dd`) — image `sha256:7c8d7dcf...`
- **Image identity/provenance:**
  - Frontend `k10fyzmeoemrg9agnrr90zfk_frontend:daa608b454aef0d4317bd38f4ccd6b5e4ab16756` — `sha256:f4c2ed74e0a9ac9bfc7e033fac62e67ca3b681865c73f092972faf21f8112417`; Alpine `3.23.8` / nginx `1.29.8`; Trivy HIGH/CRITICAL **0 findings**.
  - Backend `k10fyzmeoemrg9agnrr90zfk_backend:daa608b454aef0d4317bd38f4ccd6b5e4ab16756` — `sha256:3a3f4a6bbd6ce02b10e24118aeffab2158f5b3d902508e82b714ce2825295f0d`; baked `GIT=daa608b454aef0d4317bd38f4ccd6b5e4ab16756`, `MIG=211_inventory_p1_permissions_grants`, `BUILD=2026-12-17T00:00:38Z`, `VERSION=1.0.0`; Trivy HIGH/CRITICAL **0 findings**.
  - MySQL `sha256:7c8d7dcff8024bb595688013b8d1f3dcbffb6ba483aab5ab2e741dbd2088da0d`; Redis `sha256:7f7d30b7...` unchanged.
- **Health/services:** all 8 internal endpoints HTTP 200 (`/health` status ok DB ok 2 ms redis ok 1 ms; `/health/live`; `/health/ready`; `/health/database` connected 333 tables; `/health/redis` connected true; `/health/storage` writable true; `/health/socket` connected 0/rooms 0; `/health/version` ok); frontend internal HTTP 200; public endpoints **9/9 HTTP 200** (`courtzon.cloud/`, `www.courtzon.cloud/`, `courtzon.cloud/health/live`, `courtzon.cloud/health/ready`, API `/health`, `/health/live`, `/health/ready`, `/health/database`, `/health/redis`).
- **Rollback readiness:** manifest `/var/lib/courtzon/rollback/manifest.json` auto-generated `2026-12-17T00:04:08Z`: current `1564`/`daa608b4`, previous `1563`/`c19f710f`, previous_2 `1562`/`7beeefb9`; `courtzon-rollback verify` **PASS 3/3** at `2026-12-17T00:04:18Z` (all verified, errors []), prune guard safe; retained tags/images retained (no existing image/volume/backup deletion); anonymous Redis volumes `dcd3767e...` and `9f423941...` preserved; host prune cron still dangling-only.
- **Post-deploy E2E smoke (isolated Playwright v1.60.0-noble, allowlisted app+Google Fonts, non-GET blocked before network, service workers blocked):** custom zero-write **14/14 scenarios PASS** `allPass=true`, 0 page errors, 0 asset failures, 0 forbidden console messages; 14 × `POST /auth/refresh` blocked before network (0 sent); repository `health.spec.ts` **2/2 PASS**; fresh default-bridge isolation probe **144 TCP attempts / 0 connected**, 7 env keys / 0 sensitive. Evidence `/tmp/cz-p10r/evidence/p10r-postdeploy-*`.
- **Other verification:** no `cz-p10r` test containers remaining (0); candidate images retained (not deleted); no database/schema/migration/seed/business-data writes; no Redis/queue operations; no payment calls; no secrets/PII exported; no local Windows/WSL/local-Docker execution; no `--network host`.

---

## 8. Commits, Push and Files

- **Remediation commit:** `daa608b454aef0d4317bd38f4ccd6b5e4ab16756` (parent `dc795991aa1b5a9f3e73a5e4fa13ce2d5329bd7c`); pushed `dc795991..daa608b4` fast-forward to `origin/fix/courtzon-live-phase1`; remote verified `git ls-remote`. No force-push/rebase/reset/amend.
- **Code/config files changed and committed in `daa608b4` (11):**
  - `C:\Users\mniaz\Desktop\CourtZon-V2\backend\package.json`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\backend\package-lock.json`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\Dockerfile`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\package.json`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\package-lock.json`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\lint-baseline.json`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\src\pages\player\WalletPage.test.tsx`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\src\pages\admin\accounting\AccountingPeriodsPage.tsx`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\src\pages\org\OrgAccountingPeriodsPage.tsx`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\src\pages\booking\BookingFormPage.tsx`
  - `C:\Users\mniaz\Desktop\CourtZon-V2\frontend\src\pages\booking\BookingFormPage.test.tsx`
- **Documentation files in final evidence commit (to follow code commit with `[skip ci] [skip actions]`):** this document, `docs/release/COURTZON_RELEASE_PROGRESS.md`, `docs/release/OUTSTANDING_ISSUES.md`, `docs/release/TECHNICAL_DEBT.md`, `docs/release/P10_FINAL_RELEASE_READINESS_REPORT_2026-12-17.md`, `docs/release/P10_RELEASE_NOTES_LIMITATIONS_RISK_REGISTER_2026-12-17.md`, `docs/release/P10_EXECUTION_MATRIX_2026-12-17.md`.
- **Preserved unrelated working-tree changes:** 7 pre-existing modified + 20 pre-existing untracked files untouched; never staged/committed.

---

## 9. Updated Phase 10 Decision / Remaining Blockers and Unexecuted Checks

- **Phase 10 tasks:** all 10 official tasks **DONE (10/10, 100%)** — P10-06 dependency audit signed off; P10-03/P10-04/p10-05 gates verified PASS after remediation; P10-07/08/09/10 delivered. **Phase 10 acceptance MET — 2026-12-17** per official criterion *"all gates verified; push authorized and performed; report delivered"*: gates verified on approved Production-host isolated environment (build/typecheck/lint/architecture; secrets scan; backend/frontend Trivy 0 HIGH/CRITICAL on official deployed images; dependency audits 0 critical/high; final E2E smoke 14/14 + 2/2), push authorized and performed (`daa608b4`), report delivered; Coolify deployment `1564` verified healthy with rollback readiness. Overall completion **100/100 (100%)**. Phase 1–9 accepted status/dates/denominators/criteria preserved.
- **Remaining open governance debt:** P10-F04 GitHub Actions workflow failures (Test seed legacy 004 fresh-baseline limitation; CourtZon CI Docker Build missing secret mount/local override; historical G4 failure not reproduced in isolated tests) — **OPEN Medium governance debt**, owner decision/authorization required; no workflow/settings changes made; no pass claimed beyond observed automatic run results.
- **Residual accepted risk (documented):** dev/test-only moderate/low dependency advisories (backend full 9 moderate; frontend full 18 moderate/2 low); production runtime dependency trees 0 vulnerabilities; zero critical/high anywhere in audit gating (`--audit-level=high` exit 0). GitHub branch protection/rulesets/tags/releases remain owner governance actions (unchanged); `VERSION`/tag ambiguity remains owner decision; automatic GitHub Actions not used as authorized evidence.
- **Unexecuted checks (carried limitations):** actual production backup restore NOT RUN (safety boundary); authenticated/DB-writing E2E NOT RUN (E2E DB-disabled policy); full backend unit suite/integration suite not run in this remediation (targeted backend queue regression 7 files/31 tests + build/typecheck; full frontend suite 202 files/1,806 tests PASS); no Paymob/payment calls; physical device/screen-reader UAT for open Phase 8 debt items not run.
- **Safety declaration:** no database/schema/migration/seed/business-data changes; no Redis/queue operations; no Paymob/payment calls; no deletion/prune of images, volumes, backups, or rollback artifacts; no production rollback; no production secrets/PII in evidence; no `--network host`; no force-push/history rewrite; unrelated working-tree changes preserved; historical Phase 1–9 records preserved.

---

## 10. Dated Clarification — 2026-12-17 (P10-F04 source-level remediation; original findings above preserved)

Original sections 6.1–6.2 remain the historical baseline record. Under separate explicit owner authorization, source-level remediation was implemented without database/Production/workflow execution:

- Legacy `004_chart_of_accounts.sql` archived at `archive/database/seeds/004_chart_of_accounts.sql`; `005_accounting_defaults.sql` is canonical seed source; active bootstrap/test/docs references updated.
- Added `docker-compose.ci.yml` (project `courtzon-ci`, synthetic credentials, mock payments, explicit backend `/health/ready` healthcheck); `.github/workflows/ci.yml` Docker Build job now explicitly uses it; static isolation regression test added.
- G4 historical logs remain unavailable (`gh` absent/no token; GitHub API HTTP 403 `Must have admin rights to Repository`); no G4 code/workflow change.
- Fresh-bootstrap L4 migration execution is BLOCKED (entrypoint stamps migrations `baseline_covered` without executing data portions; mixed schema/data migrations 104/106 cannot be replayed on baseline; code 5200 has no active source definition).
- P10-F04 remains **OPEN — Medium governance/CI debt**; Phase 10 acceptance remains **MET — 2026-12-17**; overall completion unchanged **100/100 (100%)**. Full new evidence: [`P10_F04_REMEDIATION_2026-12-17.md`](./P10_F04_REMEDIATION_2026-12-17.md).
