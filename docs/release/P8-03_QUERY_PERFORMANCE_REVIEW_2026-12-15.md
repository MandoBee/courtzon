# P8-03 Query Performance Review — 2026-12-15 (PRODUCTION HOST ONLY, REVIEW-ONLY)

> **Historical status clarification — 2026-12-21:** This report is a historical evidence snapshot prepared on 2026-12-15. Its phase scores, active-item counts, acceptance status, deployment observations and unresolved findings (including P8-02/P8-10 status and OI-10 references) describe that historical date only and must not be interpreted as current status. Current authoritative records are `docs/release/COURTZON_RELEASE_PROGRESS.md` and `docs/release/TECHNICAL_DEBT.md`. Current Phase 8 status: **10/10 DONE — Acceptance MET on 2026-12-16**; current overall completion: **100/100**; current active technical-debt count: **67**. The following governance statuses remain current: **OI-05 OPEN; P10-F04 OPEN; Governance R-01 FAIL / NOT VERIFIED; F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED.** This clarification does not rewrite, invalidate or reclassify the historical findings recorded in this document.

## 1. Official scope and acceptance criteria

**Authority:** `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` §11 Phase 8:

- **P8-03:** **"Review query performance."**
- **Phase 8 acceptance (broader):** *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*
- The plan defines **no numeric latency/rows thresholds** and gives **no implementation authorization** for P8-03 → this task was executed as **review-only** (no application code, schema, migration, seed, or index changes).
- Constraints honoured: Production-host execution only; read-only DB queries only; no schema/migration/seed/writes; no `--network host`; P8-02 uncommitted changes untouched; no commit/push/deploy; no invented latency/frequency numbers.

## 2. Production environment and identity

| Item | Value |
|---|---|
| Branch | `fix/courtzon-live-phase1` |
| Deployed commit / Coolify deployment | **`1f00e542ff33d880eae535a3050388f18a4b1ead` / `[BASELINE_DEPLOYMENT_REDACTED]`** (`finished`; unchanged by P8-03) |
| Frontend container | `[FRONTEND_CONTAINER_REDACTED]` (still serving baseline `assets/index-BfaG7zsh.js`; **P8-02 uncommitted build is NOT deployed**) |
| Backend container | `[BACKEND_CONTAINER_REDACTED]` (health 200 at 2026-12-15T04:09:57Z) |
| Database | MySQL **8.0.46** at `[MYSQL_CONTAINER_REDACTED]`, schema `courtzon_v3`, app connections user `[APP_DB_USER_REDACTED]` (16 sleeping) |
| Review time | 2026-12-15 ~03:55–04:10 UTC |
| DB access method (approved) | A host-local read-only database session used container-provided credentials, which were never printed. The inspection enforced TRANSACTION READ ONLY and ran only `SELECT` / `SHOW` / `EXPLAIN` on `courtzon_v3`, `information_schema`, `performance_schema`. No network port was opened, no server setting was changed, and writes were rejected by the session transaction READ ONLY. |
| Isolation proof before DB work | Separate isolated `node:22-alpine` container on Production host (default bridge, no `--network host`): `127.0.0.1:{3000,3306,3307,6379,33060}` and `[PRODUCTION_HOST_REDACTED]:{3000,3306,3307,6379}` → **9/9 ECONNREFUSED**; no DB/Redis/Paymob/secret env vars (`[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/isolation-db-inspection.json`). The DB inspection itself used the host-local read-only session method above, not a container network path. |
| Raw artifacts (host `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/`) | `queries.sql`, `queries.raw.tsv` (server status/variables/sizes/index inventory), `followup.sql/.tsv`, `metadata2.sql/.tsv` (processlist/outbox/index deep-dive), `explain.sql/.tsv` (26 `EXPLAIN` plans), `isolation-db-inspection.json` |

## 3. Production measurement methodology and limitations

1. **Server runtime telemetry (read-only):** `SHOW GLOBAL VARIABLES/STATUS`, `information_schema.processlist`, `performance_schema.setup_consumers`, `performance_schema.events_statements_summary_by_digest` (normalized digests; no literals/PII), `information_schema.tables/statistics` metadata. No logging enabled, no `TRUNCATE`, no server config change.
2. **Read-only query plans:** `EXPLAIN` (traditional, **not** `EXPLAIN ANALYZE`) on 26 representative SQL statements extracted from repositories; values are representative literals/IDs. `EXPLAIN` reports optimizer estimates (`rows`/`filtered`/`key`/`Extra`) — **not** measured execution latency.
3. **Static source review:** raw `mysql2` pool (no Prisma in backend), repositories/services/controllers/routes; SQL inventory and loop/N+1 scan; all files listed in §4.
4. **Limitations (explicit):**
   - **Slow query log is OFF** (`slow_query_log=OFF`, `long_query_time=10.000000`, `log_queries_not_using_indexes=OFF`); `Slow_queries=0` over uptime 4,187 s.
   - `performance_schema` is ON and `statements_digest=YES`, but `events_statements_summary_by_digest` contained only **13 application/observed rows** (plus subsequent metadata probes): only **text-protocol** statements appear — the outbox poller query (`pool.query`) and academy expired-holds query; most repositories use prepared `pool.execute()` statements and did not appear in the digest during this window. `events_statements_history_long=NO`.
   - No application-level DB query timing/APM/tracing was found in backend source. Therefore **per-query production latency is only available for the two digest workloads in §6.1/QPF-01/02**; all other findings are plan/source-based (no invented latency/frequency).
   - Production dataset is small (§6.2): 40.28 MB data + 70.69 MB indexes across 333 tables; conclusions about scale are labelled potential.
   - No load/stress tests were run; no production traffic was generated for P8-03.

## 4. Query inventory and reviewed modules

**Access layer:** `backend/src/database/mysql.ts` (mysql2 pool, `connectionLimit: 10`, acquire timeout 10 s, TLS policy, UTC timezone); `database.transaction.ts`; all queries are hand-written SQL via `pool.execute` / `pool.query` / `conn.execute` / `conn.query` (no Prisma/ORM).

**SQL volume by file (static `.execute/.query` call counts, non-test):** marketplace.repository 53 · community.repository 46 · activities.repository 43 · organisation-admin.repository 34 · rbac.repository 30 · tournament.repository 23 · cms.repository 21 · org-portal.repository 19 · match-result.repository 18 · rbac-application.repository 18 · design-token.repository 17 · membership-p1.repository 17 · accounting-presentation.repository 15 · user.repository 15 · security.repository 13 · booking-payment.listener 12 · template-management.repository 11 · hr-presentation 11 · booking.repository 11 · marketplace-product-data 10 · marketplace-admin-catalog 10 · year-close 10 · dead-letter 10 · booking.service 10 · payment.repository 9 · other repositories/services.

**Paths reviewed per requested category:**

| Category | Files / query paths inspected |
|---|---|
| Auth / sessions / RBAC / tenant scope | `app.ts` (initAuthMiddleware / initRouteGuard deps, lines ~229–410), `shared/middleware/auth.middleware.ts`, `route-guard.ts`, `org-access.ts`, `feature-flag.middleware.ts`, `maintenance.middleware.ts`, `modules/auth/.../user.repository.ts`, `session.repository.ts`, `modules/rbac/.../rbac.repository.ts`, `rbac-application.repository.ts`, `user-role-scope` queries |
| Booking availability / conflicts / lists | `booking.repository.ts` (conflict counts, slots availability, `findAll` pagination), `booking-data.repository.ts`, `court-reservation.repository.ts`, `booking.service.ts` (recurring preview loops) |
| Subscriptions / membership | `organisation_subscriptions` lifecycle/expiry/reminders (`subscription-lifecycle.repository.ts`, `current-subscription.repository.ts`, `org-portal-data.repository.ts`), `membership-p1.repository.ts`, `user-membership-data.repository.ts`, `membership.repository` queries |
| Marketplace | `marketplace.repository.ts` (`findProducts`, `findProductsByIds`, admin product/order/seller searches, cart/orders/shipping), `marketplace-product-data.repository.ts`, `marketplace.service.ts` loops |
| Financial / accounting / reporting | `accounting-presentation.repository.ts` (accounts, periods, general ledger, invoices, tax rates), `financial-admin.repository.ts`, `transaction.repository.ts`, `booking-settlement.service.ts`, `financial-entitlement.service.ts`, `org-portal-data.repository.ts` (org dashboard/revenue) |
| Notifications / large tables | `notification.repository.ts`, `delivery.repository.ts`, `digest.repository.ts`, `notification-audit.repository.ts`, `notification-admin-presentation.repository.ts`, notification type/template repositories |
| Public/read caches | `app-settings.service.ts`/repository, `translations.service.ts` (in-memory `bundleCache` 5 min TTL + invalidation), `translations.repository.ts`, `translation-keys.repository.ts`, `cms.repository.ts`/`cms.service.ts`, maintenance middleware (30 s cache) |
| Background jobs / outbox | `shared/event-bus/outbox-poller.ts` (5 s interval, batch 100, per subscriber), `published-events.repository.ts`, `academy-schedule.repository.ts` (`findExpiredHolds`), `academy-schedule.service.ts` loops, `match-result`/marketplace workers |
| Payments / wallets / refunds | `payment.repository.ts`, `booking-data.repository.ts` payment link/status queries, `financial-entitlement.service.ts` settlement queries, `wallet`/`refund` repositories (indexes reviewed) |
| Schema / indexes | `information_schema.tables/statistics/processlist`, `performance_schema.events_statements_summary_by_digest/setup_consumers`, actual production index metadata (§6.2/§6.3) |

## 5. Query classification summary

- **Confirmed runtime-measured workload:** 2 (outbox poller query; academy expired-holds query) — real Production `performance_schema` counts/latencies; neither is a user-facing slowdown (0.19 ms and 1.59 ms average).
- **Confirmed by query plan (EXPLAIN; not runtime latency):** 11 findings (QPF-03…QPF-13 below) incl. full scans/filesorts on the 78k-row notification tables, redundant indexes, per-guard permission fetch, N+1 loops, count+list double queries, wildcard LIKE searches, over-fetching, telemetry gap.
- **Existing acceptable patterns:** session lookup, org-scoped permission lookup, feature flag lookup, public CMS blocks, translation public cache, marketplace fulltext search, subscription expiry/reminder indexes, booking conflict/slot indexes, notification per-user list indexes, PK coverage (0 tables without PK), DB fits in buffer pool, no temp disk tables/full joins, `Slow_queries=0`.
- **No Critical/High confirmed issue found.** No code or schema change was made (P8-03 is review-only).

## 6. Production evidence

### 6.1 Runtime telemetry (read-only)

| Metric (uptime 4,187 s / ~70 min since DB restart) | Value |
|---|---:|
| MySQL version | 8.0.46 |
| `Questions` | 28,203 |
| `Slow_queries` / slow log | **0** / `OFF`; `long_query_time=10`; `log_queries_not_using_indexes=OFF` |
| `Select_range` / `Select_scan` / `Select_full_join` | 12,783 / 608 / 0 |
| `Created_tmp_tables` / `Created_tmp_disk_tables` | 18 / **0** |
| `Sort_merge_passes` | 0 |
| `Innodb_rows_read` / inserted / updated / deleted | 36,999 / 869 / 0 / 0 |
| `Threads_connected` / running | 17 / 2 (1 event scheduler daemon; 16 `[APP_DB_USER_REDACTED]` sleeping; `root` only metadata session) |
| `innodb_buffer_pool_size` vs DB total | 128 MB vs **111 MB** (40.28 MB data + 70.69 MB index) |
| Long-running app queries (>1 s) | 0 app queries (only the metadata `SELECT` itself counted TIME>1) |
| `performance_schema` | ON; `statements_digest=YES`, `events_statements_current=YES`, `history=YES`, `history_long=NO` |

**Observed `events_statements_summary_by_digest` (text-protocol statements only):**

| Digest (normalized) | COUNT_STAR | total ms | avg ms | max ms | SUM_ROWS_EXAMINED | SELECT_SCAN / NO_INDEX |
|---|---:|---:|---:|---:|---:|---|
| `SELECT * FROM published_events WHERE id > ? ORDER BY id ASC LIMIT ?` | **12,525** | 2,360.12 | **0.19** | 3.81 | 0 | 0 / 0 |
| `SELECT s.id, s.group_id, ... FROM academy_group_sessions s JOIN academy_groups g ... JOIN academy_programs p ...` | **34** | 55.12 | **1.59** | 29.51 | 0 | 34 / 1 |
| Other rows | metadata probes (`SHOW`, `SELECT CURRENT_USER`, `SET SESSION TRANSACTION READ ONLY`, `SELECT ?`, `@@version_comment`) | — | — | — | — | — |

Outbox state: `outbox_cursors` **15 subscribers**, `MAX(published_events.id)=12,221`, all cursors `min=max=12,221` → poll query returns 0 rows yet runs 15× every 5 s (≈3/s; 12,525 / 4,187 s). `academy_group_sessions` table rows estimate = **0**.

### 6.2 Schema and dataset metadata (information_schema)

- **333 base tables**, total **data 40.28 MB, index 70.69 MB, free 26.00 MB**; **0 tables without PRIMARY KEY**.
- Top tables (TABLE_ROWS estimate): `notifications` 77,120 (15.55 MB data/26.67 MB index) · `notification_audit_trail` 78,264 (5.52/10.55) · `notification_delivery` 77,545 (4.52/8.55) · `notification_analytics` 77,796 (4.52/6.55) · `published_events` 6,409 (2.52/1.48) · `user_sessions` 2,077 (0.44/0.69) · `role_permissions` 5,853 (0.28/0.33) · `audit_logs` 929 · `provinces` 120 · `translation_keys` 1,498 · `products` 93 · `tournaments` 21 · `bookings` 22 · `users` 93 · `payment_transactions` 41 · `financial_entitlements` 38 · `organisation_subscriptions` 28.
- **Index hygiene:** **112 prefix-overlap index pairs** (two indexes sharing the same first column) and **9 tables with exact duplicate index column sets**: `booking_cancellations(booking_id)`, `booking_matchmaking_requests(booking_id)`, `coupons(code)`, `dead_letter_entries(resolution_status,failed_at)`, `notification_templates(code)`, `organisation_upgrade_requests(requested_plan_id)`, `users(full_phone)` (`full_phone` + `idx_full_phone`), `waiting_list(match_id,position)`, `wallet_transactions(reference_type,reference_id)` (`idx_reference` + `uq_wallet_txn_ref`).
- Key hot-table indexes verified present: `user_sessions.idx_sessions_token_hash`, `user_sessions.idx_user_created` equivalents (`idx_user,idx_sessions_active,...`), `user_roles.uk_user_role(user_id,role_id)`, `role_permissions.uk_role_perm(role_id,permission_id)`, `permissions.permission_key` unique, `user_role_scopes.uk_scope(user_role_id,scope_type,scope_id)`, `bookings.idx_bookings_resource_date_start(resource_id,booking_date,start_time)`, `bookings.idx_bookings_org_resource`, `booking_slots.idx_resource_date_slot(resource_id,booking_date,slot_start)`, `academy_group_sessions.idx_academy_session_hold(court_id,session_date,reservation_status,pending_expires_at)`, `academy_group_sessions.idx_academy_session_confirmed(reservation_status,confirmed_at)`, `notifications.idx_user_created(user_id,created_at)` + `idx_user_read(user_id,is_read)`, `notification_audit_trail.idx_audit_user(user_id,created_at)` / `idx_audit_notification` / `idx_audit_event`, `notification_analytics.idx_analytics_action(action,created_at)` + `idx_analytics_event(event_name,created_at)` + `idx_analytics_notification`, `published_events` PK + indexes, `outbox_cursors` PK(`subscriber_id`), `organisation_subscriptions.idx_status_enddate`, `marketplace products.ft_prod_search` FULLTEXT, `translations.uk_translation(locale,key)`, `cms_pages.slug` unique, `cms_section_blocks.idx_page_order(page_id,sort_order)`, `app_settings.setting_key` unique, `system_settings.key` unique, `feature_flags.flag_key` unique, `financial_entitlements`/`ledger_entries`/`general_ledger`/`settlements`/`payment_transactions` composite indexes.

### 6.3 Read-only `EXPLAIN` plans (26 statements; optimizer estimates, not latency)

| ID | Query / source | Plan (type / key / est. rows / Extra) |
|---|---|---|
| E1 | Auth session lookup (`app.ts` resolveUser) | `us`: ref `idx_sessions_token_hash` rows **1** Using where; `u`: eq_ref PRIMARY rows 1 |
| E2 | `checkPermission` (all user permissions) | `ur`: ref `uk_user_role` rows 1 **Using temporary**; `r`: eq_ref PRIMARY 1; `rp`: ref `uk_role_perm` rows **142** Using index; `p`: eq_ref PRIMARY 1 |
| E3 | `checkRole` | `ur`: ref `uk_user_role` rows 1 Using temporary; `r`: eq_ref PRIMARY 1 |
| E4 | `checkOrgApproved` owner orgs | `o`: ref `idx_owner` rows 1 + **Using filesort** (ORDER BY created_at DESC LIMIT 1) |
| E5 | Org-scoped permission (3rd query worst case) | `p`: const `permission_key` 1 (covering); `ur`: ref `uk_user_role` 1; `rp`: eq_ref `uk_role_perm` 1 covering; `urs`: eq_ref `uk_scope` 1 covering; `r`: eq_ref PRIMARY 1 |
| E6 | Feature flag lookup (`flag_key`) | const unique `flag_key` rows 1 |
| E7 | `app_settings` public IN(14 keys) | **ALL** rows 12 (index `setting_key` exists but optimizer chose scan due tiny table) |
| E8 | Translation defaults map (`SELECT key, default_value FROM translation_keys`) | **ALL** rows 1,498 |
| E9A | CMS home page (`is_homepage=1 AND is_published=1`) | **ALL** rows 10 (tiny table) |
| E9B | CMS blocks by page (`page_id, is_active, ORDER BY sort_order`) | ref `idx_page_order` rows 1 |
| E10 | Booking conflict count (`resource_id + booking_date + time overlap`) | ref `idx_date` rows 1 (composite `idx_bookings_resource_date_start` also possible; tiny table) |
| E11 | Booking slots availability LEFT JOIN bookings | `bs`: ref `idx_resource_date_slot` rows 1; `b`: ref `idx_date` rows 1 |
| E12A/B | Bookings admin COUNT / page (`ORDER BY created_at DESC LIMIT 20`) | **ALL** bookings rows 22; page **Using filesort** |
| E13A/B | Notifications user count / list (`WHERE user_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 20`) | ref `idx_user_read` / `idx_user_created` rows **1,176** est.; eq_ref categories/actions; no filesort indicated for list index order |
| **E14** | **`notification_audit_trail` recent 100 (`ORDER BY created_at DESC LIMIT 100`, admin presentation)** | **ALL rows 78,264 + Using filesort** (no index on created_at alone) |
| **E15A** | **`notification_analytics` from-date filter (`WHERE created_at >= ? ORDER BY created_at DESC LIMIT/OFFSET`)** | **ALL rows 77,796 Using where + Using filesort** |
| E15B | `notification_analytics` summary from-date (`SELECT action, COUNT(*) ... GROUP BY action`) | index scan `idx_analytics_action` rows 77,796 covering |
| E16 | Digest unread users (`created_at>=? AND is_read=0 GROUP BY user_id LIMIT 500`) | range `idx_created` rows **3,146** (window since 2026-12-14) Using index condition + where + filesort |
| E17 | Marketplace public search (`MATCH(...) AGAINST('tennis*')`) | **fulltext `ft_prod_search` rows 1** + joins eq_ref; Using filesort for ORDER BY created_at (small result) |
| E18 | Marketplace admin `p.name LIKE '%ball%'` | **ALL rows 93** |
| E19 | Outbox poller (`id > 12221 ORDER BY id LIMIT 100`) | range PRIMARY rows 1 |
| E20 | Academy expired holds (`reservation_status IN... AND pending_expires_at < NOW()`) | `g` index `idx_program`; `s` ref `idx_group` rows 1 (empty table); does not use `pending_expires_at` index (none exists) |
| E21 | Subscription expiring job (`status='active' AND end_date<CURDATE() AND NOT EXISTS`) | `s`: ref `idx_status` rows 2; `f`: ref `idx_organisation` rows 1 Not exists; `sp` eq_ref PK 1 |
| E22 | Booking conflict vs `academy_group_sessions` | ref `idx_date` rows 1 (empty table) |
| E23 | Invoice draft count (`organisation_id + status`) | ref `idx_inv_org` rows 1 |
| E24 | Org dashboard 30-day revenue (`SUM(total_amount)` join branches/org + date) | `br`: ref `idx_org` rows 2 covering; `b`: ref `idx_branch` rows 4 + where date filter |
| E25 | Prefix-overlap index pairs count | **112** |
| E26 | Exact duplicate index column sets | **9 tables** (listed §6.2) |

## 7. Findings register

Severity: Critical/High/Medium/Low/Informational. **No Critical or High confirmed finding.** “Measured latency” present only where Production digest provided it; otherwise “not measured (EXPLAIN/source only)”.

| ID | Finding / source | Module & query type | Evidence source | Measured latency / frequency | Tenant isolation | Severity | Reproducibility | Root cause | Recommended correction | In P8-03 scope? | Owner / blocker / closure criteria |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **QPF-01** | Outbox poller runs `SELECT * FROM published_events WHERE id > ? ORDER BY id ASC LIMIT ?` plus cursor lookup per subscriber (15 subscribers) every 5 s; all cursors at max id 12,221 → queries return 0 rows (~3 polls/s). | `shared/event-bus/outbox-poller.ts` (lines 34–80); background poller | Production `performance_schema` digest + metadata (`outbox_cursors=15`, max id 12221); EXPLAIN E19 | **Measured: 12,525 executions / 4,187 s (~3.0/s); avg 0.19 ms; total 2.36 s (~0.056 % wall); max 3.81 ms** | N/A (global outbox; no tenant filter) | **Low** (confirmed runtime; not a slowdown) | High — deterministic config (5 s × 15 subscribers); reproducible from source/state | Per-subscriber polling of same global outbox; `SELECT *` includes JSON payload/metadata; 5 s interval | Poll once for all subscribers using minimum need or single shared cursor query; consider larger interval/adaptive; keep durable outbox guarantees; measure `Questions`/digest reduction after change | Review only (no code change) | Platform/event-bus owner; closure: change merged with tests + re-measured digest count/CPU; not critical |
| **QPF-02** | Academy expired-hold scan joins 3 tables and filters `reservation_status/pending_expires_at/status`; no index leading to `pending_expires_at`; EXPLAIN chooses `academy_groups→sessions idx_group`; table currently empty. | `academy-schedule.repository.ts` `findExpiredHolds` (~lines 506–522); scheduled job | Production digest; EXPLAIN E20; metadata rows=0 | **Measured: 34 executions / 4,187 s (~0.8/min); avg 1.59 ms; max 29.51 ms; total 55.12 ms; `SELECT_SCAN=34`** | Global scan filtered later by program/org; no tenant filter at scan | **Low** (low frequency, empty table; potential at scale) | High — digest + explain; low runtime impact today | Missing composite index on `(reservation_status, pending_expires_at)` / pending hold filter | If academy sessions grow: add owner-approved composite index / rewrite to use `idx_academy_session_hold`; verify plan + measure job time | Review only (schema change not authorized) | Academy owner / DBA (future migration); closure: index approved+applied, EXPLAIN uses ref/range, job digest rows examined drops |
| **QPF-03** | `SELECT * FROM notification_audit_trail ORDER BY created_at DESC LIMIT 100` cannot use any index → full scan 78,264 rows + filesort on admin notification audit view. | `notifications/.../notification-admin-presentation.repository.ts:126`; admin read | EXPLAIN E14; actual index list (§6.2; no created_at-leading index) | Not measured (no admin load in digest; no slow log) | Admin-only global table; no tenant filter (platform admin surface) | **Medium** (potential; largest table, full scan/filesort; admin-facing) | High — plan reproduces deterministically with metadata; runtime latency not measured | Missing index `notification_audit_trail(created_at)`; query sorts whole table | Owner-approved migration adding `(created_at)` index, or expose keyset pagination; verify EXPLAIN no ALL/filesort & admin latency; schema change outside P8-03 | Review only (no schema change) | Notifications owner / DBA; closure: index migration approved + EXPLAIN + admin query timing |
| **QPF-04** | `notification_analytics` from/to reports: `getAnalytics(from,to)` `WHERE created_at >= ? ... ORDER BY created_at DESC LIMIT/OFFSET` scans ALL 77,796 rows + filesort; summary from/to scans whole `idx_analytics_action` covering index. | `notifications/.../delivery.repository.ts:183–230`; admin analytics reports | EXPLAIN E15A/E15B; index list (`idx_analytics_action(action,created_at)`, `idx_analytics_event(event_name,created_at)`, `idx_analytics_notification`) | Not measured (no analytics report load in digest) | Admin report; global table | **Medium/Low** (potential; 77k rows) | High — EXPLAIN deterministic | No index leading with `created_at`; date-only queries cannot use composite indexes whose leading column is action/event | Owner-approved index on `created_at` (or `(created_at, action)`), or require/select action/event filter; verify plan; schema change outside P8-03 | Review only | Notifications owner / DBA; closure: index/plan verified + report query timing |
| **QPF-05** | Redundant/duplicate indexes: 112 prefix-overlap pairs and 9 exact duplicate index column sets; index size 70.69 MB vs data 40.28 MB. | Schema-wide (`information_schema.statistics`); affects write paths (bookings, notifications, orders, users, wallet) | Metadata E25/E26; §6.2 list | Not measured (write latency not captured; `Innodb_rows_written` minimal) | N/A | **Low/Medium** (storage & write amplification) | High — metadata snapshot; must re-verify live before any drop | Historical additive index creation without consolidation; some pairs intentional (unique constraint + lookup index) | Owner-approved, carefully reviewed migration consolidating duplicates/prefixes (keep unique/FK/lock constraints); measure before/after write/storage; do **not** drop blindly (some serve different columns/order) | Review only (schema change not authorized) | DBA/owner; closure: approved index-consolidation migration + regression (FK/constraint/tenant queries) + before/after index size |
| **QPF-06** | `checkPermission` retrieves **all** permission keys of a user (`SELECT DISTINCT p.permission_key ...`, joins 4 tables, `Using temporary`) then filters in JS, on every permission guard; permission keys are indexed and estimated 142 `rp` rows per role via covering `uk_role_perm`, but result set is all user permissions rather than requested ones. | `app.ts` lines ~265–283 (initAuthMiddleware checkPermission); called by `requirePermission`, `eitherRoleOrPermission`, guards | EXPLAIN E2; source; route count 89 in tournament routes etc. | Not measured (no authenticated traffic during digest window; no app query telemetry) | Correctly filtered by `ur.user_id`; no tenant leak; ORg guards separately scoped | **Low/Medium** (potential; scales with permission count and guards per request) | High (source/EXPLAIN); runtime impact unquantified | Fetch-all-then-filter; `DISTINCT` forces temporary; no request-level memoization/cache | Change query to filter `p.permission_key IN (...)`/`EXISTS` with `LIMIT 1` (semantics identical boolean) and/or memoize per-request/cached with RBAC invalidation; add unit tests for allow/deny/expired/scope; no weakening RBAC | Review only (no code change) | Backend/RBAC owner; closure: query/plan returns matched row only, tests pass, request DB query count reduced |
| **QPF-07** | Every authenticated request performs session lookup **plus** a fire-and-forget `UPDATE user_sessions SET last_activity_at = NOW() WHERE session_token_hash = ?` (write per request, untrottled; possible hot-row contention). | `app.ts` resolveUser lines ~230–250; auth middleware | Source; EXPLAIN E1 (lookup is 1-row indexed — efficient); no runtime write frequency | Not measured (no authenticated traffic window) | User-scoped by session hash; safe | **Low/Medium** (potential write amplification / lock contention at concurrency) | High source; runtime unquantified | Last-activity write on every request without throttle | Throttle updates (e.g., only if `last_activity_at < NOW() - INTERVAL N MINUTE` / in-memory debounce) or batch asynchronously; preserve session validation/revocation semantics; test; measure | Review only | Auth owner; closure: update frequency reduced (measured), session expiry/last-activity behavior preserved + tests |
| **QPF-08** | Org/route guards chain sequential DB checks per request: auth session lookup + optional permission check + `requireOrganisationAccess` (owner/super-admin query then scoped query = up to 3 queries) / `checkOrgManage`/`checkOrgPermission` up to 3 queries; feature-flag guard adds 1 query per guarded route; maintenance cached 30 s. | `app.ts` lines ~341–410, `route-guard.ts`, `org-access.ts`, `feature-flag.middleware.ts`, `rbac.repository.ts:473` | Source; EXPLAIN E3–E6 (each query uses index/const, rows 1–2; small tables) | Not measured | Tenant-scoped predicates in SQL; preserved | **Low** (current tables tiny and indexed; repeated roundtrips potential at scale) | High static; runtime unquantified | No per-request memoization across guards; sequential awaits | Consider request-scoped memoization of org access/role/permission flags (without cross-tenant leakage), or combine owner/admin/perm check into single query; keep fail-closed semantics | Review only | Backend/RBAC owner; closure: fewer DB roundtrips per org request, same authz tests |
| **QPF-09** | N+1 read patterns in transactional/read flows: (a) settlement entitlements `reserveForSettlement`/`finalizeSettled`/`releaseFromSettlement` loop `findById` + `persistTransition` per id (2 queries/id); (b) booking-settlement eligible list loops up to page size (20) `getBookingEconomics` (`findEconomics` per booking); (c) academy schedule update loops conflict `evaluate` per future session/new date inside transaction; (d) recurring booking preview loops `checkSlotAvailability` per occurrence; (e) marketplace checkout calls `findShippingRateForSeller` per seller; (f) marketplace sibling order loops `findOrderById` per sibling; (g) accounting template apply queries per line. | `financial-entitlement.service.ts` (~490–560), `booking-settlement.service.ts` (~178–196), `academy-schedule.service.ts` (~526–560), `booking.service.ts` (~2211–2230), `marketplace.service.ts` (~450–465 / 1105/1193/1316), `template.controller.ts` loop | Source review; current table sizes: financial_entitlements 38 rows, bookings 22, academy_group_sessions 0; no runtime request telemetry | Not measured (no latency); workload sizes known from metadata estimates | Source queries include org/scope/tenant predicates in callers; batch rewrite must preserve; currently safe | **Medium (potential for entitlements/settlement batches; Low others)** — no current runtime evidence of slowdown (small data) | High static; scale impact | Row-by-row helper calls inside loops/transactions | Batch queries (`WHERE id IN (...)`, join aggregations) while preserving lock/order/state-transition semantics; add query-count tests; prioritize entitlement/settlement/academy paths if volumes grow | Review only (no code change) | Backend module owners; closure: query count O(1)/O(pages) with same transaction semantics + tests; measure |
| **QPF-10** | Paginated list endpoints issue **two** queries per page (separate `COUNT(*)` with same joins + data query): `booking.repository.findAll`, `notification.repository.findByUser`, `marketplace.findProducts`, `translations` grid/list, etc.; also `accounting-presentation` issues 4 separate `SELECT COUNT(*)` invoice status queries for one dashboard summary. | Booking/marketplace/notifications/translations/accounting repos | Source; EXPLAIN E12/E13 (each efficient individually) | Not measured; data small | Filters preserved; no tenant issue | **Low** (extra roundtrip) | High static | Separate count query per list; 4 invoice counts instead of conditional aggregation | Optional: combine invoice counts via `SUM(status='draft')` etc.; for small tables leave count queries; avoid premature complexity; measure if list latency rises | Review only | Backend module owners; closure: optional refactor covered by tests |
| **QPF-11** | Leading-wildcard `LIKE '%term%'` searches cannot use B-tree indexes: public/player search `users.full_name LIKE ?`, admin searches (products/orders/sellers/customers/system settings/booking resource/branch/org names/translations/etc.). Public marketplace product search correctly uses FULLTEXT `ft_prod_search`. | `player-search.repository.ts` lines 14/26; marketplace admin lines 1209/1220/1283/1307; booking lines 794–796; translations lines 12/25; etc. | Source grep; EXPLAIN E18 (`ALL` 93 rows for admin product LIKE); tables small (users 93, products 93, translations 598, translation_keys 1,498) | Not measured; small tables | Admin/player queries include relevant scope filters (e.g., active users); verify tenant filter preserved in any rewrite | **Low** (potential at scale; public player search most relevant) | High static/EXPLAIN | `%term%` pattern; no fulltext index on users.full_name | For largest/search-facing datasets consider FULLTEXT or prefix `term%` semantics (owner/UX decision); keep admin small searches as-is; ensure tenant/RBAC filters unchanged | Review only | Backend/product owners; closure: plan uses fulltext/range where justified; behavior approved |
| **QPF-12** | Over-fetching: widespread `SELECT *` / `p.*` / `b.*` / `n.*` incl. JSON payloads (notifications list, audit, products, bookings admin, tournaments, etc.); booking detail includes two correlated `COUNT(*)` subqueries per row (1 row by PK) and `b.*`. | Multiple repositories (`notification.repository`, `booking.repository` lines 122/145/808, `marketplace`, `tournaments`, `cms`, etc.) | Source SQL inventory; EXPLAIN shows small row counts / index usage | Not measured; rows per page limited (20) except non-LIMIT detail queries by unique key | No tenant impact; filters preserved | **Low/Informational** | High static | Convenience `SELECT *`; API returns full row | Select needed columns where response contract allows; keep payload/JSON columns out of list queries only if contract permits; no change now (avoid contract risk) | Review only | Module owners; closure: optional projection with contract tests |
| **QPF-13** | Query-performance observability gap: slow query log OFF (`long_query_time=10 s`), no app-level DB timing/metrics/tracing found; `performance_schema` digest omitted prepared `execute()` app queries (only 2 text-protocol workloads observed). | Server config + backend `metrics.ts`/source inspection | §6.1; `SHOW GLOBAL VARIABLES`; source grep for query timing/metrics returned none | N/A | No data exposure risk | **Medium** (evidence/ops gap) | High — reproduced from config/source | No DB instrumentation; low slow-log threshold/no slow log; prepared statement digest not observed in `events_statements_summary_by_digest` window | With owner approval: enable slow query log at sensible threshold (no server restart if dynamic, or planned), add request/DB query duration metric/trace; then re-run P8-03 review with real latency/frequency evidence | Review only (server setting change requires authorization; not performed) | Platform/SRE owner; closure: telemetry enabled, captured query latency baseline, reviewed again |

### 7.1 Existing acceptable query patterns (verified)

- **Auth session lookup:** `idx_sessions_token_hash` ref rows 1 + users PK eq_ref (E1).
- **Org-scoped permission:** `p.permission_key` const covering + `uk_role_perm` and `uk_scope` eq_ref covering (E5); owner/admin checks indexed rows 1.
- **Feature flag:** unique `flag_key` const 1 (E6); maintenance middleware caches settings 30 s (in-memory), avoiding per-request `app_settings` query.
- **Public data:** translations public bundle cached in-memory 5 min (`translations.service.ts` with invalidation on mutations); CMS page/blocks tiny tables and `idx_page_order` used (E9); app_settings 12 rows.
- **Booking conflicts/slots:** `bookings` composite/resource date indexes, `booking_slots.idx_resource_date_slot`, `academy_group_sessions.idx_academy_session_hold`/`idx_academy_session_confirmed`; E10/E11/E22 rows 1.
- **Notifications per-user:** `idx_user_created` / `idx_user_read` rows ~1,176 est. for the dominant user, paginated list ORDER BY covered (E13).
- **Marketplace public search:** `MATCH...AGAINST` uses `ft_prod_search` (E17) with eq_ref joins.
- **Subscriptions:** daily expiry/reminder queries use `idx_status`/`idx_status_enddate` + `idx_organisation` (E21); current 28 rows.
- **Index coverage/PK:** all 333 tables have PK; `Slow_queries=0`, `Select_full_join=0`, `Created_tmp_disk_tables=0`; InnoDB buffer pool 128 MB exceeds total 111 MB DB size.

## 8. Changes made

**None.** P8-03 is review-only per plan; no source/config/schema/index/database change was made. P8-02 local uncommitted changes were preserved untouched (§ not staged/committed). Documentation only: this report + progress row/§80 + TD-15 + OI-11 (local, uncommitted).

## 9. Criterion-by-criterion acceptance

| # | Criterion (derived strictly from P8-03 “Review query performance.”) | Status | Evidence |
|---|---|---|---|
| 1 | Query paths and modules inventoried across auth/RBAC, booking, subscriptions/membership, marketplace, financial/accounting, notifications, public caches, background jobs | **PASS** | §4 + static SQL inventory/scripts |
| 2 | Existing indexes/schema verified from actual production metadata | **PASS** | §6.2, `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/queries.raw.tsv`, `metadata2.tsv`; 333 tables, PK coverage, indexes, duplicates |
| 3 | Production runtime evidence collected read-only where available | **PASS (bounded)** | §6.1: server status/variables, digest 2 workloads with real latency/count, outbox/subscription metadata; slow log OFF & prepared-query digest limitation disclosed |
| 4 | Representative query plans inspected with read-only `EXPLAIN` | **PASS** | §6.3: 26 plans; no `EXPLAIN ANALYZE`, no writes |
| 5 | Findings classified (confirmed slow vs potential vs acceptable), severity, evidence, root cause, recommendation, scope, owner/closure | **PASS** | §7 (QPF-01…13) + §7.1 acceptable patterns |
| 6 | No invented latency/frequency; no code/schema changes without authorization | **PASS** | Only digest values cited as measured; all others marked not measured; §8 none |
| 7 | Remaining debt recorded; no regression/no production impact | **PASS** | TD-15/OI-11; read-only session transaction; production unchanged (`[BASELINE_DEPLOYMENT_REDACTED]`/`1f00e542`, health ok) |

**P8-03 eligibility for DONE: YES** — review executed and evidenced on the Production environment with read-only access; remaining performance debt and telemetry gaps recorded honestly. Implementation changes were not authorized for P8-03 and were not made.

## 10. NOT RUN / BLOCKED items

| Item | Status | Reason / next action |
|---|---|---|
| Query performance fixes / index migrations | **NOT RUN / NOT AUTHORIZED** | P8-03 = review only; plan assigns implementation/debt follow-up later (P8-10/owner-approved change) |
| `EXPLAIN ANALYZE` / per-query runtime benchmarking of most statements | **NOT RUN** | Avoid expensive execution on live production without explicit authorization; most prepared queries absent from digest; only two digest workloads measured |
| Load/stress testing | **NOT RUN** | Not required/authorized; avoid production interference |
| Slow query log enablement / server settings change | **NOT RUN** | Requires explicit owner approval; no server setting changed |
| Application DB timing metrics/tracing implementation | **NOT RUN** | Code change outside review-only P8-03 |
| P8-02 production verification | **NOT RUN / STILL NOT DEPLOYED** | P8-02 changes remain local/uncommitted; deployment [BASELINE_DEPLOYMENT_REDACTED] still serves baseline `index-BfaG7zsh.js` |
| CI / GitHub Actions / local execution | **NOT RUN** | Owner prohibition; all DB/measurement work on Production host only |

## 11. Remaining technical debt / outstanding issues

- **QPF-01…QPF-13** as detailed in §7 (owners/closure criteria per row); highest attention: **QPF-03/QPF-04** (full scan/filesort on 78k-row notification tables), **QPF-09** settlement/academy N+1 potential, **QPF-13** telemetry gap (slow log OFF/limited digest), **QPF-05** redundant indexes (112 prefix pairs/9 exact duplicates).
- Existing P8-02/P8-01 debt remains visible: **TD-14 / OI-10** (branding images, nginx compression/level, Google Fonts, translation fetch, lint baseline drift); P8-02 local changes remain uncommitted/undeployed and their production performance is **not claimed verified**.
- No database/financial/schema change; no PII exposed (only normalized digests, table/index metadata, counts).

## 12. Reproducibility

Raw artifacts on Production host `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/`:
`queries.sql`, `queries.raw.tsv`, `queries.err` (empty), `followup.sql`, `followup.tsv`, `metadata2.sql`, `metadata2.tsv`, `explain.sql`, `explain.tsv`, `isolation-db-inspection.json`.
Reproduce: use an isolated read-only probe container on the Production host (`node:22-alpine`, default bridge, no `--network host`); then a host-local read-only database session against the MySQL container on schema `courtzon_v3` used container-provided credentials, which were never printed, and enforced `TRANSACTION READ ONLY` while running only `SELECT`/`SHOW`/`EXPLAIN` with the SQL files in `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]`. Never run non-SELECT statements.

**Safety declaration:** session enforced `TRANSACTION READ ONLY`; only `SELECT`/`SHOW`/`EXPLAIN` on metadata/aggregates; no INSERT/UPDATE/DELETE/ALTER/DROP/TRUNCATE/CREATE, no migrations/seeds, no financial record changes, no permission changes, no Paymob calls, no secrets in output, no `--network host`, no production code/config/deployment change, P8-02 working tree preserved.
