# BRF-01 Remediation and Authorized Release - 2026-12-15

| Field | Value |
|---|---|
| Issue | **BRF-01 - High**: hourly/daily/weekly digest feedback loop creates unread `system:digest` notifications indefinitely |
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` (Phase 8 background/realtime findings remediation authorized by owner) |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Issue status after verification | **PARTIALLY VERIFIED** - code-level defect fixed, tested, committed and deployed; formal closure criteria requiring >=2 live hourly Production cycles with flat unread/delivery counts and an owner-approved backlog cleanup plan remain PENDING, so BRF-01 is **not marked CLOSED** |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2`; branch `fix/courtzon-live-phase1`; remote `origin` `https://github.com/MandoBee/courtzon.git` |
| Head before remediation | `ece83c53ca727518c6a066e5699059461b91a30e`; no staged changes; unrelated modified/untracked files preserved |
| Remediation commit | **`1976d80fd18058dd9e2983a1b2bc52135ff6e421`** (parent `ece83c53...`); pushed `ece83c53..1976d80f`; `git ls-remote origin refs/heads/fix/courtzon-live-phase1` verified |
| Production deployment | **Coolify `1550`** (UUID `2addppg7fqvxzb6ovon1pmnt`), commit `1976d80fd18058dd9e2983a1b2bc52135ff6e421`, `finished` `2026-12-15T21:30:18Z` (webhook) |
| Post-deployment result | Deployed/healthy; backend compiled bundle contains exclusion + idempotency markers; health/public checks PASS; live multi-hour Growth-flat observation and backlog plan NOT RUN/PENDING (historical 2026-12-15 status) |

> **2026-12-16 addenda:** §9 records owner approval of **Alternative A — Retain All** (backlog-plan criterion MET); §10 records live-monitoring evidence reconciliation **Decision A — MET (existing evidence sufficient)**; §11 records owner-authorized formal closure: **BRF-01 RESOLVED/CLOSED — 2026-12-16** (all three TD-16 criteria MET; historical backlog and all associated records retained unchanged; no data modifications).

---

## 1. Initial repository and authority state

- Branch `fix/courtzon-live-phase1`; initial HEAD `ece83c53ca727518c6a066e5699059461b91a30e`; no staged changes; working tree preserved the existing unrelated docs/e2e/release-note changes and untracked files.
- Reviewed latest authoritative docs before implementation: `COURTZON_RELEASE_READINESS_PLAN.md`, `COURTZON_RELEASE_PROGRESS.md`, `E2E_SCENARIO_MATRIX.md`, `P8-04_BACKGROUND_REALTIME_REVIEW_2026-12-15.md`, `TECHNICAL_DEBT.md` (TD-16 / inventory), `OUTSTANDING_ISSUES.md` (OI-12), and existing notification/digest tests. No material contradiction with the task context; current source still had the defect.

## 2. Source-level root cause and complete digest lifecycle

1. **Scheduler registration** (`backend/src/normal-server.ts`): repeatable jobs `hourly_digest` (`every: 3_600_000`), `daily_digest` (`pattern: 0 8 * * *`), `weekly_digest` (`pattern: 0 9 * * 1`) call `handleHourlyDigest`/`handleDailyDigest`/`handleWeeklyDigest`; `trigger_digest_processing` (`every: 60_000`) calls `processDueDigests`.
2. **Handler / enqueue** (`digest-scheduler.service.ts::processDigest`): computes lookback (1h / 24h / 7d), calls `digestRepository.listUnreadDigestUsers(since)`, enqueues `process_notification_digest` per returned user with `categorySlug: 'system'`, `eventName: 'system:digest'`, `windowId: 0`, `count: row.notification_count`.
3. **Eligibility query** (`digest.repository.ts::listUnreadDigestUsers`): original SQL selected `FROM notifications n LEFT JOIN notification_categories nc ... WHERE n.created_at >= ? AND n.is_read = 0 GROUP BY n.user_id` with **no exclusion of `system:digest`**. A previously generated unread digest was therefore counted as new unread activity and re-selected every hourly run (and daily/weekly within lookbacks).
4. **Digest worker** (`notification.worker.ts::handleProcessNotificationDigest`): creates a new unread notification with `eventName: 'system:digest'` and `categorySlug: job.categorySlug` (for direct scheduler jobs `system`), creates delivery row, analytics/audit, optional in-app delivery. Creation bypasses dispatcher digest accumulation and the `system:digest` event-bus subscription is a documented no-op (`notification-engine.ts`), so no additional digest window is created. `processDueDigests` (`digest.service.ts`) reads `notification_digest_windows` created only by business `digestable: true` events, enqueues the same worker with window payroll; those created digests were also previously eligible in `listUnreadDigestUsers` because they are unread `system:digest` rows.
5. **Feedback loop**: `system:digest` notification (unread) -> next hourly/daily/weekly `processDigest` query counts it as unread -> new digest job -> new unread `system:digest` notification + delivery/audit rows -> indefinitely. Production historical evidence from P8-04: 86,998 digest notifications since 2026-11-01 / 86,995 unread across 108/116 users; 1,836 on 2026-12-15 by 15:44Z (108/hour, 216 at 08:00).
6. **Retry/idempotency gap found**: scheduler/due-window jobs were enqueued without deterministic BullMQ `jobId`; worker digest creation had no retry dedup. Overlapping scheduler invocations or retry after partial worker failure could enqueue/create duplicate digests even after the eligibility filter. Existing business notification `hasExisting()` dedup and delivery-level duplicate suppression patterns were reused rather than weakened.

## 3. Implemented correction (minimal robust code-level fix)

Modified files (all under repo):
1. `backend/src/modules/notifications/infrastructure/repositories/digest.repository.ts`
   - Added `AND (n.event_name IS NULL OR n.event_name <> 'system:digest')` to `listUnreadDigestUsers`, excluding generated digest rows while preserving NULL event_name notifications and all other event types; existing `created_at >= ?`, `is_read = 0`, `GROUP BY n.user_id`, `LIMIT 500`, per-user count/categories behavior preserved.
2. `backend/src/modules/notifications/application/digest-scheduler.service.ts`
   - Added exported `digestPeriodKey(frequency, now)` (UTC `YYYY-MM-DDTHH`, `YYYY-MM-DD`, UTC Monday date for weekly) and deterministic `idempotencyKey = digest-${frequency}-${periodKey}-${userId}` passed as payload `idempotencyKey` and BullMQ `jobId`; preserved `attempts: 3`, fixed 5000ms backoff, scheduler cadence and lookback math.
3. `backend/src/modules/notifications/application/digest.service.ts`
   - `processDueDigests` now assigns numeric `windowId`, deterministic `idempotencyKey = digest-window-${windowId}` and BullMQ `jobId`; existing window markAggregated/error handling preserved.
4. `backend/src/infrastructure/queue/queue.service.ts`
   - Added optional `idempotencyKey?: string` to `ProcessNotificationDigestJob` (backward-compatible for legacy queued jobs without key).
5. `backend/src/modules/notifications/infrastructure/notification.worker.ts`
   - Before creating a digest with an `idempotencyKey`, checks `notificationRepository.hasExisting(userId, 'system:digest', 'digest_run', idempotencyKey)` and suppresses duplicate retry with log event `Duplicate digest suppressed - already created` (`reason: duplicate_suppressed`).
   - Stores `relatedEntityType: 'digest_run'` and `relatedEntityId: idempotencyKey` on newly created keyed digest rows; legacy jobs without key retain prior behavior (SQL filter still prevents them from feeding future cycles).
   - No schema/migration/seed changes; no queue/scheduler cadence disabled; no existing records deleted or modified.

## 4. Regression tests and red/green verification (isolated Production host)

- New test file: `backend/src/modules/notifications/__tests__/brf-01-digest-feedback.spec.ts` (5 tests) covering:
  - SQL exclusion of `system:digest`, NULL/other event preservation, per-user grouping and parameters.
  - Self-feeding prevention: digest-only user not selected; legitimate business unread eligible; mixed user count excludes digest rows; read digest and out-of-window notifications ignored per existing rules; NULL event_name eligible; per-user isolation.
  - Repeated execution: generated unread digest does not make recipient eligible next hours; new legitimate activity restores eligibility with only legitimate count; keys differ by hour.
  - Concurrency/idempotency: overlapping hourly calls produce identical deterministic jobId/idempotencyKey per user/period; distinct keys for next period/frequency/user; due windows use deterministic `digest-window-{id}` key/jobId.
- Updated `digest-scheduler.spec.ts` to assert new deterministic `idempotencyKey`/`jobId` contract while preserving all canonical payload assertions.
- Updated `notification.worker.recipient.spec.ts`: existing tests retained; added duplicate-retry suppression test and repeated-execution/stored-key test (mock `hasExisting` + create; no real DB/Redis).
- Isolation: `node:22-alpine --network none`, hostname `7ff1eec41242` (`2026-12-15T21:22:25Z`): only loopback interfaces; **48 TCP attempts / 0 connected** (TIMEOUT/ENETUNREACH/ECONNREFUSED); env keys 5 (`HOME,HOSTNAME,NODE_VERSION,PATH,YARN_VERSION`) / **0 sensitive key names/values**; tests mock MySQL pool and BullMQ queue; no production DB/Redis connection; no production digest job executed.

| Check | Command (inside isolated container, no host network) | Result |
|---|---|---|
| Red (current regression tests vs original `ece83c53` source) | `docker run --rm --network none -v /tmp/cz-brf-01/repo:/repo -w /repo/backend node:22-alpine node ./node_modules/vitest/vitest.mjs run src/modules/notifications/__tests__/brf-01-digest-feedback.spec.ts src/modules/notifications/__tests__/digest-scheduler.spec.ts src/modules/notifications/__tests__/notification.worker.recipient.spec.ts --config vitest.config.ts` | **exit 1 - 3 failed files / 8 failed tests | 9 passed (17 total)** |
| Green focused tests with fix | same command plus `digest-scheduler.service.spec.ts` and `rule10-dispatch-services.spec.ts` | **exit 0 - 5 passed files / 27 passed tests** |
| Backend typecheck | `docker run --rm --network none -v /tmp/cz-brf-01/repo:/repo -w /repo/backend node:22-alpine node ./node_modules/typescript/bin/tsc --noEmit --pretty false` | **exit 0** |

On-host evidence: `/tmp/cz-brf-01/isolation.json`, `red-final.out`, `green-test.out`, `typecheck.out`, `isolation-stdout.json`. No local Windows build/test/CI run. Full backend suite/integration tests NOT RUN (minimum verification rationale; no DB integration writes authorized).

## 5. Commit, GitHub push and Coolify deployment

- Staged exactly eight files with explicit `git add -- <paths>`: 5 source + 3 test files; diff 375 insertions / 10 deletions; staged check clean; secrets scan 0; no `git add -A`, force-push, reset, stash, clean, checkout, rebase or cherry-pick; unrelated working-tree changes preserved.
- Commit: **`1976d80fd18058dd9e2983a1b2bc52135ff6e421`** - `fix(notifications): break digest feedback loop with eligibility filter and idempotency (BRF-01)`; parent `ece83c53ca727518c6a066e5699059461b91a30e`; push `ece83c53..1976d80f` on `origin/fix/courtzon-live-phase1`; post-push `git ls-remote` matches commit.
- Official Coolify webhook deployment **`1550`** (UUID `2addppg7fqvxzb6ovon1pmnt`), commit `1976d80f...`, `is_webhook=t`, `finished` `2026-12-15T21:30:18Z` (created `21:26:47Z`). No manual competing deployment path. New images:
  - `k10fyzmeoemrg9agnrr90zfk_frontend:1976d80fd18058dd9e2983a1b2bc52135ff6e421` - `sha256:df34a5fa853b7e00ca54db469ab1c4471106f6c350ee7f099af2d184cf3bf8e2`
  - `k10fyzmeoemrg9agnrr90zfk_backend:1976d80fd18058dd9e2983a1b2bc52135ff6e421` - `sha256:b5939f10d9295f38b946166450b973f2be6980270834a6d730343dcab621200a`
  - `k10fyzmeoemrg9agnrr90zfk_mysql:1976d80fd18058dd9e2983a1b2bc52135ff6e421` - `sha256:de78aacc48da114e5fad3d5b94a84a094ac7b7b7717f9a4ce9de6d600017e3b7`
  - `redis:7-alpine` unchanged; previous `ece83c53` images retained (frontend `sha256:65a5528c...`, backend `sha256:54a5b30b...`, mysql `sha256:36bfdb16...`).
- Containers `frontend/backend/mysql-k10fyzmeoemrg9agnrr90zfk-20261215T212703` and `redis-...-20261215T212703` all **healthy**; volumes `..._mysql-data` / `..._redis-data` and secrets mounts preserved; `UTC` verification `2026-12-15T21:31:00Z`; `/health` 200 (DB 5ms, Redis 4ms, memory 30.96%), `/health/ready` 200, `/health/database` 200 (`tables: 333`), `/health/version` 200, internal `127.0.0.1:3000/health` 200. Public `https://courtzon.cloud/`, `/login`, `/contact` HTTP 200; `/tournaments/public` browser-Accept (`text/html`) HTTP 200 (default `*/*` returns 401 via existing Nginx Accept routing).

## 6. Post-deployment verification (read-only, safe)

- **Deployed backend compiled dist marker verification** (read-only `docker exec` into backend container; no app DB/Redis query):
  - `dist/modules/notifications/infrastructure/repositories/digest.repository.js:40`: `AND (n.event_name IS NULL OR n.event_name <> 'system:digest')` (marker count 1)
  - `dist/modules/notifications/application/digest-scheduler.service.js`: `digestPeriodKey` line 7, `periodKey` line 26, `idempotencyKey` line 30/43/44 (`jobId: idempotencyKey`), marker count 4
  - `dist/modules/notifications/application/digest.service.js`: `digest-window-${windowId}` line 21 and `idempotencyKey`/`jobId` lines 29-30 (marker count 1)
  - `dist/modules/notifications/infrastructure/notification.worker.js`: `job.idempotencyKey` line 125, `hasExisting(... 'system:digest', 'digest_run', ...)` line 126, `duplicate_suppressed` line 128, `relatedEntityType/id` lines 151-152 (marker count 2)
- **No manual digest job triggered; no `process_notification_digest`/scheduler/queue job executed; no Redis read/write commands and no application DB queries/writes were issued.** Only deployment metadata DB SELECT on Coolify internal DB and read-only `docker inspect`/`grep` + public HTTP GETs were performed.
- **Historical backlog:** untouched; no notification/user/delivery/audit records deleted, updated, marked read or cleaned; no claim that the historical 86,998 / 86,995-unread digest backlog is resolved. Backlog remediation remains a separate explicit owner authorization (no DB write permitted here).
- **Live two-hourly-run observation** (closure criterion: >=2 hourly runs with no new `system:digest` rows for digest-only users and flat unread/delivery counts) and **owner-approved backlog cleanup plan** are **PENDING / PARTIALLY VERIFIED**; not claimed as executed.

## 7. Issue status, debt count and Phase 8 decision

- **BRF-01 status: PARTIALLY VERIFIED / remains Open** (severity High unchanged): source root cause fixed, regression tests red/green pass, typecheck passes, fix committed/pushed, intended commit deployed (`1550`), deployed compiled markers + health/public evidence verified. Formal closure criteria requiring >=2 live hourly Production cycles (`unread/delivery counts flat, no new digest-only-user rows`) and an owner-approved backlog cleanup plan remain unverified/pending, so BRF-01 is **not closed**.
- **Active canonical items remain 77** (Critical 0, High 6 including BRF-01, Medium 40, Low 30, Informational 1; P8-09 snapshot 79 / P8-10 78 / A11Y6-03 closure 77 preserved). No other BRF/A11Y6/PLF/QPF/RSP/ELM/TD/OI finding changed; denominator and severity distribution unchanged.
- **Phase 8:** all 10 tasks remain DONE (10/10, 100% task completion); state `IN_PROGRESS`; **acceptance NOT MET** (High BRF-01 remains partially verified/open, High A11Y6-01/02/16, OI-05, OI-09 and Medium/Low open); overall **80/100 (80%)**; Phase 9 remains gated and not started.
- **Remaining risks/unverified:** live >=2-hourly-run Production flat-count observation; historical digest backlog/delivery/audit cleanup (separate authorization); legacy queued digest jobs without `idempotencyKey` (if any from pre-deploy queue) may process once under legacy behavior but cannot feed future cycles due SQL filter; full backend suite/integration tests not run (only focused 27 tests + backend typecheck); no manual production digest execution (prohibited); browser/responsive suite not re-run (backend-only change; public HTTP/health smoke passed).

## 8. Safety confirmation

- **Database:** no writes, schema/migrations/seeds, or record updates/deletes; no application DB queries in post-deploy verification; historical digest backlog untouched.
- **Redis/queues:** no FLUSH/job deletion/replay/pause/drain/retry/outbox mutations; no manual digest job trigger.
- **Payments:** no Paymob/live calls, no transactions/refunds/config changes.
- **Secrets/PII:** no secrets/passwords/tokens/private keys/PII exposed or changed; no raw notification contents exported.
- **Docker/infrastructure:** no volume/backup deletion; no destructive cleanup; no `--network host`; official Coolify webhook build/deploy only; previous images retained; no rollback needed.
- **Repository:** only eight reviewed backend/test files committed in `1976d80f`; unrelated working-tree changes and untracked files preserved; docs updated locally in a separate follow-up commit; no phase denominator/task order/acceptance criteria changed.

**Final production verification:** `2026-12-15T21:31:02Z` health checks 200, containers healthy, Coolify `1550` finished on commit `1976d80f`; final follow-up docs commit/deployment noted in progress report.

---

## 9. Owner Approval Addendum — 2026-12-16 (Documentation Only)

- **Owner decision recorded:** `Owner decision: APPROVED.` — **Alternative A — Retain All: APPROVED** (exact full wording recorded in `BRF-01_HISTORICAL_BACKLOG_REMEDIATION_PLAN.md` §19).
- **Approved scope:** the historical digest backlog and all associated records must remain unchanged — retain all historical `system:digest` notifications, all associated delivery records, all notification audit-trail records, all notification analytics records, all related published-events/outbox records, orphaned records and unknown-provenance records; do not delete, archive, soft-delete, expire or otherwise modify historical records; do not activate cleanup policies; do not execute cleanup jobs or SQL data modifications.
- **TD-16 closure-criteria impact:** the **backlog cleanup plan approved** criterion is **satisfied** by this explicit owner approval of Alternative A — Retain All. Historical code/test evidence remains unchanged (green focused tests 27/27 + backend typecheck exit 0); per official status authority `COURTZON_RELEASE_PROGRESS.md`, the live `>=2` hourly Production-cycle observation remains pending. Therefore **BRF-01 remains PARTIALLY VERIFIED / OPEN — High (not closed)**; active count remains **77**; Phase 8 acceptance remains **NOT MET**; overall **80/100 (80%)**; Phase 9 gated.
- **Operational boundary:** documentation-only; no database connection/queries/writes, no Redis/BullMQ access/mutations, no Paymob/payment operations, no Docker rebuild/restart/deploy, no local builds/tests/CI/runtime checks, no commits/pushes. Historical counts/timestamps/evidence in sections 1–8 remain preserved unchanged.

---

## 10. Live-Monitoring Evidence Reconciliation Addendum — 2026-12-16 (Documentation/Evidence Review Only)

**Decision:** **A — `MET — EXISTING EVIDENCE SUFFICIENT`** for the exact TD-16 criterion:
> "Over >=2 hourly runs no new system:digest rows for users whose only unread rows are digests; unread/delivery counts flat."

**Historical evidence reviewed (existing files only; no new monitoring):**
- Local reviewed copies (origin per `monitor.py`: `/tmp/cz-brf-01-monitor/`):
  - `C:/Users/mniaz/AppData/Local/Temp/opencode/brf-01/baseline.json` (2,255 B; SHA-256 `D7B499E8F623AB4C2F150B044360A4338E1A7ABAAA60EEEF846DC9820E0519D4`; observed `2026-12-15T21:56:53Z`; `container_started_at=2026-12-15T21:37:37.817037024Z`).
  - `.../cycle1.json` (4,531 B; SHA-256 `5B6A1EA1776DE0F93818F5102E70CA77CB2A3CCDA790F52308251D00C02CA49C`; observed `2026-12-15T22:03:25Z`; window `21:56:53Z`→`22:03:25Z`; execution `22:00:00Z`).
  - `.../cycle2.json` (4,542 B; SHA-256 `07E214E5E1EA36DEA8F6EAECE0A8C8111D8A6D15C886F2D72A988E8D9B369DF6`; observed `2026-12-15T23:00:26Z`; window `22:03:25Z`→`23:00:25Z`; execution `23:00:00Z`).
  - `.../summary.json` (2,542 B; SHA-256 `2D3B25C1B0639F9F1BECF9D24E28304AF796AC9DFC7C05340DB4E51233545CBB`; derived cross-check only); `.../monitor.py` (16,117 B; SHA-256 `DCFDD694EFDE89B73A55B11F7DCB9B8D64F74E66991A750475465A12CC0E3172`; definitions only, not executed).
- Repo records: `BRF-01_REMEDIATION_2026-12-15.md` §4–§6 (tests, fix commit `1976d80f`, Coolify deployment `1550` finished `2026-12-15T21:30:18Z`, dist markers/health), `COURTZON_RELEASE_PROGRESS.md` §90–§92, `TECHNICAL_DEBT.md` TD-16 BRF-01, `OUTSTANDING_ISSUES.md` OI-12.

**Criterion findings (direct raw rows):**
- **>=2 natural hourly runs:** `cycle1.json`/`cycle2.json` show `Processing: hourly_digest` + `Completed: hourly_digest` at `2026-12-15T22:00:00Z` and `2026-12-15T23:00:00Z`, `job_repeat=true`; each window `repeat_job_hourly_processing/completed=1`; `summary.json` total 2 (daily/weekly 0).
- **After fix deployment:** fix deployed in Coolify `1550` at `2026-12-15T21:30:18Z`; deployed commit `49bb0354` (child of fix `1976d80f`) and `container_started_at=21:37:37.817Z`; cycles at 22:00/23:00 > deployment. Limitation: raw JSON has no explicit image digest/tag; attribution is by timestamp/container-start cross-reference to the official deployment record.
- **No new digest rows / digest-only unread:** both raw snapshots `digest_created_window=["0","0","NULL","NULL"]`, `new_digest_recipients_only_digest_unread=["0"]`, `new_digest_recipients_with_non_digest_unread=["0"]`, `digest_only_unread_users_alltime=["0"]`; both log summaries `digest.processed hourly users=0`.
- **Unread counts flat:** baseline=cycle1=cycle2: `notification_totals=[88514,88501]`; `digest_totals=[87646,87643,2026-11-01 08:00:00,2026-12-15 21:00:05]`; digest_unread_users 108; users_with_digest_and_other_unread 108.
- **Delivery counts flat:** baseline=cycle1=cycle2: `delivery_totals=[88472,87652,820,0,0]`; `digest_delivery_totals=[87646,87646,0,0,0]`; `delivery_created_window=["0","0"]`; digest_windows 0.
- **Timestamps/windows:** baseline `21:56:53Z`; cycle1 window `21:56:53Z`→`22:03:25Z` (snapshot 22:03:25Z); cycle2 window `22:03:25Z`→`23:00:25Z` (snapshot 23:00:26Z); `db_now` captured per snapshot. `summary.json` is derived; conclusions rely on raw rows/log events in baseline/cycle1/cycle2 JSON.

**Status/impact:** live-monitoring criterion now recorded **MET**; tests exclusion/dedup remain MET (historical green 27/27 + typecheck); backlog plan MET (owner-approved Alternative A Retain All). **BRF-01 remains PARTIALLY VERIFIED / OPEN — High (not closed by this reconciliation)**; active count 77 unchanged; Phase 8 acceptance NOT MET; overall 80/100 (80%); Phase 9 gated. **Safety:** zero DB/Redis/runtime/tests/builds/CI/Docker/payment/deployment operations; no code/schema changes; no commit/push.

---

## 11. Formal Closure Record — RESOLVED/CLOSED 2026-12-16 (Owner-Authorized Documentation-Only Closure)

- **Owner authorization:** explicit owner authorization dated 2026-12-16 to proceed with formal, evidence-based closure of BRF-01 under TD-16 based on the three documented closure criteria. Documentation/governance only; no code/DB/Redis/Paymob/runtime/tests/builds/CI/Playwright/Docker/deployment operations; no commit/push.
- **All three official TD-16 closure criteria MET:**
  1. **Tests cover digest exclusion and deduplication:** §4 red 3 failed files / 8 failed tests / 9 passed → green 5 files / 27 tests + backend typecheck exit 0 (`brf-01-digest-feedback.spec.ts`, scheduler/worker tests); historical evidence, not re-run.
  2. **Over >=2 hourly runs no new `system:digest` rows for digest-only users; unread/delivery counts flat:** §10 and `COURTZON_RELEASE_PROGRESS.md` §92 — naturally scheduled `hourly_digest` repeat runs at `2026-12-15T22:00:00Z` and `2026-12-15T23:00:00Z` post-fix; `digest_created_window=0`; `new_digest_recipients_only_digest_unread=0`; unread flat (88,501 total / 87,643 digest); delivery flat (88,472 total / 87,652 queued / 820 delivered / 87,646 digest queued); raw evidence hashes recorded in §10/§92; limitation preserved: raw JSON contains no explicit image digest/tag, attribution is via container_started_at `2026-12-15T21:37:37.817Z` + official deployment `1550` (`1976d80f`, finished `2026-12-15T21:30:18Z`) / current `1551` (`49bb0354`, child of `1976d80f`).
  3. **Backlog cleanup plan approved:** §9 and `BRF-01_HISTORICAL_BACKLOG_REMEDIATION_PLAN.md` §19 — owner `Alternative A — Retain All: APPROVED`; historical `system:digest` backlog and all associated delivery/audit/analytics/published-events/outbox/orphan/unknown-origin records remain unchanged; no delete/archive/soft-delete/expire/modify; no cleanup policy activation; no cleanup jobs or SQL data modifications.
- **Closure date:** `2026-12-16`.
- **Closure rationale:** code-level defect fixed/tested/deployed (commit `1976d80f`, Coolify `1550`); live monitoring reconciled Decision A MET; historical backlog disposition owner-approved Alternative A — Retain All with no data changes. Closure is governance-only and does not alter the historical backlog.
- **Status change:** `PARTIALLY VERIFIED / OPEN — High` → **`RESOLVED/CLOSED — 2026-12-16`**; severity High resolved; issue record retained; excluded from active count.
- **Active counts:** before 77 (Critical 0 / High 6 incl. BRF-01 / Medium 40 / Low 30 / Informational 1) → after **76** (Critical 0 / High 5 / Medium 40 / Low 30 / Informational 1); BRF family 10 active (was 11); historical snapshots 79/78/77 preserved.
- **Phase 8 / progress:** tasks remain **10/10 DONE**, state `IN_PROGRESS`, acceptance **NOT MET**, overall **80/100 (80%)**, Phase 9 gated — unchanged. Formal closure record also in `COURTZON_RELEASE_PROGRESS.md` §93; the historical status/measurement text in §§1–8/§9/§10 above is preserved.
