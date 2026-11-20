# CourtZon Finishing Execution Charter — 2026-11-19

| Field | Value |
|---|---|
| Document | `docs/release/COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` |
| Status | **LOCAL DOCUMENTATION / EVIDENCE-EXTRACTION ONLY — NO LIVE EXECUTION AUTHORIZED — NOT A LAUNCH-READINESS CLAIM** |
| Prepared | 2026-11-19 |
| Prepared by | OpenCode — read-only extraction and reconciliation of existing local records |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch / commits | `fix/courtzon-live-phase1`; owner-supplied `4b8c29a3` and recorded expected HEAD `f1fc4d60518b63e68834de42071982427913575c` — **both UNVERIFIED (Git commands prohibited in this task)** |
| Method | Read-only inspection of local documents and source. **No** Live, HTTP/API, Browser/Playwright, DB/SQL, migration, seed, code change, Docker, build, test re-run, Git write, or permission/role change. |
| Authority | Subordinate to `COURTZON_RELEASE_READINESS_PLAN.md` (plan) and `COURTZON_RELEASE_PROGRESS.md` (status authority). This charter does **not** change phase states, percentages, or governance decisions. |
| Single source | This file is the **single-source Open Issues Register** for the finishing wave. All prior issue IDs below are preserved as aliases; none are deleted. |
| Current status snapshot | **56 %** · Phase 5 9/10 acceptance **NOT MET** (P5-05 OPEN/DEFERRED) · Phase 6 5/10 IN_PROGRESS · Phase 7 10 % · Phase 4 DONE with B36/B37 open · W1 Gate **NOT MET** · Constitution §5.5 **NOT PASSED** · D-16 final signature **PENDING** |

---

## 1. Purpose and binding rules

This charter replaces repeated planning and re-testing with one evidence-based extraction of **actual unresolved problems**. It binds the finishing wave to the following rules. No rule may be waived by inference.

| # | Binding rule |
|---|---|
| R-01 | **This register is the single source of truth** for open issues in the finishing wave. No parallel tracker, side list, or chat-only item is authoritative. |
| R-02 | **Evidence only — no re-test.** Test results are reused from existing records. Every recorded result is labelled **PASS / FAIL / BLOCKED / NOT RUN** and nothing else. No test was executed to produce this charter. |
| R-03 | **No execution authority.** This charter authorizes no Live request, authenticated action, DB query, SQL, migration, seed, account/role/permission change, Docker build, deployment, or Git add/commit/push. |
| R-04 | **Phase order is locked.** Do not reorder phases, skip acceptance criteria, or start application/dependency/Docker work outside the plan without a documented, user-approved deviation (plan §1 / AGENTS.md). |
| R-05 | **Statuses are preserved unless a source proves otherwise.** Where records conflict, keep both and mark **NEEDS RECONCILIATION**; never silently overwrite. |
| R-06 | **Merge by canonical ID; preserve aliases.** Recurring findings are merged under one `CZ-###` ID. Every original OI / TD / W1 / B / P / D / A / UR / E2E identifier remains recorded in the **Issue ID / aliases** cell. |
| R-07 | **Unknown is a valid outcome.** Where evidence is insufficient, severity or root cause is **UNKNOWN** and status is **NEEDS RECONCILIATION**. Guessing is prohibited. |
| R-08 | **Separate the four classes.** Actual product problems, governance decisions/gates, deferred tasks, and external dependencies are recorded in distinct tables. A governance decision is never counted as a fixed product bug. |
| R-09 | **Six-part closure gate.** An issue closes only with: (1) implemented fix, (2) targeted tests, (3) relevant regression test, (4) no known side effects, (5) linked commit, (6) updated unified register. Missing any part ⇒ status stays open. |
| R-10 | **RBAC by default for every fix.** New/changed actions require registered permission key(s), backend route protection, ownership from `request.userId`, `<Can>` gating of UI elements/fields, audit logging, and permission tests for allowed and denied paths. |
| R-11 | **Notifications via domain events only.** Business modules emit EventBusV2 domain events; no direct channel delivery. Notification Strategy checklist must be answered for any new feature. |
| R-12 | **Historical data is immutable.** No CASCADE on financial/audit/notification-history tables; snapshots copied at transaction time; optional associations use SET NULL. |
| R-13 | **External-service limits are reported honestly.** Where a third-party Sandbox or credential is unavailable, status is **BLOCKED** with the local scope explicitly stated; partial or user-attested evidence is never upgraded to full integration success. |
| R-14 | **Conflicts are reported, not resolved by assumption.** Section 8 lists every record/project-status conflict for owner adjudication. |
| R-15 | **No launch claim.** Creating this charter changes nothing about release readiness. All gates remain at their recorded state. |
| R-16 | **AGENTS.md remains in force.** The 14-point delivery format, Arabic report format, Docker rebuild rule, and mandatory commit/push rule apply to *implementation* tasks; they are explicitly **not authorized within this documentation-only task** by the user's scope restriction. |

---

## 2. Method, evidence sources, and evidence grades

Extraction order: plan → status authority → canonical registers → scenario matrix → decision records → audit/addenda → reconciliation notes.

| # | Source | Role in this charter |
|---|---|---|
| S-01 | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` | Phase order, acceptance criteria, §12.1 P5-05 closure conditions, §13 known findings |
| S-02 | `docs/release/COURTZON_RELEASE_PROGRESS.md` | Status authority; §§31–40 evidence, B#/P#/UR# register, §39/§40 test results |
| S-03 | `docs/release/OUTSTANDING_ISSUES.md` | Canonical OI-01…OI-09 carry-forward problems |
| S-04 | `docs/release/TECHNICAL_DEBT.md` | TD-01…TD-13 recurring debt (explains recurrence) |
| S-05 | `docs/release/E2E_SCENARIO_MATRIX.md` | Scenario authority; C/D/E and A11Y evidence |
| S-06 | `docs/release/OWNER_DECISION_RECORD_LIVE_READINESS_REVISION_2026-11-19.md` | D-01…D-16 governance decisions |
| S-07 | `docs/release/LIVE_READINESS_REMAINING_GATES_CLOSURE_PLAN_2026-11-19.md` | Gate dependency register and OD items |
| S-08 | `docs/release/D04_EVIDENCE_SOURCE_OPTIONS_COMPARISON_2026-11-19.md` | Option A basis; D-04/D-08 evidence facts |
| S-09 | `docs/release/D04_ACCOUNT_EVIDENCE_RECONCILIATION_2026-11-19.md` | QA identity and attribution facts |
| S-10 | `docs/release/D08_LIMITED_QA_ACCOUNT_VERIFICATION_AMENDMENT_PROPOSAL_2026-11-19.md` | Option B reference (deferred) |
| S-11 | `docs/release/A13_MINIMAL_DATA_VERIFICATION_ENDPOINT_TECHNICAL_DESIGN_2026-11-19.md` | A-13 design reference (frozen) |
| S-12 | `docs/release/W1_READONLY_DISCOVERY_REPORT_2026-11-14.md` | Live read-only W1 findings, 119 routes |
| S-13 | `docs/release/COURTZON_LIVE_C7_C12_AUDIT.md` | C7–C12, A19/A20, Scenario A/B/C evidence |
| S-14 | `docs/release/COURTZON_TEST_CONSTITUTION.md` | §3, §5.5, §12 gate boundaries |

Evidence grades carried from source registers: `[CONFIRMED]` observed with recorded output; `[HYPOTHESIS]` consistent but unproven; `[RECOMMENDATION]` proposal only; `[UNVERIFIED]` not established. Owner attestation never qualifies as **VERIFIED**.

---

## 3. Binding decisions (closed — do not reopen without new evidence and explicit owner decision)

| Decision | State recorded in this charter | Consequence |
|---|---|---|
| **D-04 Evidence Strategy — Option A** | **ADOPTED — OWNER DECISION CLOSED.** Extract and merge existing documented evidence; no new endpoint, no new Live verification. | Source S-08 is the basis. All D-04 attributes remain **NOT VERIFIED** under D-08; do not re-run or expand. |
| **D-08 allowlist** | **KEEP CURRENT ALLOWLIST UNCHANGED.** E-01 INCLUDE; E-02 automatic/status-only with no Response Body; E-03/E-04/E-05/E-06 EXCLUDED. | No expansion; no new verification endpoint. |
| **Option B** | **DEFERRED — DESIGN REFERENCE ONLY.** | Not an implementation path; source S-10 only. |
| **A-13** | **DESIGN ONLY — FROZEN.** | Source S-11 only; no endpoint may be created from it. |
| **F-002 owner decision (2026-11-14)** | Retain all 16 QA accounts **active/unchanged** pending authorization matrix; exposure documented. | W1-F-002 stays **OPEN** despite the decision. |
| **D-16** | **PENDING final owner signature.** | No Live execution, no phase closure. |
| **D-01** | Conditional approval in principle only; §5.5 **NOT PASSED**. | No immediate Live access. |
| **D-09 / Backup / D-11** | **PENDING.** | Execution prerequisites unmet. |

---

## 4. Unified Open Issues Register — Class A: actual product problems

Legend — Status: **OPEN** (valid unresolved evidence) / **BLOCKED** (named gate) / **DEFERRED** (parked by decision or phase) / **NEEDS RECONCILIATION** (conflicting or stale evidence) / **CLOSED (RECONCILED)** (resolved, retained for traceability) / **NOT RUN** (test result). Severity: **S1 Critical / S2 High / S3 Medium / S4 Low / UNKNOWN**. Test-result cells use only **PASS / FAIL / BLOCKED / NOT RUN**.

| Issue ID / aliases | Description | Sev | Module / Role | Evidence / source | Repro | Status | Root cause | Required fix | Regression test | Closure criteria | Blocker / owner decision | Related commit / test |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **CZ-001** · OI-01 · TD-02 | Orphan booking user references in Live data | S2 | Bookings / Data integrity | OI-01 §18; W1 S-12; TD-02 S-04 §35 | Live read-only query; repeatable | OPEN | User deletion path left booking rows with missing user reference; referential policy not enforced consistently | Reconcile orphan rows with immutable-history policy; add validation/repair job and FK policy decision | Booking integrity integration test + orphan-detection query | No orphan rows; repair evidence; test PASS; commit linked | Owner decision on historical-data repair vs preservation; no Live write authorized | Baseline HEAD `7b9ca362` (historic); no new commit |
| **CZ-002** · W1-F-002 · F-002 | 16 QA accounts exposed/active on Live | S2 | Platform / Security / Admin | W1 S-12 §127 area; owner decision 2026-11-14; S-06 | Live read-only account listing | OPEN | Test accounts provisioned in production tenant without authorization matrix | Publish authorization matrix, then disable or scope accounts per owner decision | RBAC denied/allowed path tests for these actors | Matrix approved + accounts actioned + audit log + commit | **Owner decision: retain active/unchanged**; remains OPEN by design | D-04 reconciliation S-09 |
| **CZ-003** · W1-F-005 | CRM endpoint returns 500 | S2 | CRM / Staff | W1 S-12 §127 area | Live read-only GET | OPEN | UNKNOWN — needs code/log inspection | Diagnose from requestId, fix handler, add negative tests | Endpoint integration test (success + error) | HTTP 2xx/4xx as designed, no 500; test PASS; commit | No Live re-test authorized; needs requestId evidence | W1 report; no commit |
| **CZ-004** · W1-F-006 | HR module returns 404 | S2 | HR / Staff | W1 S-12 | Live read-only GET | OPEN | Route registration or deployment drift (UNVERIFIED) | Verify route mounted; fix registration or proxy path | Route/proxy contract test | Route reachable; test PASS; commit | No Live/deploy authorized | W1 report |
| **CZ-005** · W1-F-007 | Inventory returns 404 | S2 | Inventory / Org | W1 S-12; P6-06 note in S-02 §9 | Live read-only GET | OPEN | Route/guard or deployment drift; code+migration 211 complete locally 2026-11-16 | Align deployed route with code; complete UAT P6-06 | Inventory route + access integration test | Live 404 resolved; P6-06 UAT executed; commit | Local fix not deployed; P6-06 TODO | `591df819` (local P1 inventory, historic) |
| **CZ-006** · W1-F-008 | Membership returns 404 | S2 | Membership / Consumer | W1 S-12 | Live read-only GET | OPEN | UNKNOWN — route/tenant mapping | Trace and fix route/tenant resolution | Route integration test | Reachable for authorized roles; test PASS; commit | No Live authorized | W1 report |
| **CZ-007** · W1-F-009 · UR-02 | Withdrawals endpoint 500 | S2 | Payments / Wallet | W1 S-12; S-02 §37 | Live read-only GET | **CLOSED (RECONCILED)** | Handler defect fixed locally | Already fixed locally | UR-02 Live read-only result **PASS** | Fix + targeted test + Live read-only PASS + commit linked | Deployment state of local fix remains a record conflict (§8) | UR-02; no new commit in this task |
| **CZ-008** · W1-F-010 | Notification templates endpoint 500 | S2 | Notifications / Admin | W1 S-12 | Live read-only GET | OPEN | UNKNOWN — handler/query defect | Diagnose via requestId; fix; add tests | Template endpoint integration test | No 500; test PASS; commit | No Live re-test authorized | W1 report |
| **CZ-009** · W1-F-011 | BI dashboard endpoint 500 | S2 | BI / Admin | W1 S-12 | Live read-only GET | OPEN | UNKNOWN — aggregation/query defect | Diagnose via requestId; fix; add tests | BI endpoint integration test | No 500; test PASS; commit | No Live re-test authorized | W1 report |
| **CZ-010** · W1-F-001 | `GET /metrics` reachable unauthenticated | S3 | Platform / Security | W1 S-12 §127 | Live read-only GET → 200 | OPEN | `/metrics` in `PUBLIC_PREFIXES`; admin health page also calls it (S-08) | Gate metrics behind auth/metrics token; update admin page call | Unauthenticated denial test + authenticated PASS test | 401/403 unauthenticated; test PASS; commit | Config/code change not authorized here | S-08 `metrics.ts` L60–69 |
| **CZ-011** · W1-F-012 | `GET /bi/client-errors?limit=60` → 500 | S3 | BI / Observability | W1 S-12 §138 | Live read-only GET; requestId `d744ecb3…` | OPEN | UNKNOWN — query/validation defect | Fix query/validation; align limit handling | BI client-errors integration test | No 500; test PASS; commit | No Live authorized | W1 report |
| **CZ-012** · W1-F-013 | Academy dropdowns send `limit=200/500`, backend caps at 100 → 400 | S3 | Academy / Frontend | W1 S-12 §139 | Live read-only UI interaction | OPEN | Frontend request limit exceeds backend Zod cap | Clamp frontend limit to ≤100 or paginate | Frontend request validation + integration test | No 400 in dropdowns; test PASS; commit | No code/Live authorized | W1 report |
| **CZ-013** · W1-F-014 | League divisions calls `/admin/leagues/NaN/divisions` → 500 | S3 | League / Frontend | W1 S-12 §140; requestId `bda05a8f…` | Live read-only with no league selected | OPEN | Missing guard for unselected league id | Guard route param; show empty state | Component + route regression test | No NaN request; test PASS; commit | No code/Live authorized | W1 report |
| **CZ-014** · W1-F-015 | Invoices page calls `/users?limit=200` → 404 (should be `/admin/users`) | S3 | Accounting / Frontend | W1 S-12 §141 | Live read-only page load | OPEN | Wrong API path in frontend | Correct endpoint and permission key | Route contract test | 404 resolved; test PASS; commit | No code/Live authorized | W1 report |
| **CZ-015** · W1-F-003 | `/health/version` over-discloses build metadata | S4 | Platform / Security | W1 S-12 §129 | Live read-only GET | OPEN | Public health version payload includes commit/buildTime/migration | Reduce exposed fields or gate behind auth | Health endpoint contract test | Minimal payload; test PASS; commit | Decision on public vs private metadata | Earlier Phase 1 finding |
| **CZ-016** · W1-F-004 | Raw i18n key `landing.nav.faq` in login footer | S4 | Public / i18n | W1 S-12 §130 | Live read-only `/login` | OPEN | Missing translation key binding | Register key, sync registry, add EN default + AR translation | i18n key registry check + UI snapshot | Localised label rendered EN/AR; test PASS; commit | No i18n change authorized | W1 report |
| **CZ-017** · W1-O-001 | Brands page loads logos from third-party `placehold.co` | S4 | Commerce / Privacy | W1 S-12 §142 | Live read-only network/screenshot | OPEN | External asset dependency; CSP/privacy/availability consideration | Self-host assets or allowlist deliberately | CSP + asset-origin check | No uncontrolled third-party request; test PASS; commit | Asset-hosting decision needed | W1 report |
| **CZ-018** · OI-02 · TD-04 | `tournament:*` notification templates not idempotently refreshed on startup | S3 | Notifications / Startup | OI-02 §73; TD-04 §73 | Restart with existing templates | OPEN | Non-idempotent seed/startup sync | Make startup template upsert idempotent and versioned | Startup idempotency integration test (two restarts) | No duplicates/version drift; test PASS; commit | No deploy authorized | Baseline HEAD `7b9ca362` |
| **CZ-019** · OI-04 · TD-05 · TD-06 · B35 | Migration history integrity: 179/210 legacy hash mismatches, orphan row, `103b_coa_cleanup.sql` missing, duplicate prefixes | S3 | Database / Governance | OI-04 §149; TD-05 §88; TD-06 §108; S-02 §1406 | Read-only migration matrix | OPEN | Historical re-assertion, edited-after-apply files, missing archive artifact | Reconcile hashes/history with audited, non-destructive record; restore missing artifact | Migration-history reconciliation check | Zero unexplained drift; documented proof; commit | No destructive DB operation; owner approval for any repair | P4-09 evidence |
| **CZ-020** · OI-05 · TD-08 | No immutable rollback image retention | S3 | Deployment / DR | OI-05 §184; TD-08 §143 | Release process review | OPEN | Release pipeline does not retain immutable prior image | Retain signed, immutable prior image with provenance | Deployment drill (read-only plan + retention check) | Prior image recoverable; proof recorded; commit | Deployment/DR authorization needed | OI register |
| **CZ-021** · OI-06 · TD-07 · UR-06 | Build provenance `gitCommit = unknown` | S3 | Platform / CI | OI-06 §220; TD-07 §128; S-02 §38 | `/health/version` + image inspect | **NEEDS RECONCILIATION** | Image predates HEAD; provenance not stamped; UR-06 reviewed with no code change; later Live commit evidence exists (§8) | Decide SOURCE_COMMIT stamping; rebuild image with provenance | Health version + image provenance test | Commit hash matches deployed artifact; test PASS; commit | Owner decision required; record conflict §8 | OI-06; `f1fc4d60518b…` expected HEAD (unverified) |
| **CZ-022** · OI-07 · TD-11 · B36 | Baseline fresh-DB convergence and Docker entrypoint stamping gap | S1 (partially corrected) | Database / Deployment | OI-07 §248; B36 S-02 §2062–2064, §1406; plan §233; 2026-11-19 task evidence below; **2026-11-20 fix1:** `docs/release/COURTZON_NO_DB_MODE_EVIDENCE.md` (no-DB design/implementation evidence, pre-fix1), isolated runtime verification + five HTTP endpoint results recorded in this row, image `courtzon-backend:cz022-no-db-20261120-fix1` / `sha256:7f963d7f316c...` | Static baseline review + OI-07 fix tests + **Alternative A** isolated two-temp-DB provenance/stamp test (EXECUTED 2026-11-19) + **code-only entrypoint correction with 11 no-DB mock tests (EXECUTED 2026-11-19)** + **updated Alternative A DB integration re-run: 11/11 PASS (2026-11-19, separately authorized isolated temp DBs)** | **CLOSED — ALL R-09 REQUIREMENTS VERIFIED** (closure date 2026-11-20, actual local date). **Implemented fix:** explicit `COURTZON_NO_DB_MODE=1` branch in `backend/docker-entrypoint.sh` now dispatches through `/app/dist/server.js` (the same dispatcher as image CMD), which selects the diagnostic runtime; no direct `/app/dist/diagnostic-server.js` invocation remains. **Targeted tests:** **18/18** focused entrypoint contract (`src/__tests__/no-db-mode-startup-contract.spec.ts`); **47/47** CZ-022 no-DB suite (`vitest.cz022-no-db.config.ts`, 5 files). **Relevant regression:** **38/38** existing DB-free suites (`vitest.cz022-existing-regression.config.ts`, 3 files); `npx tsc --noEmit -p tsconfig.json` PASS; Git Bash `bash -n backend/docker-entrypoint.sh` PASS. **Side effects:** none known in the verified scope — one isolated container (`--network none`, `--read-only`, no mounts, no published ports, no DB/Redis env vars) stayed running, emitted an explicit listener message on port 3000, and all five health endpoints responded; existing container `abbea5324a17` and all images unchanged. **Evidence references:** `docs/release/COURTZON_NO_DB_MODE_EVIDENCE.md`; corrected image `courtzon-backend:cz022-no-db-20261120-fix1`, immutable ID `sha256:7f963d7f316c228c3bba8a5f263f829cc756c44aa690bbd0f682fc5c6c8474ed`; verified HTTP results — `/health` 200 `degraded`/mode `no-database`/`ready:false`, `/health/live` 200 mode `no-database`/`ready:false`, `/health/ready` 503 `degraded`/`ready:false`, `/health/database` 200 `status:disabled`, `/health/redis` 200 `status:disabled`. Local commit only; no push. | **Resolved parts:** (a) baseline half — current baseline has 332 `CREATE TABLE` statements, `schemaHead=211`, 218 migration files; `baseline-manifest.spec.ts` **PASS** (in the 117/117 set below); (b) OI-07 alias — `REQUIRED_TABLES` listed retired `courts`/`payments`, causing false "Non-critical tables missing" boot warnings; real tables are `resources`/`payment_transactions`. **Remaining part:** `backend/docker-entrypoint.sh` imports the baseline then stamps every guard-eligible migration as `up` with `legacy_filename_sha256` **without executing the SQL**, so `migration_history` does not represent executed migrations and fresh-DB convergence is unproven by execution. No code defect in the stamp path was proven in this task. **2026-11-19 owner amendment (Alternative A):** the obsolete requirement for an independently constructed reference from all migration SQL files is formally REPLACED. Revised objective = verify baseline identity/provenance, correctness of baseline-related stamp semantics, distinction between baseline coverage and SQL that actually executed afterward, entrypoint stamping idempotency, and absence of misleading migration-history records. Test CAN prove: content-fingerprint provenance of the exact baseline artifact; filename-derived legacy hashes are markers, not content-verified execution proof; an `up`/`content_sha256` execution record is accepted only after its SQL succeeds; a failed execution leaves no successful record; restart adds no duplicate/misleading rows. Test CANNOT prove: full migration-chain convergence, that all 218 migration SQL files were executed against an empty DB, or structural equality with Live/production. Remaining limitations: baseline `schemaHead=211` equals the highest migration number (211), so NO real post-baseline migration exists — a clearly-labelled synthetic probe was used instead; the second temp DB is a control/scenario DB, NOT an independent SQL-chain reference; no application-code change was authorized. **2026-11-19 code-only correction (owner-approved separate task):** root cause confirmed in the CURRENT `backend/docker-entrypoint.sh` — the fresh branch imported baseline + seed then stamped every guard-eligible migration as `up`/`legacy_filename_sha256` with NO baseline provenance row and NO SQL execution, making a coverage marker indistinguishable from an executed migration. Minimal correction: baseline content fingerprint is now recorded as `baseline/001_courtzon_v3.sql` / `up` / `content_sha256` (read-back verified), and coverage rows use the explicit `baseline_covered` kind with `SHA2(filename)` and `execution_ms=0`; guard filtering, migration order, no-replay semantics, append-only history and legacy rows are preserved | **REVISED (owner-approved Alternative A):** verify provenance + stamp semantics + post-baseline execution integrity + idempotency + failure behaviour ONLY. Do NOT describe this as full migration-chain convergence. Do not replay destructive patches (061/138) over a baseline-hydrated DB. Any application-code correction requires separate authorization. **Code-fix closure added 2026-11-19:** baseline provenance recorded + read-back verified; coverage vs executed distinction explicit; no new schema/status/field (existing `hash_kind VARCHAR(32)` + generic `classify_applied_checksum` branch proven as consumers); idempotency, legacy preservation and fail-closed behaviour proven by no-DB mock tests | New static spec `backend/src/infrastructure/startup/__tests__/startup-validator.spec.ts` **PASS** (6/6); related migration-path unit set **PASS** (117/117 across 6 files); `npx tsc --noEmit` **PASS**. **Alternative A dedicated test EXECUTED:** `npx vitest run --config vitest.baseline-convergence.config.ts --reporter=verbose` → **Test Files 1 passed (1); Tests 11 passed (11)** (2026-11-19, duration ~253 s). Two isolated temp DBs created/dropped; `information_schema.SCHEMATA` check shows **zero** remaining `courtzon_baseline_conv_%` databases. First run's `afterAll` used an explicit 30 s timeout and timed out although both DROPs had completed; the override was removed and two subsequent full runs PASS. Static PASS alone is insufficient. **Code-only fix evidence (2026-11-19):** new `backend/src/infrastructure/migrations/__tests__/docker-entrypoint-stamping.spec.ts` executes the REAL extracted entrypoint block against a mocked `_MYSQL` client + real guard script — **11/11 PASS**; combined with `migration-guard.spec.ts` + `migration-checksum.spec.ts` → **Test Files 3 passed (3); Tests 33 passed (33)**; `npx tsc --noEmit` **PASS**; `bash -n backend/docker-entrypoint.sh` **PASS**. Updated `baseline-convergence.integration.spec.ts` mirror (now `baseline_covered` + baseline provenance) **RE-RUN UNDER SEPARATE AUTHORIZATION: 11/11 PASS** (2026-11-19; dedicated `vitest.baseline-convergence.config.ts`; fingerprint from ACTUAL baseline SQL content; exactly ONE `baseline/001_courtzon_v3.sql` / `up` / `content_sha256` provenance row; all guard-eligible migrations stamped `baseline_covered` with `SHA2(filename)` and `execution_ms=0`; idempotency PASS; synthetic success + failed probes PASS; both temp DBs dropped and verified absent; `courtzon_v3` NOT accessed; NO DB/schema/migration/seed/Docker/Git/Live change during the test run). `node scripts/ci-validate.js` **FAIL (216 pre-existing unrelated errors; zero reference this change)** | **Revised Alternative A closure criteria:** (1) owner approval recorded; (2) stamp semantics derived from actual code/schema; (3) baseline fingerprint provenance asserted from artifact content; (4) legacy filename hash proven distinct from content hash and NOT an execution claim; (5) synthetic post-baseline success + failure probes prove record-after-execution semantics, with the no-real-post-baseline-migration limitation explicitly asserted; (6) restart idempotency with no duplicate/misleading rows; (7) all isolation conditions PASS and both temp DBs dropped; (8) dedicated test PASS + commit linked. NOT required: full-chain convergence from an empty DB. Code-fix criteria met by no-DB mock evidence; the DB-based Alternative A spec was re-run under separate authorization and PASSED 11/11; remaining evidence before CLOSED: Docker container update WITHOUT DB access + a verified non-deploying Git destination (neither currently available) **R-09 six-part gate — ALL SATISFIED (2026-11-20):** (1) implemented fix — corrected diagnostic dispatch via `/app/dist/server.js` verified; (2) targeted tests — 18/18 focused entrypoint + 47/47 CZ-022; (3) relevant regression — 38/38 existing DB-free suites; (4) no known side effects — isolated `--network none`/`--read-only` runtime PASS, explicit listener, five HTTP endpoints verified, no existing container/image changed; (5) linked commit — `a2170e205d27720512372c4309898479406e5e0f`; (6) unified register updated (this row). The earlier "remaining evidence" note (container update + non-deploying Git destination) is superseded: verification used a temporary isolated container without touching `abbea5324a17`, and only a LOCAL commit was created, so the Live auto-deploy-on-push path is not triggered. | **Owner approval GRANTED** for Alternative A, isolated local temp databases, and the separate code-only correction; all honoured. No Live/Hostinger or `courtzon_v3` access. Entrypoint stamp design correction now IMPLEMENTED. Historical (pre-fix1): Docker CONTAINER recreate + GitHub workflow were BLOCKED/STOPPED. **Docker IMAGE build PASS (2026-11-20):** `docker compose build backend` exit 0; image `courtzon-backend:latest` `64587d96c4a5` (previous `fe933373f07a`); in-image `/usr/local/bin/docker-entrypoint.sh` SHA256 `25cdff13807264eefd3ee1382ab3f000626e8dd67146b26e3ae0464dc1ec4d16` == local file, with `CZ-022:FRESH_STAMP_BEGIN`, `baseline_covered`, `content_sha256` markers present. Running container `abbea5324a17` UNCHANGED on old image `fe933373f07a` (healthy) - inspected via `--network none` temporary container with overridden entrypoint, NO DB connection. Container recreate BLOCKED: entrypoint TCP-probes MySQL (L78) and runs a SQL table-count (L92) before the `COURTZON_SKIP_STARTUP_DB_SYNC` check (L220), which would access `courtzon_v3` - prohibited. **GitHub commit/push STOPPED:** `COURTZON_RELEASE_PROGRESS.md` §§2149, 4400, 5178-5197 prove Live auto-deployed from pushes to this exact branch `fix/courtzon-live-phase1` even when deployment was not authorized; GitHub Actions themselves only trigger on master/main/develop. Authorized Alternative A DB re-run COMPLETED (11/11 PASS). NO DB/schema/migration/seed/Live operation and NO Git commit/push in this workflow **2026-11-20 closure update:** no remaining R-09 blocker. The fix was verified in ONE temporary isolated container (`--network none`, `--read-only`, no mounts, no published ports, no DB/Redis env vars, no entrypoint/CMD override) that remained running with an explicit port-3000 listener and answered all five health endpoints; `abbea5324a17` and every image were untouched. Local commits are authorized; push is explicitly NOT authorized, so no Live auto-deploy was triggered. Closure uses actual local date 2026-11-20. | New files: `backend/src/infrastructure/startup/required-tables.ts`, `backend/src/infrastructure/startup/__tests__/startup-validator.spec.ts`; modified `backend/src/infrastructure/startup/startup-validator.ts`; historic baseline commit `700bfe91`. **2026-11-19 CZ-022 code fix:** modified `backend/docker-entrypoint.sh`, `backend/src/infrastructure/migrations/__tests__/migration-guard.spec.ts`, `backend/src/infrastructure/migrations/__tests__/baseline-convergence.integration.spec.ts`; new `backend/src/infrastructure/migrations/__tests__/docker-entrypoint-stamping.spec.ts` **2026-11-20 implementation commit:** `a2170e205d27720512372c4309898479406e5e0f` — `fix(cz-022): correct no-db diagnostic entrypoint dispatch` (24 files: no-DB implementation, entrypoint fix, focused tests and vitest configs). Image `courtzon-backend:cz022-no-db-20261120-fix1` / `sha256:7f963d7f316c228c3bba8a5f263f829cc756c44aa690bbd0f682fc5c6c8474ed`; isolated runtime PASS with all five HTTP endpoint responses. |
| **CZ-023** · B37 / S-02 · S-03 · S-04 | Three reachable endpoints use non-existent schema columns | S2 | Org portal / Mobile / Org resources | S-02 §1314–1316, §2053; P4-09 §1406 | Read-only code vs schema diff | **OPEN — COMMIT PENDING** — all three column-mapping fixes implemented and verified; 46/46 HTTP regression tests PASS; TypeScript check PASS; final quality review PASS; formal closure withheld because R-09(5) requires a linked commit; CZ-023B remains a separate open issue | (1) `org-portal.controller.ts` uses `account_holder_name`/`account_number`/`swift_code`/`tax_id` vs `bank_account_name`/`bank_account_number`/`swift`; (2) `mobile.controller.ts` uses `push_tokens.device_id`; (3) `resource.repository.ts` uses maintenance columns not in `reason/date_from/date_to/is_active` shape. Low dead code in HR/activities | COMPLETED — all three column-mapping fixes implemented and verified; no further code fix pending. | Schema-backed integration tests for all three routes | All three routes return designed responses; dead code removed; test PASS; commit | Maintenance mapping is a product decision; no code change authorized | P4-09 (verification only) |
| **CZ-024** · OI-08 | MySQL/MariaDB CLI deprecation warnings | S4 | Database / Tooling | OI-08 §277 | Run seed/backup CLI | OPEN | Legacy CLI flags | Update scripts to current client flags | Script smoke test | No deprecation warnings; test PASS; commit | No script change authorized | OI register |
| **CZ-025** · TD-01 · B5 (residual) | Notification recipient validation and failure classification (7 defects reported under B27) | S3 | Notifications | TD-01 §16; B5 S-02 §2024; B27 S-02 §1406 | Read-only code + test audit | **NEEDS RECONCILIATION** | B27 closed 7 delivery defects; TD-01 recipient-validation item may be partially superseded. Needs evidence comparison before closure | Reconcile B27 closure scope vs TD-01; fix any residual validation gap | Notification failure-classification integration test | Reconciled status + tests PASS + commit | No test re-run authorized | B27 (closed in P4-05) |
| **CZ-026** · TD-03 · OI-09 · Amendment A1 | E2E cleanup safety vs test-isolation governance conflict | S3 | Testing / Governance | TD-03 §53; OI-09 §299; plan §485 | Document review | **NEEDS RECONCILIATION** | Tests write to `courtzon_v3` under user-approved A1; cleanup deferred; conflict with isolation requirements | Documented deterministic cleanup design compatible with A1 | Test-isolation design review + cleanup test | Agreed design + no cross-test pollution; test PASS; commit | Owner decision on A1 interpretation | Plan §485 |
| **CZ-027** · TD-10 | Proxy contract tests not synchronized with Nginx/Vite routes | S4 | Frontend / Proxy | TD-10 §176 | Config vs test diff | OPEN | Config drift not caught by tests | Generate contract tests from route config | Proxy contract test | Full route parity; test PASS; commit | No config change authorized | TD register |
| **CZ-028** · TD-12 | Observability and alert noise reduction | S4 | Monitoring | TD-12 §206 | Alert history review | OPEN | Alert thresholds/noise unrefined | Tune alert rules in `monitoring/alerts.yml` | Alert rule validation | Noise reduced; proof recorded; commit | No monitoring change authorized | TD register |
| **CZ-029** · TD-13 | Uncommitted working-tree dependence | S4 | Release process | TD-13 §225 | Working-tree review | OPEN | Builds rely on uncommitted local state | Ensure clean tree before build/release | CI clean-tree check | Clean tree at build; test PASS; commit | Git operations prohibited here | Historic HEAD `7b9ca362` |
| **CZ-030** · TD-09 · OI-03 | Backend test determinism / historical 12 unit failures | S4 | Backend / Testing | OI-03 §105; TD-09 §160; S-02 §5343, §5390 | Read-only comparison | **CLOSED (RECONCILED)** | Historical clock/fixture-date failures. Later full-suite evidence: 407 files/5901 tests **PASS** then 408/5902 **PASS** | Retain determinism fixes; no new action | Full backend suite **PASS** (reused) | Determinism holds across runs; commit linked | No re-test performed; stale OI-03 retained intentionally | §39/§40 |
| **CZ-031** · Plan §13 | 35 high-severity vulnerable package entries | S2 | Dependencies / Security | Plan §486; S-02 §7 | `npm audit --audit-level=high` (historical) | OPEN | 19 backend + 16 frontend vulnerable packages | Upgrade/patch with compatibility review | `npm audit --audit-level=high` | Zero high entries; test PASS; commit | Dependency work outside this task; phase order applies | Plan §13 |
| **CZ-032** · Plan §13 · P7-04 · P3-07 | Weak CI security gates: secret scan `|| true`, ESLint not in CI, audit gate high-only, Trivy outdated | S2 | CI / Security | Plan §487; S-02 P3-07 §104 | CI config review | OPEN | Gates non-blocking or stale. P3-07 partially resolved ESLint CI gate | Make gates blocking; refresh Trivy; remove `|| true` | CI negative test (introduce finding → pipeline FAIL) | Pipeline fails on findings; test PASS; commit | CI config change not authorized | P3-07 partial |
| **CZ-033** · Plan §13 | Conditional hooks in 8 finance/settlement pages + `MessagesPage`; 25 loop-hook calls | S2 | Frontend / React | Plan §488 | Static review | OPEN | Hook rules violated | Refactor to unconditional hooks | Hook-lint + component tests | Zero violations; test PASS; commit | No code change authorized | Phase 3 finding |
| **CZ-034** · Plan §13 · B5 (residual) | Webhook HMAC negative path, upload magic-byte, headers/CORS, brute-force, rate-limit behaviour untested | S2 | Security / Testing | Plan §489; B5 S-02 §2024 | Test-inventory audit | **NOT RUN** | HMAC positive/negative now covered in P5-02; residual negatives still missing | Add negative tests for each listed behaviour | Dedicated negative-path suites | All listed tests PASS; commit | No test execution authorized | B5 partially resolved |
| **CZ-035** · Plan §13 | DB root user; `setup-db-users.sql` unused; `trustProxy: true` with IP rate limiting | S2 | Database / Security | Plan §490 | Config review | OPEN | Least-privilege and proxy-trust misconfiguration | Apply DB users script; constrain `trustProxy`; verify rate-limit keying | Security integration test | Non-root DB user active; test PASS; commit | DB/config change prohibited | `backend/scripts/setup-db-users.sql` |
| **CZ-036** · Plan §13 · P7 | E2E never runs in CI; Playwright installed but unwired | S3 | CI / E2E | Plan §491 | CI config review | OPEN | Playwright not wired into pipeline | Wire E2E job with isolated fixtures | CI E2E job smoke test | E2E job runs and gates; test PASS; commit | CI change not authorized | E2E matrix |
| **CZ-037** · Plan §13 | Coverage thresholds 3 %; `test:coverage` not in CI | S3 | CI / Quality | Plan §492 | CI config review | OPEN | Threshold too low; coverage not enforced | Raise thresholds and add CI step | Coverage gate test | Threshold enforced; test PASS; commit | CI change not authorized | Plan §13 |
| **CZ-038** · Plan §13 · P6-08 | Bundle 1.32 MB (311 KB gzip); 41 `console.log`; axe tooling (historically listed missing) | S4 | Frontend / Performance | Plan §493; S-02 §1736 | Build + source review | **NEEDS RECONCILIATION** | axe tooling was later added (48/48 scans **PASS** per §1736); bundle/log items remain open | Reconcile axe status; trim bundle and logs | Bundle size + log check | Reconciled list; test PASS; commit | No build authorized here | §1736 |
| **CZ-039** · Plan §13 | 26 EventBus + 5 Notification validator warnings (likely false positives, no regression tests) | S4 | Notifications / Static analysis | Plan §494 | Lint/type review | OPEN | Unverified warnings without regression tests | Verify or suppress with evidence; add tests | Focused regression tests | No unexplained warnings; test PASS; commit | No test execution authorized | Plan §13 |
| **CZ-040** · Plan §13 | `docs/production-hardening.md` missing though referenced by AGENTS.md | S4 | Documentation | Plan §495; filesystem check 2026-11-19 | File existence check | OPEN | Referenced document never created | Create document with hardening reference set | Doc link validation | File exists and links resolve | Only one file may be created in this task — **not this one** | AGENTS.md reference |
| **CZ-041** · S-02 §4678/§5273/§5393 | `node scripts/ci-validate.js` — 216 errors / 1 warning, BUILD BLOCKED | S2 | CI / Architecture | S-02 §4678, §5273, §5393, §5399 | Re-run 2026-11-18 (historical) | **FAIL / BLOCKED** | 185 SQL outside repository + 29 presentation-layer DB access + 2 guard-key `a`/`b` false positives. Zero violations in changed Option A+ files. Earlier 214/217 counts are stale | Address baseline categories or scope validator; fix two false positives | `ci-validate.js` full run | Zero errors or approved baseline with zero new violations; result **PASS**; commit | No build/validator run authorized here | §39/§40 |
| **CZ-042** · B19 | Frontend CI `tsc --noEmit` is a no-op | S3 | CI / Frontend | S-02 §7 Phase 7 gap area | CI config review | OPEN | Command does not actually check types in configured job | Correct CI command to real typecheck | CI negative type-error test | Type error fails pipeline; test PASS; commit | CI change not authorized | Phase 7 audit |
| **CZ-043** · B21 | 3,163 explicit `any` occurrences | S3 | Backend / Types | S-02 Phase 7 gap area | Static count | OPEN | Missing type coverage | Incremental typed refactor | Type-strictness gate | Count reduced and gate enforced; test PASS; commit | No code change authorized | Phase 7 audit |
| **CZ-044** · B22 | `@dnd-kit` blocks `skipLibCheck: false` | S3 | Frontend / Types | S-02 Phase 7 gap area | Typecheck experiment | OPEN | Third-party declaration errors | Upgrade/patch dependency or isolate types | Strict typecheck test | `skipLibCheck: false` passes; test PASS; commit | Dependency change not authorized | Phase 7 audit |
| **CZ-045** · B31 | Marketplace inventory atomicity limits (order/stock multi-statement, double-restore risk, no soft reservation) | S3 | Marketplace / Inventory | S-02 §2046 | Design review | OPEN | Separate autocommit statements; concurrent cancel/cleanup; `reserved_quantity` unused | Transactionalize or add durable stock-restored marker/lease | Concurrency integration test | No double restore; test PASS; commit | Schema change needs phase approval | Phase 4 |
| **CZ-046** · B30 | Booking concurrency design limitations (pre-check outside transaction, 15 s lock no renewal, recurring-series deadlock) | S4 | Bookings | S-02 §2060 | Design review | OPEN | Known design limits; DB authoritative, fail-safe | Lock renewal/series ordering if required | Concurrency stress test | No integrity impact reproduced; test PASS; commit | No code change authorized | Phase 4 |
| **CZ-047** · A11Y-007 | `meta-viewport` pinch-zoom disabled | S4 | Frontend / Accessibility | S-05; S-02 §1736 | axe scan (48 records) | OPEN | Viewport meta disables user scaling; excluded by decision | Allow pinch-zoom | axe a11y scan | Zero `meta-viewport` findings; test PASS; commit | Excluded by recorded decision; no code change authorized | E3 48/48 otherwise **PASS** |
| **CZ-048** · D4 | D4 data-level isolation NOT TESTED (tenant boundary) | S2 | RBAC / Multi-tenancy | S-05; S-13 | Scenario review | **NOT RUN** | No cross-tenant data probe executed | Authorized cross-tenant negative test | Tenant isolation integration test | Isolation proven at data level; test PASS; commit | Live write/probe authorization required | C7–C12 audit |
| **CZ-049** · D4 | D4 settlement accuracy NOT TESTED | S2 | Payments / Accounting | S-05; S-13 | Scenario review | **NOT RUN** | No settlement verification executed | Authorized settlement verification | Settlement/ledger integration test | Accuracy proven with ledger evidence; test PASS; commit | Live/authorization + Paymob limits | C7–C12 audit |
| **CZ-050** · P6-08 · E2 drawer | E2 drawer/close-control not exercised; consumer/admin pages unscanned | S3 | Frontend / Responsive | S-02 §1736; S-05 | Responsive review | OPEN | 0 `.cz-match-card` in drawer test; scan scope limited | Exercise drawer; expand a11y scan to consumer/admin pages | Playwright drawer + a11y scans | Drawer exercised; pages scanned; test PASS; commit | No Playwright run authorized | Commit range `fc4871bf`…`4568771f` |
| **CZ-051** · C1–C12 · D3/D4 · Scenarios B/C | E2E scenario coverage gaps (C1/C2 BLOCKED; C3–C6 and D3/D4 MISSING; Scenarios B/C BLOCKED) | S2 | E2E / UAT | S-05; S-13 §15 | Matrix cross-check | **BLOCKED / NOT RUN** | External Sandbox/credential and Live-write restrictions | Execute under separate authorization once gates pass | Full scenario matrix | Each scenario PASS or formally BLOCKED with reason; commit | Live/Sandbox authorization; P5-05 DEFERRED | C7–C12 audit A19/A20 |

### 4.1 CZ-023 implementation and verification record (2026-11-20)

| Sub-item | Recorded outcome | Evidence / note |
|---|---|---|
| **CZ-023A** | **Intentional platform-admin behavior — accepted.** | Classification unchanged; accepted idempotent DELETE policy preserved. No security defect. |
| **CZ-023B** | **Audit Logging Reliability — remains a separate open issue.** | Best-effort / fail-silent audit policy unchanged; not closed by this update and not a new canonical row. |
| **CZ-023C** | **Fastify route coverage assessment completed.** | Nine actual endpoints identified; fictional `/mobile/push/tokens/:tokenId` excluded. |
| **CZ-023D** | **46/46 HTTP regression tests PASS.** | `npx vitest run --config vitest.cz023d.config.ts` → 3 files, 46 tests PASS; real route plugins via `app.inject`; no DB / Docker / Git write. **Not yet linked to a commit.** |
| TypeScript check | **PASS.** | `npx tsc --noEmit --pretty false` → no errors in the four CZ-023D files. |
| Final quality review | **PASS — ACCEPT WITH NON-BLOCKING OBSERVATIONS.** | Read-only review of the four files; zero blocking defects; three non-blocking observations accepted. |
| Closure gate | **OPEN — COMMIT PENDING.** | R-09(5) requires a linked commit. All implementation and verification evidence is recorded above; formal `CLOSED` status is withheld until a safe, linked commit exists. CZ-023B remains a separate open issue. |

> This record changes only CZ-023. Every other issue row, all counts, severity distribution, percentages, phase states and governance decisions in §8 and §10 remain exactly as recorded.

---

## 5. Unified Open Issues Register — Class B: governance decisions and gates

These are **not product bugs**. They block execution but are closed only by owner decision, not by code.

| Issue ID / aliases | Description | Sev | Module / Role | Evidence / source | Repro | Status | Root cause | Required fix | Regression test | Closure criteria | Blocker / owner decision | Related commit / test |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **CZ-G01** · W1 Gate | W1 read-only Live gate not met (119 routes: 90 PASS, 22 hard FAIL, 7 partial FAIL) | GOV | Governance / Live | S-12 §17; S-07 §32; S-02 §33 | Document review | **BLOCKED** | Product findings CZ-001…CZ-017 unresolved | Close S2/S3 findings and re-review | N/A — governance | Owner sign-off on W1 exit | Owner decision; no Live authorized | W1 report |
| **CZ-G02** · Constitution §5.5 | §5.5 transition gate NOT PASSED | GOV | Governance / Test | S-14 §246–258; S-07 §33 | Document review | **BLOCKED** | Test-isolation and data-boundary conditions unmet | Satisfy §5.5 conditions | N/A — governance | Gate recorded PASS | Owner + constitution change process | Test constitution |
| **CZ-G03** · D-16 | Final owner signature pending | GOV | Governance | S-06 §82–91; S-07 §34 | Document review | **PENDING** | Owner decision set D-01…D-15 not signed | Sign D-16 with D-04/D-09/Backup/D-11 outcomes | N/A — governance | Signed record exists | Owner only | Decision record |
| **CZ-G04** · D-04 | Identity verification of actors NOT VERIFIED | GOV | Governance / Live | S-06 §69, §126–138; S-08; S-09 | Document review | **NOT VERIFIED** | Historical `TEST_SUPERADMIN` id `126` needs re-confirmation; `qa.acc@courtzon.test` User ID NOT VERIFIED; UAT Availability has no reference field; attestation ≠ VERIFIED | Owner-controlled verification under Option A only | N/A — governance | VERIFIED evidence under D-08 allowlist | Owner-controlled; **Option A already adopted** | D-04 reconciliation |
| **CZ-G05** · D-09 | Evidence storage path pending | GOV | Governance / Evidence | S-06 §74; S-07 §8 | Document review | **PENDING** | Path not decided | Decide and record path | N/A — governance | Path recorded in gate record | Owner decision | Closure plan |
| **CZ-G06** · D-11 | D-11 prerequisite pending | GOV | Governance | S-07 §8; S-02 | Document review | **PENDING** | Prerequisite not satisfied | Satisfy and record | N/A — governance | Recorded satisfied | Owner decision | Closure plan |
| **CZ-G07** · Backup | Backup prerequisite pending | GOV | Governance / DR | S-07 §8 | Document review | **PENDING** | Backup not confirmed | Confirm backup with evidence | N/A — governance | Backup evidence recorded | Owner/ops approval | Closure plan |
| **CZ-G08** · D-01 | Conditional Live read-only approval; no immediate access | GOV | Governance / Live | S-06 §66 | Document review | **BLOCKED** | §5.5 NOT PASSED; identity not verified | Complete prerequisites | N/A — governance | Conditions met + D-16 signed | Owner decision | Decision record |
| **CZ-G09** · D-08 / B-08 | Endpoint allowlist selection approved; no expansion | GOV | Governance / Evidence | S-06 §93–118; S-08 §192–212 | Document review | **CLOSED (DECISION)** | N/A — decision | KEEP ALLOWLIST UNCHANGED | N/A — governance | No expansion occurred; decision recorded | Reopen only with new evidence + explicit owner decision | S-08 |
| **CZ-G10** · Option B / A-13 | Deferred design references | GOV | Governance / Design | S-10; S-11 | Document review | **DEFERRED / FROZEN** | N/A | Do not implement | N/A — governance | Remains reference-only | Owner decision | Design docs |

---

## 6. Unified Open Issues Register — Class C: deferred tasks

Deferred by phase or decision; not defects to fix in the finishing wave unless the owner re-prioritizes.

| Issue ID / aliases | Description | Sev | Module / Role | Evidence / source | Repro | Status | Root cause | Required fix | Regression test | Closure criteria | Blocker / owner decision | Related commit / test |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **CZ-D01** · P5-05 | Paymob Sandbox full transaction lifecycle not executed | S2 | Payments / External | S-01 §12.1; S-02 §1427 | Document review | **DEFERRED** | Sandbox credentials/lifecycle unavailable to assistant | Execute by authorized actor with credential scope evidence | Gateway lifecycle test (authorised) | Full lifecycle evidence + commit | Owner + gateway credentials; local scope only may be claimed | P5-10 evidence ledger |
| **CZ-D02** · P6-06 | Inventory UAT TODO despite code + migration 211 complete | S3 | Inventory / UAT | S-02 §9 | Document review | **DEFERRED** | UAT not run | Run P6-06 UAT | Inventory UAT journey | UAT PASS recorded | UAT authorization | `591df819` local |
| **CZ-D03** · P6-07 | D4 overall outcome OPEN | S3 | UAT | S-02 | Document review | **DEFERRED** | Depends on CZ-048/CZ-049/CZ-051 | Complete dependent scenarios | D4 scenario set | D4 closed | Live authorization | E2E matrix |
| **CZ-D04** · P6-09 · F1/F2/F3 | F1/F2/F3 documented; no F1 runtime rerun | S3 | UAT / Performance | S-02 | Document review | **DEFERRED** | No F1 re-execution | Rerun F1 under authorization | F1 performance test | F1 result recorded | Performance test authorization | Phase 6 |
| **CZ-D05** · P6-10 | P6-10 TODO | S4 | UAT | S-02 | Document review | **DEFERRED** | Not started | Execute per plan | Relevant test | Acceptance recorded | Owner scheduling | Phase 6 |
| **CZ-D06** · Phase 7 gap | Remaining Phase 7 hardening items (10 % complete) | S3 | Security / CI | Plan §13; S-02 | Document review | **DEFERRED** | Phase 7 not scheduled | Complete P7 tasks in order | P7 test set | Phase 7 acceptance met | Phase order | Plan |

---

## 7. Unified Open Issues Register — Class D: external dependencies

Status is **BLOCKED** with local scope only; no full-integration success may be claimed.

| Issue ID / aliases | Description | Sev | Module / Role | Evidence / source | Repro | Status | Root cause | Required fix | Regression test | Closure criteria | Blocker / owner decision | Related commit / test |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **CZ-E01** · P5-05 | Paymob Sandbox lifecycle (authorization, capture, refund, webhook) | S2 | Payments | S-01 §12.1; S-02 §1427 | N/A | **BLOCKED** | No independent Sandbox access/credentials for assistant | Authorized actor executes lifecycle with request/response evidence | Sandbox lifecycle suite | Full lifecycle PASS with evidence | Gateway credentials + owner approval | Local/mocked evidence only |
| **CZ-E02** · C1/C2 | Payment/booking rows requiring live Sandbox lifecycle | S2 | E2E / Payments | S-05 | N/A | **BLOCKED** | Same as CZ-E01 | Execute C1/C2 when Sandbox available | C1/C2 scenarios | PASS with evidence | Sandbox authorization | E2E matrix |
| **CZ-E03** · C12 | Controlled production write-denial test | S3 | RBAC / Live | S-13; S-06 | N/A | **BLOCKED** | Requires controlled production write attempt approval or accepted code/unit evidence | Obtain approval or substitute accepted unit evidence | Write-denial unit + integration proof | C12 accepted | Owner approval | C7–C12 audit |
| **CZ-E04** · D2/D3/F3 | Raw artifacts overwritten; F3 has no assertion-level report; synthetic duplicate-frame injection excluded | S3 | Evidence / UAT | S-08; S-02 | N/A | **BLOCKED** | Historical artifact loss | Regenerate evidence under authorized rerun | Assertion-level test report | Artifacts available | Re-test authorization | D-04 comparison |
| **CZ-E05** · Hostinger | Production deploy/pull by Hostinger side if CI/CD not auto-deploying | GOV | Deployment | AGENTS.md finalize rule | N/A | **BLOCKED** | Deployment control external to this workspace | Confirm deployment hash with owner | Version endpoint check | Deployed hash matches commit | Owner/Hostinger access | No Git push in this task |

---

## 8. Issue count, severity distribution, and verification queue

### 8.1 Counts by class

| Class | Count | Notes |
|---|---:|---|
| A — Actual product problems | **51** | Includes merged aliases OI-01…09, TD-01…13, W1-F-001…015, B5/B19/B21/B22/B30/B31/B36/B37, A11Y-007, D4, P6-08 |
| B — Governance decisions and gates | **10** | Not product defects; closed by owner decision |
| C — Deferred tasks | **6** | Parked by phase or decision |
| D — External dependencies | **5** | BLOCKED with local scope only |
| **Total canonical issues** | **72** | All original IDs preserved as aliases; nothing deleted |

### 8.2 Severity distribution (product problems, Class A)

| Severity | Count | Issue IDs |
|---|---:|---|
| **S1 Critical** | 1 | CZ-022 (partially corrected; entrypoint half open) |
| **S2 High** | 19 | CZ-001…009, CZ-023, CZ-031…035, CZ-041, CZ-048, CZ-049, CZ-051 |
| **S3 Medium** | 18 | CZ-010…014, CZ-018…021, CZ-025, CZ-026, CZ-036, CZ-037, CZ-042…045, CZ-050 |
| **S4 Low** | 13 | CZ-015…017, CZ-024, CZ-027…030, CZ-038…040, CZ-046, CZ-047 |
| **Total** | **51** | Sum of Class A canonical rows CZ-001…CZ-051 |

> Counts are by canonical row. Ten rows carry **UNKNOWN** for root cause or detail and are flagged in Section 8.4: CZ-003, CZ-004, CZ-006, CZ-008, CZ-009, CZ-011 (S2) and CZ-021, CZ-025, CZ-026, CZ-038 (S3). They remain counted within their assigned severity. No issue was silently dropped.

### 8.3 Test/result evidence summary (reused, never re-run)

| Evidence | Result token | Source |
|---|---|---|
| Backend full suite (407 files / 5901 tests) | **PASS** | S-02 §5343 |
| Backend full suite (408 files / 5902 tests) | **PASS** | S-02 §5390 |
| Relevant integration suite | **PASS** (54/54) | S-02 §39/§40 |
| Parser/baseline Option A completion | **PASS** | S-02 §39 |
| UR-01 / UR-02 / UR-04 Live read-only visible access denial / withdrawals | **PASS** | S-02 §37 |
| UR-03 / UR-07 Live read-only | **BLOCKED** | S-02 §37 |
| `node scripts/ci-validate.js` | **FAIL / BLOCKED** (216 errors / 1 warning) | S-02 §5393 |
| C1/C2, Scenarios B/C | **BLOCKED** | S-05, S-13 |
| C3–C6, D3/D4, D4 settlement accuracy, data-level isolation | **NOT RUN** | S-05 |
| Scenario A (C7–C12 addendum A19) | **PASS** (6/6) | S-13 |
| E3 accessibility scans (48) | **PASS** (A11Y-007 excluded) | S-02 §1736 |

### 8.4 Issues needing verification or owner reconciliation

| Issue | Why verification is required | Gate |
|---|---|---|
| CZ-021 (OI-06) | Commit/provenance evidence conflict with UR-06 no-change review | Owner decision + artifact evidence |
| CZ-022 (B36) | Baseline half corrected; entrypoint half still open | Fresh-DB authorized test |
| CZ-025 (TD-01 / B27) | Possible silent supersession by B27 closure | Evidence comparison |
| CZ-026 (TD-03 / OI-09) | A1 interpretation conflict | Owner decision |
| CZ-038 (plan §13 / P6-08) | axe tooling added after "missing" finding | Reconcile status |
| CZ-001 (OI-01) | Orphan rows need repair-vs-preserve decision | Owner data decision |
| CZ-002 (W1-F-002) | Owner decision retains accounts active; issue stays OPEN | Authorization matrix |
| CZ-048/CZ-049/CZ-051 | Not tested at data/settlement level | Live or accepted substitute evidence |
| CZ-G03…CZ-G08 | Governance prerequisites pending | Owner signature |

---

## 9. Top 5 issues (execution priority after owner authorization)

| Rank | Issue | Severity | Why first | Required next action (requires authorization) |
|---:|---|---|---|---|
| 1 | **CZ-022** — B36 entrypoint stamping / fresh-DB convergence | S1 | Only Critical item; affects fresh deploy and disaster recovery; partially corrected | Complete entrypoint-stamping fix; run isolated fresh-DB convergence test; link commit |
| 2 | **CZ-023** — B37 three reachable endpoints with non-existent columns | S2 | Confirmed, reachable, produces endpoint failures; code-only fix exists | Column-mapping fixes and all verification complete (46/46 HTTP regression PASS; TypeScript PASS; final quality review PASS); identify a safe Git path and link the changes to a commit — without triggering unauthorized Live deployment |
| 3 | **CZ-041** — `ci-validate.js` BUILD BLOCKED (216/1) | S2 | Hard CI gate failing; blocks reliable finishing verification | Resolve baseline categories or approved scoping; fix two false positives; re-run to PASS |
| 4 | **CZ-031** — 35 high-severity vulnerable packages | S2 | High-severity security exposure across backend and frontend | Patch/upgrade with compatibility review; `npm audit` to zero high |
| 5 | **CZ-003…CZ-009** — W1 S2 module failures (CRM, HR, Inventory, membership, templates, BI) | S2 | Live read-only 500/404 responses in core modules; direct user impact | Diagnose via recorded requestIds; fix handlers/routes; add negative tests; re-verify read-only |

Honourable mention: **CZ-048/CZ-049** (D4 settlement accuracy and data-level isolation **NOT RUN**) block Phase 6 closure and must be scheduled immediately after the top 5.

---

## 10. Owner blockers and decisions required

| # | Blocker / decision | Current state | Effect |
|---:|---|---|---|
| 1 | **D-16 final owner signature** | PENDING | No phase closure, no Live execution |
| 2 | **D-04 identity verification (Option A)** | NOT VERIFIED | Actor identity/attribution unproven; no new verification allowed beyond adopted Option A |
| 3 | **§5.5 Transition Gate** | NOT PASSED | Blocks D-01 conditional Live read-only wave |
| 4 | **W1 Gate** | NOT MET | 22 hard + 7 partial Live failures outstanding |
| 5 | **D-09 evidence path** | PENDING | Evidence cannot be stored authoritatively |
| 6 | **Backup prerequisite** | PENDING | No safe pre-execution restore point recorded |
| 7 | **D-11 prerequisite** | PENDING | Gate unmet |
| 8 | **F-002 QA accounts** | Owner decision: retain active/unchanged | W1-F-002 stays OPEN; exposure documented |
| 9 | **C12 controlled write-denial** | Needs approval or accepted unit evidence | C12 BLOCKED |
| 10 | **P5-05 / Paymob Sandbox** | DEFERRED; credentials unavailable | Phase 5 acceptance NOT MET; no full integration claim |
| 11 | **Authorization matrix** | Not published | Blocks CZ-002 resolution |
| 12 | **Branch/commit verification** | Git prohibited; `4b8c29a3` owner-supplied, `f1fc4d6…` recorded expected | No commit hash in this charter is verified |

---

## 11. Record / project-status conflicts (report — do not silently reconcile)

| # | Conflict | Records A | Records B | Handling |
|---:|---|---|---|---|
| CF-01 | OI-03 historical 12 unit failures vs later full-suite PASS | OI-03 lists 12 failures across six suites | §39/§40: 5901 **PASS**, then 5902 **PASS** | Keep OI-03 alias under CZ-030 as **CLOSED (RECONCILED)**; no re-test |
| CF-02 | OI-06 vs UR-06 / Live commit evidence | OI-06 `gitCommit = unknown`; UR-06 reviewed with no code change | Later Live commit/version evidence exists | CZ-021 **NEEDS RECONCILIATION**; owner decision required |
| CF-03 | B36 severity/status | Older records: Critical stale baseline | 2026-11-03: baseline half fixed (329 tables, `payment_allocations` present); entrypoint half OPEN | CZ-022 **NEEDS RECONCILIATION**, severity S1 retained for open half |
| CF-04 | Stale commit hashes | Historic `7b9ca362`, `700bfe91`, `591df819`, `fc4871bf`…`4568771f` | Owner-supplied `4b8c29a3`; expected HEAD `f1fc4d60518b…` | All marked UNVERIFIED; no Git check performed |
| CF-05 | Stale E2E rows vs later audit addenda | Matrix rows MISSING/BLOCKED | A19 Scenario A **PASS** 6/6; B/C still BLOCKED | Both retained; CZ-051 records combined state |
| CF-06 | Local fixes vs Live deployment state | UR-02 withdrawals locally fixed and Live read-only **PASS** | W1 overall gate NOT MET; deployment hash unverified | CZ-007 CLOSED (RECONCILED); deployment conflict flagged |
| CF-07 | `ci-validate` counts | 214 (§1736/§4296), 216 (§4678/§5273/§5393), 217 (§5157) | 2026-11-18 authoritative re-run = 216 / 1 warning | Use 216 as current; older counts retained as history |
| CF-08 | axe tooling availability | Plan §13 "no axe tooling" | §1736: `@axe-core/playwright` 4.14.0, 48/48 **PASS** | CZ-038 **NEEDS RECONCILIATION** |
| CF-09 | W1-F-009 status | W1 S2 finding | UR-02 Live read-only **PASS** | CZ-007 closed; W1 gate still NOT MET |
| CF-10 | Progress percentages vs Phase 6/7 reality | Snapshot 56 %, Phase 5 9/10, Phase 6 5/10, Phase 7 10 % | Many P6/P7 items TODO/DEFERRED | Preserve recorded status; no percentage change |

---

## 12. Change control

| Date | Change | Authority |
|---|---|---|
| 2026-11-19 | Charter created; 72 canonical issues extracted and merged from 14 source documents; Option A, D-08, Option B, A-13 decisions recorded as binding | This document — documentation only |
| — | No status, percentage, phase, governance decision, code, database, Docker, or Git state changed | None |

> **End of charter.** No launch-readiness claim is made. All gates remain at the states recorded in Section 1 and Section 10.
