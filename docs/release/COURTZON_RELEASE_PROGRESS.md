# CourtZon Release Progress (Live)

| Field | Value |
|---|---|
| Document | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Plan | [`COURTZON_RELEASE_READINESS_PLAN.md`](./COURTZON_RELEASE_READINESS_PLAN.md) |
| Document role | **Status authority** — the single source of status, percentages, blockers, evidence and audit trail (plan §1.1) |
| Last updated | 2026-12-15 - Phase 7 acceptance is MET: P7-01-P7-10 closed on Production-host evidence (commits `9cc990b6`/`59727eb0`/`5d129fa0`/`8b3e1ed9`/`0dde1d14`, Coolify deployments `1541`-`1545`; full evidence `docs/release/P7_VERIFICATION_EVIDENCE_2026-12-15.md` and §77); Phase 7 10/10 DONE, overall 71/100 (71 %); Phase 8 is next. Previous 2026-12-15 - Phase 6 acceptance is MET: P6-07/P6-08/P6-09/P6-10 closed on Production evidence (deployments 1531/1532/1533/1535/1536/1537/1538/1540, final deployed commit `ddff0ca9` tree incl. `9221326b`); Phase 6 10/10 DONE, overall 62/100 (62 %); full evidence §76. Previous 2026-12-15 — P5-05 Paymob Sandbox external lifecycle executed on Production and P6-06 C1/C2 PASS; booking-reference fix `e13f4ca4` deployed in Coolify deployment `1530`; Phase 5 10/10 DONE (acceptance met), P6-06 DONE, Phase 6 6/10, overall 58/100 (58 %); full evidence in §75. Previous 2026-12-13 — Rounds 2.10J–2.10R recorded in §73: local automated-Paymob-outbound isolation, 17-file release commit `1359e1f5`, local backend image/container release, `/health` + `/health/ready` 200; **LOCAL PASS only** — no phase, percentage or acceptance change and no Live acceptance. Previous 2026-11-28 — source/static F-01 refund COA/bootstrap correction and F-03 lint baseline refresh recorded in §51; no status, percentage, database, Docker, Git or Live operation. Previous 2026-11-28 — documentation-only recording of controlled local D3 evidence (**8/8 PASS**, raw hashes verified, accepted setup deviation) and controlled authenticated local D4 evidence (**overall PARTIAL**; authoritative artifacts under `e2e/test-results/e2e/d4-controlled/`); no status, percentage, gate, test execution, database, Docker, Git or Live operation in this preparation step. Full evidence in §50; statuses/percentages unchanged. Previous 2026-11-26 — Hosted Checkout URL corrected to the documented Egypt regional host, backend rebuilt/recreated, focused regression tests passed; no credential change, charge, or C1/C2 retry. Phase/status/percentages unchanged; full evidence in §49. Previous 2026-11-26 — Owner-updated Paymob Public Key propagated to both services (root `.env` → backend runtime environment + frontend VITE build arg); both images rebuilt and backend/frontend force-recreated. Authorized Sandbox retry still returned **403** `Unable to authenticate this public key` from the intention-element endpoint; C1/C2 remain `BLOCKED / NOT RUN`. Focused tests 151/151 PASS; no phase/percentage change, no commit/push/deploy. Full evidence in §48. Previous 2026-11-26 — Authorized Paymob Sandbox attempt executed locally: real auth/intention/order-status responses recorded, hosted checkout and Pixel card elements rejected by the configured Test public key (HTTP 403); C1/C2 remain `BLOCKED / NOT RUN`. Low-risk Paymob config/HMAC/HTTP-status hardening applied with targeted tests 151/151 PASS and backend build PASS; backend Docker rebuild/recreate and health verification recorded in §47. No phase/percentage change, no commit/push/deploy. Previous 2026-11-25 — P6-06 local C12 denied-write execution, CZ-P6-001 report-scope fix, baseline test-failure classification and final-image verification recorded in §46 (with C7–C10 in §§42–43 and C3–C6 in §45); no phase/percentage change, no commit/push/deploy. Previous 2026-11-21 — documentation-only reconciliation of DISC-01…DISC-17 applied locally; no phase, status or percentage change. Previous 2026-11-18 - Nov 18 Live real-user review fixes recorded in §37 (LOCAL-ONLY: UR-01/02/03/04/07 fixed, UR-05/06/08 reviewed; no percentage change, no Live deployment). Previous 2026-11-17 - Post-remediation RBAC verification (Scenario A) recorded in §35 (documentation-only; dashboard, phase states and percentages unchanged). Previous 2026-11-16 - P1 Inventory implementation, migration 211 and access hardening committed/pushed as `591df819` (documentation-only; dashboard, phase states and percentages unchanged). Previous 2026-11-14 (W1 read-only Live discovery recorded — §33: 119 routes inspected, 90 PASS / 22 hard FAIL / 7 partial FAIL, 8 open S2, 4 newly-discovered open S3 (+1 pre-existing), 3 S4; F-002 QA-account read-only investigation and decision package. Owner decision (2026-11-14): F-002 RETAINED — all 16 QA accounts stay active/unchanged pending the authorization test matrix; exposure documented, F-002 NOT resolved. Documentation only; Phase dashboard and percentages intentionally unchanged. Previous 2026-11-13: Refund Engine hardening B1-A/B2-A committed and pushed as `136318d8`; Docker backend/frontend rebuilt and backend restarted healthy; local migrations 209/210 applied through the canonical runner — §31, §32) |
| Current phase | **Phase 5 (10/10, DONE - acceptance MET 2026-12-15; §75)** + **Phase 6 (10/10, DONE - acceptance MET 2026-12-15; P6-07-P6-10 Production evidence §76)** + **Phase 7 (10/10, DONE - acceptance MET 2026-12-15; P7-01-P7-10 Production-host evidence §77)**; next: **Phase 8** |
| Overall completion | **71 %** (71 / 100 DONE items) |

> Statuses: `TODO` · `IN_PROGRESS` · `BLOCKED` · `DONE` · `ACCEPTED_RISK`.
> Percentages count only `DONE`. A phase is not complete until its acceptance criteria pass.

> **Authority (owner decision, 2026-11-03).** This file is the **only** source of status, completion
> percentages, blockers and evidence. The plan (`COURTZON_RELEASE_READINESS_PLAN.md`) is the **only** source of
> phase order, task scope and acceptance criteria; the matrix (`E2E_SCENARIO_MATRIX.md`) is the **only** source
> of test scenarios. Handovers, release records and snapshots are dated facts and never override this file.
> **Update 2026-12-15 (§75): Phase 5 acceptance is MET.** P5-05 is DONE following executed Production Paymob Sandbox lifecycle evidence (C1/C2 PASS; refund/cancellation lifecycle PASS); recorded deviation **D-01** (§25, plan §12.1) is satisfied/closed and is no longer an active deviation. Phase 6 is DONE (10/10, acceptance MET) on Production evidence in §76.

---

## 1. Phase dashboard

| Phase | DONE / total | Phase % | State |
|---|---|---|---|
| 1 — Baseline & Test Environment Safety | 10 / 10 | **100 %** | **DONE** (acceptance met) |
| 2 — Security Audit & Dependency Compatibility | 10 / 10 | **100 %** | **DONE** (acceptance met; native/Docker proof deferred to Phase 9) |
| 3 — Frontend Defect Remediation | 10 / 10 | **100 %** | **DONE** (acceptance met) |
| 4 — Backend & Business Rules Audit | 10 / 10 | **100 %** | **DONE** (audit scope); B36/CZ-022 and B37/CZ-023 CLOSED 2026-11-20; CZ-023B remains separately OPEN. |
| 5 — Payments, Accounting & Settlements | 10 / 10 | **100 %** | **DONE** (acceptance met 2026-12-15; P5-01–P5-10 DONE; P5-05 Production Sandbox closure in §75) |
| 6 — Real UI & E2E Testing | 10 / 10 | **100 %** | **DONE** (acceptance met 2026-12-15; P6-07–P6-10 Production-only closure evidence §76) |
| 7 - Tests, Architecture & CI Security Gates | 10 / 10 | **100 %** | **DONE** (acceptance met 2026-12-15; P7-01-P7-10 Production-host evidence §77) |
| 8 — Performance, Quality & UX | 1 / 10 | **10 %** | IN_PROGRESS |
| 9 — Docker Rebuild & Operational Verification | 0 / 10 | **0 %** | TODO (gated) |
| 10 — GitHub & Final Release Readiness | 0 / 10 | **0 %** | TODO (gated) |
| **Overall** | **71 / 100** | **71 %** | - |

## 2. Baseline snapshot (2026-10-26)

| Item | Value |
|---|---|
| Branch | `master` |
| Local HEAD | `184aa6e0b96c93b278f909d63eb7f4a88d28b424` |
| `origin/master` | `806177477cb687d90b37fe04c4184cbaeaf1d0a1` (local ahead 1, unpushed) |
| Working tree | clean before this documentation operation |
| Node / npm | v22.14.0 / 11.7.0 |
| Docker | backend `cbd5bb603f65`, frontend `10f00d300047`, redis `df68692fadf1`, mysql `6622d8c632c9`, grafana `dbb44c7528f2`, prometheus `5249ae03b7d9` — all up, four healthy |
| DB | `courtzon_v3` @ `127.0.0.1:3307` (container `courtzon-mysql`) — **local development database** on a persistent Docker volume, **not** an isolated or disposable test environment; used by the test suites under Amendment A1. Same database **name** as Live (`courtzon_v3`), different instance. See §22 |
| Redis | `127.0.0.1:6379` |
| Local backend mode | `NODE_ENV=production`, `RELAX_RATE_LIMIT=false`, `PAYMENT_GATEWAY_PROVIDER=paymob`, `PAYMOB_SANDBOX=true` |
| Browser tooling | Playwright 1.60.0, Chromium 1223 installed |
| Lockfiles | 3 × `lockfileVersion: 3`, all resolved from `registry.npmjs.org` |

## 3. Checklist — Phase 1 (10/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P1-01 | Record Git baseline | **DONE** | Plan §9; this file §2. HEAD/origin/branch/status captured. |
| P1-02 | Record Docker baseline | **DONE** | Six container IDs/status recorded (§2), unchanged during audits. |
| P1-03 | Record runtime/tooling baseline | **DONE** | Node 22.14.0, npm 11.7.0, Playwright 1.60/Chromium 1223, Vitest 4. |
| P1-04 | Define rollback strategy | **DONE** | Plan §9.1: no history rewrite; code revert-commit model; "disposable-data decision" is historical shorthand for the Amendment A1 cleanup decision — it does **not** mean `courtzon_v3` is a separate test database or that its data is freely deletable (see §22.7); no truncation during tests. |
| P1-05 | Inspect test setup/cleanup scripts | **DONE** | Audited `e2e/helpers/database.ts`, `vitest.integration.setup.ts`, `global-setup.ts`, seed scripts, integration inventory (131 persistent / 32 container-based specs; 14 use the shared helper, 18 direct `GenericContainer`), E2E fixtures/scenarios, no E2E teardown. |
| P1-06 | Design existing-DB safety model | **DONE** | Plan §10 + Amendment A1: `courtzon_v3` only, exact target pinning, deferred explicit cleanup, marker guidance. |
| P1-07 | Verify explicit target on all test paths | **DONE** | `e2e/helpers/database.ts::connect()` asserts approved target before opening a pool; `vitest.integration.setup.ts` asserts at startup; 14/14 guard tests pass. |
| P1-08 | Remove silent wrong-instance defaults | **DONE** | Seed defaults moved from host-XAMPP `3306` to local Docker `3307` (`scripts/seed.sh`, `backend/scripts/seed.js`). Integration defaults unchanged and validated. |
| P1-09 | Enforce deferred, explicit destructive cleanup | **DONE** | `e2e/helpers/cleanup-guard.ts` requires exact DB + fixed confirmation token + non-empty campaign id **before** connecting; `cleanup(authorization)` is deferred. 14/14 focused tests. |
| P1-10 | Document final cleanup + prove no premature path | **DONE** | Final cleanup procedure in Plan §10.5; no test calls `cleanup()`; unused cleanup imports removed from `booking.fixture.ts` and `organisation.fixture.ts`. |

**Phase 1 acceptance:** MET — every test-writing path is pinned to `courtzon_v3` @ `127.0.0.1:3307`, destructive cleanup is deferred/authorized, final cleanup documented, baseline recorded (user-directed Amendment A1).

## 4. Checklist — Phase 2 (10/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P2-01 | Capture `npm audit` inventory | **DONE** | backend 28, frontend 50, root 0 (2026-10-26). |
| P2-02 | Document advisories (severity/range/fix/reachability) | **DONE** | Audit report: 35 high, 40 moderate, 3 low, 0 critical; direct packages mapped with advisory IDs. |
| P2-03 | Backend compatibility matrix | **DONE** | `docs/release/DEPENDENCY_COMPATIBILITY_MATRIX.md`: 7 targets + supporting swagger; registry/list/lockfile evidence; 8-field analysis; staged order; unverified items flagged; no installs. |
| P2-04 | Upgrade backend vulnerable deps | **DONE** | **Stages A + B + C + D complete.** Stage A: fastify 5.12.7, zod 4.6.7, mysql2 3.24.6, find-my-way 9.10.0. Stage B: `@fastify/static` 10.1.7 + `@fastify/swagger-ui` 6.1.2 (`/uploads` + `/docs` verified); `@fastify/swagger` 9.7.0 evaluated and retained. Stage C: `nodemailer` 10.2.1, `@types/nodemailer` removed, 10 mailer tests. Stage D: `sharp` 0.34.5 → **0.35.5**, deprecated `@types/sharp` dev stub removed (bundled conditional types resolved by `tsc`); local libvips 8.18.7; sharp-processor **7 → 10** tests. Build PASS after every stage; no direct vulnerable production target remains. Alpine/musl runtime proof deferred to Phase 9. |
| P2-05 | Verify backend build/tests post-upgrade | **DONE** | Build **PASS** after Stages A–D; Stage A integration **40/40 PASS** (payment, payment-reference-id, upload RBAC, coach profile); focused unit **70/70 PASS**; timeout pair 36/36; 6 date failures confirmed pre-existing. Stage B **24/24** integration + **77/77** regression. Stage C **10/10** mailer + **36/36** regression. Stage D **18/18** sharp/brand-image unit + **15/15** upload RBAC integration. Audit at Stage A close: prod 10 / full 24; after Stage D: prod **6** / full **20**. Integration global teardown no longer deletes data. |
| P2-06 | Frontend compatibility matrix | **DONE** | `DEPENDENCY_COMPATIBILITY_MATRIX.md` §10 (analysis only, no install). Installed → target: axios 1.16.1→1.20.0, zod 4.4.3→4.6.7, react-router-dom 7.15.1→7.18.4, all five `@tiptap/*` 3.23.5→3.32.0, postcss 8.5.14→8.5.31, vite 8.0.13→8.3.5 — all **same-major, no breaking**. Peers/engines verified (Node 22.14.0; react 19; plugin-react/vitest/pwa all accept Vite 8). Usage mapped: axios in 3 files (`services/api.ts` interceptors/refresh/FormData), zod in 10 files (basic APIs), router in 225 files (declarative `<BrowserRouter>`, no data-router/RSC), **tiptap imported nowhere and absent from `dist`**. `vite-plugin-pwa` classified **devDependency** (config-only import; `workbox-window` bundled into `dist`; Docker builder installs dev deps). Audit baseline: prod **46**, full **50**. |
| P2-07 | Upgrade frontend vulnerable deps | **DONE** | `vite-plugin-pwa` moved to **devDependencies** (1.3.0 preserved); upgraded axios **1.16.1→1.20.0**, zod **4.4.3→4.6.7**, react-router-dom **7.15.1→7.18.4**, postcss **8.5.14→8.5.31**, vite **8.0.13→8.3.5**, all five `@tiptap/*` **3.23.5→3.32.0** (one copy of core/pm/extensions). Tiptap exact-peer `ERESOLVE` resolved by uninstall+reinstall (no `--force`/`--legacy-peer-deps`). New `src/services/api.test.ts` **11/11 PASS**. Build **PASS**; `dist/sw.js` 44.7 KB + `workbox-5b3f2944.js` + `manifest.webmanifest` present; notification handlers injected; CSS byte-identical (98.4 KB); tiptap/ProseMirror **absent** from `dist`; prod tree no longer contains vite/postcss/pwa/workbox. Audit: prod **46 → 2**, full **50 → 12**. |
| P2-08 | Verify frontend build/tests post-upgrade | **DONE** | Build **PASS** (P2-07, `tsc -b` re-run clean). Focused: nav parity **98/98** (fixtures reconciled — org Membership section + player My Memberships added to the legacy builders; authoritative counts 46 org ids / 39 id→key, 21 player ids / 15 key maps), `OrgSubscriptionPage` **10/10** (date-relative fixture), `TournamentCreatePage` **46/46** after removing the `walkTo` overshoot (no global timeout change). Full suite **1356/1356 (134/134 files) PASS twice consecutively** (97 s each). No upgrade regression; no assertion weakened or skipped. |
| P2-09 | Security-control review | **DONE** | Reviewed auth/session cookies, brute force (5/15m/30m), RBAC (754 `requirePermission`), upload magic bytes, Paymob HMAC, helmet/CSP/CORS, rate limit, `trustProxy`, DB root user, docs exposure. |
| P2-10 | Re-audit + record accepted risks | **DONE** | In-range lockfile updates: `follow-redirects` **1.16.0→1.16.2** (axios `^1.16.0`), `socket.io-parser` **4.2.6→4.2.7** (`socket.io-client ~4.2.4`) — no manifest change, no `--force`/`--legacy-peer-deps`, single copies, `npm ls` clean. Audits (2026-10-26): frontend prod **0** / full **10**; backend prod **6** / full **20**; root **0**. De-duplicated: **25** unique full packages (5 shared), **79** package+GHSA pairs (78 GHSA), prod **23 advisories** in **6** packages. Remaining risks documented with in-range fixes (B13 backend prod transitives, B14 frontend dev-only); Alpine/Docker proof deferred to Phase 9. |

**Phase 2 acceptance:** **MET** (2026-10-26) — relevant security findings are fixed or explicitly
documented; builds and affected tests pass (frontend 1356/1356, backend build PASS + focused 20/20).
Explicit deferrals: Alpine/musl runtime proof and Docker image verification → **Phase 9**;
backend production transitives and frontend dev-only advisories → B13/B14 with in-range, non-breaking
fixes recorded. Phase 2 is **not** claimed as fully runtime-verified until Phase 9 completes.

## 5. Checklist — Phase 3 (10/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P3-01 | Inventory rules-of-hooks | **DONE** | 67 findings / 10 files; 42 from early-return gates; 25 loop hooks in `useRealtimeCacheUpdates.ts`. |
| P3-02 | Fix `OrgAccountingRecordsPage` gate | **DONE** | Root cause: `if (!can('org.accounting.view')) return null;` sat after 4 hooks and before 13 more (9 `useState` + 2 `useQuery` + `useMemo` + `useMutation`), so a runtime permission change rendered a different hook count. Fix: permission is now a plain `canView` value; the gate moved **after every hook**; both queries use `enabled: canView && …` so unauthorised users still trigger no requests, and the `<Can>` wrapper remains. New regression tests (revoked-while-mounted, granted-after-denied) count the two query hooks via a wrapped `useQuery`; both fail on the old code (0 hook calls) and pass now. Focused **16/16**, accounting set **47/47**, full suite **1358/1358**, `tsc -b` clean. |
| P3-03 | Fix remaining gates + MessagesPage | **DONE** | Verified all 8 candidates were still defective (early return before later hooks): AccountingDashboardPage:28, FinanceDashboardPage:13, FinancialOpsDashboard:8, LedgerViewerPage:19, ReportCenterPage:16, BookingSettlementPage:69, UnifiedSettlementListPage:30, MessagesPage:296 (the last returned mid-render before the promote/demote `useMutation` hooks). Same fix pattern: `canView` value + `enabled` guards on every query + gate after the last hook; RBAC/loading/error/empty behaviour unchanged. Regression tests added (5 pages in `finance/permissionHookOrder.test.tsx`, Messages equivalent, +1 each in the settlement suites) and proven to fail on the pre-fix code (0 query-hook calls / 16 vs 18 mutations). Focused **51/51** (8 files), `tsc -b` clean, full suite **1367/1367**, repo-wide `react-hooks/rules-of-hooks` now **25**, all in `useRealtimeCacheUpdates.ts` (P3-04). |
| P3-04 | Refactor `useSocketEvent` loops | **DONE** | Added `useSocketEvents(eventTypes, handler)` to `useSocket.ts`: one effect subscribes the whole list, handler kept in a ref (latest closure, no resubscribe churn), full cleanup on unmount. Replaced **25** in-loop `useSocketEvent` calls in `useRealtimeCacheUpdates.ts` with **25** top-level `useSocketEvents` calls backed by module-level event-list constants (membership/order unchanged; the `TOURNAMENT_REALTIME_EVENTS` handler still receives the event name for standings/bracket selection). Updated both realtime test mocks. New `useSocketEvents.test.tsx` (**8/8**): per-event subscribe + payload event name, no resubscribe on re-render, add/remove list transition with no stale subscriptions, unmount cleanup, latest-handler semantics, plus real-hook stability/shared-event/cleanup checks. `rules-of-hooks`: **25 → 0 repo-wide**; tsc clean; realtime **84/84**; full suite **1375/1375**. |
| P3-05 | Permission-based route guards | **DONE** | **Root cause:** `ProtectedRoute`/`AdminRoute` in `App.tsx` derived platform access from a hardcoded role-string list, so access ignored granted permissions; the aliases `super-admin`/`admin` do not exist as `roles` slugs. **Fix:** guards extracted to `src/app/routes/RouteGuards.tsx`; predicate `hasPlatformAdminAccess(can)` = `dashboard.view` (the key mapped to `/admin` in `adminRoutePermissions.ts`) **or** `platform.admin` (mirrors the backend `adminGuard`). `AdminRoute` denies with an explicit **Access denied** surface (no redirect loop); `ProtectedRoute` skips the `/app`→`/admin` bounce without the permission; Navbar uses the same predicate; `AdminLayout` keeps per-section `getAdminRoutePermission` checks. **No new permission key, no registry sync, no default grants.** DB-verified: `dashboard.view` → super_admin, master-admin, accountant, auditor, content-manager, event-manager, finance-manager, read-only-admin; `platform.admin` → super_admin. **Documented delta (B16):** the five non-legacy platform roles now pass the coarse gate because they already hold `dashboard.view` + per-route admin keys; player/org/coach/referee access is unchanged. New `routeGuards.test.tsx` **18/18** (role-string-only denied, permission-only allowed, revoke/grant while mounted, unauthenticated → login, `/notifications` + `/org` exemptions, no `/app`↔`/admin` loop); focused **30/30** (4 files); `tsc -b` clean; full **1393/1393**; `rules-of-hooks` **0**. |
| P3-06 | Triage other react-hooks findings | **DONE** | **Baseline re-measured, not assumed:** `set-state-in-effect` **57**, `refs` **37**, `purity` **10**, `static-components` **8** (**3,437** total findings). **Fixed four defect classes:** (1) leftover debug instrumentation removed — `ProductCategoriesPage`/`TagsPage`/`BrandsPage` (`Math.random`-in-render, render-count ref writes, per-render `console.warn`) and `BookingConfirmationPage`/`usePaymentConfirm` (`[TRACE]` render logs + `Date.now` refs); (2) render-time ref reads replaced — `App.tsx` pendingReload → lazy `useState`, latest-callback refs in `LoginSplash`/`useDetectedCountry`/`PaymobPixelCard` moved into effects, payment IDs in the org/seller registration pages + `SubscriptionRequestModal` read from existing `paymentInfo` state, and `UnifiedSettlementCreatePage` uses a `submitting` state mirror while keeping the synchronous ref double-submit guard; (3) `FinanceDashboardPage` KPI moved to module scope; (4) `ProductCardImage` retry cache-buster no longer calls `Date.now`. **After:** `refs` **37 → 0**, `static-components` **8 → 0**, `purity` **10 → 3**, `set-state-in-effect` **57 → 54**, `exhaustive-deps` **29 → 26**; total **3,437 → 3,377 (−60)**. Remaining 54 `set-state-in-effect` are intentional sync patterns (editable form/server drafts, pagination resets, request lifecycles, browser/socket subscriptions) — sampled and classified; the 3 remaining `purity` findings are `Date.now()` in subscription-expiry display (needs a shared clock abstraction, deferred as **B17**). No suppressions or config changes. **B15 retained** with DB evidence (accountant holds none of the deny-listed route permissions today — redundant defence-in-depth, kept against future grant drift). New `InstallPrompt.test.tsx` **5/5** locks derived banner visibility. Focused **57/57** (9 files), `tsc -b` clean, full **1398/1398**, `rules-of-hooks` **0**. |
| P3-07 | Lint baseline + CI gate | **DONE** | Confirmed the configured command `npx eslint .` = **3,377** findings (**3,295** errors, **82** warnings) across **706** files; 3 non-rule warnings are pre-existing unused `eslint-disable` directives. ESLint 10 bulk suppressions were evaluated and rejected for the gate: `--suppress-all` covers only the 3,295 errors (55 KB `eslint-suppressions.json`), leaving all 82 warnings and 3 no-rule warnings ungated. Added `frontend/scripts/lint-baseline.mjs` + committed `frontend/lint-baseline.json`: exact per-file/rule/severity counts, full linted-file inventory, and `eslint-disable` directive counts for TS/TSX. The gate fails on new/increased findings, new files with findings, disappeared findings (deliberate baseline update required), removed/ignored baseline files, added/removed suppression directives, and error↔warning severity changes; new clean files pass. Wired `npm run lint:gate` into `.github/workflows/lint.yml` after `tsc`. Normal `npm run lint` is unchanged (`eslint .`, still exits 1 with the documented 3,377). New `lint:gate:selftest` **6/6 PASS** (unchanged passes; existing-file violation fails; new-file violation fails; new clean file passes; removed/ignored baseline file fails; new `eslint-disable` fails) with full cleanup. `tsc -b` clean, full suite **1398/1398**. **B4 partially resolved** (ESLint CI gate now real; secret/audit gates remain P7-04/P7-05). |
| P3-08 | Incremental TS strictness plan | **DONE** | Measurement-only; **no flag or config enabled/changed**. TS **6.0.3** (both trees), Node **22.14.0**. **Premise corrected:** TS 6 enables `strict` by default, so the frontend baseline is already strict (0 errors; `--strict` adds 0; `--strict false` removes probe errors) and the backend has explicit `strict: true`. Also found frontend `npx tsc --noEmit` (used by `lint.yml`) checks **0 files** because the root config is references-only; the real check is `tsc -b` (0 errors). Confirmed beyond-strict error counts (frontend / backend): `noUncheckedIndexedAccess` **304 / 764**, `exactOptionalPropertyTypes` **140 / 761**, `noPropertyAccessFromIndexSignature` **332 / 2,234**, `noImplicitOverride` **3 / 0**, `noImplicitReturns` **1 / 1**, `noUnusedLocals` already on / **196**, `noUnusedParameters` already on / **105**, `allowUnreachableCode=false` **0 / 1**, `allowUnusedLabels=false` **0 / 0**, `noFallthroughCasesInSwitch` already on / **0**. Combined big flags: frontend **455** (205 in test files / 250 source), backend **1,528**; Stage-1 bundle frontend **4** / backend **2**; backend unused bundle **301**. Proposed order: pin `strict` + fix the frontend CI type-check → Stage-1 mechanical flags → backend unused cleanup → `exactOptionalPropertyTypes` → `noUncheckedIndexedAccess` → defer `noPropertyAccessFromIndexSignature`. Full tables/root causes in §17; ESLint gate untouched. **Additional checks (independently re-verified after the interrupted session):** `allowUnusedLabels=false` **0 / 0**; `skipLibCheck=false` **7 / 0** — all seven frontend errors are `@dnd-kit/*` `.d.ts` TS2503 (`Cannot find namespace 'JSX'`, React 19), not project code; explicit `any` (ESLint `@typescript-eslint/no-explicit-any`, invisible to every TS flag) **3,163** (**2,594** source / **569** tests). |
| P3-09 | Regression tests per fixed defect | **DONE** | Built the defect→test map for **17** P3-02…P3-07 defects (full matrix in **§5B**): **43** Vitest regression tests across **9** files (2 + 5 + 2 + 1 + 1 + 8 + 18 + 5 + 1) plus **6** ESLint-gate self-test scenarios. **Pre-fix failure proven for 12 / 17 defects** — 11 by scoped mutation (7 runs: org 2 failed, five finance pages 5, Messages 2, BookingSettlement 1, UnifiedSettlementList 1, role-string guard 7, ProductCardImage 1) plus the lint-gate self-test (#17); every mutated file was restored byte-exactly (SHA-256 verified, marker scan clean). **1 new test added** (`ProductCardImage.test.tsx`) for the previously untested P3-06 `Date.now()` cache-buster — it fails on the pre-fix line and passes now. **5 defects documented as not safely demonstrable** (P3-04 loop hooks, P3-06 debug instrumentation, render-time ref reads, KPI hoist, InstallPrompt) — **B23**. Verification: targeted **65 / 65** (9 files), `tsc -b --force` **exit 0**, `lint:gate` **PASS** (707 files / 3,377 findings), gate self-test **6 / 6**, full suite **1399 / 1399** (140/140 files, 103.15 s). |
| P3-10 | Re-verify affected flows | **DONE** | Verified every P3-02/P3-03 path plus admin navigation, the accountant deny-list and the card-payment flows — matrix in **§5C** (22 rows; role/permission, action, expected vs actual, command, evidence class). **Critical regression found and fixed:** the P3-06 purity change gated the card-payment fallback poller on `paymentInfo?.paymentId`, but `handlePaymentComplete` clears `paymentInfo` before polling → the "Confirming payment…" poller never mounted in `SubscriptionRequestModal`, `OrganizationRegisterPage` and `SellerRegisterPage`. New behavioural test failed before the fix (`Unable to find [data-testid="payment-poller"]`) and passes now; the poller id is held in state again. Also closed both **B23** gaps: Navbar admin-link mirror (**5/5**, 3 fail under the legacy role-string mutation) and the payment-id wiring (**2** behavioural + **3** source-guard tests). Verification: focused **108/108** (14 files), `tsc -b --force` **exit 0**, `lint:gate` **PASS** (711 files / 3,377 findings), gate self-test **6/6**, full suite **1414/1414** (144/144 files). **Phase 3 acceptance MET.** |

**Phase 3 acceptance:** **MET (2026-10-27).** All ten items are `DONE` with executed evidence:
`rules-of-hooks` **0** repo-wide (9 conditional page gates + 25 loop subscriptions removed), admin access is
permission-driven (route guard **18/18**, AdminLayout **5/5**, Navbar mirror **5/5**), the remaining
ref/purity/static defects are remediated (**refs 0**, **static-components 0**, **purity 3**), the ESLint
baseline gate is fail-closed (**6/6** self-test; 711 files / 3,377 findings unchanged), the strictness plan
is measured (§17), every fix is mapped to a regression test with pre-fix evidence for 12/17 (§5B), and the
affected finance/settlement/messaging access paths were re-verified with one critical payment-polling
regression found and fixed (§5C). Full suite **1414/1414** (144/144 files), `tsc -b --force` exit 0.

Classified and tracked, **not** open defects: **B16** (P3-05 permission delta), **B17** (54 intentional
`set-state-in-effect`, 3 `purity`), **B18** (baseline governance), **B23** (remaining static-only evidence
for P3-04/P3-06), **B24** (route/page/nav permission-key drift — deny-safe). Infrastructure/CI gaps routed
to Phase 7: **B19** (frontend CI `tsc --noEmit` is a no-op; backend tests untyped), **B21** (3,163 explicit
`any`, no type-aware lint), **B22** (`@dnd-kit` blocks `skipLibCheck:false`). No critical frontend defect
remains open.

## 5B. P3-09 — defect-to-test regression map (2026-10-27)

Built from the **actual working-tree diff** (`git diff`), the current tests, and the recorded evidence —
not from the completion notes alone. "Fail-before" means the regression test was executed against a
minimal, temporary re-insertion of the original defective statement; every mutation was reverted from a
byte-exact backup and verified by SHA-256 (no `git checkout`, no broad revert, no unrelated file touched).

### 5B.1 Matrix — 17 mapped defects

| # | Defect / changed behaviour | Source | Regression test and assertion | Fail-before |
|---|---|---|---|---|
| 1 | Permission gate sat **before 13 hooks**; a runtime permission change altered the hook count | `pages/org/OrgAccountingRecordsPage.tsx` | `OrgAccountingRecordsPage.test.tsx` (16; **2 new**): denied render still calls both `useQuery` hooks, revoked-while-mounted does not throw, granted-after-denied renders | **YES** — 2 failed / 14 passed |
| 2 | Gate before `useQuery` (accounting dashboard) | `pages/admin/accounting/AccountingDashboardPage.tsx` | `finance/permissionHookOrder.test.tsx`: denied render runs the hooks, heading hidden, **no API call**, grant renders it | **YES** — 5 failed (rows 2–6 together) |
| 3 | Gate before 4 `useQuery` hooks | `pages/admin/finance/FinanceDashboardPage.tsx` | same file | **YES** |
| 4 | Gate before 3 `useQuery` hooks | `pages/admin/finance/FinancialOpsDashboard.tsx` | same file | **YES** |
| 5 | Gate before `useQuery` + state | `pages/admin/finance/LedgerViewerPage.tsx` | same file | **YES** |
| 6 | Gate before 4 `useQuery` hooks | `pages/admin/finance/ReportCenterPage.tsx` | same file | **YES** |
| 7 | **Mid-render** permission return before the promote/demote `useMutation` hooks | `pages/community/MessagesPage.tsx` | `MessagesPage.permissionHookOrder.test.tsx` (2): equal mutation-hook count granted vs denied; grant-while-mounted removes the denial | **YES** — 2 failed |
| 8 | Gate before 2 `useQuery` hooks | `pages/admin/settlements/BookingSettlementPage.tsx` | `BookingSettlementPage.test.tsx` (+1): `useQuery` ≥ 2 on the denied render, no request | **YES** — 1 failed |
| 9 | Gate before `useQuery` | `pages/admin/settlements/UnifiedSettlementListPage.tsx` | `UnifiedSettlementListPage.test.tsx` (+1): `useQuery` ≥ 1, UI hidden, no request | **YES** — 1 failed |
| 10 | **25** `useSocketEvent` calls inside `for` loops (invalid hook usage) | `realtime/useRealtimeCacheUpdates.ts`, `realtime/useSocket.ts` (`useSocketEvents`) | `useSocketEvents.test.tsx` (8): subscribe-once-per-event, no resubscribe on re-render, list add/remove teardown, unmount cleanup, latest-handler semantics, real hook 100+ subs with shared-event delivery | **NO — limitation (B23)** |
| 11 | Hardcoded role strings (`super-admin`/`admin`/`accountant`…) decided admin access | `App.tsx` (removed), `app/routes/RouteGuards.tsx`, `permissions/platformAccess.ts` | `routeGuards.test.tsx` (18): legacy role strings **denied**, permission-only **allowed**, `platform.admin` fallback, wildcard, revoke/grant while mounted, `/notifications` + `/org` exemptions, no `/app`↔`/admin` loop, key alignment | **YES** — role-string mutation: 7 failed / 11 passed |
| 12 | Debug instrumentation in render: `Math.random` refs, render counters, per-render `console.warn`, `[TRACE]` logs | `BrandsPage`, `TagsPage`, `ProductCategoriesPage`, `BookingConfirmationPage`, `usePaymentConfirm` | none dedicated — behaviour-preserving removal; full suite + lint deltas | **NO — no behaviour change (B23)** |
| 13 | Render-time ref writes/reads (latest-callback and payment-id refs) | `App`, `LoginSplash`, `useDetectedCountry`, `PaymobPixelCard`, org/seller registration, `SubscriptionRequestModal`, `UnifiedSettlementCreatePage` | existing suites: `LoginSplash` 4, `CommandPalette` 5, `UnifiedSettlementCreatePage` 3, `InstallPrompt` 5 | **NO — behaviour-preserving (B23)** |
| 14 | Component declared inside the page render (`KPI`) — remounted subtree | `pages/admin/finance/FinanceDashboardPage.tsx` | `permissionHookOrder.test.tsx` renders the page (heading + hooks) | **NO — structure-only (B23)** |
| 15 | `InstallPrompt` visibility copied into state from an effect | `components/InstallPrompt.tsx` | `InstallPrompt.test.tsx` (5): hidden before the event, shown on landing, hidden after dismiss/install, hidden off-landing | **NO — behaviour intentionally identical; old code passes these too (B23)** |
| 16 | `Date.now()` cache-buster inside `useMemo` (`react-hooks/purity`, non-deterministic URL) | `components/marketplace/ProductCardImage.tsx` | **new** `ProductCardImage.test.tsx` (1): retry URL is exactly `?cz_retry=1` (no timestamp), second failure renders the placeholder | **YES** — pre-fix line: 1 failed / 0 passed |
| 17 | No lint regression gate (findings could grow silently) | `scripts/lint-baseline.mjs`, `lint-baseline.json`, `.github/workflows/lint.yml` | `lint-gate-selftest.mjs` (**6 scenarios**): unchanged pass, new/increased finding fail, new-file violation fail, new clean file pass, coverage-loss fail, new suppression fail | **YES** — each scenario mutates a temp copy and asserts the gate exit code |
| — | P3-08 was measurement/planning only — no runtime behaviour changed | — | not applicable | n/a |

### 5B.2 Counts

| Metric | Value |
|---|---|
| Defects mapped | **17** (+ P3-08 recorded as no-code-change) |
| Regression tests in the map | **43** Vitest tests across **9** files, + **6** gate self-test scenarios = **49** |
| Newly added by P3-09 | **1** test (`ProductCardImage.test.tsx`, 1 case) |
| Proven to fail against the pre-fix behaviour | **12 / 17 defects** (11 via 7 mutation runs + the gate self-test) |
| Documented as not safely demonstrable | **5 / 17** (B23) |
| Targeted suite now | **65 / 65 PASS** (9 files) |
| Full suite now | **1399 / 1399 PASS** (140/140 files) |

### 5B.3 Gaps and limitations (B23)

1. **P3-04** — the pre-fix implementation is a 433-line loop version. Reverting it (even temporarily) is a
   broad reversion of production code and was refused. Evidence instead: the deleted `for (…) useSocketEvent(…)`
   lines are visible in `git diff`; `react-hooks/rules-of-hooks` went **25 → 0** repo-wide; the new test's
   list-change case cannot exist under the loop version (the hook count would change with the list).
2. **P3-06 ref/purity/static-component fixes** — by design they preserve observable behaviour, so no test
   can fail-before/pass-after without reintroducing the lint defect. Covered indirectly by the full suite
   and by the lint deltas (`refs` 37→0, `static-components` 8→0, `purity` 10→3).
3. **`InstallPrompt`** — the test locks the visibility rules but passes against the old implementation too;
   it is a regression guard, not a fail-before proof.
4. **No dedicated test** for the `Navbar` admin-link mirror (the `Navbar` component is private to
   `App.tsx`; covered only by full-App redirect specs) and for the registration/subscription payment-id
   switch (equivalent value source, covered by existing page suites). Not worth new brittle harnesses now;
   revisit in P6/P8.

### 5B.4 Verification commands actually run

```bash
cd frontend
npx vitest run <9 mapped test files>          # 65/65 PASS
npx vitest run                                # 1399/1399 PASS (140 files)
npx tsc -b --force                            # exit 0
npm run lint:gate                             # PASS — 707 files / 3,377 findings
npm run lint:gate:selftest                    # 6/6 PASS
npx eslint src/realtime/useRealtimeCacheUpdates.ts src/realtime/useSocket.ts   # rules-of-hooks: 0
```


## 5C. P3-10 — finance / settlement / messaging access-path verification (2026-10-27)

Every row was checked against the **current source** and re-run in this session. Evidence classes:
**A** = automated test, **S** = source inspection, **L** = static analysis (ESLint/tsc).

### 5C.1 Verification matrix (22 rows)

| # | Path / component | Role + required permission | Action / navigation | Expected | Actual (tested / observed) | Command & result | Class |
|---|---|---|---|---|---|---|---|
| 1 | `/org/:orgId/accounting/records` — `OrgAccountingRecordsPage` | Org staff + `org.accounting.view` (nav `nav.org.accounting-records`) | Open page, load journal entries | Records render; **2** queries enabled | Renders; both queries run; no hook-order change | `npx vitest run src/pages/org/OrgAccountingRecordsPage.test.tsx` → **16/16** | A |
| 2 | same | Org user **without** `org.accounting.view` | Mount denied | Nothing rendered; **zero** requests | `api.get` never called; queries `enabled: false` | same run | A |
| 3 | same | Permission **revoked while mounted** | Re-render | No hook-count crash; UI hides | No throw; 2 hooks still called; UI hidden | same run | A |
| 4 | same | Permission **granted after denial** | Re-render | Page appears; queries run | Renders records; requests fire | same run | A |
| 5 | `/admin/accounting/dashboard` — `AccountingDashboardPage` | Platform role + `accounting.dashboard` (route key `sidebar.accounting`; nav `sidebar.accounting-dashboard`) | Open | Renders stats; denied → hidden + no request; grant → renders | All three behaviours pass | `npx vitest run src/pages/admin/finance/permissionHookOrder.test.tsx` → **5/5** | A |
| 6 | `/admin/finance` — `FinanceDashboardPage` | `sidebar.finance-dashboard` (route key `financial.view`) | Open | 4 queries gated; heading hidden when denied | Passes (same file) | same run | A |
| 7 | `/admin/financial-ops` — `FinancialOpsDashboard` | `sidebar.finance-transactions` (route key `financial.view`) | Open | 3 queries gated; skeleton preserved | Passes (same file) | same run | A |
| 8 | `/admin/finance/ledger` — `LedgerViewerPage` | `sidebar.finance-ledger` (route key `financial.view`) | Open, empty result | Query gated; `SkeletonRow` loading + "No ledger entries found." empty state preserved | Diff touches only the gate/`enabled`; states intact | same run + source | A + S |
| 9 | `/admin/finance/reports` — `ReportCenterPage` | `sidebar.finance-reports` (route key `reports.view`) | Switch tabs | Per-tab `enabled` still ANDed with `canView` | `canView && (tab === …)` in all four queries | same run + source | A + S |
| 10 | `/admin/settlements/bookings` — `BookingSettlementPage` | `settlements.view` (nav `sidebar.settlements-bookings`) | Open | 2 queries gated; denied hidden; no request | Passes; `useQuery` ≥ 2 on denied render | `npx vitest run …BookingSettlementPage.test.tsx` → **7/7** | A |
| 11 | `/admin/unified-settlements` — `UnifiedSettlementListPage` | `settlements.view` (nav `sidebar.settlements`) | Open list | Query gated; "Loading..." + "No settlements found." rows preserved | Passes; query runs disabled | `…UnifiedSettlementListPage.test.tsx` → **3/3** | A + S |
| 12 | `/admin/unified-settlements/new` — create page | `settlements.view` (route) + `settlements.pay` (action) | Create / pay | Route gate + action keys unchanged | Passes | `…UnifiedSettlementCreatePage.test.tsx` → **14/14** | A |
| 13 | `/admin/unified-settlements/:id` — detail page | `settlements.view` (route) | Open detail | Route gate unchanged; no page-level gate added | Passes | `…UnifiedSettlementDetailPage.test.tsx` → **13/13** | A |
| 14 | `/messages` — `MessagesPage` | `community.chat.view` **and** flag `community.chat_enabled` (route `FeatureFlagGuard`, nav `Can`) | Open / deny / grant | Denied → message + zero requests; grant while mounted renders; hook count stable | 7 queries carry `enabled: … can('community.chat.view')`; **2/2** | `…MessagesPage.permissionHookOrder.test.tsx` → **2/2** | A + S |
| 15 | Navbar `/admin` link (private to `App.tsx`) | `dashboard.view` **or** `platform.admin` | Visibility on consumer routes | Shown for permission holders, hidden for legacy role strings / players; reacts while mounted | **5/5**; under the legacy role-string mutation **3 fail** (byte-exact restore verified) | `src/app/layouts/NavbarAdminLink.test.tsx` → **5/5** | A |
| 16 | `AdminLayout` per-section gate | mapped route key (`users.view`, `financial.view`, …) | Navigate `/admin/*` | Outlet only with the key; sidebar stays mounted | **5/5** | `src/app/layouts/AdminLayout.access.test.tsx` → **5/5** | A |
| 17 | Accountant deny-list (B15) | role `accountant` (+ key) | `/admin/users` vs `/admin/finance` | Privileged section denied even with the key; finance section allowed | Denied / allowed as designed | same run (2 cases) | A |
| 18 | Coarse `/admin` guard | `dashboard.view` / `platform.admin` / `*` | Enter `/admin` | Allow with key, deny legacy role strings, no redirect loop | **18/18** | `src/permissions/routeGuards.test.tsx` → **18/18** | A |
| 19 | `AdminSidebar` / `OrgSidebar` entries | per-item `permissionKey` (registry) | Menu visibility | Items filtered by key, not role strings | `Can` wrappers + `permissionKey` present for every finance/settlement/accounting item | source inspection | S |
| 20 | Card payment fallback poller — `SubscriptionRequestModal` | Org admin + `org.subscription.pay` | Pay by card → confirm not immediate | "Confirming payment…" poller mounts for the created payment id | **Failed before the fix** (`Unable to find [data-testid="payment-poller"]`); **2/2** after | `…SubscriptionRequestModal.paymentPolling.test.tsx` → **2/2** | A |
| 21 | Card payment fallback poller — `OrganizationRegisterPage`, `SellerRegisterPage` | Public visitor | Same card flow | Poller wired to a payment id that survives closing the card modal | Both sources assert the state-based wiring | `src/components/payment/paymentPollerWiring.test.ts` → **3/3** | A (source guard) + S |
| 22 | P3-04 / P3-06 invariants | — | — | No loop hooks, no render-time ref reads, no in-render components | `rules-of-hooks` **0**, `refs` **0**, `static-components` **0**, `purity` **3**, `set-state-in-effect` **54** (B17) | `npx eslint . --format json` | L |

### 5C.2 Critical regression found and fixed in P3-10

- **Symptom:** after a card payment that the confirm endpoint could not settle immediately, the
  "Confirming payment…" poller never appeared, so the client never completed the fallback poll (up to 90 s)
  and the user got no confirmation/timeout feedback. Affected **all three** card flows: subscription
  request, organisation registration, seller registration.
- **Root cause:** P3-06 replaced the render-time `paymentIdRef.current` read with `paymentInfo?.paymentId`,
  but `handlePaymentComplete` clears `paymentInfo` (`setPaymentInfo(null)`) **before** `setPollingPaid(true)`
  — the new condition was always false at polling time. A purity fix that silently disabled a financial
  flow; no test covered it (the P3-09 map had no payment-flow test).
- **Fix:** keep the polling id in component state (`pollingPaymentId`), set it from the event-handler read of
  the ref, reset it on modal reopen / cancel / success, and gate the poller on `pollingPaid && pollingPaymentId > 0`.
  Final behaviour is identical to the pre-P3-06 implementation while keeping the render pure.
- **Proof:** the new behavioural test failed on the P3-06 version (`Unable to find
  [data-testid="payment-poller"]`) and passes after the fix. The registration pages cannot be mounted
  without a brittle multi-step harness, so `paymentPollerWiring.test.ts` guards their identical wiring.
- **Not covered here:** a real Paymob Sandbox card completion (Phase 5 P5-04/P5-05, BLOCKED pending
  configuration approval) — this verification is a mocked-component behavioural test, not a gateway test.

### 5C.3 B23 disposition

| Gap | Disposition |
|---|---|
| Navbar admin-link mirror had no test | **CLOSED** — `NavbarAdminLink.test.tsx` (5 cases, full App); 3 fail under the legacy role-string mutation |
| Payment-id source switch untested | **CLOSED** — behavioural test (2) + wiring guard (3) |
| P3-04 loop hooks not revertible | **REMAINS** — static evidence only (`rules-of-hooks` 25→0; deleted `for (…) useSocketEvent(…)` lines in `git diff`); no broad reversion performed |
| P3-06 behaviour-preserving fixes | **REMAINS** — static evidence (`refs` 0, `static-components` 0, `purity` 3) + full suite; `InstallPrompt` test passes on the old code too |
| Registration flows not behaviour-tested | **PARTIAL** — source guard + type-check/lint; real UI flow belongs to Phase 6 |

### 5C.4 Phase 3 acceptance decision

**MET.** No critical frontend defect remains open: the only one found in this task (dead card-payment
polling) is fixed and covered by a regression test. Remaining findings are classified (B16–B18, B23, B24)
and the CI/typing gaps are routed to Phase 7 (B19, B21, B22).

### 5C.5 Commands actually run (this task)

```bash
cd frontend
npx vitest run <14 access-path suites>            # 108/108 PASS
npx vitest run                                    # 1414/1414 PASS (144 files, 94.43 s)
npx tsc -b --force                                # exit 0
npm run lint:gate                                 # PASS — 711 files / 3,377 findings
npm run lint:gate:selftest                        # 6/6 PASS
npx eslint . --format json                        # rules-of-hooks 0, refs 0, static-components 0, purity 3
```


## 5D. P4-01 — business-rule and test-coverage inventory (Phase 4, 2026-10-27)

Evidence base: current source files, `npx vitest list`, spec-file counts, and targeted greps — not the
completion notes. **No production, test, dependency, DB, `.env`, Docker or config change; no test was
modified or forced.** Class: **A** = automated test, **S** = source inspection, **L** = known limitation.

### 5D.1 Measured test baseline

| Metric | Value | Command |
|---|---:|---|
| Unit spec files (default config) | **308** | `Get-ChildItem src -Recurse -Include *.spec.ts` minus integration |
| Unit test entries | **3,740** | `npx vitest list` (excludes `*.integration.spec.ts`) |
| Integration spec files | **163** | `Get-ChildItem src -Recurse -Include *.integration.spec.ts` |
| All spec files | **471** | — |
| Coverage thresholds | **3 %** statements/branches/functions/lines | `vitest.config.ts` (P7-08 known gap) |
| `requirePermission(...)` call sites | **777** | grep |

| Area | Spec files | Unit tests | Area | Spec files | Unit tests |
|---|---:|---:|---|---:|---:|
| tournaments | 99 | 1,054 | membership | 11 | 68 |
| financial | 44 | 307 | settlement | 11 | 54 |
| academy | 24 | 292 | wallet | 11 | 54 |
| booking | 53 | 286 | payment | 14 | 38 |
| match-result | 13 | 208 | activities | 12 | 36 |
| marketplace | 21 | 205 | scheduling | 7 | 34 |
| notifications | 26 | 201 | auth | 7 | 26 |
| shared (`src/shared`) | — | 161 | hr / reports | 2 / 1 | 14 / 14 |
| realtime (module + `src/realtime`) | 5 + 13 | 117 + 13 | accounting | 13 | 12 unit (+ integration) |
| rbac | 8 | 112 | security / upload | 4 / 2 | 10 / 10 |
| organisations | 21 | 99 | **community** | **0** | **0** |
| match | 9 | 87 | **brute-force** | **0** | **0** |
| `src/tests` | — | 85 | time | 3 | 74 |

### 5D.2 Rule inventory — 45 rules across 8 areas

#### A. Authentication, authorization, tenant isolation (7)

| # | Rule | Authoritative source | Existing tests / assertions | Uncovered edge | Class |
|---|---|---|---|---|---|
| A1 | Every guarded route requires a specific permission key; missing → **403**, unauthenticated → 401 | `src/shared/middleware/auth.middleware.ts:37` `requirePermission` (777 call sites) | RBAC module 112 tests + route-level specs across modules | No global sweep proving **every** mutating route carries a guard | A/S |
| A2 | Platform-admin routes accept `super_admin` role **or** `platform.admin` | `auth.middleware.ts:74` `adminGuard` | Route-level RBAC suites (source usage) | No dedicated guard unit test | S |
| A3 | Org-scoped access = owner **or** platform admin **or** active `user_role_scopes`; org id resolved server-side | `src/shared/middleware/org-access.ts` `canAccessOrganisation`; `route-guard.ts:21` | `org-access.spec.ts` (zero ids / owner / admin / scope / non-scope), settlement isolation integration | Cross-tenant negatives sampled, not exhaustive per org route | A |
| A4 | Session/refresh revocation and device cap | `auth.service.ts` (`revokeAllForUser`, `revokeOldestForUser`, `SESSION_MAX_DEVICES`) + `session.repository.ts` (`is_revoked`) | `auth` 26 tests; frontend `api.test.ts` 11 (401 refresh replay/session clear) | Refresh-token **reuse detection** not separately asserted | A/S |
| A5 | Per-route rate limits (login 10/min, forgot/reset 5/15 min, etc.) | `auth.routes.ts` + rate-limit plugin | `auth-route-rate-limit.spec.ts` (17 cases) | — | A |
| A6 | Brute-force lockout / progressive delay | `src/modules/brute-force/application/brute-force.service.ts` | **none** (module has 0 specs; grep for lockout found only academy row locks) | Entire lockout behaviour | S |
| A7 | Role→permission templates drive granted keys | `scripts/role-permission-templates.mjs` | No automated parity test (P3-05 checked selected grants with DB evidence) | Template vs DB vs registry drift **B24** | S |

#### B. Booking (6)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| B1 | Players may book only inside the branch-local 7-day window (`today … today+6`), DST-safe | `booking/domain/booking-window.policy.ts`; `booking.service.ts` `assertPlayerBookingWindow` | `booking-window.policy.spec.ts` + integration | — | A |
| B2 | Window bypass only with `super_admin` / `admin.bookings.update-status` / `org.bookings.manage` | `booking.service.ts` `canBypassPlayerBookingWindow` | Covered by create-booking integration (source + tests) | No standalone bypass-matrix test | A/S |
| B3 | Availability/conflict: overlapping/duplicate slots rejected under Redis locks + transaction | `booking.service.ts` (`redisLock.acquireAll`, `beginTransaction`), `slot-generator.ts`, `court-reservation.service.ts` | `booking.concurrency.integration.spec.ts`, `create-booking.integration`, `booking.repository.contract.integration` (concurrent inserts) | Lock **expiry/timeout** failure mode not directly asserted | A |
| B4 | Lifecycle `pending → confirmed → completed / no-show / cancelled / expired` with workers | `booking/commands/*`, `booking-expiry.worker.ts`, `booking-auto-complete.worker.ts` | create/confirm/complete/cancel/expire unit + integration + event contracts | — | A |
| B5 | Cancellation compensates or refunds per policy; provider cancel path | `booking.service.ts` `cancelBooking`, `compensateFailedBooking`, `cancelBookingByProvider`; `booking-cancellation-policy` | `cancel-booking.*`, `booking-refund-idempotency.integration` (concurrent refunds collapse to one) | — | A |
| B6 | Recurring series create/cancel/cash/refund accounting | `booking-series.repository.ts`, `recurring-payment.service.ts` | `recurring-pricing.r5a`, `recurring-series-payment.r5b` integration | — | A |

#### C. Payments (6)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| C1 | Charge routing by method (card / wallet / cash) | `payment.service.ts` `charge`, `gateway-factory.ts` | `payment-charge-routing.spec.ts`, `hardening-chargebywallet-reservation.spec.ts` | — | A |
| C2 | Webhook authenticity via gateway HMAC before any state change | `payment.controller.ts`, `payment.service.ts:319`, `paymob-gateway.ts:336` `verifyWebhook` | Integration suites call `handleWebhook(..., 'sig')` with `verifyWebhook` **mocked `true`** | **No negative/forged-signature test** (B5) | S/L |
| C3 | Duplicate charge protection: client `idempotencyKey` + gateway reference | `payment.service.ts` (idempotency block) + `payment.repository` | `payment-reference-id.integration`, `process-payment.hardening.spec` | — | A |
| C4 | Refund crash window + concurrency (no double refund) | `payment.service.ts` `REFUND_RESOLUTION_WINDOW_MS`, refund intent | `hardening-refund-crash-window.integration`, `hardening-group-card-refund-race.integration` | — | A |
| C5 | Confirm/poll/status transitions; terminal states idempotent | `confirmPayment`, `getPaymentStatus`, `FINAL_STATES` | `payment.integration`, `payment-reference-id` S6 (late webhook skipped), P3-10 UI poller tests | Real gateway confirmation (B7) | A |
| C6 | Stale payment expiry | `expireStalePayments`, `expirePayment` | `payment-reference-id` S6 | Scheduled sweeper timing not asserted | A/S |

#### D. Marketplace (6)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| D1 | No oversell: conditional atomic decrement (`quantity >= ?`), variant rollback, restore on cancel/refund | `marketplace.repository.ts:443` `decrementStock` / `:465` `restoreStock`; `marketplace.service.ts:642,1144…` | Restore asserted in `multi-seller-checkout` / `multi-seller-accounting` (repo mocked) | **No test hits the real conditional UPDATE / `Insufficient stock`** | S/A |
| D2 | Order lifecycle + checkout-group fulfilment/failure | `marketplace.service.ts`, `change-order-status`, `order-aggregate` | `change-order-status.spec`, `order-aggregate.spec`, `group-card-refund-wiring.spec` | — | A |
| D3 | Seller must have an **active** subscription at checkout | `marketplace.service.ts:438` (throws `ConflictError`) | All checkout suites **mock** `getCurrentSubscription` → `active` | **No rejection test** (inactive/expired/suspended seller) — B26 | S |
| D4 | Commission/seller economics + settlement split | `commissionService`, `seller-order-economics` | `seller-order-economics.spec`, `multi-seller-accounting.spec` | — | A |
| D5 | Tax persisted per order line | marketplace tax persistence | `marketplace-tax-persistence.integration.spec` | — | A |
| D6 | Complaint holds / refunds / receipt timeout | `marketplace-complaint.service.ts`, workers | `f4-complaint-hold-release`, `f4-receipt-timeout-worker`, `f2-*` | — | A |

#### E. Settlement / gateway clearing (5)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| E1 | Settlement direction + fees + payable computed from entitlements | `settlement/application/unified-settlement-calc.ts` `computeSettlementFinancials` | `unified-settlement-calc.spec.ts` | — | A |
| E2 | Create/pay/cancel settlement; concurrent settlement blocked | `unified-settlement.service.ts` | `unified-settlement.service.spec`, `unified-settlement.concurrency.integration` | — | A |
| E3 | Gateway batch reconciliation: header = sum of ACTIVE lines | `gateway-settlement.reconciliation.ts` | `gateway-settlement.integration`, `gateway-settlement-reversal.integration` | — | A |
| E4 | Org isolation on settlement lists/exports | repository scope filters | `f3-org-scope.spec`, `f3-repo-isolation.spec`, `multi-org-settlement-isolation.spec` | — | A |
| E5 | No double settlement (bounded `LEAST`) | settlement calculation guards | “coach settlement cannot double-settle (bounded by LEAST)” | — | A |

#### F. Subscriptions and membership (4)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| F1 | Org subscription request lifecycle (submit → approve/reject/reopen → activate) | `org-portal.routes.ts:66-71`, `subscription-*` services | `subscription-request.spec`, `subscription-reject-controller.spec`, `subscription-reopen.spec`, `activate-pending-badge.spec` | Gateway-paid activation covered only with mocks | A |
| F2 | Membership plans/benefits P1–P3 + GL posting | `membership.service.ts`, `membership-lifecycle/installment/renewal` | `membership-p1/p2/p3` unit + integration + GL | — | A |
| F3 | Membership refund windows (before/at/after start) | membership refund policy | “BEFORE membership start → ALLOWED”, boundary/after → REJECTED | — | A |
| F4 | Seller/org access requires an active subscription | `current-subscription.service.ts` | `current-subscription` unit tests (status resolution) | Enforcement path untested (see D3) | A/S |

#### G. Accounting (5)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| G1 | Journal must balance (debits = credits) | `accounting.controller.ts:1169` (manual journals) | `org-journal.integration` (accepts balanced, rejects unbalanced), `org-journal-rbac.integration` | — | A |
| G2 | Period handling + year close requires balanced ledger | `year-closing.service.ts:135` `validateLedgerBalance`, period services | `org-periods-yearclose.integration`, `year-close.full.integration` | — | A |
| G3 | Reports/tax scoped to the organisation | accounting report/tax services | `org-reports-scoping.integration`, `tax-*` suites | — | A |
| G4 | GL idempotency/replay + source segregation | `financial` engine | `hardening-accounting-replay.spec`, `accounting-source-segregation.integration` | — | A |
| G5 | Org journal RBAC (own org only, balanced required) | `accounting.routes.ts` + controller | `org-journal-rbac.integration` | — | A |

#### H. Messaging, notifications, realtime (6)

| # | Rule | Source | Tests | Uncovered edge | Class |
|---|---|---|---|---|---|
| H1 | Conversation access: participants only; group admin/creator rules for invite/remove/delete | `community.service.ts:80-176` (`isConversationParticipant`, `ForbiddenError`) | **0 community specs** | All REST authorization rules — **B25** | S |
| H2 | Chat REST requires `community.chat.view/send` + `community.chat_enabled` flag | `community.routes.ts` (`requirePermission`, feature-flag hook) | None at API level; frontend gate tested (P3-10) | 403/flag-off behaviour untested server-side | S |
| H3 | Socket room joins fail closed (booking owner/staff, conversation participant, platform admin) | `src/realtime` room authorization | `src/realtime/__tests__/room-authorization.spec.ts` (owner/staff/unrelated/nonexistent/participant/non-participant/admin) | — | A |
| H4 | Notification dedupe, preferences, quiet hours, templates, dispatch | `notifications` engine + dispatcher | 201 tests (`tournament-notification-dedup*`, `quiet-hours.service`, `notification-preference*`, templates) | — | A |
| H5 | Provider failover + dead-letter retry | `failover.service.ts`, `delivery.repository.ts` (DLQ) | **0 test references** to `failover` / `deadLetter` | Failover chain and DLQ replay — **B27** | S |
| H6 | Realtime cache updates subscribe once per event list, no leaks | `useSocketEvents` (P3-04) | `useSocketEvents.test.tsx` 8 + hub/g11-10 suites + P3-09 map | — | A |

### 5D.3 B24 — permission mapping (route vs page vs nav vs deny-list)

Source: `permissions/adminRoutePermissions.ts`, page gates, `navigation/admin.registry.ts`, `AdminLayout`
deny-list, `scripts/role-permission-templates.mjs`. **No permission or grant was changed.** Role impact is
template-derived; the authoritative DB grant set was **not** re-queried (no Docker/DB operations in this
task) and must be confirmed in the RBAC alignment task.

| Route | Route key (`AdminLayout`) | Page gate | Nav key | Mismatch | Observable effect |
|---|---|---|---|---|---|
| `/admin/finance` | `financial.view` | `sidebar.finance-dashboard` | `sidebar.finance-dashboard` | two different keys | Page key without route key → **Access denied**; route key without page key → **blank page** |
| `/admin/finance/ledger` | `financial.view` | `sidebar.finance-ledger` | `sidebar.finance-ledger` | same class | same |
| `/admin/finance/reports` | `reports.view` | `sidebar.finance-reports` | `sidebar.finance-reports` | same class | same |
| `/admin/financial-ops` | `financial.view` | `sidebar.finance-transactions` | `sidebar.finance-transactions` | same class | same |
| `/admin/accounting/dashboard` | `sidebar.accounting` | `accounting.dashboard` | `sidebar.accounting-dashboard` | **three different keys** | Template roles with `^sidebar\.`/`.+\.view` (auditor, read-only-admin) pass the guard + see the menu but lack `accounting.dashboard` → **blank page**; finance-manager has `accounting.dashboard` but no `sidebar.accounting` → **Access denied** on direct URL |
| `/admin/unified-settlements` | `settlements.view` | `settlements.view` | `sidebar.settlements` | nav key differs | `settlements.view` without `sidebar.settlements` → reachable by URL, **hidden from the menu** |
| `/admin/settlements/bookings` | `settlements.view` | `settlements.view` | `sidebar.settlements-bookings` | nav key differs | accountant holds `settlements.*` but not this nav key → reachable by URL, not in menu |
| `/admin/users` (representative privileged route) | `users.view` | none | `users.view` | deny-list role check | accountant is denied even if it held `users.view` (B15 defence-in-depth, intentionally retained) |
| `/messages` | none (App `ProtectedRoute` + `FeatureFlagGuard`) | `community.chat.view` | `community.chat.view` + flag | route layer has no permission key | page hides + backend 403; no route-level error surface |
| `/org/:orgId/accounting/records` | `orgAccessGuard` (owner/admin/scope) | `org.accounting.view` | `org.accounting.view` | consistent | — |

### 5D.4 Verified risk status (no deferred item treated as done)

| Risk | Verified status |
|---|---|
| **B5** | **PARTIALLY RESOLVED (P5-02/P5-03).** Webhook HMAC positive/negative tests now exist (Intention 20-field, Accept 23-field, 401 paths) but the comparator remains non-timing-safe; upload magic-byte and CORS/header negatives still absent; brute-force service still has **0** tests. Rate-limit negative coverage **does** exist (`auth-route-rate-limit.spec.ts`, 17). |
| **B7 / P5-04** | **SUPERSEDED 2026-10-28 — see §5Q.** P5-04 is recorded `DONE` on **limited, user-confirmed** evidence (Test-mode dashboard, Test-labelled Public/Secret keys, successful Hostinger test). No Sandbox call was executed by the assistant; credential scope and HMAC availability remain unverified. |
| **B13 / B14 / AR-2** | Unchanged: backend prod 6 advisories (in-range fixes), frontend dev-only 10 accepted, Alpine/musl + Docker proof deferred to Phase 9. |
| **B19** | OPEN. Frontend CI `tsc --noEmit` is a no-op (references-only config); backend tests excluded from `tsc`. |
| **B20** | OPEN. Frontend `strict` relies on the TS 6 default; pinning recommended. |
| **B21** | OPEN. 3,163 explicit `any`; ESLint not type-aware. |
| **B22** | OPEN. `@dnd-kit` `.d.ts` blocks frontend `skipLibCheck:false`; backend clean. |
| **B23** | PARTIAL. Navbar + payment-id gaps closed in P3-10; P3-04/P3-06 remain static-only evidence. |
| **B24** | **OPEN, mapped above.** Deny-safe, no data exposure; menu/blank-page inconsistency. |
| Container-based integration suites | **32** suites remain unrun under the no-container rule (163 integration files total); 131 persistent specs, of which 129 destructive (see `INTEGRATION_SAFETY_ASSESSMENT.md`). |

### 5D.5 Coverage gaps ranked by business impact × regression likelihood

| Rank | Gap | Impact | Likelihood | Class | Owner |
|---:|---|---|---|---|---|
| 1 | Messaging **REST** authorization untested (participant/group-admin rules, permissions 777 call-site context) | High (data exposure if wrong) | High (no tests, actively edited in P3-03) | **Missing tests** — B25 | P4-06 / P7-06 |
| 2 | Webhook HMAC negative path untested (forged signature accepted/rejected unknown at test level) | High (fake payments) | Medium | **Missing test** — B5 | P5-02 |
| 3 | Seller-subscription checkout rejection untested (inactive/expired seller) | High (unauthorised sales) | Medium | **Missing test** — B26 | P4-04 |
| 4 | Upload magic-byte / CORS / header negative tests absent | High | Medium | Missing tests — B5 | P7-06 |
| 5 | Brute-force lockout has 0 tests | Medium | Medium | Missing tests — B5 | P7-06 |
| 6 | Notification failover / DLQ replay untested | Medium | Medium | Missing tests — B27 | P4-05 |
| 7 | B24 route/page/nav key drift | Medium (confusing, deny-safe) | Medium | **Confirmed mapping defect** | RBAC alignment task |
| 8 | Marketplace conditional stock update not tested against a real DB | Medium (oversell) | Low-Medium | Missing test (repo mocked) | P4-04 |
| 9 | Container integration suites unrun (32) | Medium (evidence) | — | **Unverified** | Phase 7/9 |
| 10 | Sandbox payment lifecycle | High | — | **Not verified externally** — B7 | P5-04/P5-05 |

No **new code defect** was found in this inventory; the only confirmed defect class is the B24 mapping
inconsistency. Everything else is either missing negative coverage or an unverified external integration.

### 5D.6 Commands actually run (inspection only)

```bash
cd backend
npx vitest list                                             # 3,740 unit test entries
Get-ChildItem src -Recurse -Include *.integration.spec.ts   # 163 files (308 unit-only spec files)
npx vitest run src/modules/community                         # "No test files found" (exit 1)
grep requirePermission                                      # 777 call sites
grep -i "invalid signature|tamper" src --include=*.spec.ts  # 0 HMAC negative tests
grep -i "brute.?force|lockout" src --include=*.spec.ts      # 0 (only academy row locks)
grep -i "failover|deadLetter" src/modules/notifications --include=*.spec.ts   # 0
```

No test was executed for correctness in this task (inventory only), and no file was modified outside this
progress document.

## 5E. P4-02 — authentication, sessions, RBAC and tenant-isolation audit (2026-10-27)

Evidence base: current source, existing tests, and **read-only SELECT queries** against the already-running
Docker MySQL `courtzon_v3` (no container start/stop, no schema/data change, no credentials printed).
**Two confirmed security defects were fixed with red→green proofs; B24 is resolved with authoritative grants.**

### 5E.1 Authentication and session/token lifecycle

| Rule | Source | Evidence | Status |
|---|---|---|---|
| Missing/invalid/expired access token → **401** (except documented public prefixes) | `shared/middleware/auth.middleware.ts:111` `authMiddleware` | Session query requires `is_revoked = FALSE AND expires_at > NOW()` (`session.repository.ts:41`); integration suite `session-expiry.integration.spec.ts` covers expiry/revocation/refresh | Verified (A/S) |
| Session tokens stored **hashed** (SHA-256), never raw | `shared/utils/token.ts` `hashToken` + `session.repository.ts` | Source | Verified (S) |
| Refresh **rotation**: a used refresh token is revoked and a new session issued | `auth.service.ts:550` `refresh()` | `session-expiry.integration.spec.ts` “refresh rotates the session”; revoked session no longer resolves | Verified (A) |
| Expired refresh token revokes the session and throws `SessionExpiredError` | `auth.service.ts:556-560` | Same suite | Verified (A) |
| Device cap: oldest sessions revoked beyond `SESSION_MAX_DEVICES` | `auth.service.ts:799` `revokeOldestForUser` | Source (unit not present) | Verified (S) |
| Cookies: `httpOnly`, `sameSite=lax`, `secure` in production; access/refresh max-age separate | `shared/utils/auth-cookies.ts` | Source | Verified (S) |
| Login brute-force: 5 failures / 15 min → 30 min Redis lockout (`429`), cleared on success | `modules/brute-force/application/brute-force.service.ts`; `auth.controller.ts:109/133/161` | **0 tests in module**; keyed on `request.ip` (shared-NAT lockout possible) | Implemented, **untested** (B5) |
| Per-route rate limits (login 10/min, reset 5/15 min, …) | `auth.routes.ts` | `auth-route-rate-limit.spec.ts` 17 cases | Verified (A) |
| “Logout all devices” revokes every session | `auth.service.ts` `logout()` | **Was broken**: `/auth/logout` is public, so `request.userId` is never set and `allDevices=true` degraded to a single-session revoke | **FIXED** (see 5E.6) |
| Permission changes during an active session | permissions re-read per request in `app.ts:261 checkPermission`; UI reacts via store (P3-05) | Source + `routeGuards.test.tsx` (grant/revoke while mounted) | Verified (A/S) |

### 5E.2 RBAC resolution and route guards

| Rule | Source | Evidence |
|---|---|---|
| Permission check = active `user_roles` → `role_permissions` → `permissions.permission_key` (DISTINCT), 777 call sites | `app.ts:261`; `auth.middleware.ts:37` | grep count; RBAC module 112 tests |
| Platform admin = `super_admin`/`super-admin` role **or** `platform.admin` | `auth.middleware.ts:74` `adminGuard` | DB: only `super_admin` holds `platform.admin` |
| Org access = owner **or** platform admin **or** active `user_role_scopes` | `shared/middleware/org-access.ts`; `route-guard.ts:21` | `org-access.spec.ts`; settlement isolation suites |
| Org-manage/org-permission guards for staff actions | `route-guard.ts:43/63` | Source; used by org portal routes |
| Admin section guard `getAdminRoutePermission` + accountant deny-list | `frontend/src/permissions/adminRoutePermissions.ts`; `AdminLayout.tsx:22` | `routeGuards.test.tsx` 18, `AdminLayout.access.test.tsx` 5, DB grants in 5E.4 |
| No `*` permission row exists; `super_admin` works through full grants + role-based admin guard | DB query | `permissions` has no `*`; role checks cover super-admin paths |

### 5E.3 Tenant isolation — booking, accounting, settlement, marketplace, messaging

| Handler | Rule | Evidence | Status |
|---|---|---|---|
| `GET /bookings/:id` | Owner **or** accepted participant only | `booking.controller.ts getBookingHandler` (explicit check) | Verified (S) |
| `GET /organisations/:orgId/bookings` | `requireOrganisationAccess('orgId')` before the service call | `booking.routes.ts:19` | Verified (S) |
| `PATCH /bookings/:id/status`, cancel/check-in | Permission + owner/series-responsibility rules in the service | `booking.service.ts:986`, `:1171`, `canBypassPlayerBookingWindow` | Verified (A/S) |
| Org accounting journal/records | `orgAccessGuard` (`requireOrganisationAccess`) + `org.accounting.view` page gate | `org-portal.routes.ts`, `OrgAccountingRecordsPage` tests | Verified (A/S) |
| Unified settlement detail/pay/cancel | `assertSettlementOrgAccess(userId, settlementId)` resolves the owning org then checks access; list/export intersect with accessible orgs and never trust a client `orgId` | `unified-settlement.controller.ts:58/72` | Verified (S) |
| Marketplace product update/delete/variants | Seller org ids resolved from the user; product/variant `seller_id` must be owned | `marketplace.service.ts:166/217/257` | Verified (A/S) |
| Marketplace seller orders/stats | Scoped to the seller’s own org ids | `marketplace.service.ts:1656` | Verified (S) |
| **`GET /marketplace/orders/:id`** | Buyer **or** seller org on the order; **admin via separate handler** | `getOrderForUser` had an **unfiltered fallback** returning any row to any caller (`marketplace.order.view` is held by coach, org/shop admin and several platform roles) | **DEFECT — FIXED** (5E.6) |
| Community REST read/write | Participant-only; group creator/admin matrix; invitation ownership | `community.service.ts:80-273` — previously **0 tests** | **B25 CLOSED** (15 tests) |
| Socket room joins | Fail closed (booking owner/staff, conversation participant, admin) | `src/realtime/__tests__/room-authorization.spec.ts` | Verified (A) |

### 5E.4 B24 — authoritative grants (read-only DB) and effects

Source: `courtzon_v3` on the running Docker MySQL (host `127.0.0.1:3307`, server port 3306), using the
project’s own `DB_USER` from the root `.env`; **SELECT-only**, 92 role rows (26 unique slugs incl. org clones).
Unique-slug grants:

| Key | Roles |
|---|---|
| `financial.view` | accountant, auditor, finance-manager, master-admin, read-only-admin, super_admin |
| `reports.view` | accountant, auditor, finance-manager, read-only-admin, super_admin |
| `sidebar.finance-*` | accountant, auditor, finance-manager, read-only-admin, super_admin |
| `sidebar.accounting` | auditor, read-only-admin, super_admin |
| `accounting.dashboard` | finance-manager, super_admin |
| `sidebar.accounting-dashboard` | auditor, read-only-admin, super_admin |
| `settlements.view` | accountant, auditor, finance-manager, marketplace-manager, operations-manager, org-admin, read-only-admin, super_admin |
| `sidebar.settlements` | accountant, auditor, finance-manager, marketplace-manager, read-only-admin, super_admin |
| `sidebar.settlements-bookings` | auditor, finance-manager, marketplace-manager, read-only-admin, super_admin |
| `dashboard.view` | accountant, auditor, content-manager, event-manager, finance-manager, master-admin, read-only-admin, super_admin |
| `platform.admin` | super_admin |
| `marketplace.order.view` | auditor, coach, independent_coach, marketplace-manager, master-admin, org-admin, read-only-admin, shop-admin, super_admin (template drift: `PLAYER_PATTERNS` would grant it to `player`, the DB does not — **not changed**) |

**Confirmed observable effects (before the fix):**

| Route | Effect | Roles |
|---|---|---|
| `/admin/finance`, `/admin/finance/ledger`, `/admin/financial-ops` | **BLANK PAGE** — route key `financial.view` granted, page gate `sidebar.finance-*` absent | **master-admin** |
| `/admin/accounting/dashboard` | **BLANK PAGE** — route `sidebar.accounting` + nav granted, page gate `accounting.dashboard` absent | **auditor**, **read-only-admin** |
| `/admin/accounting/dashboard` | **ACCESS DENIED BY ROUTE** — page key held, route key absent (nav hidden) | finance-manager |
| `/admin/unified-settlements`, `/admin/settlements/bookings` | reachable by URL, **hidden from menu** | operations-manager, org-admin, accountant (bookings) |

**Fix (canonical model = `ADMIN_ROUTE_PERMISSIONS`):** the five page gates were aligned to the route keys
(`financial.view` ×3, `reports.view`, `sidebar.accounting`). **No permission was granted or revoked in the
DB**; every role holding a nav key already held the route key, so no role lost access, and the two blank-page
classes now render. Nav-only drift remains (B24 residual, cosmetic) — master-admin still has no finance menu
entries (it holds no `sidebar.*` keys), and operations/org-admin/accountant menus omit settlement links.

### 5E.5 Confirmed defects fixed (red → green)

| Defect | Root cause | Test (pre-fix) | Fix |
|---|---|---|---|
| **Marketplace order IDOR** | `getOrderForUser` step 3 fetched the order **unfiltered** when buyer/seller lookups missed, then returned it — any `marketplace.order.view` holder (coaches, org/shop admins and platform finance/audit roles) could read any order, including `shipping_address` PII | `order-access-isolation.spec.ts`: **2 failed** (unrelated user resolved the order) | Fallback now returns the row **only when `buyer_id === userId`**; sellers keep their org path; admin uses the separate handler |
| **“Logout all devices” no-op** | `/auth/logout` is a public route → `request.userId` undefined → `allDevices && userId` never true | `logout-all-devices.spec.ts`: **1 failed** (`revokeAllForUser` not called) | `logout()` resolves the owner from the refresh-token session before revoking all |
| **B24 blank pages** | page gate used a different key than the route gate | updated grant tests: reverting the FinanceDashboard gate → **1 failed** (FinanceDashboardPage) | five page gates aligned to route keys |
| **B25 messaging REST untested** | no specs in `modules/community` | `npx vitest run src/modules/community` → “No test files found” | 15 authorization tests added; removing the participant check → **1 failed / 14 passed** |

### 5E.6 Tests added / updated

- **New:** `modules/community/__tests__/community-authorization.spec.ts` (**15**) — participant-only reads/writes,
  group creator/admin invite/remove/update/delete matrix, invitation ownership, no write/emit on denial.
- **New:** `modules/marketplace/__tests__/order-access-isolation.spec.ts` (**4**) — buyer, seller, unrelated
  user, unfiltered-fallback isolation.
- **New:** `modules/auth/__tests__/logout-all-devices.spec.ts` (**2**) — all-device vs single-session logout.
- **Updated:** `pages/admin/finance/permissionHookOrder.test.tsx` grants now use the canonical route keys (the
  same five assertions; no assertion weakened).

### 5E.7 Commands and results

```bash
cd backend
npx vitest run src/modules/auth src/modules/rbac src/modules/community src/modules/marketplace   # 364/364, 35 files
npx tsc -p tsconfig.json --noEmit                                                                 # exit 0
npx vitest run src/modules/community                                                              # before: "No test files found"
npx vitest run src/tests                                                                          # 2 pre-existing failures in proxy-contract.spec.ts (B28)
cd ../frontend
npx vitest run src/pages/admin/finance/permissionHookOrder.test.tsx                               # 5/5 after alignment
npx tsc -b --force                                                                                # exit 0
npm run lint:gate                                                                                 # PASS — 711 files / 3,377 findings
npx vitest run                                                                                    # 1414/1414 (144 files)
```

**B28 (new, pre-existing):** `src/tests/proxy-contract.spec.ts` fails on `/demo`, `/protected`, `/broken`
because it scans **frontend test files** for `api.get('/…')` fixtures and requires nginx/vite proxy coverage
for them. Introduced by earlier test additions (`services/api.test.ts`), not by P4-02; requires a scan
exclusion or fixture rename (P7-02/P7-09).

### 5E.8 Remaining risks after P4-02

- **B24 residual:** nav-vs-route drift for master-admin (no `sidebar.*`), finance-manager (accounting nav),
  operations-manager/org-admin/accountant (settlement menu links). Deny-safe, no data exposure.
- **B5:** brute-force lockout still untested; HMAC/upload/CORS negatives unchanged; sales-side subscription
  gate (B26), notification failover (B27) unchanged.
- **B28:** proxy-contract false positive (test infrastructure).
- **B19–B22, B13, B14, AR-2, B7/P5-04:** unchanged.

## 5F. P4-03 — booking concurrency, Redis locks and transaction boundaries (2026-10-27)

### 5F.1 Call chains traced

| Flow | Chain |
|---|---|
| Player booking — card | `POST /bookings` → `createBooking` → window/pricing/tax → `redisLock.acquireAll` (15 s TTL) → `BEGIN` → `checkSlotAvailability` (`resources FOR UPDATE` + overlap count) → `INSERT bookings` + `booking_slots` → `COMMIT` → gateway `charge` → emit `booking:created` → `finally` release locks |
| Player booking — cash/COD | same, but the availability re-check + insert + COD ledger rows are one transaction; `booking:paid` emitted **after** commit; locks released in `finally` |
| Card prepare → confirm | `prepareGatewayBooking` → `acquireAllForPrepare` (10 min) → **non-transactional** availability pre-check → gateway intention → prepare JSON in Redis (stores `lockSlots`/`lockOwner`) → `confirmBookingFromPrepare` → `runProvidedTransaction` → `checkSlotAvailability(conn)` → insert `pending_payment` → relink payment → release locks + delete prepare key |
| Recurring series | no Redis lock; TOCTOU pre-check per occurrence, then ONE transaction: series row + every occurrence with `checkSlotAvailability(conn)` (per court `resources FOR UPDATE`) — any conflict rolls back the whole series |
| Tournament court | `reserveCourt` / `rescheduleCourt` → Redis locks → `BEGIN` → `matches FOR UPDATE` → availability (`resources FOR UPDATE`) → insert booking + slots + link → `COMMIT` → release |
| Coach scheduling | `scheduling-booking.service` → `redisLock.acquireCoach` (15 s) around coach-slot creation, release in `finally` |
| Expiry worker | selects `pending_payment AND expires_at < NOW()` → `ExpireBooking` command (optimistic `aggregate_version`) → rollback-safe |

### 5F.2 Redis lock implementation (verified)

| Property | Value |
|---|---|
| Court key | `booking:lock:<resourceId>:<YYYY-MM-DD>:<HH:MM>` (date+slot from the same `slotGenerator`/`splitTimeRange` inputs) |
| Coach key | `booking:lock:coach:<coachId>:<date>:<slot>` (separate namespace — unit-tested) |
| Acquire | `SET key owner PX 15000 NX`; prepare variant: Lua `SET … PX 600000` if absent **or same owner** (refresh) |
| Release | Lua compare-and-delete (`GET key == owner → DEL`); `releaseAll` per slot, errors swallowed |
| Multi-slot | `acquireAll` / `acquireAllForPrepare` with a 5 s budget; partial acquisitions are released in `finally`; returns `false` (→ 409) without touching the DB |
| Renewal | **none** (transaction is expected < 15 s; DB guard is authoritative) |
| Redis unavailable | fail-closed: the acquire throws → request fails, no booking row is written |

### 5F.3 Database authority (verified via `SHOW INDEX` on the running `courtzon_v3`)

- `bookings` has **no unique slot key** (only `uk_booking_series_occurrence (series_id, booking_date, start_time)`); `booking_slots` has only the non-unique `idx_resource_date_slot`. Migration **140** intentionally dropped the status-blind unique keys (they blocked rebooking after terminal statuses and forced history deletion) and documents the authoritative mechanism:
  `BEGIN → SELECT id FROM resources WHERE id = ? FOR UPDATE → COUNT overlapping non-terminal bookings → INSERT`.
- Every creation path uses that mechanism with a transaction connection (player create, prepare-confirm, recurring occurrences, tournament reservation, academy conflict engine).
- Race window: the first statement inside the transaction is the locking read, so the following consistent read sees a competitor's committed booking after the lock wait. Adjacent windows are not blocked (row lock, not gap lock).

### 5F.4 Failure-window analysis

| Window | Result |
|---|---|
| Redis down / acquire timeout | **Fail-closed** 409/500; no DB write; partial locks released |
| Lock TTL expires while the DB transaction runs | Another request may acquire the slot lock; both still serialize on `resources FOR UPDATE` → one commits, the other sees the committed booking and gets 409. No double booking |
| TTL expires during the post-commit gateway charge (card) | Safe: the committed `pending_payment` booking already blocks the slot; the delayed release cannot free it |
| Release after failed/timed-out transaction | `conn.rollback()` in `catch`, `conn.release()` in `finally`, `releaseAll` in the outer `finally`; compare-and-delete cannot remove a foreign lock |
| Two concurrent identical/partial-overlap requests | Real `Promise.all` evidence: exactly one succeeds, the other 409 (16 integration tests) |
| Different courts/dates/slots | Distinct keys (unit test); no accidental sharing |
| Duplicate/retry requests | A committed/pending booking blocks re-insertion (overlap count); duplicate exact-start conflicts are normalised to 409 |
| Recurring partial-series failure | One transaction for series + all occurrences; a single conflict rolls back everything (no partial series) |
| Pending-payment vs expiry worker | Optimistic `aggregate_version` on every transition → exactly one wins; loser gets a conflict |
| Multi-resource recurring / concurrent series | Two transactions can take resource row locks in different orders → InnoDB deadlock is possible; it fails safe (rollback, retryable), never corrupts (documented residual, B30) |

### 5F.5 Confirmed defect fixed — non-unique lock ownership token

- **Defect:** owners were `user:<id>` (player create + prepare), `tournament:<user>:<match>` and `scheduling:<user>:<now>`. Two acquisitions by the same principal shared a token, so a **stale release** (after TTL expiry) could delete a newer acquisition's lock. The DB `resources FOR UPDATE` guard prevents double-booking, but the distributed-lock guarantee was broken (fairness/contention, and the intended TTL protection was ineffective).
- **Fix:** `createLockOwner(scope)` appends a UUID per acquisition (`user:42:<uuid>`) and is used at all four production sites (booking create, prepare, tournament reservation, coach scheduling). No schema, policy or accounting change.
- **Proof:** `redis-lock.spec.ts` reproduces the defect class with a shared legacy token (stale release deletes the newer lock) and proves unique tokens prevent it; `lock-owner-wiring.spec.ts` fails against the pre-fix token form (**1 failed / 2 passed** under a scoped mutation, file restored byte-exactly) and passes now.

### 5F.6 Tests and results

| Command | Result |
|---|---|
| `npx vitest run src/modules/booking/infrastructure/redis/redis-lock.spec.ts` | **13 / 13** — key isolation, 15 s/10 min TTL, prepare refresh, compare-and-delete, partial-acquisition rollback, budget exhaustion, owner uniqueness |
| `npx vitest run src/modules/booking/__tests__/lock-owner-wiring.spec.ts` | **3 / 3** (pre-fix mutation: **1 failed / 2 passed**) |
| `npx vitest run src/modules/booking src/modules/scheduling` | **336 / 336** (25 files) |
| `npx vitest run --config vitest.integration.config.ts …booking.concurrency.service.integration.spec.ts …booking.concurrency.integration.spec.ts` | **16 / 16** — real `Promise.all` against the running MySQL (`courtzon_v3` @ 3307) + Redis: identical, partial overlap, adjacent, duplicate normalisation, integrity, terminal rebooking |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` (frontend, unaffected) | PASS — 711 files / 3,377 findings |
| Skipped | 32 container-based integration suites (no-container rule); remaining persistent integration suites not run (out of scope); no Docker operation performed |

### 5F.7 Residual risks

- **B30 (Low):** prepare-path availability pre-check runs outside a transaction (its `FOR UPDATE` is a no-op in autocommit); the 10-minute window relies on the Redis prepare lock and is re-validated at confirm. No renewal for the 15 s create lock. Recurring series takes multiple resource row locks without Redis locks → possible InnoDB deadlock under concurrency (fails safe, retryable).
- **B5 / B26 / B27 / B28** unchanged; Paymob Sandbox (**B7**) still blocked.

## 5G. P4-04 — marketplace inventory, overselling, restoration, seller eligibility (2026-10-27)

### 5G.1 Verified order/stock lifecycle

```
checkout
  → cart + products/variants (purchasable + per-item stock pre-check)
  → per-seller: active-subscription gate → commission → shipping → tax → discount
  → create per-seller order + items + history (autocommit statements, shared checkout_group_id)
  → conditional decrement per item  [UPDATE products SET quantity = quantity - ? WHERE id = ? AND quantity >= ?]
      └─ variant decrement; product rolled back if the variant fails
  → payment
      ├─ cash  → _fulfillAndConfirmOrder per order
      └─ card  → charge
            ├─ failure / no payment session → restore cart + stock ONCE, cancel all orders
            └─ session created             → order stays pending (abandoned worker owns terminal)
  → payment:succeeded → fulfil every order in the group
  → payment:failed    → restore once + cancel (terminal guard makes retries no-ops)
  → cancel/refund     → money first → status → reversal financials → restore stock (+ siblings)
  → abandoned cleanup (30 min) → paid check → restore (terminal-guarded) → cancel + history
```

Seller eligibility: `getCurrentSubscription(sellerOrgId)` must return `exists === true` **and**
`effectiveStatus === 'active'` for every seller in the cart (`marketplace.service.ts:429-440`). Commission is
resolved per seller from the same gate; tax uses the seller org rate (falling back to global); totals are
per-seller and aggregated for the gateway charge. Buyer/seller ownership was already fixed in P4-02
(buyer-only order read).

### 5G.2 Confirmed defects fixed (red → green)

| # | Defect | Root cause | Fix | Pre-fix proof |
|---|---|---|---|---|
| 1 | Card failure restored stock **twice** and left orders pending (inventory inflation; a later abandoned-cleanup run would restore a third time) | The `!result.success` / no-URL branches restored stock **inside** the `try`, then threw; the outer `catch` restored again | Single failure path: inner branches only throw; `catch` restores cart + stock once via `_cancelOrdersAfterFailedCheckout` and moves every order to `cancelled`; a post-session error no longer restores stock | Re-adding the inner restore makes the no-URL test fail (**1 failed / 8 passed**, byte-exact restore) |
| 2 | Part-way stock-decrement failure restored items that were **never decremented** | `_restoreOrderStock(oid)` restored the whole order regardless of which items had been decremented | Track `decrementedItems` and restore only those, in reverse order, before cancelling | Replacing the loop with per-order restore fails the targeted test (**1 failed / 8 passed**) |
| 3 | Repeated `payment:failed` event could restore stock twice | No terminal check in the failure handler or restorer | `handlePaymentFailed` ignores terminal orders; `_restoreOrderStock` skips `cancelled`/`refunded` orders (and still skips paid orders) | Disabling both guards fails the duplicate-event test (**1 failed / 8 passed**) |
| 4 | **B26** — seller eligibility untested | Every checkout suite mocked an active subscription | 5 focused tests: `exists:false`, `expired`, `suspended`, `cancelled` → rejected before any order; `active` → normal two-order checkout | Coverage gap (no code change; the gate already existed) |

### 5G.3 Atomicity and idempotency findings

- **Oversell prevention (verified):** the decrement is a single conditional UPDATE (`quantity >= ?`); no
  `SELECT … FOR UPDATE` is needed. Real concurrency (integration, no containers): 10 parallel unit
  decrements on qty 5 → exactly 5 succeed and stock lands on 0; qty 3 with five 2-unit decrements → one
  succeeds, stock 1; five parallel restores are additive.
- **Restoration idempotency:** one restore per terminal transition. Cancel/refund restores after the money
  movement and status write; a duplicate failure event, a duplicate cleanup run (sequential) or a delayed
  webhook cannot restore again because the order is terminal.
- **Not transactional (documented, B31):** order/item/history inserts and the stock decrement are separate
  autocommit statements — there is no single transaction covering them. A crash between order creation and
  decrement leaves an order with no stock movement; a crash mid-decrement is partially restored by the new
  reverse-restore path. **B31 was fixed on 2026-10-28 for the cancel/failure/cleanup paths** (conditional
  terminal claim + restore in one transaction — see **§5U**); the order-creation/decrement statements remain
  non-transactional (unchanged, documented residual).

### 5G.4 Tests and results

| Command | Result |
|---|---|
| `npx vitest run src/modules/marketplace/__tests__/checkout-inventory-integrity.spec.ts` | **9 / 9** (seller eligibility ×5, gateway failure, no-URL, decrement rollback, duplicate failure event) |
| 3 scoped pre-fix mutations | each detected **1 failed / 8 passed**; source restored byte-exactly (SHA-256, marker scan clean) |
| `npx vitest run --config vitest.integration.config.ts …marketplace-stock-concurrency.integration.spec.ts` | **3 / 3 real concurrency** (self-cleaned fixture product in `courtzon_v3`) |
| `npx vitest run src/modules/marketplace` | **218 / 218** (21 files) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` (frontend, untouched) | PASS — 711 files / 3,377 findings |
| Skipped | 32 container-based integration suites (no-container rule); remaining persistent suites outside marketplace stock not run |

### 5G.5 Residual risks

- **B31 (Medium):** (1) no transaction spans order creation + stock decrement (crash window can leave stock
  un-decremented); (2) concurrent cancels / overlapping cleanup workers can restore the same order twice
  (no claim/lease or durable “restored” marker); (3) `reserved_quantity` is not used for soft reservations —
  stock is decremented at checkout, not at cart/payment start.
- **B5/B27/B28/B19–B22/B13/B14/AR-2** unchanged; Paymob Sandbox (**B7**) still blocked.

## 5H. P4-05 — subscriptions, notifications, reporting jobs, failover/DLQ (2026-10-27)

### 5H.1 Subscription lifecycle (verified)

```
request (NEW/CHANGE/RENEWAL) → pending
  ├─ approve → writeActiveSubscription (transaction):
  │     RENEWAL chains start = prev_end + 1 day (never the payment date)
  │     future-dated → status 'pending' (scheduled), active otherwise
  │     activation closes every other active/suspended/pending row (one effective subscription)
  │     single scheduled renewal enforced (future-dated row rejects a second renewal)
  ├─ reject → audit SUBSCRIPTION_REQUEST.REJECT + event; reopen restores pending/cancelled state
  ├─ cash activation → same canonical writer + cash accounting tests
  └─ scheduled job (daily, promote-before-expire):
        activateDueRenewals(): pending ∧ start_date ≤ today → active (FOR UPDATE, idempotent)
        expireSubscriptions(): active ∧ end_date < today → expired (FOR UPDATE, idempotent)
        sendExpirationReminders(): 30/14/7/5/3/1-day windows, notification events
```

Enforcement consumers resolve `getCurrentSubscription()` (canonical DTO with `effectiveStatus`); the
marketplace seller gate (B26) is the strictest consumer. No lifecycle defect was found. **3 pre-existing
date-expired fixtures** fail in `current-subscription-resolution.spec.ts` (fixed 2026-08/09 dates) and
`membership-p2.spec.ts` (grace window `2026-10-10`) — recorded as **B8** (P7-02), not caused by P4-05.

### 5H.2 Notification delivery / retries / failover / DLQ

| Mechanism | Verified behaviour |
|---|---|
| Queue | BullMQ, `attempts: 3`, exponential backoff (2 s base) / fixed backoff for digests; `removeOnFail` retention 7 days |
| Provider failover | `deliverToChannel` iterates the providers registered for a channel and returns the first success (provider-level failover). The user `failover_chain` is **pre-delivery channel expansion** (union with opted-in channels), not a post-failure cascade — documented |
| Attempt accounting | `attempts` increments on every `failed` write; drives retry exhaustion |
| Dead letter | Terminal attempt (`attempts >= max_retries`) persists **one** `notification_dead_letter_queue` row with the original job payload, marks the delivery `dead_letter`, audits it, then rethrows for BullMQ |
| Replay | Atomic claim (`DELETE … WHERE id`, `affectedRows` guard) → new delivery → **enqueue `process_notification`** → row removed. Enqueue failure re-inserts the dead letter and rethrows |
| Duplicate processing | A retried job for an already-`delivered` notification/channel is suppressed (audit `duplicate_suppressed`) |
| Preferences | Malformed `channels`/`failover_chain` JSON is ignored (fallback `in_app`), never throws |
| Graceful shutdown | `SIGTERM`/`SIGINT` → close workers (normal + notification), queue, Redis, MySQL pool, Socket.IO, Fastify |
| Digest | Scheduler now enqueues the canonical `ProcessNotificationDigestJob` (`count`, `categorySlug`, `eventName`, `windowId`) |

### 5H.3 Confirmed defects fixed (red → green)

| # | Defect | Pre-fix proof | Fix |
|---|---|---|---|
| 1 | Provider result `{success:false}` fell through as success — delivery row stuck `processing`, BullMQ marked the job complete, notification silently lost | Disabling the new guard → **1 failed / 4 passed** | Throw on `!result.success` so the job retries |
| 2 | DLQ was written **only on the success path** (and never for real failures); terminal failures were never persisted | Disabling terminal guard → **1 failed / 4 passed** | Persist DLQ in the failure path when attempts reach `max_retries` |
| 3 | A failed attempt never incremented `attempts` → exhaustion never detected | Disabling increment → **1 failed / 6 passed** | Increment attempts on `failed` |
| 4 | Replay created a delivery row but **never enqueued** it, then deleted the dead letter (replay lost) | Disabling enqueue → **2 failed / 5 passed** | Enqueue `process_notification`; restore the row if enqueue fails |
| 5 | A retried job could send an already-delivered notification twice | Disabling guard → **1 failed / 4 passed** | `findDeliveredDelivery` suppression |
| 6 | Corrupted preference JSON crashed dispatch | Malformed JSON test (old code threw) | Safe parser with fallback |
| 7 | Digest job payload used `notificationCount`/`frequency`; worker read `count`/`categorySlug` → undefined text and category | Reverting the payload → **2 failed / 1 passed** | Canonical payload |

All mutations were restored byte-exactly (SHA-256, marker scan clean). No schema change was required.

### 5H.4 Reporting and background jobs

- Reporting endpoints are request-scoped (no scheduled report generator) and tenant scoping is enforced by
  the existing report/BI suites (`org-reports-scoping`, `tournament-finances.report`).
- Registered workers (booking expiry, academy holds, saga repair, abandoned orders, subscription/membership
  expiry + reminders, entitlement activation, complaint periods, payment sync/expiry, match lifecycle,
  digests, cleanup) are registered once in `server.ts`; financial workers post through the canonical
  accounting services and their existing suites (financial 307) remain the reference — not re-run wholesale
  in this task.
- `retry_failed_deliveries` exists in the `JobType` map but has **no registered handler or schedule** —
  dead job type (B32).

### 5H.5 Tests and results

| Command | Result |
|---|---|
| `npx vitest run src/modules/notifications/__tests__/{notification-failover,notification-dlq,notification-replay,digest-scheduler}.spec.ts` | **21 / 21** |
| 6 pre-fix mutations (5 worker/repo + digest payload) | all detected (1–2 failures each), sources restored byte-exactly |
| `npx vitest run src/modules/notifications` | **222 / 222** (28 files) |
| subscription + membership suites | **126 / 129** — 3 pre-existing date-expired fixtures (**B8**, P7-02) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` (frontend untouched) | PASS — 711 files / 3,377 findings |
| Skipped | 32 container-based integration suites; **no live email/SMS/push/webhook provider test** (providers are mocked; external delivery is unverified) |

### 5H.6 Residual risks (B32)

1. **Digest duplication:** `processDigest` selects unread notifications without marking them digested or
   claiming a window; overlapping hourly/daily runs can enqueue more than one digest for the same unread set.
   The `notification_digest_windows` table exists but this path does not use it.
2. **`retry_failed_deliveries`** has no handler/schedule (dead JobType).
3. **Channel “failover”** is pre-delivery expansion, not a failure cascade; documentation now matches code.
4. **Duplicate sends under a true race:** two workers processing the same notification concurrently can both
   pass the delivered-lookup before either writes `delivered` (the app-level guard is not atomic without a
   unique key; schema change deferred).

## 5I. P4-06 — EventBus, Socket.IO, idempotency and event races (2026-10-27)

### 5I.1 Event call chain (verified)

```
business op
  └─ eventBusV2.emit(event, payload, ctx, conn?)
       └─ createEnvelope (ULID eventId, schemaVersion, occurredAt …)
       └─ INSERT published_events            ← SAME connection as the domain write
            (unique event_id; ER_DUP_ENTRY ignored → idempotent publish)
       └─ defer to after-commit:
            • enqueue subscriber queues (jobId = `<eventId>--<queue>`, attempts 6, custom backoff)
            • run in-memory handlers (notification engine, SocketPublisher)
  └─ transaction commits
       └─ subscriber worker (per queue)
            └─ processed_events UNIQUE(event_id, subscriber_id) → duplicate skipped
            └─ handler → Socket.IO rooms / notifications
  └─ outbox poller (every 5 s, cursor per subscriber)
       └─ re-enqueues committed-but-not-enqueued events (same jobId → BullMQ dedupe)
```

### 5I.2 Transaction timing (verified)

| Case | Behaviour |
|---|---|
| `withTransaction` / `runProvidedTransaction` | Event row + hooks are part of the transaction; hooks run **only after commit**; rollback discards them |
| Manual `conn.beginTransaction()` + `conn.commit()` (booking create, marketplace) | Events emitted after the manual commit run outside the ALS context → now **immediate** (previously buffered into a global array that never flushed) |
| Event emitted inside a transaction that rolls back | No realtime/notification delivery and no outbox row (both rolled back) |
| Commit succeeds but enqueue fails | Outbox row persists → poller recovers within 5 s (durable, not exactly-once) |

### 5I.3 Confirmed defect fixed — global after-commit hook queue

- **Defect:** `afterCommitHooks` was a module-global array with an index snapshot. With two overlapping
  requests, request A's commit spliced and ran **both** A's and B's hooks → B's event (realtime + notification)
  was delivered before B committed; if B later rolled back, clients received a **phantom event**. Also, when
  `emit` ran outside any transaction, the enqueue hook was pushed to the array and **never flushed** (the only
  `flushAfterCommitHooks()` callers are test mocks) — delivery depended entirely on the 5 s outbox poller.
- **Fix:** hooks live in the `AsyncLocalStorage` transaction context (`{inTransaction, hooks}`); each
  transaction flushes only its own hooks; outside a transaction `onAfterCommit` runs the hook immediately.
- **Proof:** `src/tests/database.transaction.spec.ts` (6 tests). Swapping in the pre-fix file produced exactly
  **2 failures** (cross-transaction flush, outside-transaction immediacy) / 4 passes; the file was restored
  byte-exactly (SHA-256). No broad revert.

### 5I.4 Idempotency — durable vs best-effort

| Mechanism | Guarantee |
|---|---|
| `published_events.event_id` unique + duplicate ignored | **Durable** — one row per emitted event |
| `processed_events` UNIQUE(event_id, subscriber_id) | **Durable** per-subscriber handler dedupe (skips already-processed events) |
| `outbox_cursors` per subscriber + `last_event_id` guard | **Durable** recovery cursor; poller re-enqueues committed events |
| Queue `jobId = eventId--queue` | **Best-effort window** — dedupes while BullMQ retains the job (`removeOnComplete` 1 day / 1,000 jobs) |
| Subscriber handler side effects | **At-least-once**: the processed row is written *after* the handler succeeds, so a crash between the side effect and the record can re-run the handler on retry — handlers must be idempotent (notifications dedupe by event; websocket emissions are safe) |

### 5I.5 Socket.IO / realtime (verified)

- Room joins fail closed: booking (owner/staff), match (owner/participant/join-request), conversation
  (participant), resource (authenticated) — 6 tests in `src/realtime/__tests__/room-authorization.spec.ts`.
- Room scoping: `user:<id>`, `organization:<id>`, `branch:<id>`, `role:<slug>`, `admin`, `player`, plus
  per-entity rooms; the publisher emits once to the union of mapped rooms (no duplicate per-room emits).
- Reconnect: infinite retry with 1–30 s backoff; offline notifications are replayed via
  `notification:reconnect-queue`; on `reconnecting|disconnected → connected` the frontend runs
  `invalidateRealtimeReconcile` (refetch of match/result/tournament roots). Domain events are **not** replayed
  to the socket — reconcile-by-refetch is the deliberate design.
- Frontend subscriptions: P3-04 `useSocketEvents` (one effect per list, handler ref, full cleanup) remains the
  only subscription primitive; no subscriptions inside loops.

### 5I.6 Tests and results

| Command | Result |
|---|---|
| `npx vitest run src/tests/database.transaction.spec.ts` | **6 / 6** (cross-transaction isolation, rollback discard, post-commit ordering, ALS flag, provided-connection path, outside-transaction immediacy) |
| pre-fix file swap | **2 failed / 4 passed**, restored byte-exactly |
| `npx vitest run src/shared src/modules/realtime src/tests/database.transaction.spec.ts` | **284 / 284** (22 files) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` (frontend untouched) | PASS — 711 files / 3,377 findings |
| Skipped | 32 container-based integration suites; `published-events`/`processed-events` integration specs (DB-dependent, not run); no live Socket.IO client/server test |

### 5I.7 Residual risks (B33)

1. **Unawaited emits:** 255 of 366 `eventBusV2.emit(...)` call sites are neither awaited nor `void`-ed; the
   emit performs a DB insert, so a transient failure becomes an unhandled rejection (Node 22 default can
   terminate the process) and the event is lost. Fixing all sites is a broad change — deferred to the P8-09
   debt register.
2. **No durable event dead-letter store:** after BullMQ exhausts attempts the subscriber only logs
   `event.dead_letter`; replay requires the outbox (which will not re-send an event whose cursor advanced).
3. **At-least-once duplicate window:** see 5I.4 — handler idempotency is the contract, not exactly-once.
4. **Cursor init race:** `subscribe()` initialises cursors fire-and-forget (`initCursorLatest`); a very early
   poll could read `0` and replay history for a `latest` subscriber. Poller starts 10 s after boot, so the
   window is startup-only.
5. **No socket event replay** after reconnect (by design); clients rely on refetch reconcile.

## 5J. P4-07 — accounting integrity: double entry, idempotency, reversal and reposting (2026-10-27)

### 5J.1 Canonical posting chain (verified end to end)

```
domain write (own transaction, own connection)
  └─ eventBusV2.emit(domain:event)                     ← same connection: published_events row
       └─ after-commit subscribers (P4-06 ALS-scoped hooks)
            └─ accounting listener handler (accounting-event.listener.ts)
                 └─ postAccountingEvent(eventType, sourceType, sourceId, orgId, conceptAmounts, currency, description,
                                        outerConn?, conceptOrganisations?, timezone?)
                      ├─ ledgerRepository.hasPosting(source_type, source_id, event_type)   → false (APP pre-check)
                      ├─ accountingEngineService.resolveMapping(eventType, orgId)           → DB mapping + code defaults
                      ├─ accountingEngineService.validateAccounts(ids, orgId)               → active / org scope / L4 postable
                      ├─ accountingEngineService.buildLedgerLines(...)                      → declared concepts only
                      │     (0 amounts omitted · negative & unknown concepts REJECTED ·
                      │      same side+account+org merged, different org attribution kept)
                      ├─ accountingEngineService.validateBalance(lines)                     → debits == credits (≥ 0.01)
                      ├─ ledgerRepository.createEntries(lines, conn) ──► ledger_entries     → uk_dedup (DB) · ER_DUP_ENTRY → rollback, false
                      ├─ glProjectionService.resolvePeriod + projectEntries(conn) ──► general_ledger
                      └─ commit → emit('accounting:entry-recorded')                          → SELF-COMMITTING PATH ONLY
```

Events traced: `payment:succeeded`, `payment:refunded`, `payment:allocation-refunded`, `payment:failed-event`,
`marketplace:order-processing|delivered|refunded|cancelled`, `wallet:withdrawal-submitted|completed`,
`payment:gateway-settled|settlement-reversed`, `settlement:paid`, `booking:paid`, `booking:refunded`,
`tournament:prize-awarded|refunded`, plus the direct callers (`subscription-activation`,
`booking-settlement`, `settlement-correction`, tournament/academy/membership refund services).

### 5J.2 Posting paths and accounts (DB-resolved, not assumed)

| Flow | Events | Chart accounts (code) |
|---|---|---|
| Booking card | `booking_card_payment` → `booking_refund` | Dr 1100 Payment Clearing = gross · Cr 2202 Merchant Payable = org net · Cr 4110 Platform Commission · Cr 2300 Tax (exact inverse on refund) |
| Booking wallet | `booking_wallet_payment` → `booking_wallet_refund` | Dr 2100 Wallet Liability = gross · Cr 2202 + 4110 + 2300 (inverse credits 2100) |
| Booking COD / series cash | `booking_cod_payment` → `booking_cod_reversal`; `booking_series_cod_payment` | Dr 1161 Marketplace Receivable = commission + tax · Cr 4110 · Cr 2300 (inverse on reversal) |
| Coach / org recovery | `booking_coach_recovery`, `booking_org_recovery`, `booking_coach_reversal` | Dr recovery receivable / Cr coach expense · Dr org recovery receivable / Cr org payable (2200) · Dr coach payable / Cr coach expense |
| Org book (merchant) | `booking_org_receivable_reversal`, `booking_org_cash_receivable_rev` | Org-scoped revenue / receivable / commission-expense reversal; mirrored 1:1 by the payment posting |
| Marketplace | `marketplace_card_payment`, `marketplace_wallet_payment`, `marketplace_cash_commission`; refunds `marketplace_merchant_refund`, `_settled`, `marketplace_wallet_refund`, `marketplace_cash_reversal` | Card/wallet: Dr 1100 / Dr 2100 · Cr 2202 + 4160 + 2300. Cash: Dr 1161 · Cr 4160. Unsettled refund credits 1100; **settled** refund (`marketplace_merchant_refund_settled`) credits **1120**, never 1100 |
| Academy | `academy_card|wallet|cash_payment` → `academy_*_refund` | 1100 / 2100 / 1161 with 2202 + 4191 + 2300 (tax 0 % by design); refunds are exact inverses |
| Membership | `membership_card|cash_payment` → `membership_*_refund`, `membership_card_refund_settled` | 1100 / 1161 with 2202 + 4110 + 2300; settled refund pays 1120 (+ 5220 refund expense) |
| Tournament | `tournament_registration_card_payment` → `_refund`/`_refund_settled`; `tournament_cash_commission_receivable` → `_refund` | 1100 / 2202 / 4192; cash Dr 2202 / Cr 4192; settled refund pays 1120 |
| Gateway clearing & settlement | `payment_gateway_settlement` → `payment_gateway_settlement_reversal` | Dr 1120 Cash/Bank + 5210 Gateway Fee · Cr 1100 Payment Clearing (exact inverse) |
| Merchant payout | `settlement:paid` → `settlement_paid`, `settlement_paid_otc`, `settlement_paid_offset`, `settlement_paid_otc_offset` | Dr 2202 Merchant Payable / Cr 1120; OTC Dr 1120 / Cr 1161; offsets clear 2202 **and** 1161 against net cash in one balanced posting |
| Historical correction | `settlement_paid_reversal`, `settlement_paid_correction` | Reversal Dr 1120 / Cr **2200 legacy org payable** (corrects pre-`ec2a5ab` rows); correction Dr 2202 / Cr 1120 — deliberately not a merchant-payable inverse |

Observations (no defect): `booking_wallet_refund` credits concept `wallet_liability` while
`academy_wallet_refund` credits `wallet_liability_spend`; both concepts resolve to **2100**, so the posting is
identical — naming inconsistency only. Legacy extra mapping rows (`booking_card_payment → org_payable 2200`,
`booking_cod_payment → receivable_from_org 1160`) are ignored because `buildLedgerLines` only materialises the
concepts the event declares; they are recorded under **B35** for a future seed cleanup.

### 5J.3 Invariants verified

| Invariant | Evidence |
|---|---|
| Total debits = total credits for every posting shape | Engine `validateBalance` runs inside every `postAccountingEvent`; new tests cover card/wallet/COD/marketplace/academy/membership/tournament/gateway/settlement amounts and reject imbalance |
| Refunds/reversals are exact side inversions over the same accounts (no dropped tax/commission leg) | 13 payment↔refund pairs asserted twice: concept level (unit) **and** DB-resolved chart-account code level (integration) |
| No invented accounts; every posting resolves to an existing active COA row | Integration test resolves each mapping and asserts `chart_of_accounts.is_active = 1` for every account id |
| No partial journal on failure | `postAccountingEvent` wraps ledger + GL projection in one transaction; rollback on any error; `ER_DUP_ENTRY` rolls back and returns `false` |
| Zero/negative lines impossible | `buildLedgerLines` omits `0`, throws on `< 0`; `createLedgerLines`/`createLedgerPair` throw on `<= 0` |
| Tenant/org scoping | Org-scoped lines resolved per org; merged only when side + account **and** organisation match; `validateAccounts` rejects an org posting into another org's account |
| Period handling | `glProjectionService.resolvePeriod` + `validateOpenPeriod` gate every projection (existing suites; not re-tested here) |
| Duplicate/replay safety | DB `ledger_entries.uk_dedup` UNIQUE `(source_type, source_id, event_type, chart_account_id, side)` verified via `information_schema` + application `hasPosting` pre-check + `ER_DUP_ENTRY` path |
| Realtime signal only after durable commit | `accounting:entry-recorded` emitted post-commit, self-committing path only, never on idempotent skips (existing `accounting-entry-event.spec.ts` 3/3) |

### 5J.4 Idempotency — durable vs application-level

| Layer | Guarantee | Class |
|---|---|---|
| `ledger_entries.uk_dedup` | One row per (source, event, account, side); concurrent duplicate insert fails | **Durable (DB)** |
| `ledgerRepository.hasPosting` | Skips a repeat posting before opening a transaction | Application pre-check (outside the transaction) |
| `postAccountingEvent` `ER_DUP_ENTRY` handling | Rolls back, returns `false`, logs — no duplicate journal, no realtime event | **Durable (DB)** |
| `published_events.event_id` / `processed_events(event_id, subscriber_id)` | One publish per event id; one handler run per subscriber | **Durable (DB)** — P4-06 |
| Posting identity granularity | `(source_type, source_id, event_type)` — **no occurrence ordinal** | Limitation → **B35** |

### 5J.5 Confirmed defect fixed (B34)

- **Defect:** `postBookingRefundAccounting` incremented `bookings.coach_recovered_amount` /
  `org_recovered_amount` unconditionally after calling `postAccountingEvent`. A booking refund is legitimately
  triggered twice (`payment:refunded` and `booking:refunded`); the second delivery is skipped by
  `hasPosting`/`uk_dedup`, but before the fix it **still consumed recovery capacity** with no ledger entry —
  a counter that no journal backs, followed by a later refund that can no longer recover the settled economics.
- **Fix:** `postAccountingEvent` now returns `Promise<boolean>` (`true` = this call wrote the journal; `false` =
  `hasPosting` skip or `ER_DUP_ENTRY`) and both recovery-counter updates are gated on
  `if (coachPosted)` / `if (orgPosted)`. Posting policy, accounts, concepts and settlement rules unchanged.
- **Proof (red→green):** `accounting-posting-idempotency.spec.ts` delivers the same `booking:refunded` event
  twice. With the fix, 4 distinct postings occur once each and exactly **2** recovery `UPDATE`s run
  (`coach 15`, `org 45`). Mutating the two guards to `if (true)` produced **1 failed / 5 passed** with
  **4** updates; the source was restored byte-exactly (SHA-256 `62c2c417…`).

### 5J.6 Transaction boundaries and failure windows

1. **Self-committing posting** (events, most refunds): ledger rows + GL projection commit together; the realtime
   signal fires only after that commit. A crash before commit leaves no journal (safe); the event is still
   durable in `published_events`, so the outbox poller re-delivers and the posting is retried idempotently.
2. **Outer-connection posting** (`booking-settlement`, `subscription-activation`, `settlement-correction`): the
   journal is part of the caller's transaction. `postAccountingEvent` returns `true`/`false` but these callers
   ignore it; they commit their own state and post-commit realtime themselves. Safe for the current single
   occurrence per (booking, event); see **B35**.
3. **Event handler failure is logged, not retried:** accounting handlers catch and log errors, so a transient
   DB failure completes the event without a posting (no DLQ replay for in-memory handlers). Documented in
   **B35**; harmless for duplicate-delivery safety, but it is a recovery gap — the durable re-drive path is the
   outbox only when the emit itself is re-delivered.
4. **Money movement vs journal:** refunds move money first, then emit the accounting event; the ledger can lag
   the gateway by one event hop (P4-06 delivery window), never the reverse (no journal without a refund).

### 5J.7 Tests and results

| Command | Result |
|---|---|
| `npx vitest run src/modules/financial/__tests__/accounting-ledger-invariants.spec.ts` | **25 / 25** — domain line construction, balance predicate incl. missing/duplicated leg, engine merge/org split/zero/negative/unknown/missing-mapping rejections, 13 payment↔refund concept inversions, documented `settlement_paid_reversal` exception |
| `npx vitest run src/modules/financial/__tests__/accounting-posting-idempotency.spec.ts` | **6 / 6** — `true` on first post, `false` + no transaction on `hasPosting` skip, `false` + rollback on `ER_DUP_ENTRY`, retry after a hard failure, duplicate refund delivery advances each recovery counter once, unsettled refund never touches recovery |
| pre-fix guard mutation (`if (coachPosted)`/`if (orgPosted)` → `if (true)`) | **1 failed / 5 passed** (4 updates instead of 2); restored byte-exactly (SHA-256) |
| `npx vitest run --config vitest.integration.config.ts src/modules/financial/__tests__/accounting-mapping-integrity.integration.spec.ts` | **31 / 31** against the running `courtzon_v3` (127.0.0.1:3307), **read-only** — 13 DB-resolved chart-account inversions, settled refund pays 1120 (not 1100), gateway 1100→1120+5210, settlement 2202/1120, correction 1120/2200, code-fallback completeness + active COA rows, `uk_dedup` uniqueness/columns |
| `npx vitest run src/modules/financial src/modules/accounting src/modules/settlement` | **404 / 404** (42 files) |
| `npx vitest run --config vitest.integration.config.ts src/modules/booking/__tests__/booking-recovery.integration.spec.ts src/modules/booking/__tests__/booking-refund.integration.spec.ts src/modules/booking/__tests__/booking-refund-idempotency.integration.spec.ts` | **27 / 27** (running MySQL) — recovery bounds, snapshot proration, refund idempotency |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` (frontend untouched) | PASS — 711 files / 3,377 findings |

**Skipped:** the 32 container-based (Testcontainers) integration suites — no new containers allowed; no live
gateway/Paymob Sandbox refund; no period-close/year-close execution (existing `year-closing` suites were not
re-run); no re-posting/repair tool exercise (no such tool exists).

### 5J.8 Residual risks

- **B34 — CLOSED:** recovery counters now follow the journal (see §5J.5).
- **B35 — accounting posting-identity and recovery residuals** (see §14): occurrence-level posting identity,
  outer-connection callers ignoring the posting boolean, in-memory handler failures not re-driven, legacy stale
  mapping rows, and no period-lock test in this task.

## 5K. P4-08 — business-rule coverage gap matrix and focused tests (2026-10-27)

### 5K.1 Method

Re-walked the 45-rule inventory in **§5D** and the per-task findings in **§5E–§5J** against the test files that
exist today, then classified every rule that is not adequately protected. Classification (one per gap):

| Code | Meaning |
|---|---|
| `N` | missing **normal-path** coverage |
| `F` | missing **failure-path** coverage |
| `C` | missing **concurrency/boundary** coverage |
| `X` | **external integration** not verifiable locally (Sandbox/gateway/containers) |
| `L` | **documented architectural limitation** (needs schema/service change or is accepted design) |

**Outcome: 0 confirmed production defects in this task.** Every gap below is either a test gap (now closed),
an already-documented limitation, or work that the plan routes to a later phase. No production file was changed
and no assertion was weakened.

### 5K.2 Gap matrix

| # | Area | Business rule | Existing coverage | Gap | P4-08 disposition |
|---:|---|---|---|---|---|
| 1 | Booking | Create: availability, overlap, double-booking | `booking.concurrency.*` (16), overlap/repository suites | — | Covered (not re-run: persistent DB/Redis) |
| 2 | Booking | Cancel guards: completed/cancelled/already refunded | `cancel-booking.spec`, `cancel-booking.integration.spec` (2) | — | Covered |
| 3 | Booking | Refund economics: proration from the persisted snapshot | `booking-refund.integration`, §5J tests | — | Covered |
| 4 | Booking | Refund boundaries: over-refund clamp, zero refund, zero payable, exhausted recovery capacity, recovered > settled | happy path only | **C** | **Closed:** new `booking-refund-boundaries.spec.ts` (**9**) |
| 5 | Booking | Refund → coach/org settled-vs-unsettled split | `booking-recovery.integration` (8), §5J | — | Covered (integration re-run in P4-07) |
| 6 | Booking | Recurring series: one recognition per series, multi-partial refunds | `recurring-series-payment.r5b.*` | — | Covered; occurrence identity limit → **B35** |
| 7 | Marketplace | Order status state machine + role authority | `order-aggregate`, `change-order-status`, contract specs | — | Covered |
| 8 | Marketplace | Seller must have an active subscription | `checkout-inventory-integrity` (5, B26) | — | Covered |
| 9 | Marketplace | No oversell / restore exactly once | `marketplace-stock-concurrency.integration` (3), integrity (9) | — | Covered |
| 10 | Marketplace | Concurrent cancels / overlapping cleanup workers restoring the same order | sequential + duplicate-event only | **L** | **B31** (needs claim/lease or a durable marker — schema change) |
| 11 | Marketplace | Refund formula incl. cumulative reversals | `marketplace-refund-calc`, `marketplace-cumulative-reversal` | — | Covered |
| 12 | Marketplace | Post-gateway-settlement refund pays from bank (1120) | `marketplace-settled-refund.integration`, §5J mapping test | — | Covered |
| 13 | Payments | Refund guards: status, over-refund, duplicate/concurrent requests | `hardening-refund-*`, `booking-refund-idempotency.integration` | — | Covered |
| 14 | Payments | Wallet refund returns funds through the wallet path | R4 wallet-refund suites | — | Covered |
| 15 | Payments | Webhook HMAC positive **and** negative | positive path mocked; no rejection test | **F** | **B5** — routed to **P5-02** (plan-assigned; not duplicated here) |
| 16 | Payments | Gateway timeout / error / retry against the real provider | mock-gateway unit paths only | **X** | **P5-03/P5-04** (Sandbox approval, **B7**) |
| 17 | Payments | Allocation-scoped partial refunds (recurring) | `recurring-series-payment.r5b.*` (D2-B) | — | Covered |
| 18 | Subscriptions | Eligibility, one effective subscription, approval/renewal/expiry | `subscription-*`, membership P2/P3 | — | Covered |
| 19 | Subscriptions | Activation accounting (cash/card/wallet) posted once | `subscription-cash-activation`, `subscription-accounting-modelb` | — | Covered |
| 20 | Subscriptions | Date-relative fixtures (expired plan/membership) | 3 fixtures fail because dates lapsed | **F** | **B8** — routed to **P7-02** (dates, not logic) |
| 21 | Notifications | Failover, DLQ, replay, digest payload | P4-05 suites (21), module 222/222 | — | Covered |
| 22 | Notifications | Duplicate digest suppression (overlapping hourly/daily runs) | none | **L** | **B32** (needs a window claim; schema/service change) |
| 23 | Notifications | `retry_failed_deliveries` job | type exists, no handler/schedule | **L** | **B32** |
| 24 | Settlements | Entitlement consumption: AVAILABLE only, ON_HOLD/complaint held, org scope | `booking-settlement-unification`, `f3-org-scope`, eligibility integration | — | Covered |
| 25 | Settlements | No double settlement of one booking | unification spec test 3 + entitlement reservation | — | Covered |
| 26 | Settlements | Gateway settlement reversal errors without side effects | `gateway-settlement-reversal.integration` | — | Covered |
| 27 | Settlements | Recovery offset projection vs the accounting posting result | unverified | **L** | **Characterized** (2 tests, §5K.4) → **B35** item 2; fix needs occurrence identity |
| 28 | Accounting | Double entry, refund inversion, duplicate posting | P4-07: 25 + 31 + 6 | — | Covered |
| 29 | Accounting | Durable idempotency (`uk_dedup`) vs application pre-check | P4-07 integration (read-only) | — | Covered |
| 30 | Accounting | Period scope/lock: org authoritative, platform fallback, closed rejection, missing period, org isolation | none | **C** | **Closed:** new `gl-period-lock.spec.ts` (**9**) |
| 31 | Accounting | Second legitimate occurrence of one event type | unverified | **L** | **Characterized** (1 test) → **B35** item 1 |
| 32 | Accounting | Handler failure recovery / retry | unverified | **L** | **Characterized** (2 tests) → **B35** item 3 |
| 33 | Accounting | Legacy stale mapping rows (`org_payable` 2200 / `receivable_from_org` 1160) | ignored by `buildLedgerLines`; no test | **L** | **B35** item 4 (cleanup needs seed/migration — not authorized) |
| 34 | Accounting | Period close / year-close execution | `year-closing` suites exist, not run here | **X** | Not run (no period-close operation authorized) |

**Gap counts:** 34 rules reviewed → **5 gaps closed with new tests** (#4, #27, #30, #31, #32), **4 documented
limitations** (#10, #22, #23, #33), **1 limitation characterized but unfixed** (#27), **3 routed to later
phases** (#15 → P5-02, #16 → P5-03/P5-04, #20 → P7-02), **21 already covered** (#1–#3, #5–#9, #11–#14,
#17–#19, #21, #24–#26, #28, #29).

### 5K.3 Tests added (23)

| File | Tests | What it protects |
|---|---:|---|
| `backend/src/modules/financial/__tests__/gl-period-lock.spec.ts` (new) | **9** | Org period is authoritative even when closed (caller must reject); `resolvePeriod` rejects closed; org→platform fallback; platform postings never read an org period; no covering period is a hard error; closed platform fallback rejected; `validateOpenPeriod` accepts only open ids; org isolation (query bound to the requested org) |
| `backend/src/modules/financial/__tests__/booking-refund-boundaries.spec.ts` (new) | **9** | Over-refund clamped to 100 % of the snapshot; zero refund yields zero economics; 2-decimal proration sums back to the refund; missing booking / zero payable → null; settled share taken from remaining capacity; exhausted capacity; fully unsettled booking; recovered > settled never yields negative capacity |
| `backend/src/modules/financial/__tests__/accounting-posting-idempotency.spec.ts` (extended) | **+3** (now 9) | **B35 characterization:** second same-`(source,event)` posting is skipped even with a different amount (no occurrence ordinal); a hard DB failure aborts the refund journal and the handler swallows it (no automatic retry); a manual re-delivery posts every leg and advances recovery once |
| `backend/src/modules/financial/__tests__/booking-settlement-unification.spec.ts` (extended) | **+2** (now 9) | Recovery offset: full offset + collected projection when the posting succeeds; **B35 characterization** — the collected projection still advances when the posting is skipped |

### 5K.4 Evidence and commands

| Command | Result |
|---|---|
| `npx vitest run src/modules/financial/__tests__/gl-period-lock.spec.ts src/modules/financial/__tests__/booking-refund-boundaries.spec.ts` | **18 / 18** |
| `npx vitest run src/modules/financial/__tests__/accounting-posting-idempotency.spec.ts` | **9 / 9** (6 P4-07 + 3 new) |
| `npx vitest run src/modules/financial/__tests__/booking-settlement-unification.spec.ts` | **9 / 9** (7 existing + 2 new) |
| `npx vitest run src/modules/financial src/modules/accounting src/modules/settlement src/modules/booking` | **729 / 729** (65 files) |
| `npx vitest run src/modules/marketplace src/modules/payment src/modules/notifications` | **478 / 478** (56 files) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` (frontend untouched) | PASS — 711 files / 3,377 findings |

**Not run:** 32 container-based (Testcontainers) suites; Paymob Sandbox / live gateway flows; period-close and
year-close execution; the B8 subscription/membership date-expired fixtures (still failing by design — P7-02);
`proxy-contract.spec.ts` fixture scan (**B28**).

### 5K.5 Confirmed defects vs limitations

- **Confirmed production defects found and fixed in P4-08: none.** No behaviour change was made; the only
  production edit in Phase 4 remains the P4-07 **B34** fix.
- **Newly characterized limitations (not defects to fix here):** posting identity has no occurrence ordinal
  (B35-1); settlement recovery projection advances independently of the posting boolean (B35-2); accounting
  handlers log failures without re-driving them (B35-3). The new tests pin today's behaviour so any future fix
  is a deliberate, reviewed change.
- **External/architectural:** B5 (HMAC negatives — P5-02), B7/P5-04 (Sandbox), B8 (date fixtures — P7-02),
  B31/B32 (B31 concurrency restore, B32 digest/retry), B28 (proxy-contract scan).

## 5L. P4-09 — schema integrity vs baseline, migrations and live metadata (2026-10-27)

### 5L.1 Method (read-only)

- Sources: `database/baseline/001_courtzon_v3.sql` (authoritative baseline), all **210** files in
  `database/migrations/`, the 8 seed files in `database/seeds/`, `backend/docker-entrypoint.sh`,
  `scripts/migrate.sh`, `backend/scripts/migration-guard.sh`, and the **live** `courtzon_v3` schema
  (127.0.0.1:3307) via `information_schema` (**SELECT only**).
- Techniques: static parse of `CREATE TABLE` / `ALTER TABLE … ADD` / `DROP` / `RENAME` / `CREATE INDEX` in the
  baseline and every migration; comparison with live `TABLES`/`COLUMNS`/`STATISTICS`; extraction of SQL table
  references from **735** production `backend/src/**/*.ts` files (excluding specs); extraction and validation of
  every static `INSERT INTO <table>(columns)` / `UPDATE <table> SET columns` against live metadata; comparison of
  `migration_history` (filenames, hashes, timestamps) against the files and git history.
- **No DDL/DML was executed.** No migration, seed, cleanup or repair script was run; no `.env`, dependency,
  Docker file, commit or push was touched. Only this progress document changed.

### 5L.2 Inventory

| Object set | Count |
|---|---:|
| Baseline tables (`CREATE TABLE`) | **328** |
| Live tables (`courtzon_v3`, base tables) | **330** (baseline + `payment_allocations` + `migration_history`) |
| Baseline tables missing from live | **0** |
| Migration files | **210** (`CREATE TABLE` statements: 209; distinct tables created: **198**) |
| Column `ALTER … ADD` operations | **314** filtered column adds (484 raw `ADD`, incl. keys/constraints) |
| Migration-created tables dropped by later migrations | **6** |
| Live columns not in baseline | **45** |
| Baseline columns missing from live | **0** |
| `migration_history` rows | **211** = baseline stamp + 210 files (0 duplicates, 0 pending, 1 applied file missing on disk) |
| Production TS files / distinct SQL table refs | **735** / **349** |
| New P4-09 tests | **0** (verification task; no production change) |

### 5L.3 Findings

| ID | Finding | Evidence | Classification | Impact / follow-up |
|---|---|---|---|---|
| **S-01** | **The baseline is stale relative to the migration chain and the fresh-deploy entrypoint stamps the chain as applied.** Baseline has 328 tables; it lacks **`payment_allocations`** (created by `178_payment_allocations.sql`) and **45 columns** added by `149_gateway_settlements`, `158–161` (Academy), `177_recurring_booking_series`, `193_membership_p2_installments`. All 45 columns + the table exist in the live reference DB. `backend/docker-entrypoint.sh:48-79` imports the baseline and then inserts **every** migration filename into `migration_history` (`SHA2(filename)`) **without executing it**, so a fresh container/DB never applies 149–203. | `information_schema` diff (45 extra live columns, 0 missing); baseline HEAD `3f175281` (2026-10-12) shows a single hand-patched column (`tournaments.max_events_per_player`) — i.e. **not** regenerated; entrypoint lines 48-79 + 110-130. | **Confirmed defect (Critical, release asset/deploy path)** | A fresh deploy / DR restore lacks `payment_allocations` and Academy/settlement/series/membership columns → those features fail at first query. Runtime DB used in this campaign is migrated, so no current-session failure. Follow-up: regenerate the baseline from the full chain **and** make the entrypoint stamp only genuinely applied files (or apply pending ones); add a CI convergence check. Needs an authorized task (baseline regeneration is a DB-derived artefact; not done here). |
| **S-02** | **Org payment settings use non-existent columns.** `org-portal.controller.ts:962` (GET) selects `bfd.account_holder_name`, `bfd.account_number`, `bfd.swift_code`, `bfd.tax_id`; `:980-986` (PUT) inserts/updates the same. `branch_financial_details` actually has `bank_account_name`, `bank_account_number`, `swift` (no `tax_id`). Routes: `org-portal.routes.ts:115-116` (`org.settings.edit`). | Live metadata (15 columns); baseline line 936; correct implementation exists at `branch-financial.repository.ts:31-46` using the real columns. No test covers GET/PUT against the real schema (`org-payment-settings.spec.ts` mocks `pool.query` and asserts SQL text only). | **Confirmed defect (High, reachable)** | GET/PUT `/org/:orgId/payment-settings` fail with `ER_BAD_FIELD_ERROR`; organisations cannot read/save payout settings. Code-only fix (align to real columns or call the existing repository) — **not applied** (P4-09 is read-only verification). |
| **S-03** | **Mobile push-token register/list use non-existent `device_id`.** `mobile.controller.ts:16-19` inserts `device_id` (also in `ON DUPLICATE KEY UPDATE`), and `:70` selects it; `push_tokens` has 12 columns and no `device_id`. Routes: `mobile.routes.ts:9-11`. | Live metadata; migration `073_mobile_platform.sql:2-20`; baseline line 4677. No test. | **Confirmed defect (High, reachable)** | `POST /mobile/push/register` and `GET /mobile/push/tokens` fail; mobile push registration is unusable. Code-only fix (drop `device_id` or store the fingerprint in an existing column). |
| **S-04** | **Resource maintenance CRUD is written against a different table shape.** `resource.repository.ts:174` orders by `start_date`; `:182` inserts `title, description, start_date, end_date, start_time, end_time, reason, status`; `:193-204` updates the same. Actual `resource_maintenance` has `reason, date_from, date_to, is_active, created_by, created_at`. Routes: `organisation.routes.ts:117-120`. | Live metadata (8 columns); baseline line 4776; no migration adds the expected columns; no test. | **Confirmed defect (High, reachable)** | GET/POST/PUT maintenance all fail (read fails on `ORDER BY start_date`); the org resource-maintenance feature is unusable. Fix needs a small mapping decision (`title/description → reason`, `start_date/time → date_from`, `status → is_active`) — code-only but not mechanical. |
| **S-05** | **Dead HR repository method inserts non-existent columns.** `hr.repository.ts:21-24` `createDepartment` inserts `name, description, head_user_id`; the table has `organisation_id NOT NULL`, `head_employee_id`, and no `description`. | Live metadata; baseline line 1839; no migration adds them. **No caller**: `createDepartmentHandler` (`hr.controller.ts:60-70`) writes the correct SQL itself. | **Confirmed defect (Low, dead code)** | No runtime impact today; delete or align the method before it is wired up. |
| **S-06** | **Dead command references a non-existent table.** `activities/commands/update-activity-status.command.ts:41-45` reads/updates `activities`; no `CREATE/DROP TABLE activities` exists in the baseline, any migration, the archive, or git history, and it is not in the live DB. | Repository-wide search; only reference is `transaction-conn.integration.spec.ts` (imports the handler). | **Confirmed defect (Low, dead code / test-only reference)** | No runtime impact; the integration test exercises SQL that cannot run against this schema. Delete or implement the table in a future authorized migration. |
| **S-07** | **Six migration-created tables are intentionally absent** from baseline/live because later migrations drop them: `notification_alerts` (138), `settlement_batches` (139), `tournament_match_players` (138), `referee_assignments` (138), `organisation_coaches` (091), `org_coach_agreements` (091). | `DROP TABLE` lines in 091/138/139; live lists 0 of them; baseline excludes them. | **Legitimate migration-backed change (deprecated)** | None; confirms the baseline correctly omits retired tables. |
| **S-08** | **`payment_allocations` is legitimate but missing from the baseline.** Created by `178_payment_allocations.sql`; live has it with `uk_pa_payment_booking`; code uses it (recurring allocation refunds). | Migration 178:24; live metadata; referenced by `paymentAllocationRepository`. | **Legitimate migration-backed change** — baseline omission is part of **S-01**. | Include it when the baseline is regenerated. |
| **S-09** | **Migration-file drift after application.** 179 of 210 applied files' recorded hash ≠ the on-disk SHA-256 (both full-64 and 12-char conventions present); 201/211 applied files have a git commit timestamp **after** their `applied_at`. The runner only warns and never re-runs. Additionally `migration_history` records **`103b_coa_cleanup.sql`**, which exists nowhere in the repo, archive or git history. | `migration_history` rows vs `sha256` of each file; `git log -1 --format=%cI` per file; file search + `git log --all`. | **Legacy/process finding — unresolved evidence gap** | The live schema is verified against baseline+migrations+code (S-01/S-02…), so this is not a proven schema divergence, but the DB cannot be *proven* byte-identical to the repo chain. Requires a controlled rebuild/convergence run (Phase 9) and recovery of `103b`; no writes permitted here. |
| **S-10** | **Duplicate numeric migration prefixes** — `002` ×3, `017` ×4, `018` ×3, `019` ×2, `020` ×2. | Filenames; `migration_history` shows each applied exactly once in lexical order. No conflicting `CREATE/ALTER` on the same object was found between same-prefix files. | **Legacy naming (additive, applied)** | Ordering is lexical and deterministic today; a future consolidation should renumber. No action required now. |
| **S-11** | **No runtime DDL and no invented reachable tables.** 0 `CREATE/ALTER/DROP TABLE` statements in production `backend/src`; all 349 distinct SQL table references resolve to baseline ∪ migrations ∪ live, except the dead `activities` reference (S-06). | Static scan of 735 files; 27 raw residual tokens were reviewed and are prose/aliases/`ON DUPLICATE KEY UPDATE` artefacts (e.g. “from customers”, “from CourtZon”, `account_holder_name` after `UPDATE`). | **Verified (no defect)** | Table-level schema usage is supported. |
| **S-12** | **No orphan tables from recent work.** Only 1 of the 37 tables created by migrations ≥149 appeared unreferenced by static SQL (`tournament_age_categories`); it is referenced dynamically by the eligibility service, present in baseline (line 6250) and seeded. | Migration/file scan + reference scan. | **Verified (no defect)** | None. |
| **S-13** | **Migration guard policy** — 47 files carry `COURTZON_MIGRATION_ENV: PRODUCTION_SAFE`, **0** carry `LOCAL_DOCKER_ONLY`, 163 are unmarked (defaults to production-safe per the guard). | Counts over all 210 files; `migration-guard.sh` policy. | **Verified (legitimate)** | Chain is fully production-safe; no environment-gated schema left pending. |

**Classification totals:** confirmed defects **6** (S-01 Critical; S-02/S-03/S-04 High; S-05/S-06 Low-dead) ·
legitimate migration-backed **2** (S-07, S-08) · legacy/deprecated **1** (S-10) · legacy/process evidence gap
**1** (S-09) · verified/no-defect **3** (S-11, S-12, S-13).

### 5L.4 B35 stale-mapping provenance (investigation only — no cleanup)

- Live rows (`accounting_event_mapping_lines`, `organisation_id IS NULL`):
  `booking_card_payment.org_payable → 2200` (account id 8), `booking_wallet_payment.org_payable → 2200`,
  `booking_cod_payment.receivable_from_org → 1160` (id 6), `booking_cod_reversal.receivable_from_org → 1160`,
  all `is_active = 1`; `created_at` **2026-08-12T20:19:32Z** for the `org_payable`/`receivable_from_org` rows
  (the older concepts were created at 13:20:20Z the same day).
- **Provenance:** introduced by `database/migrations/113_financial_custody_audit.sql:25` (custody model change:
  org share → `org_payable` 2200; COD → `receivable_from_org` 1160) and re-asserted by
  `117_accounting_mapping_reconciliation.sql:49`; `database/seeds/005_accounting_defaults.sql:189-230`
  re-inserts the same rows idempotently (`NOT EXISTS` guards). Git: 113 committed 2026-08-13, seed last updated
  2026-09-12 (the seed already documents “NOT org_payable (2200)” for the newer payout model).
- **Why they are harmless:** the custody model moved to `merchant_payable` 2202 / `marketplace_receivable` 1161
  (resolved by `CONCEPT_ACCOUNT_CODE_DEFAULTS`), and `buildLedgerLines` only materialises the concepts the event
  actually supplies — the stale rows are never requested. Verified by the P4-07 mapping integration suite
  (13 payment/refund pairs resolve to 2202/1161, read-only).
- **Classification:** legacy/deprecated seed+migration rows (not invented). **No cleanup performed** (requires a
  seed/migration change — B35-4). Follow-up: a future seed cleanup plus a regression assertion that
  `booking_card_payment` resolves `merchant_payable` (already covered) and that legacy concepts are inactive.

### 5L.5 Validation executed

| Command / check | Result |
|---|---|
| Read-only `information_schema` diff (baseline vs live) | 328 baseline tables / 330 live; **0** baseline tables or columns missing from live; **45** live columns + `payment_allocations` absent from baseline |
| Static migration/baseline/AST audit (210 files, 8 seeds, 735 TS files) | 209 `CREATE TABLE` statements (198 distinct), 314 column adds, 6 dropped tables, 0 runtime DDL, 0 unknown reachable tables |
| `migration_history` vs files/git | 211 rows, 0 duplicates/pending, 1 missing file (`103b`), 179/210 hash mismatches, 201/211 modified after apply |
| `npx vitest run src/infrastructure/migrations src/modules/financial/__tests__/f23-baseline-integrity.spec.ts src/modules/financial/__tests__/f24-control-account-direction.spec.ts src/modules/financial/__tests__/g8-accounting-mapping.spec.ts src/modules/financial/__tests__/gl-period-lock.spec.ts` | **68 / 68 PASS** (6 files) |
| `npx vitest run --config vitest.integration.config.ts src/modules/financial/__tests__/accounting-mapping-integrity.integration.spec.ts` | **31 / 31 PASS** (read-only against the live DB) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` | PASS — 711 files / 3,377 findings |

**Not run / not verifiable here:** the container-based `baseline-convergence.integration.spec.ts` and
`migration-guard.integration.spec.ts` (Testcontainers/Docker `exec`, no containers permitted) — the former would
actually *fail* today for the same reason as S-01 if executed; no fresh-DB baseline import (no DB writes);
production/Hostinger schema was not inspected; `103b_coa_cleanup.sql` content is unrecoverable from the repo.
**The baseline is therefore not fully verified as a fresh-deploy artefact** — only its delta against the live
chain-applied schema and the code is proven.

### 5L.6 Related deployment observation (not a schema-reference defect)

`backend/docker-entrypoint.sh:48-54` imports only `database/seeds/001_baseline.sql` on an empty database; the
accounting seeds `004_chart_of_accounts`, `005_accounting_defaults`, `006_account_templates` are **not** applied
(and the entrypoint marks failed migrations as applied despite warnings, lines 118-130). This is a
reference-data/deploy-path gap consistent with AGENTS’ known “empty accounting screens” incident; recorded here
for the Phase 9 deployment audit, **not** changed.

## 5M. P4-10 — Phase 4 evidence package and traceability matrix (2026-10-27)

### 5M.1 Method and sources (documentation-only)

- **Sources reconciled:** §5D (P4-01 inventory), §5E–§5I (P4-02…P4-06), §5J (P4-07 accounting),
  §5K (P4-08 coverage), §5L (P4-09 schema), the Phase 4 checklist (§6), the evidence log (§13), the risk
  register (§14), the audit trail (§15) and the per-task compliance records (§17D–§17K).
- **Cross-checks applied:** every recorded test count was matched against its §13/§17 record; every defect and
  risk ID was traced to a fix/test or an explicit open status; the 100-item denominator and phase subtotals
  were recomputed; no result was inferred where the record states “not run”.
- **No production/test/schema change**, no DB writes, no Docker/Git operation. One supplementary **read-only
  test re-run** was made solely to reconcile a numeric inconsistency (§5M.4 D-1); it did not modify any file.
- **Totals derived from the record (not new measurements):** 9 audit tasks (P4-01…P4-09) + this package;
  **15 production defects fixed** (P4-02 ×2, P4-03 ×1, P4-04 ×3, P4-05 ×7, P4-06 ×1, P4-07 ×1);
  **161 new focused backend tests recorded** across P4-02…P4-08 (21 + 16 + 12 + 21 + 6 + 62 + 23 — sum of
  per-task suite counts, not independently deduplicated); **6 confirmed but unfixed code/schema defects**
  from P4-09 (S-01…S-06 → **B36/B37**); **0 production changes in P4-08/P4-09/P4-10**.

### 5M.2 Phase 4 evidence summary (P4-01 → P4-10)

| Task | Area | Key evidence | Defects / risks | Recorded verification | Status |
|---|---|---|---|---|---|
| **P4-01** | Business-rule/test inventory | 45 rules / 8 areas; baseline **308** unit spec files / **3,740** tests / **163** integration files; B24 route/page/nav table; ranked gaps | Seeds B24 (core), B25, B26, B27, B5; no code change | Inspection only; no tests executed for correctness | **DONE** |
| **P4-02** | Auth/session/RBAC/tenant isolation | 26 role slugs read-only; 5 page gates aligned; 21 new tests (community 15, order access 4, logout 2); focused **364/364** (35 files); frontend **1414/1414** | Fixed: marketplace order **IDOR**, logout-all-devices no-op; **B24** core fixed (nav residual); **B25 closed**; **B28** documented | tsc 0; `lint:gate` PASS; DB SELECT-only | **DONE** |
| **P4-03** | Booking concurrency/locks/transactions | Lock tokens → per-acquisition UUID at 4 sites; `redis-lock` **13/13**, wiring **3/3**, real concurrency **16/16**; booking+scheduling unit **336/336** (25 files) | Fixed: stale lock release; **B29 resolved**; **B30** design limits | tsc 0; `lint:gate` PASS; SHA-256 mutation restore | **DONE** |
| **P4-04** | Marketplace inventory/oversell | Conditional decrement proven under real concurrency; `checkout-inventory-integrity` **9/9**, stock concurrency **3/3**, marketplace **218/218** (21 files) | Fixed: 3 restoration defects; **B26 closed**; **B31** limitations | tsc 0; `lint:gate` PASS; 3 mutation proofs | **DONE** |
| **P4-05** | Subscriptions/notifications/jobs | 21 tests (failover 6, DLQ 5, replay 7, digest 3); notifications **222/222** (28 files); subscriptions **126/129** | Fixed: 7 notification defects; **B27 closed**; **B32**; **B8** pre-existing | tsc 0; `lint:gate` PASS; 6 mutation proofs; external providers **not** tested | **DONE** |
| **P4-06** | EventBus/Socket.IO/idempotency | ALS-scoped after-commit hooks; `database.transaction` **6/6**; pre-fix **2 failed/4 passed**; focused **284/284** (22 files) | Fixed: global hook queue (phantom/never-flushed events); **B33** limits | tsc 0; `lint:gate` PASS; SHA-256 restore | **DONE** |
| **P4-07** | Accounting integrity | Chain traced; 13 payment/refund inversions at concept + DB-code level; `uk_dedup` UNIQUE verified; tests **25 + 6 + 31**; focused **404/404** (42 files); refund integration **27/27** | Fixed: **B34** recovery-counter drift; **B35** residuals (characterized) | tsc 0; `lint:gate` PASS; DB reads only | **DONE** |
| **P4-08** | Business-rule coverage (normal/failure/concurrency/boundary) | 34-rule gap matrix; **23 new tests** (period lock 9, refund boundaries 9, B35 characterization 5); financial+booking **729/729** (65 files) | **0 defects**; B35 items characterized; B5/B8/B28 routed | tsc 0; `lint:gate` PASS | **DONE** |
| **P4-09** | Schema integrity (baseline/migrations/live) | Baseline 328 tables, 210 migrations, live 330; 45 columns + `payment_allocations` absent from baseline; 0 invented reachable tables; **S-01…S-13** | **6 confirmed defects: S-01 (Critical), S-02/03/04 (High), S-05/06 (Low/dead)** → **B36/B37**; B35 provenance explained | Focused **68/68**; mapping integration **31/31**; tsc 0; `lint:gate` PASS; no writes | **DONE** |
| **P4-10** | Evidence package & reconciliation | This section; 14-row traceability matrix; D-1/D-2 corrections; risk preservation | **0 new defects**; documentation inconsistencies found and reconciled (D-1/D-2) | Doc-invariant script + one read-only re-run (**336/336**, 25 files) | **DONE** |

### 5M.3 Traceability matrix (Phase 4 findings → evidence → status → follow-up)

| # | Task / area | Defect or risk | Evidence (section + tests) | Status | Follow-up |
|---:|---|---|---|---|---|
| 1 | P4-01 inventory | B24 permission-key drift (later fixed in P4-02) | §5D inventory + B24 table; §5E.4 read-only grants | Tested/fixed (core) | Nav residual tracked under B24 (P7/P8) |
| 2 | P4-01 inventory | B25 messaging REST authz **0 tests** | §5D ranked gaps; closed in P4-02 with 15 tests | **Closed** | — |
| 3 | P4-01 inventory | B26 seller-subscription rejection untested | §5D; closed in P4-04 with 5 tests | **Closed** | — |
| 4 | P4-01 inventory | B27 notification failover/DLQ **0 refs** | §5D; closed in P4-05 with 21 tests | **Closed** | — |
| 5 | P4-01 inventory | B5 webhook HMAC negatives missing | §5D (§5K row 15) | Documented | **P5-02** |
| 6 | P4-02 auth/tenant | Marketplace order IDOR (`getOrderForUser`) | §5E.5; `order-access-isolation.spec.ts` 4/4 (red 2 → green) | **Fixed + tested** | Regression guard stays in focused auth suite |
| 7 | P4-02 auth/tenant | Logout-all-devices no-op | §5E.5; `logout-all-devices.spec.ts` 2/2 (red 1 → green) | **Fixed + tested** | — |
| 8 | P4-02 auth/tenant | B28 proxy-contract spec scans frontend test fixtures | §5E.8; 2 failing assertions recorded | Documented (pre-existing) | **P7-02/P7-09** |
| 9 | P4-03 booking | Non-unique lock owner token (stale release deletes newer lock) | §5F; `redis-lock` 13, `lock-owner-wiring` 3; mutation 1/3 | **Fixed + tested** | — |
| 10 | P4-03 booking | B29 (lock tests/ownership) | §5F; resolved by #9 | **Resolved** | — |
| 11 | P4-03 booking | B30 prepare pre-check outside tx / no renewal / recurring deadlock window | §5F.7; design limits | Documented | P8/P9 hardening |
| 12 | P4-04 marketplace | Double stock restore on card failure | §5G.2; `checkout-inventory-integrity` (mutation 1 failed/8 passed) | **Fixed + tested** | — |
| 13 | P4-04 marketplace | Over-restore of non-decremented items | §5G.2; same suite | **Fixed + tested** | — |
| 14 | P4-04 marketplace | Duplicate `payment:failed` restore | §5G.2; same suite | **Fixed + tested** | — |
| 15 | P4-04 marketplace | B31 atomicity / concurrent-restore limits | §5G.3, §5G.5 | Documented | Phase 5/9 hardening (schema/claim) |
| 16 | P4-05 notifications | B27 seven delivery defects (success:false, DLQ, attempts, replay, resend, prefs, digest) | §5H.3; 21 tests; 6 mutation proofs | **Closed/fixed** | — |
| 17 | P4-05 notifications | B32 digest duplication, unregistered retry job, failover semantics, non-atomic guard | §5H.6 | Documented | Phase 7/9 (needs schema/window claim) |
| 18 | P4-05 subscriptions | B8 three date-expired fixtures | §5H.5; 126/129 | Documented (pre-existing) | **P7-02** |
| 19 | P4-06 events | Global after-commit hook queue (cross-tx phantom events; outside-tx never flushed) | §5I.3; `database.transaction` 6/6; pre-fix 2 failed/4 passed | **Fixed + tested** | — |
| 20 | P4-06 events | B33 unawaited emits, no event DLQ, at-least-once, cursor race, no socket replay | §5I.7 | Documented | P8-09 / Phase 9 |
| 21 | P4-07 accounting | B34 recovery counters advanced on skipped posting | §5J.5; `accounting-posting-idempotency` 6/6; mutation 1 failed/5 passed | **Fixed (B34 closed)** | — |
| 22 | P4-07 accounting | B35-1 posting identity lacks occurrence ordinal | §5J.8; P4-08 characterization test | Characterized | Phase 5/9 (schema-level) |
| 23 | P4-07 accounting | B35-2 outer-conn recovery projection ignores posting result | §5J.8; P4-08 characterization test | Characterized | Phase 5/9 with B35-1 |
| 24 | P4-07 accounting | B35-3 handler failure not re-driven | §5J.8; P4-08 failure/re-delivery tests | Characterized | Phase 9 (durable retry) |
| 25 | P4-07 accounting | B35-4 stale mapping rows (`org_payable` 2200 / `receivable_from_org` 1160) | §5L.4 provenance (113/117 + seed 005); ignored by `buildLedgerLines` | Documented (legacy, harmless) | Authorized seed/migration cleanup |
| 26 | P4-08 coverage | 5 gaps closed (period lock, refund boundaries, B35 characterization) | §5K.3; 23 tests; **729/729**, **478/478** | **Tested/characterized** | — |
| 27 | P4-08 coverage | B5/B8/B28 routed; B31/B32/B35 limitations | §5K.2 matrix | Documented | P5-02 / P7-02 / P7-09 |
| 28 | P4-09 schema | **B36 / S-01 — stale baseline + entrypoint stamps chain on fresh DB** | §5L.3; baseline 328 vs live 330; 45 columns + `payment_allocations`; entrypoint 48–79 | **Confirmed defect — Critical, OPEN** | Authorized baseline regeneration + entrypoint/CI convergence fix (**Phase 9**), before any rebuild/DR test |
| 29 | P4-09 schema | **B37 / S-02 — org payment-settings columns** | §5L.3; `org-portal.controller.ts:962,980-986` vs `branch_financial_details` | **Confirmed defect — High, OPEN** | Dedicated authorized code-fix task (code-only) |
| 30 | P4-09 schema | **B37 / S-03 — mobile push `device_id`** | §5L.3; `mobile.controller.ts:16-19,70` | **Confirmed defect — High, OPEN** | Same code-fix task |
| 31 | P4-09 schema | **B37 / S-04 — resource-maintenance shape** | §5L.3; `resource.repository.ts:174,182,193-204` | **Confirmed defect — High, OPEN** | Same task (needs column-mapping decision) |
| 32 | P4-09 schema | S-05/S-06 dead code (`hr.repository.createDepartment`, `activities` command) | §5L.3 | **Confirmed — Low/dead, OPEN** | Delete/align in the code-fix task |
| 33 | P4-09 schema | S-07/S-08/S-10…S-13 | §5L.3 | Legitimate/deprecated/verified | Baseline regeneration should preserve S-07 exclusions and add S-08 |
| 34 | P4-09 schema | S-09 migration hash drift, 201/211 edited after apply, `103b` missing | §5L.3, §5L.5 | **Unresolved evidence gap** | Phase 9 controlled rebuild/convergence; recover `103b` |
| 35 | P4-10 package | D-1 count inconsistency (333 vs 336) | §5M.4; re-run **336/336** (25 files) | **Reconciled/corrected** | None |
| 36 | P4-10 package | D-2 audit-trail rows missing for P4-04/P4-05 | §5M.4; backfilled from §17F/§17G | **Reconciled/backfilled** | None |

### 5M.4 Reconciliation findings (no silent corrections)

- **D-1 — numeric inconsistency (resolved and recorded).** The §6 P4-03 row recorded booking+scheduling unit
  **333/333**, while §13, §15 and §17E recorded **336/336 (25 files)**. P4-10 re-ran exactly
  `npx vitest run src/modules/booking src/modules/scheduling` on the current tree → **336/336 (25 files)**.
  The §6 value is corrected to 336/336 and marked “see §5M.4 D-1”. **Limitation:** a current re-run cannot
  prove which number the original P4-03 session observed; the contemporaneous §17E record (336/336) is treated
  as authoritative, and the discrepancy is disclosed rather than hidden.
- **D-2 — missing audit-trail rows (backfilled).** §15 contained P4-06, P4-07, P4-08 and P4-09 rows but not
  P4-04/P4-05, although §6, §13, §17F and §17G contain their evidence. P4-10 added the two missing rows using
  only the existing §17F/§17G text (no new results). This is a documentation repair, not a re-classification.
- **D-3 — no other numeric/status contradictions found** among the Phase 4 suite counts (21, 16, 12, 21, 6,
  62, 23 new tests; 364, 336, 404, 729, 478, 68 focused runs), the defect counts (2, 1, 3, 7, 1, 1) or the risk
  statuses (B24 residual; B25/B26/B27/B29/B34 closed/resolved; B28/B30–B33/B35–B37 open). The check covered
  §5D–§5L, §6, §13, §14, §15 and §17D–§17K.
- **D-4 — evidence that cannot be reconciled by documentation alone:** S-09 (hash drift/`103b`), container
  suites, Sandbox/providers, the fresh-DB baseline import and the production schema. These remain explicitly
  unverified (see §5M.7), not “passed”.

### 5M.5 Risk register preservation (no status changes in P4-10)

- **Closed/resolved before P4-10 (unchanged):** B25, B26, B27, B29, B34; B24 core fixed with nav residual;
  B9 Stage A; B10/B11/B12; B2/B3 resolved.
- **Open and preserved:** **B5** (HMAC negatives → P5-02), **B7/P5-04** (Sandbox approval), **B8** (date
  fixtures → P7-02), **B13/B14/AR-2** (dependency/Docker deferrals), **B19–B22** (type/lint coverage),
  **B23** (residual evidence gaps), **B28** (proxy-contract scan), **B30** (booking design limits),
  **B31** (inventory atomicity), **B32** (notification residue), **B33** (event-bus limits), **B35**
  (accounting identity/replay), **B36** (baseline/convergence — **Critical**), **B37** (endpoint schema
  mismatches — **High**), plus **B4/B6/B15–B18/AR-1** as recorded in §14.
- P4-10 **adds no risk and closes none**. B36/B37 are explicitly carried into the next phases; they are not
  “resolved by documentation”.

### 5M.6 Package validation

| Check | Result |
|---|---|
| 100-item denominator and subtotal arithmetic | Phases 1–4 = 10+10+10+10, Phase 6 = 2, Phases 7/8 = 1+1 → **44/100 (44 %)**; Phase 4 **10/10 (100 %)** |
| Phase 4 checklist rows P4-01…P4-10 | **10 DONE**, no `TODO`/`IN_PROGRESS` remaining |
| Traceability matrix rows | **36 rows** covering every Phase 4 defect/risk and D-1/D-2 |
| Risk IDs preserved | B5, B7, B8, B13, B14, B19–B22, B28, B30–B37, AR-1/AR-2 all present in §14/§5M.5 |
| Test-count reconciliation | §13/§17/§6 cross-checked; one mismatch (D-1) found, re-measured and disclosed |
| Audit-trail completeness | P4-04/P4-05 rows restored (D-2); P4-10 row added |
| Files changed in P4-10 | `docs/release/COURTZON_RELEASE_PROGRESS.md` only |
| DB/Docker/Git operations | **None** (no SQL, no containers, no commits/pushes) |

### 5M.7 Unresolved limitations carried forward

1. **B36:** the baseline is not a complete fresh-deploy artefact and the entrypoint stamps the chain; a fresh
   DB was **not** created or tested (write-free task). Baseline completeness is proven only as a delta against
   the migrated reference DB, not by a fresh import.
2. **B37:** the three endpoint mismatches are proven from code + authoritative schema metadata but were **not**
   executed against a live server/DB in this task.
3. **S-09:** migration-history hash drift and the missing `103b_coa_cleanup.sql` cannot be resolved by
   documentation; a controlled rebuild/convergence run (Phase 9) is required.
4. **External integrations:** 32 Testcontainers suites, Paymob Sandbox, live email/SMS/push/webhook providers
   and production schema remain unverified (B5/B7/B8/B28/B33).
5. **Test totals** are the sum of per-task recorded suites, not an independently deduplicated inventory;
   P4-01’s historical baseline (308 spec files / 3,740 tests) reflects the tree at that time.

### 5M.8 Phase 4 acceptance decision

- **Plan criterion:** “critical workflows have documented rules and tests for normal, failure, concurrency, and
  boundary scenarios.”
- **Evidence:** §5D documents 45 rules; every audited area has executable normal/failure coverage; concurrency
  is proven by real MySQL/Redis runs for booking and marketplace and by DB constraints for accounting; boundary
  cases were added in P4-08; §5K classifies every remaining gap and §5M.3 traces it.
- **Decision: Phase 4 checklist is 10/10 and the audit acceptance criterion is MET for the audited workflows.**
  This is **not** a release-readiness claim: **B36 (Critical)** and **B37 (High)** are open release-blocking
  follow-ups, and the external/Sandbox and fresh-deploy evidence remains unverified as listed in §5M.7.
  Phase 5 is **not started** by this task.

## 6. Checklist — Phase 4 (10/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P4-01 | Collect/reconcile existing audits & tests | **DONE** | Evidence-based inventory in **§5D**: **45 business rules** across 8 areas mapped to source + tests + gaps; test baseline re-measured (**308** unit spec files / **3,740** test entries; **163** integration spec files), per-module distribution, **B24** route/page/nav permission mapping table, ranked coverage gaps, and verified status of B5/B7/B13/B14/AR-2/B19–B24. Key findings: messaging **REST** authorization has **0** tests (socket rooms are covered), webhook HMAC negative path is still untested (B5), seller-subscription checkout rejection has no negative test, notification failover/DLQ has **0** test references, brute-force lockout has **0** tests. No production/test/DB change; no test modified. |
| P4-02 | Auth/session/RBAC/tenant audit | **DONE** | **§5E**: audited auth/session/token lifecycle, RBAC resolution (777 `requirePermission` sites), guards/org scoping, and tenant isolation for booking/accounting/settlement/marketplace/messaging. **B24 resolved with authoritative read-only DB grants** (Docker `courtzon_v3`: 26 role slugs): route/page/nav mismatches confirmed and the **blank-page class fixed** by aligning 5 page gates to the canonical route keys (no permission granted; no role loses access). **2 confirmed defects fixed with red→green tests:** marketplace order **IDOR** (`getOrderForUser` unfiltered fallback exposed any order to any `marketplace.order.view` holder) and **"logout all devices" no-op** (public route never set `userId`). Added **21 tests** (community REST authz 15, marketplace order access 4, logout all-devices 2) + 5 updated frontend grant tests. Evidence: DB SELECT-only audit, focused backend **364/364** (35 files), backend `tsc --noEmit` 0, frontend `tsc -b --force` 0, `lint:gate` PASS (711/3,377), full frontend **1414/1414**. Pre-existing unrelated failure found: `proxy-contract.spec.ts` scans frontend **test** files (B28). |
| P4-03 | Booking rules/concurrency audit | **DONE** | **§5F**: traced create (card/cash), prepare→confirm, recurring, tournament reservation and scheduling flows through Redis locks, DB transaction, commit/rollback and release. **Lock primitive had 0 tests** — added `redis-lock.spec.ts` (**13**): key isolation, 15s/10min TTLs, compare-and-delete ownership, partial-acquisition rollback, budget exhaustion, prepare refresh. **Confirmed defect fixed:** lock owners were per-user (`user:<id>`), so a stale release after TTL expiry could delete a newer same-user acquisition's lock — replaced with a per-acquisition UUID token (`createLockOwner`) at 4 call sites (booking create/prepare, tournament reservation, coach scheduling). Real concurrency evidence: `booking.concurrency.service.integration.spec.ts` + repository spec **16/16** against the running MySQL/Redis (identical, partial-overlap, adjacent, duplicate-normalisation, terminal-rebooking), plus booking+scheduling unit **336/336** (see §5M.4 D-1 for the corrected record), backend `tsc --noEmit` **0**, frontend `lint:gate` PASS. DB authoritative guard verified: `resources` row `FOR UPDATE` + overlap count; status-blind unique slot keys were intentionally dropped (migration 140, confirmed by `SHOW INDEX`). Documented residual limitations (prepare pre-check outside a transaction, 15s TTL vs post-commit charge, recurring multi-resource deadlock window, no renewal) — **B29/B30**. |
| P4-04 | Marketplace inventory/oversell audit | **DONE** | **§5G**: traced checkout → per-seller orders → conditional stock decrement → payment → fulfil/cancel/refund/abandoned-cleanup. Conditional `UPDATE … WHERE quantity >= ?` prevents overselling (real concurrent evidence: 10 overlapping decrements against qty 5 → exactly 5 succeed, stock 0; qty 3 with decrements of 2 → 1 succeeds). **3 confirmed inventory-restoration defects fixed** with red→green proofs: (1) card failure restored stock **twice** (inner branch + outer catch) and left orders pending → now one restore + orders cancelled; (2) a part-way decrement failure restored items that were never decremented → now restores only decremented items in reverse; (3) a repeated `payment:failed` event could restore twice → terminal guard + early return. **B26 closed**: 5 subscription-enforcement tests (no plan / expired / suspended / cancelled rejected; active seller proceeds). Tests: new `checkout-inventory-integrity.spec.ts` **9/9**, new `marketplace-stock-concurrency.integration.spec.ts` **3/3** (real MySQL concurrency), marketplace suite **218/218** (21 files), backend `tsc --noEmit` **0**, `lint:gate` PASS. Residual crash-window/atomicity limits recorded as **B31**. |
| P4-05 | Subscriptions/notifications/reports/jobs audit | **DONE** | **§5H**: traced the org-subscription lifecycle (request → approve/reject/reopen → activation → chained renewal → expiry → reminders; transactional + `FOR UPDATE`, one effective subscription, single scheduled renewal, `pending` promoted only when `start_date <= CURDATE()`; tests 126/129 with 3 **pre-existing date-expired fixtures** — B8). **B27 closed with 7 confirmed notification defects fixed** (red→green, 6 mutation proofs): provider `success:false` treated as success; DLQ only on the success path (never on failure); attempts never incremented on failure; replay created a delivery but **never enqueued** it and deleted the DLQ row; retried jobs could re-send a delivered notification; malformed preference JSON crashed dispatch; digest payload used legacy fields (`notificationCount`/`frequency`) so the worker rendered an undefined count/category. New tests: failover **6**, DLQ **5**, replay **7**, digest **3** (21); notifications suite **222/222** (28 files); `tsc` **0**; `lint:gate` PASS. Residual digest-duplication and job-registration gaps recorded as **B32**. |
| P4-06 | EventBus/Socket.IO/idempotency/races | **DONE** | **§5I**: traced `emit → published_events (same conn) → after-commit enqueue → subscriber worker (processed_events unique) → Socket.IO rooms → frontend cache/reconnect reconcile`, plus the outbox poller recovery path. **Confirmed defect fixed:** after-commit hooks lived in a module-global array, so an overlapping transaction's commit could flush (and publish) another transaction's buffered events — including a transaction that later rolled back; events emitted **outside** a transaction were buffered and never flushed. Hooks are now ALS-scoped per transaction and run immediately when no transaction exists. New `database.transaction.spec.ts` **6/6**; pre-fix swap of the old file → **2 failed / 4 passed**; restored byte-exactly. Focused `src/shared` + realtime + tx suite **284/284** (22 files), backend `tsc` **0**, `lint:gate` PASS. Durable guarantees vs limits documented (**B33**: unawaited emits 255/366, no event dead-letter store, at-least-once duplicate window, cursor-init race, no socket replay). |
| P4-07 | Accounting consistency audit | **DONE** | **§5J**: traced the full posting chain `domain write → eventBusV2.emit (published_events on the same conn) → after-commit subscriber → accounting listener → postAccountingEvent (hasPosting → resolveMapping → validateAccounts → buildLedgerLines → validateBalance → ledger_entries/uk_dedup → general_ledger projection → commit → accounting:entry-recorded)` for bookings (card/wallet/COD/series), marketplace (card/wallet/cash), academy, membership, tournament, gateway clearing/settlement, merchant payouts and historical corrections. **Verified:** debits = credits on every shape; refunds are exact chart-account inversions (13 pairs proven at concept level and again on DB-resolved codes); no invented accounts (every account active in `chart_of_accounts`); zero/negative/unknown/missing-mapping legs rejected; org attribution preserved (merge only same side+account+org); `ledger_entries.uk_dedup` is a **UNIQUE** key `(source_type, source_id, event_type, chart_account_id, side)`; `hasPosting` is only an application pre-check. **Confirmed defect fixed (B34):** the booking-refund recovery counters (`coach_recovered_amount`/`org_recovered_amount`) advanced even when `postAccountingEvent` skipped the posting, so the duplicate `payment:refunded` + `booking:refunded` delivery consumed recovery capacity without a journal entry — `postAccountingEvent` now returns `boolean` and both updates are gated on it (mutation proof **1 failed / 5 passed**, 4 vs 2 updates, SHA-256 restore). New tests: `accounting-ledger-invariants.spec.ts` **25/25**, `accounting-posting-idempotency.spec.ts` **6/6**, `accounting-mapping-integrity.integration.spec.ts` **31/31** (read-only against running MySQL). Focused financial+accounting+settlement **404/404** (42 files), booking refund/recovery integration **27/27**, backend `tsc` **0**, `lint:gate` PASS. Residuals documented as **B35**. |
| P4-08 | Document rules + add tests | **DONE** | **§5K**: re-walked the 45-rule inventory against current tests and produced a **34-rule gap matrix** across booking, marketplace, payments/refunds, subscriptions, notifications, settlements and accounting, each row classified (`N` normal / `F` failure / `C` concurrency-boundary / `X` external / `L` limitation). **23 new tests in 4 files, 0 production changes:** period-lock/scope boundaries (9), booking refund arithmetic boundaries (9), B35 posting-identity + handler-failure characterization (3), B35 recovery-offset projection characterization (2). No confirmed production defect was found in this task; every remaining gap is an already-documented limitation (**B31/B32/B35**), an external dependency (**B7/P5-04**, Testcontainers), or plan-routed later (**B5**→P5-02, **B8**→P7-02, **B28**→P7-02/P7-09). Results: new files **18/18**, extended files **9/9** + **9/9**, financial+accounting+settlement+booking **729/729** (65 files), marketplace+payment+notifications **478/478** (56 files), backend `tsc` **0**, `lint:gate` PASS (711/3,377). |
| P4-09 | Confirm no invented schema | **DONE** | **§5L**: read-only audit of the baseline (328 tables), **210** migrations (209 `CREATE TABLE`, 314 column adds, 6 later-dropped tables), 8 seeds, the deploy entrypoint and the live `courtzon_v3` metadata (330 tables, 3,674 columns, 1,334 indexes), plus SQL table/column extraction from **735** production TS files. **Verified:** 0 baseline tables/columns missing live, 0 runtime DDL, 0 unknown reachable table refs, 12 Phase-4 tables/columns/indexes all present (`uk_dedup`, recovery columns, `payment_allocations`, …), 6 dropped tables correctly absent, fully production-safe marker chain. **Confirmed defects:** **S-01 (Critical)** baseline lacks `payment_allocations` + **45** migration-added columns while the Docker entrypoint stamps the whole chain as applied on a fresh DB (fresh deploy/DR gap); **S-02/S-03/S-04 (High)** reachable endpoints use non-existent columns (`branch_financial_details`, `push_tokens`, `resource_maintenance` — org payment settings, mobile push, resource maintenance); **S-05/S-06 (Low, dead code)** HR `createDepartment` and an `activities` command reference unsupported columns/tables. **B35 provenance:** legacy rows from migrations 113/117 re-asserted by seed 005 (2200/1160), harmless because `buildLedgerLines` only materialises supplied concepts — no cleanup. **Unresolved:** migration-hash drift (179/210), 201/211 edited after apply, `103b_coa_cleanup.sql` recorded but absent from repo/archive/git, duplicate numeric prefixes. Validation: focused **68/68**, read-only mapping integration **31/31**, `tsc` 0, `lint:gate` PASS. **No writes, no production changes**; new risks **B36** (baseline/deploy) and **B37** (code↔schema endpoint mismatches). |
| P4-10 | Phase evidence package | **DONE** | **§5M**: consolidated P4-01…P4-09 into a **10-row evidence summary** (15 defects fixed, 161 recorded new tests, 6 unfixed P4-09 defects) and a **36-row traceability matrix** (task/area, defect/risk, evidence + test reference, status, follow-up), preserving every open risk (**B5, B7/P5-04, B8, B13/B14/AR-2, B19–B22, B28, B30–B37**). Reconciliation found and disclosed **D-1** (P4-03 count 333 vs 336; re-ran read-only → **336/336**, 25 files, §6 corrected with pointer) and **D-2** (§15 missing P4-04/P4-05 rows, backfilled from §17F/§17G); no other numeric/status contradictions. Explicitly records **B36 (Critical: stale baseline + fresh-DB stamping)** and **B37 (High: endpoint schema mismatches + dead code)** as open follow-ups. Documentation-only; doc-invariant checks PASS; no DB/Docker/Git operation. |

**Phase 4 acceptance:** **MET for the audit scope** — all 10 checklist items DONE; 45 rules documented, normal/
failure/concurrency/boundary coverage recorded and traceable in **§5M**; open release-blocking follow-ups
**B36** (Critical) and **B37** (High) are explicitly preserved and not claimed as fixed. This is not a
release-readiness claim.

## 7. Checklist - Phase 5 (10/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P5-01 | Payment lifecycle map + test matrix | **DONE** | **§5N**: mapped 12 payment flows (booking card/prepare/cash, recurring series, marketplace, org subscription, membership, academy, tournament, wallet top-up, refunds, settlement/reconciliation) with states, authoritative persistence, events, accounting and recovery. Recorded `payment_transactions` enum/indexes, the final-state/idempotency guards, and a **45-row Phase 5 matrix** (`EXISTS / EXTEND / MISSING / BLOCKED`). New findings: **B38** duplicate-charge window (gateway called before local row, `special_reference` includes `Date.now()`), **B39** webhook replay marked before processing, **B40** no partial-refund representation for single payments; **B5** HMAC tests absent; **B7/P5-04** Sandbox unverified; **B36** fresh-DB prerequisite preserved. Payment unit suite **38/38** (7 files, read-only). |
| P5-02 | HMAC positive/negative tests | **DONE** | **§5O**: 65 new unit tests (HMAC 55, service 3, controller 7) for Intention (20 fields) and Accept (23 fields, implementation-faithful), per-field mutations, invalid/empty/truncated/uppercase/whitespace signatures, null/undefined, missing/empty secret, unsigned-field tolerance, no secret logging; invalid signature → 401 with no repository read and no payment events. **Confirmed defect fixed (B41):** non-string signature threw `TypeError` in the mismatch logger; normalized to empty string in both branches (exact equality preserved). Results: 65/65; payment+gateway 103/103 (10 files); tsc 0; lint gate PASS. Timing-safe compare not changed (B5 residual). |
| P5-03 | Mock-gateway failure/timeout/retry/idempotency | **DONE** | **§5P**: 52 new unit tests (gateway failure/timeout/idempotency 11, webhook replay 4, route authorization 37). **B38 reproduced at unit level** (two concurrent same-key charges both reach the gateway before persistence; only the second local insert fails) — remains open, no fix. **B39 reproduced at unit level** (replay key persists after a processing failure, so the retry is dropped; Redis down skips dedupe) — remains open, no fix. Also covers explicit gateway failure/timeout, paid/pending idempotency short-circuits, duplicate local insert (`ER_DUP_ENTRY`), already-paid confirm, lost-update/final-state handlers; and 12 protected `/payments/*` routes × 401/403/200 with the real middleware (webhook public). Results: 52/52; payment+gateway 155/155 (13 files); tsc 0; lint gate PASS. |
| P5-04 | Confirm Paymob Sandbox safety | **DONE (limited, user-confirmed)** | **Evidence recorded (2026-10-28).** User explicitly approved recording confirmation of successful Paymob test on Hostinger as **limited, user-confirmed evidence** (not independently verified by repo inspection). Reported: dashboard in **Test mode**, Public/Secret labeled **Test**, Integration ID **5663993** present, API Key not labeled Test in screenshot, HMAC unavailable on displayed screen. **Local hardening (repo-evidenced):** host fixed to `https://accept.paymob.com` with allowlist/override guard; `PAYMOB_SANDBOX` treated as configuration state only (not proof of scope); fail-closed credential checks; production guard requires explicit `PAYMOB_SANDBOX` when using Paymob; test-safe health checks; new unit tests `paymob-sandbox-config.spec.ts` (**6/6 PASS**), `tsc --noEmit` clean. **Limitations:** credential scope (test vs live) and HMAC availability remain independently unverified; `PAYMOB_SANDBOX=true` cannot be taken as proof of credential scope; not all payment/refund/webhook lifecycle verified. No secrets/network calls/DB/Docker/Git operations. **Update 2026-12-15 (§75): credential scope independently confirmed on Production: Public/Secret keys Test-labelled (`egy_pk_test_`/`egy_sk_test_`), API key test-scope verified by provider responses (`is_live:false`, `pi_test_`), HMAC length 32 present and real provider webhook HMAC accepted; no live-mode credentials or path present.** |
| P5-05 | Sandbox lifecycle tests | **DONE** | **§75 (2026-12-14/15, Production only).** External Paymob Sandbox lifecycle executed with confirmed Test-labelled keys (`egy_pk_test_`/`egy_sk_test_`, `PAYMOB_SANDBOX=true`, integration `5663993`, no live keys; all provider transactions `is_live:false`): intention 201; Pixel/3DS card form; official test-card success (wallet top-up payment 96 / order 677788833 / txn 595160577; booking payment 98 / order 677796309 / txn 595167447); legacy test-card decline/failure path (payment 95 / order 677786049 / txn 595158115 `AUTHENTICATION_NOT_SUPPORTED`; no wallet credit); pending provider order left unchanged (payment 94 / order 677784016; sync/expiry skipped); HMAC-verified provider webhook delivery; no-HMAC/tampered-HMAC 401 rejection; full refund through booking cancellation (booking 46 / payment 99 / order 677797421 / refund txn 595168762, parent 595168485; `refunded_amount_cents=10000`; ledger reversal balanced) and refund callback quarantined per documented contract. Critical booking-reference defect found and fixed in `e13f4ca4`, deployed in Coolify `1530` (UUID `8qotdh4nqfgi4kvvo9dolkxk`, images `e13f4ca4`, all healthy); post-fix booking 45 confirmed/paid with balanced ledger. Offline §5Q.2 suite (stubbed transport) retained as separate offline evidence; focused unit-test rerun NOT RUN under the Production-only execution constraint. |
| P5-06 | Duplicate booking/slot protection | **DONE** | **§5R**. Slot protection verified on two layers. (a) **Real-concurrency evidence (P4-03, executed 2026-10-27, not re-run today):** `booking.concurrency.integration` + `booking.concurrency.service.integration` **16/16 PASS** against MySQL `courtzon_v3` — identical/partial-overlap/duplicate requests under `Promise.all` → exactly one booking, the rest 409; adjacent windows both succeed; terminal rebooking allowed. (b) **New offline contract suite (this task):** `booking-slot-availability.spec.ts` (**8**) pins the authoritative SQL — `resources` row `FOR UPDATE` issued **first**, overlap count excludes only `cancelled/expired/no_show` so a held `pending_payment` slot still blocks, strict `<`/`>` boundary comparison, multi-slot sum, overnight wrap SQL, academy-hold blocking with expired-hold exclusion and self-exclusion on reschedule. (c) **Matrix #21 closed:** `booking-payment-expiry-listener.spec.ts` (**10**) proves a `payment:expired-event` on a single `pending_payment`/`pending` booking issues exactly one `CancelBooking` with `PAYMENT_TIMEOUT`, skips terminal/missing/unrelated references, delegates `booking_series` to the series branch, never throws on command failure, and cannot double-cancel on duplicate events or double registration. Mutation proof: adding `pending_payment` to the excluded list → **1 failed / 7 passed**, file restored byte-exactly (SHA-256 `3851328…`). Results: new files **18/18**, with existing expiry specs **31/31** (4 files), booking unit module **320/320** (23 files), `tsc --noEmit` **exit 0**. No DB writes today; **B30** residual unchanged. |
| P5-07 | Duplicate accounting posting checks (idempotency) | **DONE** | **§5S**. Verified the posting-identity guard on four axes, offline with the **real** listener + `postAccountingEvent`: (a) **concurrent duplicate race** — 2 and 4 simultaneous postings of the same `(source_type, source_id, event_type)` produce **exactly one** journal, one commit, one `accounting:entry-recorded`; the losers roll back on `ER_DUP_ENTRY`; `projectEntries` runs once. (b) **identity scope (no over-skip)** — same source with a different event type, a different source id, or a different source type each post independently; `hasPosting` is queried with exactly the 3-tuple. (c) **retry semantics** — a hard failure throws, claims nothing, commits nothing, and the retry posts exactly once; a duplicate rejection is never retried into a second journal. (d) **duplicate domain-event delivery** — `settlement:paid` twice posts `settlement_paid` + `settlement_org_receipt` once each; `payment:gateway-settled` twice posts once; settlement + its reversal are distinct postings, each once; zero-id/zero-amount payloads are ignored. Mutation proof: disabling the `ER_DUP_ENTRY` idempotent-rollback branch → **4 failed / 10 passed**, file restored byte-exactly (SHA-256 verified). Results: new file **14/14**, with P4-07/P4-08 idempotency specs **23/23**, financial unit suite **375/375** (37 files), `tsc --noEmit` **exit 0**. **Limitations:** the race is simulated at the persistence boundary (no DB writes today); the durable guarantee rests on `ledger_entries.uk_dedup` verified read-only in P4-07, plus **B35** residuals (no occurrence ordinal → a second *legitimate* same-event posting is skipped; handlers do not auto-retry). |
| P5-08 | Stock restoration/refund reconciliation | **DONE** | **§5T** verification + **§5U B31 fix**. (a) **Stock restoration guards:** sequential duplicate `payment:failed` restores once; paid orders never cancel/restore; terminal orders ignored; multi-line orders restore each line with its ordered quantity — `stock-restore-race.spec.ts` (**10**, incl. 4 concurrent/crash tests) plus P4-04's `checkout-inventory-integrity` (**9**). (b) **B31 FIXED (2026-10-28, §5U):** terminal status transitions are now a conditional atomic claim (`UPDATE … WHERE status NOT IN ('cancelled','refunded')`) executed in **one transaction** with the inventory restore; concurrent/duplicate failure events, checkout rollbacks and overlapping abandoned-cleanup runs restore exactly once, and a crash rolls the claim back so the retry still restores. No schema change. (c) **Refund boundaries:** `booking-refund-boundaries.spec.ts` **9/9**; DB-writing refund crash/race suites **NOT RUN** (no DB writes). (d) **Reconciliation invariants (L-5):** `reconciliation-invariants.spec.ts` (**16**) — gateway-paid/local-pending CRITICAL + auto-fixable vs failed/unreachable fail-safe, booking mismatch WARNING, wallet CRITICAL, orphan WARNING, COD INFO, settled-refund 1120/1100 invariant (+rounding), missing settled variant, tournament lineage, counters, autoFix only on auto-fixable and never report-only, contained failure, escaped date filters, `RECONCILIATION.RUN` audit. Mutation proofs: bypassing the settled-refund invariant → **2 failed / 14 passed**; removing the B31 claim gate → **4 failed / 6 passed**; both files restored byte-exactly. Results: payment+marketplace unit **344/344** (35 files), `tsc --noEmit` **exit 0**. **B40** and DB-writing suites remain open/NOT RUN. |
| P5-09 | Clearing/fees/payables/settlements | **DONE** | **§5V**. Offline verification (no DB writes): (a) **fees/net** — real `_computeFee` (**14 tests**): pct-only, fixed-only, mixed, 2-dp rounding, zero gross, missing fee config → `missing` (no invented 0%), non-gateway methods, plus the fee ≥ gross boundary (left unchanged by decision). (b) **batch creation** — real `create()` against a scripted transaction (**21 tests**): header gross/fee/net = Σ line snapshots to the cent, one clearing→bank posting in the same transaction, duplicate-id dedupe, already-linked / ACTIVE-line / lost guarded-UPDATE duplicates rejected with **no** insert/posting, eligibility+fee guards, later-line failure rolls back with no partial journal, and **B42 currency guard** (mixed EGP/USD rejected before persistence/accounting, order-independent; single-currency EGP and USD still create). (c) **reversal** — stored amounts posted once, already-reversed rejected, concurrent linkage change aborts without commit. (d) **settlement reconciliation** — real `GatewaySettlementReconciliationService` (**15 tests**): 9 report-only checks (header vs ACTIVE lines, transaction_count, ownership, payment↔batch linkage, refunded-still-active, pointer mismatch, refunded tournament, unsettled-after-draw-lock WARNING, duplicate ACTIVE ownership), 2-dp tolerance, 200 cap, counters, per-discrepancy audit, audit failure contained. **B42 FIXED** (§5V.3, `ConflictError` before totals/inserts/posting; fail-before **2 failed / 19 passed**, file restored byte-exactly). Results: settlement module **104/104** (9 files), full backend **4105 passed / 8 pre-existing failures** (B28 2 + B8 6), `tsc --noEmit` **exit 0**. **Limitations:** DB-writing settlement integration suites (`gateway-settlement*` 8 + 6) **NOT RUN**; payable balances evidenced indirectly via the P4-07 posting audit; fee ≥ gross remains an accepted unguarded configuration risk. |
| P5-10 | Evidence (sandbox vs mocked) | **DONE** | **§5W** — Phase 5 evidence ledger. Defines six evidence classes (**A** offline automated, **S** source inspection, **I** integration executed earlier on the real DB, **U** user-confirmed external, **X** independently executed Sandbox, **N** not run/deferred) and classifies every Phase 5 item with its exact result and limitation. Aggregate re-executed in this task: **16 Phase 5 spec files, 246/246 PASS**; settlement module **104/104**; `tsc --noEmit` **exit 0**; full backend **4105 passed / 8 pre-existing failures** (B28 2 + B8 6). External ledger: **U** = Test-mode dashboard, Test-labelled Public/Secret keys, integration `5663993`, successful Hostinger test (not independently verified, no request/response evidence); **X = 0** (no Paymob call ever made by the assistant); real Sandbox lifecycle **DEFERRED**; credential scope/HMAC availability **not established**; fresh-DB evidence **BLOCKED (B36)**. Risks preserved: fee≥gross, B38/B39/B40, B5, B35, B36/B37, B7, DB-writing settlement/refund suites **NOT RUN**, 32 container suites **BLOCKED**. No mocked or user-confirmed result was upgraded to Sandbox; Phase 5 acceptance remains **NOT MET**. **Update 2026-12-15 (§75): X-class external Sandbox evidence now recorded (P5-05 closure); §5Q.2 offline stubbed suite remains separate offline evidence and is not promoted.** |

**Phase 5 acceptance:** **MET (2026-12-15, Production).** All 10 Phase 5 items are `DONE`; P5-05 closed on executed Production Paymob Sandbox lifecycle evidence (§75) with Test-labelled credentials, retained provider evidence, refund/cancellation lifecycle and no reachable live-mode path. The earlier §5Q.2 offline suite remains separate offline evidence. Pre-existing open findings tracked elsewhere in this document (including B37, B40, B5 residuals and other phase gates) are unchanged and are not claimed as closed by this update.
## 5N. P5-01 — payment lifecycle map and Phase 5 test matrix (2026-10-27)

### 5N.1 Method and evidence sources (analysis-only)

- **Code traced:** `payment.service.ts` (`charge`, `chargeByGateway`, `handleWebhook`, `confirmPayment`,
  `_processPaymentOutcome`, `syncPendingPayments`, `recoverPayment`, `expireStalePayments`, `refund`,
  `_refundCard`, `_refundSeriesAllocation`), `payment-aggregate.ts`, `payment.repository.ts`,
  `payment-cron.worker.ts`, `reconciliation.service.ts`, `paymob-gateway.ts`, `mock-gateway.ts`,
  `gateway-factory.ts`, the module listeners (`booking-payment`, `marketplace-payment`,
  `tournament-payment`, `wallet-payment`, `academy-payment`, accounting), and the booking / marketplace /
  subscription / membership / academy / tournament entry points.
- **Read-only schema evidence:** `information_schema` for `payment_transactions` (24 columns, 10 indexes),
  settlement tables and related tables; `SELECT` only. No database writes.
- **Test inventory:** 7 payment unit files (**38/38 PASS**, run read-only), plus the payment/refund/settlement
  integration suites listed in §5N.5. No integration suite or external provider was executed.
- **Configuration:** `.env` (read without printing secrets) has `PAYMENT_GATEWAY_PROVIDER=paymob`,
  `PAYMOB_SANDBOX=true`, and all Paymob key/secret fields set; `backend/.env` has the provider/sandbox flags
  only. No Sandbox call was made (**B7/P5-04** remains open).

### 5N.2 Authoritative payment state model

`payment_transactions.payment_status` (DB enum): **`created` · `pending` · `processing` · `paid` · `failed` ·
`cancelled` · `expired` · `refunded`**. The application state machine (`payment-aggregate.ts`) and
`_processPaymentOutcome` implement:

```
created ──► pending ──► paid ──► refunded
   │            ├─────► failed        (terminal)
   │            ├─────► cancelled     (terminal)
   │            └─────► expired       (terminal)
   └──────────► cancelled
```

Guards: `FINAL_STATES = {paid, failed, cancelled, expired, refunded}` are never re-processed; the update is a
single conditional `UPDATE … WHERE payment_status NOT IN (final)` inside a `FOR UPDATE` transaction; duplicate
webhook/sync/confirm/recover paths converge on the same outcome. `processing` and `created` are read as
“in-flight” by sync/expiry/reconciliation, but **no code path writes `processing` or `created`** (rows are
created as `pending`) — a legacy/dead state, documented below.

Durable identity: `uk_idempotency_key` (UNIQUE `idempotency_key`), `uq_gateway_reference` (UNIQUE
`gateway_reference`), `idx_pt_status_created`, `idx_reference(reference_type, reference_id)`. There is **no
`refunded_amount` column and no `partially_refunded` status** on `payment_transactions`.

### 5N.3 Flow map (states, persistence, events, accounting, recovery)

| Flow | Initiation → authoritative persistence | States / transitions | Events | Accounting effect | Recovery |
|---|---|---|---|---|---|
| **Booking — card (direct create)** | `createBooking` creates `bookings` **`pending_payment`** + 3-min `expires_at`, blocks slots → `paymentService.charge` → `payment_transactions(pending)` | booking `pending_payment → confirmed` on payment success; `→ cancelled/expired` on failure/expiry; payment `pending → paid/failed/cancelled/expired` | `booking:created`; on payment: `payment:succeeded`+`payment:completed` / `payment:failed-event`+`payment:failed` → booking listener confirms (`booking:paid`) or cancels; `booking:expired` from expiry worker | `booking_card_payment` / `booking_cod_payment` via accounting listener (§5J) | webhook, `confirm`, 5-min sync job, 2-min expiry job (3-min booking TTL + 5-min payment timeout), manual recover; gateway throw/failure cancels the booking |
| **Booking — prepare/intention** | `prepareGatewayBooking` → `createGatewayIntention` (no booking yet) → payment row stores Paymob **intention order id**; prepare data in Redis | payment `pending`; later `confirmBookingFromPrepare` creates the booking and relinks `booking_id`; `paid` via webhook/confirm/sync | same as above; correlation via stored intention JSON / `merchant_order_id` (`findByWebhookCorrelation`) | same as booking card | webhook re-correlation; expiry recovers a Paymob-paid intent instead of expiring it; late webhook on expired local row is ignored |
| **Booking — cash/COD** | booking created **`confirmed`**, `payment_status='pending'` | operator/cash collection marks paid (module flow); no gateway | `booking:paid` on collection | `booking_cod_payment` receivable model | manual collection; no gateway recovery |
| **Recurring booking series** | one series payment (`reference_type='booking_series'`) covers N occurrences; occurrences `pending` until success | payment `pending → paid/failed/cancelled/expired`; occurrences confirmed/cancelled atomically | `payment:succeeded`/`failed-event` → series handler confirms/cancels occurrences; `payment:refunded` for full/partial allocation refunds | one `booking_series_card_payment` recognition (or COD); allocation refunds reverse per occurrence | webhook/confirm/sync/expiry; allocation intents persisted in `gateway_response` for crash recovery; multi-partial supported **only** via allocations |
| **Marketplace order** | checkout creates per-seller orders (`pending`) + payment row; stock decremented at checkout; cart snapshot retained | order `pending → processing → shipped → delivered`, or `cancelled/refunded`; payment `pending → paid/failed/refunded` | `payment:succeeded` → `handlePaymentSucceeded`; `payment:failed-event` → cancel/restore; refund → `payment:refunded` + order update | `marketplace_card_payment`/wallet/cash via accounting listener; refunds per §5J | webhook/confirm/sync; failed payment cancels + restores stock exactly once; refund only marks order after money moves; abandoned-order worker (30 min) |
| **Organisation subscription** | request (`pending`) created in org portal; **no gateway initiation in this module** | request `pending → approved/rejected/cancelled`; subscription `pending → active → expired` | `subscription:approved` / activation events | `subscription_cash_payment` (cash) or card accounting through `postAccountingEvent` | admin approve/reject/reopen; for card, activation requires the linked `payment_transactions(reference_type='subscription')` to be **paid** (a pending/failed txn cannot be overridden); cash approval is the payment evidence |
| **Membership** | `createSubscription` creates immutable subscription snapshot + **pending** `payment_transactions` (cash/card); installments schedule | subscription `pending → active → expired/cancelled/terminated`; payment `pending → paid/failed/refunded`; first installment activates, later installments are payments on the full invoice | `payment:succeeded` → activation/finalisation; `membership:activated`; `payment:refunded` on refund | `membership_card_payment`/cash; installment accounting (§5J) | cash operator confirmation; card webhook/confirm; overdue never deactivates; refunds via policy (`membership-cancel-refund`) |
| **Academy** | player `charge` requires `enrollment.status='confirmed'` + `program.lifecycle_state='confirmed'`; server-derived amount; `paymentService.charge(reference_type='academy')` | payment `pending → paid/failed/refunded`; enrollment payment state `free/unpaid/processing/paid/unavailable`; snapshot committed on success | `payment:succeeded` → `academy:enrollment-paid`; `payment:refunded` on refund | immutable `academy_enrollment_payments` snapshot + entitlements + `academy_card_payment`/cash | webhook/confirm/sync; duplicate/concurrent attempts produce one snapshot; refunds card via shared hardened refund, cash offline reversal |
| **Tournament** | registration creates registration + payment (`reference_type='tournament'`); cash marks paid immediately; card creates pending gateway payment | registration `pending → paid → refunded/cancelled`; payment `pending → paid/failed/refunded` | `payment:succeeded` → listener marks registration paid + `tournament:registration-paid`; cash path emits `payment:succeeded` directly; refunds → `payment:refunded` | `tournament_registration_card_payment` / cash commission (§5J) | webhook/confirm/sync; refund service uses hardened card refund or cash reversal; prize/settlement flows separate |
| **Wallet top-up** | `deposit` → `createGatewayIntention(reference_type='wallet_topup')` → pending payment row | payment `pending → paid/failed/expired`; wallet credited only on `payment:succeeded` | `payment:succeeded` → wallet listener credits wallet + operational ledger; accounting `wallet_topup` | Dr clearing / Cr wallet liability (accounting engine) | webhook/confirm/sync/expiry; idempotency by `(wallet, paymentId)`; wallet is **not** an active charge method (Phase 1), but refunds credit it |
| **Refunds** | `paymentService.refund` after module authorisation | wallet: `paid → refunded` inside one transaction; card: T1 arm → gateway → T2/T3 finalize `paid → refunded`; allocation: per-allocation partial intent, payment stays `paid` until full | `payment:refunded` (wallet/card), module refund events | per §5J; allocation refunds reverse only that allocation | crash-window recovery (`getRefundState`), retry/cool-off, duplicate/concurrent guards; **single-payment partial refunds are terminal** (see B40) |
| **Settlement / reconciliation** | gateway settlement links paid card transactions; unified settlement consumes entitlements | gateway settlement `completed → reversed`; unified settlement `requested → calculating → pending_approval → approved → paid → completed`, or `rejected/cancelled`; transfer `pending → completed/failed` | `payment:gateway-settled` / `-reversal`; `settlement:paid` → accounting `settlement_paid` | clearing/cash/payable per §5J | duplicate settlement rejected (unique linkage); reversal posts inverse journal; reconciliation compares gateway vs local, paid-vs-booking, wallet-vs-payment, duplicate postings |

### 5N.4 Lifecycle inconsistencies, security gaps and provider assumptions

| ID | Finding (evidence) | Class | Impact | Follow-up |
|---|---|---|---|---|
| **B38** | **Duplicate-charge window on concurrent same-idempotency-key payments.** `chargeByGateway` calls the gateway **before** inserting the local row (`payment.service.ts:250-292`); `createGatewayIntention` does the same (`:1751-1788`). The idempotency pre-check (`:233-246`) is outside any lock, and Paymob `special_reference` includes `Date.now()` (`paymob-gateway.ts:83`), so two concurrent requests with the same key create two distinct gateway intentions; only the second **local** insert fails on `uk_idempotency_key` — after the customer may already be charged twice. No test covers this race. | **Confirmed by code inspection — lifecycle/idempotency gap (High); not reproduced in a test** | Double charge / orphan gateway transaction, no compensating refund path. | **P5-03** (concurrency/idempotency), **P5-08** |
| **B39** | **Webhook replay protection marks before processing.** `handleWebhook` writes the Redis key `webhook:processed:<id>` (24 h TTL) **before** resolving/processing (`payment.service.ts:335-351`); if processing then fails, retries are answered as duplicates and skipped, and Redis unavailability disables dedupe entirely (DB final-state guards remain the only protection). | **Confirmed by code inspection — recovery gap (Medium); not reproduced** | A transient DB error can permanently drop a valid payment event until manual recovery; duplicate delivery is masked as success. | **P5-03** |
| **B40** | **No partial-refund representation for single payments.** Both card finalisation (`:1592`) and wallet (`:978`) set `payment_status='refunded'` for **any** refund amount; `payment_transactions` has no `refunded_amount` and no `partially_refunded` status. Multi-partial is implemented only for recurring allocations via `gateway_response` intents (`payment.repository.ts:257-312`). Marketplace cumulative refund logic exists in the calculation layer, but a normal partial card refund closes the payment. | **Documented limitation / boundary gap (Medium), code-inspected** | A second partial refund of the same payment is impossible unless it is an allocation refund; financial reporting cannot read the refunded amount from the payment row. | **P5-07/P5-08**; schema change may be required (do not implement in P5-01) |
| **B5** | **No webhook-signature rejection tests; comparator is not timing-safe.** `PaymobGateway.verifyWebhook` implements both Intention (20-field) and Accept (23-field) HMAC-SHA512 concatenations, fails closed without a secret, but compares with `===` (`paymob-gateway.ts:383,414`); every integration test spies/mocks `verifyWebhook` to `true` (e.g. `paymob-intention-correlation.integration.spec.ts:179`) and no test asserts 401/rejection or runs the real HMAC. | **Missing failure/security coverage (B5, High)** | A signature regression or algorithm mismatch would not be detected; timing side-channel on the comparator. | **P5-02** (scope below) |
| **B7 / P5-04** | **Sandbox/live provider identity: partially evidenced (2026-10-28).** The user confirmed the Paymob dashboard is in **Test mode**, Public/Secret keys are **Test-labelled**, Integration ID `5663993` exists, and a Paymob test on Hostinger **succeeded** — recorded as **limited, user-confirmed evidence**, not independently verified from the repo. The API Key was not Test-labelled in the screenshot and HMAC is unavailable on that screen; credential scope and HMAC presence therefore remain unverified. Local host stays `https://accept.paymob.com` with an allowlist; `PAYMOB_SANDBOX` is config state only. | **External integration partially evidenced (B7, High residual)** | Real provider behaviour (Intention/order/refund APIs, HMAC field order, webhook delivery, timeouts, `notification_url`) is still unverified; a live-scope key would not be detectable locally. | **P5-04** recorded DONE-limited (§5Q); **P5-05** offline lifecycle done, external lifecycle **DEFERRED** |
| **B33 / B35** | Payment outcome events are published via the event bus and accounting is posted post-commit; duplicate delivery is guarded by `uk_dedup`, but posting identity/replay limits remain. | Documented (P4-06/P4-07) | No new finding; keep invariants. | P5-07, Phase 9 |
| **B36** | **Critical prerequisite:** any fresh-DB/rebuild payment verification is invalid until the baseline/convergence defect is fixed. | Confirmed (P4-09) | Do not run fresh-DB/Sandbox lifecycle verification against a rebuilt DB. | Authorized baseline task + Phase 9 |
| **L-4** | `processing`/`created` payment states are queried as in-flight but never written by the service. | Legacy/dead state (Low) | No behavioural impact; misleading reconciliation counts. | Documented; P5-03/P5-09 may clean up |
| **L-5** | `syncPendingPayments` (5-min job) still has no dedicated test. `reconciliation.service.ts` now has offline coverage (**16 tests**, P5-08 §5T.4) for classification/counters/auto-fix boundaries and the settled-refund 1120/1100 invariant, but its SQL executes only against a stubbed pool. | Partially closed (P5-08); sync job and real-SQL semantics remain uncovered | Provider drift in the sync sweeper and query-level reconciliation behaviour is undetected. | **P5-09** (sync/query-level) |
| **L-6** | Payment routes (`/payments/charge|confirm|refund|sync|expire|recover|reconciliation/*`) are permission-gated in code, but no route-level authorization tests exist (only the tournament refund registry guard test). | Missing coverage | Permission regressions on money endpoints would be silent. | **P5-03/P5-09** |

### 5N.5 Phase 5 test matrix

Status legend: **EXISTS** (covered today) · **EXTEND** (partial; add scenario) · **MISSING** (no test) ·
**BLOCKED** (needs external/Sandbox or B36). Target = task that should own it.

| # | Area / scenario | Type | Existing evidence | Status | Target |
|---:|---|---|---|---|---|
| 1 | Intention webhook: valid HMAC accepted | normal | none (verifyWebhook always mocked) | **MISSING** | P5-02 |
| 2 | Accept webhook: valid HMAC accepted | normal | none | **MISSING** | P5-02 |
| 3 | Invalid/tampered signature → 401, no state change | failure/security | controller maps “Invalid” → 401, no test | **MISSING** | P5-02 |
| 4 | Missing/empty HMAC secret → fail closed | failure | code only (`paymob-gateway.ts:337`) | **MISSING** | P5-02 |
| 5 | Paymob field-order/concatenation exactness (both payload shapes) | boundary | none | **MISSING** | P5-02 |
| 6 | Signature comparison hardening (timing-safe) | security | code uses `===` | **MISSING** | P5-02 |
| 7 | Duplicate webhook (same txn id) is idempotent | idempotency | `paymob-intention-correlation` #2; `recurring-series` 32/35 | **EXISTS** | P5-03 |
| 8 | Gateway retry envelope (different webhook id, same order) | idempotency | `recurring-series` 32/35 | **EXISTS** | P5-03 |
| 9 | Webhook replay after a processing failure | failure/recovery | none | **MISSING** (B39) | P5-03 |
| 10 | Webhook with Redis unavailable | failure | code logs and proceeds; no test | **MISSING** | P5-03 |
| 11 | Unknown gateway reference → 404-style handling | failure | `org-portal.integration.spec.ts` webhook tests (mock provider) | **EXTEND** | P5-03 |
| 12 | Late webhook on expired/cancelled payment ignored | boundary | `payment.integration` expiry; code guards | **EXTEND** | P5-03 |
| 13 | Charge/confirm/refund route authorization matrix | authorization | none for `/payments/*` | **MISSING** | P5-03/P5-09 |
| 14 | Concurrent same-idempotency-key charge → no double charge | concurrency | none (**B38**) | **MISSING** | P5-03 |
| 15 | Gateway charge failure → no row / clean error | failure | `payment-charge-routing` (card failure) | **EXISTS** | P5-03 |
| 16 | Booking card success → booking confirmed + paid | normal | `booking-card-payment.integration` #1 | **EXISTS** | P5-06 |
| 17 | Booking card failure → booking not paid/cancelled | failure | `booking-card-payment` #4; listener | **EXISTS** | P5-03 |
| 18 | Booking prepare → intention correlation → paid | normal | `paymob-intention-correlation` #1/#3 | **EXISTS** | P5-03 |
| 19 | Booking expiry recovers Paymob-paid intent | recovery | `paymob-intention-correlation` #4 | **EXISTS** | P5-03 |
| 20 | Booking expiry skips pending/unknown (no race-cancel) | boundary | `paymob-intention-correlation` #6 | **EXISTS** | P5-03 |
| 21 | Single booking expiry cancels the pending booking (not only series) | failure | **CLOSED in P5-06** — `booking-payment-expiry-listener.spec.ts` (10): one `CancelBooking`/`PAYMENT_TIMEOUT`, terminal/missing/unrelated skipped, series delegated, no throw on failure, no double-cancel | **EXISTS** | P5-06 (done) |
| 22 | Recurring series full payment / duplicate confirm | normal/idempotency | `recurring-series-payment.r5b.integration` | **EXISTS** | P5-03 |
| 23 | Recurring multi-partial refunds / allocation intents | boundary/idempotency | `recurring-series-payment.r5b.integration` (D2-B) | **EXISTS** | P5-08 |
| 24 | Marketplace checkout → paid → stock/order state | normal | `marketplace-payment.integration` | **EXISTS** | P5-08 |
| 25 | Marketplace failed payment → cancel + single stock restore | failure | `marketplace-payment`, `checkout-inventory-integrity` | **EXISTS** | P5-08 |
| 26 | Marketplace concurrent confirmation → exactly one | concurrency | `marketplace-payment.integration` | **EXISTS** | P5-08 |
| 27 | Marketplace post-settlement refund / cumulative refund | boundary | `marketplace-settled-refund`, `marketplace-refund-calc` | **EXISTS** | P5-08 |
| 28 | Membership full payment activation | normal | `membership-p1.integration` | **EXISTS** | P5-09 |
| 29 | Membership installment activation / overdue / cancel refund | boundary | `membership-p2/p3.integration` | **EXISTS** | P5-09 |
| 30 | Org subscription: card activation requires paid txn | failure/authorization | `subscription-cash-activation`; card-linked path not tested | **EXTEND** | P5-09 |
| 31 | Academy card/cash success, duplicate, concurrency, refund | normal/failure/concurrency | `g8-payment-flow.integration` (18), `academy-refund.*` | **EXISTS** | P5-08 |
| 32 | Tournament card/cash payment → registration paid | normal | `tournament-payment.listener.spec`, `g11-1/2` | **EXISTS** | P5-09 |
| 33 | Tournament refund / cancellation | boundary | `tournament-refund.g11-3`, `registration-cancel` | **EXISTS** | P5-08 |
| 34 | Wallet top-up credits once; duplicate event safe | idempotency | `payment.integration` wallet tests, `deposit-wallet.events.contract` | **EXTEND** (listener-level) | P5-03 |
| 35 | Card full refund crash windows (T1/T2/T3, stale intent, unknown state) | failure/recovery | `hardening-refund-crash-window.integration` (14) | **EXISTS** | P5-08 |
| 36 | Concurrent refunds of same payment → one gateway call | concurrency | `hardening-group-card-refund-race.integration` (5) | **EXISTS** | P5-08 |
| 37 | Wallet refund credits wallet once | normal/idempotency | `hardening-payment-refund.integration` (2) | **EXISTS** | P5-08 |
| 38 | Over-refund cap / partial-refund terminality | boundary | mock gateway cap tested; B40 semantics untested | **EXTEND** | P5-08 |
| 39 | Gateway settlement create/duplicate/fees | normal/failure | `gateway-settlement.integration` (8) | **EXISTS** | P5-09 |
| 40 | Settlement reversal + immutable history | recovery | `gateway-settlement-reversal.integration` (6) | **EXISTS** | P5-09 |
| 41 | Reconciliation: gateway-paid/local-pending, paid-vs-booking, wallet mismatch, duplicate postings | failure/boundary | **P5-08** 16 offline tests (`reconciliation-invariants.spec.ts`); **P5-09** added 15 offline tests for the gateway-settlement reconciliation (9 checks incl. header vs ACTIVE lines) and 18 for batch create/reverse | **EXTEND** (real-SQL/settlement integration still NOT RUN) | P5-09 |
| 42 | Sync job (5 min) paid/failed/unreachable | failure/recovery | none dedicated | **MISSING** | P5-03 |
| 43 | Confirm endpoint 60 s polling / remote error fallback | boundary/failure | recurring confirm only | **EXTEND** | P5-03 |
| 44 | Paymob Sandbox configuration + lifecycle | external | P5-04 user-confirmed evidence; **offline lifecycle suite added in P5-05** (`paymob-sandbox-lifecycle.spec.ts`, stubbed transport) | **PARTIAL** — external lifecycle **DEFERRED** (B7) | P5-04 (done) / P5-05 (offline done, external deferred) |
| 45 | Fresh-DB/rebuild payment verification | external/prerequisite | none; **B36** unresolved | **BLOCKED** | Baseline task/Phase 9 |

### 5N.6 P5-02 and P5-04 intended scope (not executed)

- **P5-02 (HMAC positive/negative tests):** unit-test `PaymobGateway.verifyWebhook` with a deterministic
  secret for **both** payload shapes (Intention 20-field and Accept 23-field), asserting: valid signature
  accepted; any single-field mutation rejected; wrong/empty/truncated signature rejected; missing secret
  rejected (fail-closed); `handleWebhook` throws → controller returns 401 with **no** payment row/event change;
  timestamp/field ordering documented as provider-defined (not a security check). This is a unit-level task and
  does not require Sandbox.
- **P5-04 (Sandbox safety confirmation, RESOLVED 2026-10-28 on limited, user-confirmed evidence — see §5Q):**
  the user confirmed the Paymob account is in Test mode with Test-labelled Public/Secret keys and Integration ID
  `5663993`, and that a Paymob test on Hostinger succeeded. This was **not** independently verified by repository
  inspection; credential scope and HMAC availability remain unverified. Local host fix + fail-closed hardening is
  recorded in §5Q. P5-05 owns lifecycle tests.
- **B36 prerequisite:** no fresh-database or rebuilt-environment payment verification may be treated as evidence
  until the baseline/entrypoint convergence defect is fixed (authorized separate task; **not** in P5-01).

### 5N.7 Validation and limitations

| Check | Result |
|---|---|
| `npx vitest run src/modules/payment` (unit config; no DB writes) | **38 / 38 PASS** (7 files) |
| Static lifecycle tracing | payment service, aggregate, repository, gateway, cron, reconciliation, module listeners |
| Read-only schema inspection | `payment_transactions` 24 columns / 10 indexes; settlement tables/status enums; no writes |
| Integration/Sandbox execution | **NOT RUN** (32 container suites, DB-writing payment suites, external provider) |
| B36 fresh-DB verification | **NOT RUN** (blocked by design) |

**Unverified details:** real Paymob HMAC behaviour and field ordering, webhook delivery/reachability, order/refund
API semantics, Sandbox account scope, provider timeout behaviour, and any fresh-DB behaviour. These are recorded
as external assumptions, not verified facts.

## 5O. P5-02 — Paymob webhook HMAC tests (2026-10-27)

### 5O.1 Signature construction tested (exact implementation order)

- **Serialization:** values are concatenated with **no separators**, `null`/`undefined` become **empty string**
  (`?? ''`), booleans serialize as `true`/`false`, then **HMAC-SHA512** with the merchant HMAC secret,
  lowercase hex. Comparison is exact string equality.
- **Intention callback (20 values):** `obj.amount_cents`, `obj.created_at`, `obj.currency`, `obj.error_occured`,
  `obj.has_parent_transaction`, `obj.id`, `obj.integration_id`, `obj.is_3d_secure`, `obj.is_auth`,
  `obj.is_capture`, `obj.is_refunded`, `obj.is_standalone_payment`, `obj.is_voided`, `obj.order.id`, `obj.owner`,
  `obj.pending`, `obj.source_data.pan`, `obj.source_data.sub_type`, `obj.source_data.type`, `obj.success`.
- **Accept callback (23 values):** `amount_cents`, `created_at`, `currency`, `error_occured`,
  `has_parent_transaction`, `id`, `integration_id`, `is_3d_secure`, `is_auth`, `is_capture`, `is_refunded`,
  `is_standalone_payment`, `is_voided`, `order.id`, `order.created_at`, `order.merchant_order_id`, `owner`,
  `pending`, `refunded_amount_cents`, `source_data.pan`, `source_data.sub_type`, `source_data.type`, `success`.
- **Discovery/correction:** P5-01 records “Accept 22 fields” from the code comment; the implementation actually
  signs **23** values (the `success` field plus the 22 preceding). P5-02 follows the code and corrects the record
  everywhere in this document. No provider call was made, so this is **implementation-faithful**, not a Sandbox
  confirmation of Paymob’s published order.

### 5O.2 Tests added (65)

| File | Tests | Coverage |
|---|---:|---|
| `backend/src/shared/services/gateway/__tests__/paymob-webhook-hmac.spec.ts` | **55** | Valid Intention + Accept signatures; **each** of the 20 Intention and 23 Accept fields mutated individually (signature must fail); absent/null signed fields treated as `''`; extra unsigned fields ignored; incorrect, empty, truncated (32 chars), over-long, non-hex, uppercase and whitespace-padded signatures rejected; null/undefined signature rejected (both modes); missing and empty HMAC secret fail closed; no secret or full signature is logged. |
| `backend/src/modules/payment/__tests__/webhook-signature-handling.spec.ts` | **3** | `paymentService.handleWebhook` with verifier `false`: throws `Invalid webhook signature`, **no** payment repository read (`findByGatewayRef`/`findById`), **no** `payment:succeeded` / `payment:completed` / `payment:failed-event` / `payment:failed` emission. |
| `backend/src/modules/payment/__tests__/payment-webhook-controller.spec.ts` | **7** | Invalid signature → **HTTP 401** `{error:'Invalid signature'}` with **no** success audit; signature extraction from `?hmac` and `x-paymob-signature` (query wins); empty signature passed as `''` (fail closed); missing gateway reference → 400; non-signature error → 500; accepted webhook audits `PAYMENT.WEBHOOK` once. |

No real credentials are used: the fixture secret is `unit-test-hmac-secret-not-real`; no provider endpoint is
contacted and no database is opened.

### 5O.3 Confirmed defect found and fixed (B41)

- **Defect:** `PaymobGateway.verifyWebhook` threw `TypeError: Cannot read properties of null (reading 'slice')`
  for a `null`/`undefined` signature because the mismatch logger called `expected.slice(...)` **after**
  `computed === signature` had already failed. A malformed signature therefore produced a 500-style crash
  instead of a fail-closed rejection.
- **Pre-fix evidence:** the new suite failed exactly one test —
  `rejects null/undefined signatures` → `TypeError … reading 'slice'` at `paymob-gateway.ts:387` (Intention
  branch; the Accept branch was already optional-chained). No state was mutated by the failing call.
- **Fix (minimal, in-scope):** normalize the expected signature to `''` when it is not a string
  (`const expected = typeof signature === 'string' ? signature : ''`) in **both** branches, use it for the
  equality check and the mismatch log. Exact string-equality semantics are preserved; lifecycle, accounting,
  idempotency and refund policy are untouched. **No timing-safe comparison was introduced** (B5 residual).
- **Re-run:** all 65 new tests pass; combined payment gateway/payment-unit suite **103/103** (10 files).

### 5O.4 Results

| Command | Result |
|---|---|
| `npx vitest run src/shared/services/gateway/__tests__/paymob-webhook-hmac.spec.ts src/modules/payment/__tests__/webhook-signature-handling.spec.ts src/modules/payment/__tests__/payment-webhook-controller.spec.ts` | **65 / 65 PASS** |
| `npx vitest run src/modules/payment src/shared/services/gateway` | **103 / 103 PASS** (10 files) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` | PASS — 711 files / 3,377 findings |

**Not run:** Paymob Sandbox/live calls, webhook delivery, DB-writing payment integration suites and the
container suites. The HMAC field order is verified against the implementation, **not** against Paymob’s live
documentation or an actual delivery.

### 5O.5 Remaining limitations

- **B5 remains open (partially resolved):** HMAC positive/negative coverage now exists; upload magic-byte,
  CORS/header negatives, brute-force and rate-limit negatives are unchanged; the comparator remains
  non-timing-safe by decision (tests only).
- **B7/P5-04:** Sandbox approval and real delivery remain unverified.
- **B38/B39/B40:** untouched (duplicate-charge window, webhook replay ordering, partial-refund representation) —
  owned by P5-03/P5-07/P5-08.
- **B36:** fresh-DB verification remains blocked by baseline convergence.
- Tests validate the **current implementation's** concatenation; if Paymob’s published field list differs, the
  implementation (and therefore the tests) would be wrong together — only Sandbox/P5-04 can confirm that.

## 5P. P5-03 — gateway failure/retry/idempotency and payment-route authorization tests (2026-10-27)

### 5P.1 Scope and method

Unit tests only, with mocked gateway/repository/Redis and the real route middleware. No provider call, no DB
access, no production change. Code paths traced: `PaymentService.chargeByGateway`, `confirmPayment`,
`_processPaymentOutcome`, `handleWebhook` replay branch, `payment.routes.ts` guards, and the gateway factory.

### 5P.2 Tests added — 52 (3 files)

| File | Tests | Coverage |
|---|---:|---|
| `backend/src/modules/payment/__tests__/gateway-failure-idempotency.spec.ts` | **11** | Explicit gateway failure (no local row); gateway throw/timeout (propagates, no row); gateway success + local insert failure (un-compensated charge, current behaviour); paid/pending idempotency-key short-circuits (no gateway); **B38 concurrency** (two same-key requests both reach the gateway before either insert; one local insert wins, the second `ER_DUP_ENTRY`); duplicate local insert after gateway charge; already-paid `confirmPayment` is idempotent with **no gateway status call**; missing payment throws; `_processPaymentOutcome` skips terminal state and a lost concurrent update with no events. |
| `backend/src/modules/payment/__tests__/webhook-replay-ordering.spec.ts` | **4** | **B39 characterization:** replay key is written **before** the payment lookup; a processing failure leaves the key so the gateway retry is answered `duplicate (replay protected)` without reprocessing; a pre-existing key returns duplicate; Redis unavailable skips dedupe and continues to the normal processing path (no key stored). |
| `backend/src/modules/payment/__tests__/payment-routes-authorization.spec.ts` | **37** | Real `authMiddleware` + `requirePermission` with injected test deps and stubbed controllers. **12 protected routes × 3** (unauthenticated → 401; authenticated without the route permission → 403; with it → 200) + webhook public (200). Permissions derived from `payment.routes.ts`: `financial.payment.charge`, `financial.payment.confirm`, `financial.payment.view`, `financial.wallet.view`, `financial.reconcile` (refund/sync/expire/recover/health/reconciliation/production-readiness). |

### 5P.3 B38 and B39 evidence (both remain OPEN)

- **B38 — reproduced at unit level, not fixed.** The concurrency test holds the mocked gateway behind a barrier,
  lets both requests pass `findByIdempotencyKey` with no existing row, then releases: **both** call
  `paymentGateway.charge`, and only the second `paymentRepository.create` is rejected by the simulated
  `uk_idempotency_key` unique constraint. This demonstrates the gateway-charge-before-persistence window and
  the time-based Paymob `special_reference` (`Date.now()`) that makes the two intentions distinct. A correct fix
  requires a reservation/pre-insert state (or provider-level idempotency guarantee), which would change the
  payment lifecycle; **not implemented**.
- **B39 — reproduced at unit level, not fixed.** A forced repository failure after the Redis `SET` leaves
  `webhook:processed:<id>`; the retry returns `duplicate` and never reaches the repository. Redis-down behaviour
  is also pinned (dedupe skipped, processing continues). A correct fix (mark-after-success, or `SET NX` +
  delete-on-failure) changes replay semantics and should be designed/reviewed separately; **not implemented**.
- **No production defect fix in P5-03.** No production file was changed; B38/B39 stay open with failing-first
  characterization tests.

### 5P.4 Results

| Command | Result |
|---|---|
| `npx vitest run src/modules/payment/__tests__/gateway-failure-idempotency.spec.ts src/modules/payment/__tests__/webhook-replay-ordering.spec.ts src/modules/payment/__tests__/payment-routes-authorization.spec.ts` | **52 / 52 PASS** |
| `npx vitest run src/modules/payment src/shared/services/gateway` | **155 / 155 PASS** (13 files) |
| `npx tsc -p tsconfig.json --noEmit` | exit 0 |
| `npm run lint:gate` | PASS — 711 files / 3,377 findings |

**Not run:** Paymob/Sandbox, real webhook delivery, DB-writing payment integration suites, container suites,
fresh-DB (B36). The B38/B39 tests prove the service-level control flow with mocks; they are **not** a live
provider reproduction.

### 5P.5 Limitations and next step

- **B38 (High, open):** no in-flight reservation; duplicate gateway charge possible under concurrent same-key
  requests; no compensating refund. Owner: P5-03 evidence → P5-08/payment hardening.
- **B39 (Medium, open):** replay key survives a failed processing, suppressing retries; Redis outage removes
  dedupe. Owner: P5-03 evidence → a dedicated payment-recovery design.
- **Still uncovered (matrix):** the 5-minute `sync_pending_payments` job (#42) and the full 60-second
  `confirmPayment` polling loop (#43); P5-03 covers confirmation **idempotency**, not the polling timer. Route
  tests cover guard wiring, not handler-level business authorization. Defer to P5-09/P5-10 or a later
  hardening pass.
- **B5** remains partially resolved; **B7/P5-04** blocked; **B36/B37/B40** unchanged.
- **Next task:** **P5-04 — Sandbox safety confirmation is BLOCKED** pending explicit approval; P5-05 depends on
  it. No later Phase 5 task should start until that approval is granted or the user explicitly authorizes
  skipping P5-04/P5-05.

## 8. Checklist - Phase 6 (6/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P6-01 | Inventory Playwright + safe suites | **DONE** | Playwright 1.60; configs at root and `e2e/`; 12 spec files / 26 tests; read-only candidates: `smoke/health.spec.ts`, `tournament/p0-public-readonly.spec.ts`. |
| P6-02 | Persist traceable scenario matrix | **DONE** | **`docs/release/E2E_SCENARIO_MATRIX.md`** (2026-10-28). Persisted a 33-row traceable matrix (role, setup, action, expected, cleanup, spec file:line, evidence class, status) mapped to P6-04…P6-09, derived from static inspection of the 12 existing specs (26 tests, count verified) and the plan. Classes: **R** read-only, **W** DB-writing, **X** gateway-dependent, **D** contains destructive SQL, **S** stale fixture. Findings: (1) `cancel-booking`, `public-match`, `notification-deeplink` use `bookingPayload` with `paymentMethod:'wallet'` (`e2e/data/courts.ts:108`) while wallet charging is disabled (`payment.service.ts:102–105`) → **blocked/stale**; (2) `payment-flow` uses fake card `4242…` and only works with MockGateway → Paymob path blocked by P5-05; (3) `tournament-venue-flow` runs `SET FOREIGN_KEY_CHECKS=0` + `DELETE` (`:38–40`) → **blocked** pending P7-02; (4) two Playwright configs (root `testDir: './e2e'` + webServer vs `e2e/` `testDir: './scenarios'` + projects) → run commands must name the config; (5) gaps: RBAC/session/org-isolation, marketplace/subscriptions/accounting/refund UI, reports/settlements, axe a11y, realtime/simultaneous booking. Execution gating: T1 read-only runnable; T2 DB-writing needs approval; T3 mock-only or deferred Sandbox; T4 blocked. **No test was executed and no result is claimed.** Wallet fixture fixed 2026-10-28 (see audit row) — B2 still blocked by a missing `PATCH /bookings/:id/confirm` endpoint. |
| P6-03 | Confirm local development DB target + safety gates | **DONE** | `connect()` target assertion + explicit destructive-cleanup authorization; 14/14 guard tests. Target is the **local development database** `courtzon_v3` @ `127.0.0.1:3307` (persistent Docker volume), **not** an isolated test environment (§22). |
| P6-04 | Auth/session/role/permission scenarios | **DONE** | **Executed locally 2026-11-03 on the local development DB `courtzon_v3` @ `127.0.0.1:3307` (frontend `:5173`, backend `:3000`), Playwright `--workers=1 --trace=off`: A1 PASS (1/1, real phone+password login reaches `/app` after the seeding-hash fix); A2 PASS (1/1, rendered invalid-credentials error after the locator fix); A3 PASS (3/3, admin lands on `/admin`, `System Dashboard` heading, sidebar `<nav>`, `/admin/users` with table); A4 PASS (G5: 4 protected routes denied); A5 PASS (2/2: `/health` 200 + `#root`); A6 PASS (2/2: player booking 200/201, `/admin/users` + booking-status + refund all 403, UI `Access denied`; admin `GET /admin/users` 200); A7 PASS (4/4: logout-all immediate revocation, single-logout isolation, refresh rotation + old-token rejection, refresh after revocation 401); A8 PASS (1/1: owner A 200 and user B 403 without tenant data on org bookings and org accounting dashboard). **Test-side blockers found and fixed in the working tree and preserved in the pushed E2E commit `29bd7fac`:** `insertUser` now uses the backend `$pbkdf2-` password format; `insertBranch`/`insertResource` aligned to the real schema (`city`/`latitude`/`longitude`/`slug`/`public_id`, `hourly_price`, no `currency_id`); `courts.ts` tennis fixture `sportId` 1 → 22; A2 locator rewritten; A3 retargeted to the real admin workspace. **Historical Live read-only subset (2026-11-02) preserved:** A2/A4/A5 PASS, A6 deny half PASS. **Rows left behind (no cleanup):** users, user_roles, user_sessions, organisations, branches, resources, bookings from the runs. Matrix §3.1/§3.1d. |
| P6-05 | Clubs/courts/bookings/cancellations | **DONE** | **Live read-only subset (2026-11-02):** B4 **PASS** (list 2 anchors; **both** public tournaments 14 + 10 verified for identity/brackets; invalid id → terminal message; 0 page errors), B7 **PASS** (390×844, both tournaments, no unintended overflow; drawer not exercised — 0 `.cz-match-card` in both). **B1 executed locally (2026-11-04): PASS.** `npx playwright test e2e/scenarios/booking/create-booking.spec.ts --workers=1` → **1 passed (14.6s)** (single run, no retries) on `courtzon_v3` @ `127.0.0.1:3307` only (**no Live**): the UI flow selected date `2026-11-07` and slot `08:00–09:30`, reached the confirmation page with `bookingId` **`59085`**, and the booking appeared in `/bookings` (confirmation link). Booking `59085` remains **`confirmed`**; all test rows left in place (**no cleanup/deletion**). Details: `E2E_SCENARIO_MATRIX.md` §3.2c. **B2 executed locally (2026-11-04): PASS.** `npx playwright test e2e/scenarios/booking/cancel-booking.spec.ts --workers=1 --reporter=list` → **1 passed (13.2s)**, no errors, no retries (single run) on `courtzon_v3` @ `127.0.0.1:3307` only (**no Live**): the API-created cash booking was `confirmed`, cancelled through the UI (inline trigger + reason + confirm), and after reload the status badge read **`cancelled`** with the cancel button gone. Booking **`59086`** is the one created and cancelled by the test (refund row `2636`, 50.00, fee 0); **no cleanup** — rows left in place; existing `59081`–`59085` untouched. Matrix B2 row. **B5 executed locally (2026-11-05): PASS.** `npx playwright test e2e/scenarios/booking/slot-conflict.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` → **1 passed (31.7s)**, single run, no retries, 20:54:23 → 20:54:58 (+02:00) on `courtzon_v3` @ `127.0.0.1:3307` only (**no Live**): both browser contexts selected the same slot (2026-11-08, 08:00–09:30, resource `10050360`) and submitted concurrently — exactly **1 fulfilled / 1 rejected**; the winner reached `/bookings/59289/confirmation` (booking **`59289`**, `private_match`, `confirmed`, `pending`, 75.00) and the loser stayed on the form with the conflict message; DB check found **exactly 1** active booking for the slot. **B3 executed locally (2026-11-05): PASS.** `npx playwright test e2e/scenarios/match/public-match.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` → **2 passed (20.6s)**, 20:55:05 → 20:55:29 (+02:00), same target, **no Live**: bookings **`59290`**/**`59291`** created matches **`1616`**/**`1617`** (`open`, `public`); the host saw the match under **Joined**, the second player (`780822526`) joined from **Discover** (`Joined! Awaiting approval.` → **Applied** + **Withdraw**) and the pending request persisted as `join_requests` id **`7`** (`match_id=1617`, `status=submitted`). The requested B3 path (`booking/public-match.spec.ts`) does not exist; the real spec is `e2e/scenarios/match/public-match.spec.ts`. **No cleanup/no deletion** — all rows left in place. Details: `E2E_SCENARIO_MATRIX.md` §3.2d. **B6 executed locally (2026-11-05): PASS.** `npx playwright test e2e/scenarios/tournament/tournament-venue-flow.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` → **1 passed (3.5s)** (test 1.4s), 0 failed / 0 flaky / 0 skipped, no retries, on `courtzon_v3` @ `127.0.0.1:3307` only (**no Live**), backend API `http://localhost:3000`: eligible courts returned the org-A court and **not** the org-B court; the forged cross-org schedule was rejected with `code = TOURNAMENT_COURT_NOT_ELIGIBLE`; `resource_id/start_time/end_time` stayed **NULL**; external venue `Garden Arena` + maps URL `30.0444`; override `Teams Court` + `25.1` with inheritance and no leakage. The destructive SQL was removed by the P7-02 spec fix (INSERT-only, run-unique fixtures, explicit reference preflight); **no cleanup/deletion**, no pre-existing row deleted or modified. **Execution prerequisite (operational, not a pass):** the backend image (`buildTime 2026-11-05T04:03:29Z`, `gitCommit=unknown`) predated `b13197fe` (`2026-11-05T04:36:26Z`), so the **Backend service only** was rebuilt/recreated (image created `2026-11-05T20:36:32Z`; `/health` ok, `/health/database` **330 tables**); MySQL/Redis/Frontend were not recreated. Details: `E2E_SCENARIO_MATRIX.md` §3.2e. **All B rows (B1–B7) are now executed and PASS → P6-05 is DONE** — the basis is the scenario matrix, not the P7-02 fix. Matrix §3.2/§3.2b/§3.2d/§3.2e. |
| P6-06 | Marketplace/payments/subscriptions/accounting | **DONE** | **§75 (2026-12-15, Production only): C1 and C2 PASS against Production Paymob Sandbox.** C2 player wallet top-up 100: payment 96 paid, wallet 131 balance 100, wallet_transaction 13 credit 100, ledger entries 307/308 Dr 33 / Cr 37 100 EGP balanced; provider order 677788833 / txn 595160577 Approved (`is_live:false`, 3DS). C1 player card booking: prepare 200, Pixel card form, booking 45 created and confirmed/paid via payment 98 (provider order 677796309 / txn 595167447 Approved), ledger entries 309–312 balanced, UI `/bookings/45/confirmation` `Booking Confirmed!`. Pre-fix C1 attempt exposed a booking-reference defect (booking 44/payment 97), fixed in `e13f4ca4` and deployed in Coolify `1530`; refund lifecycle booking 46/payment 99 refunded and cancelled with balanced reversal entries 313–320. Prior local C3–C12 evidence remains as recorded in §§42–46. No mocked evidence was promoted. |
| P6-07 | Notifications/reports/settlements/admin | **DONE** | **Production-only closure 2026-12-15 (§76): D1, D2, D3, D4, D5 all PASS.** D1 booking 51 bell/deep link `/bookings/51`; D2 `/admin` `System Dashboard` + `/admin/users` 20 rows; D3 settlements 5–8 figures/pay/cancel/idempotency/GL 4 balanced lines/release/cross-org 403/isolation; D4 D4-A six 401 + actor matrix + C1–C9 fresh Production PASS + CSV exports 0 mismatches; D5 team T1–T4 PASS (accept/reject/capacity/isolation, expiry test-row backdate; 0 financial writes). Historical local evidence retained in §§3.4a–e/§50. |
| P6-08 | Responsive + accessibility checks | **DONE** | **Production-only closure 2026-12-15 (§76): E3 final 152-scan PASS (152 scans; 0 failed navigations; 0 horizontal overflow; 0 critical / 0 serious / 0 moderate violations; 0 h1 issues; offscreenHits=3 (admin-users table controls inside keyboard-focusable horizontal scroll container)); targeted keyboard/zoom/drawer PASS; E2 written criteria PASS on tournament 26 at 390x844 (scrollWidth=clientWidth=390, body 481 chars, match card 1; GSK drawer conditional not exercised); E1/E4 historical Live + final scan 0 failed nav/0 overflow.** Historical E3 2026-11-02 local evidence retained; P6-DEF-02 fixed `6a0f5c47`/`15c12d89` + Appearance Studio publish v4. |
| P6-09 | Realtime + simultaneous booking | **DONE** | **Production-only closure 2026-12-15 (§76): F1, F2, F3 PASS on deployment 1535.** F1 booking 52 slot taken/free via booking.created/cancelled, 0 reloads; F2 distinct sessions concurrent POST -> [201,409], no 429, one active row booking 54; F3 real socket drop/restore bookings 55/56 public_match, match.available bookingId frame (matchId absent), refetch, exactly one row each, 0 reloads. Historical local evidence retained. |
| P6-10 | Fixes + regression reruns recorded | **DONE** | **P6-DEF-01 subscription expiry `< CURDATE()` (`75ce4a32`, deployment 1531, org subscriptions 41/42 active); P6-DEF-02 a11y (`6a0f5c47`, `15c12d89`, `9d3b0525`, `93823cbf`, `d43929fe`, `9221326b`; theme versions 4/5; deployments 1532/1533/1535/1536/1537/1538/1540; final scan PASS); P6-DEF-03 ISO tournament datetime 500 + Date update 409 (`15c12d89`, `c74eb02a`, deployment 1535, ISO regression create 201/update 200). Failed deployment 1534 never reached Production.** |

**Phase 6 acceptance: MET — Phase 6 is DONE (10/10, 100 %).** P6-01–P6-06 were already DONE; P6-07, P6-08, P6-09 and P6-10 are now DONE on executed Production-only evidence (§76): D1–D5 PASS, E1–E4 responsive/a11y closure with final 152-scan PASS, F1–F3 PASS, and P6-DEF-01/02/03 fixes + regression reruns PASS on deployments 1531/1532/1533/1535/1536/1537/1538/1540 (final deployed commit `ddff0ca9`). Traceable matrix updated in `docs/release/E2E_SCENARIO_MATRIX.md`; sanitized evidence summary in `docs/release/P6_PRODUCTION_EVIDENCE_2026-12-15.md`.

**Historical deviation note:** D-01 was recorded on 2026-11-03 while P5-05 was OPEN/DEFERRED; after the 2026-12-15 Production P5-05 closure (§75), Phase 5 acceptance is met and D-01 is satisfied/closed. Phase 6 acceptance is now also MET on Production evidence (§76).
## 9. Checklist — Phase 7 (10/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P7-01 | Ensure integration tests target the approved DB | **DONE** | `vitest.integration.setup.ts` asserts `courtzon_v3`/loopback/3307 at startup via `assertApprovedTestTarget`; policy suites (`d1-target-policy`, `e2e-cleanup-guard`, `e2e-write-policy`, `e2e-session-gate`, `e2e-node-fetch-gate`, `e2e-write-transport`) executed PASS on the Production host (8b3e1ed9); CI contract asserts `test-integration` env `127.0.0.1`/`3307`/`courtzon_v3`. Defect fixed: DB-backed `player.service.spec.ts` was collected by the unit project and reclassified as `player.service.integration.spec.ts` (59727eb0). |
| P7-02 | Repair unsafe test scripts/cleanup | **DONE** | `runSafeCleanup`/E2E DB access permanently fail-closed (`cleanup-guard.ts`); `tournament-venue-flow.spec.ts` INSERT-only; `backend/scripts/e2e-validation.mjs` cleanup scoped to exact run user/session in one transaction with visible failure; `e2e-year-end-sim.mjs` reviewed (manual-write-policy guarded, test-marker scoped); B8 date-dependent membership/subscription fixtures fixed (ed27f198) and verified by full unit run (598 files / 8047 tests PASS at 8b3e1ed9); TD-03/matrix §6/OI-01 updated. |
| P7-03 | Fix validator false positives + tests | **DONE** | EventBus and Notification validators rewritten without hiding violations; `node scripts/architecture/validate-all.js` = **0 errors / 0 warnings** across all 5 validators; regression tests 6/6 EventBus, 4/4 Notification, 8/8 Layer pass on the Production host; validators + tests now run in CI (`lint.yml` `static-contracts`). |
| P7-04 | Secret scanning must be able to fail | **DONE** | TruffleHog action pinned to SHA `4ef51f69ca6347aaa76a5e64a87eac9c0c909f71` (v3.100.1), fail-closed event range resolution, `--results=verified,unverified,unknown --fail-on-scan-errors`, no `|| true`/`continue-on-error`; static contract PASS. GitHub Actions execution **NOT RUN** (owner CI prohibition). |
| P7-05 | Dependency/container scans must fail | **DONE** | `npm audit --audit-level=high` for backend+frontend; Trivy 0.76.2 `HIGH,CRITICAL --exit-code 1`; `docker-scan` matrix now builds and scans **both** backend and frontend images; Snyk conditional; static contract PASS. Actual CI scans **NOT RUN** (owner CI prohibition). |
| P7-06 | Webhook/upload/header/CORS/brute-force/rate-limit tests | **DONE** | 18 focused suites / **271 tests PASS** on the Production host (8b3e1ed9, isolated container), including webhook HMAC, webhook controller, signature handling, upload magic bytes, security headers/CORS, brute force, rate-limit policy, auth route rate limit and login lockout. |
| P7-07 | E2E smoke in CI | **DONE** | `.github/workflows/e2e-smoke.yml` (read-only, no DB, exact-3 selection, negative gate) verified by contract test and executed on the Production host in an isolated Playwright v1.60.0 container (0dde1d14): selection count=3, negative gate exit 1, frontend build, no-database diagnostic backend, **3/3 smoke tests PASS (24.8s)**. GitHub Actions execution **NOT RUN** (policy). |
| P7-08 | Coverage baseline + ratchet | **DONE** | `@vitest/coverage-v8` declared in both workspaces; frontend coverage config added; `test.yml` runs `npm run test:coverage` for both. Measured Production-host baselines (isolated): backend 51.38/48.30/46.87/52.89 % → thresholds 49/46/44/50 **PASS** (598 files / 8047 tests); frontend 33.33/31.56/22.91/36.81 % → thresholds 31/29/20/34 (196 files / 1783 tests) — final confirmation run recorded in evidence §12. |
| P7-09 | Verify CI checks actually execute | **DONE** | `scripts/tests/ci-workflow-execution-contract.test.mjs` 15/15 PASS and `ci-typecheck-contract.test.mjs` 5/5 PASS on the Production host; fixed always-failing migration/restore validation `working-directory` and non-existent required tables; extracted write-gated `api` to avoid a Playwright runtime import in backend unit tests; fixed platform-dependent `moduleFileUrl`; aligned stale booking/paymob test expectations; fixed wrong `vi.mock('../services/api')` path (tests silently depended on a live backend); fixed coverage-remap parse error; release branch added to core gate triggers. |
| P7-10 | Phase evidence package | **DONE** | `docs/release/P7_VERIFICATION_EVIDENCE_2026-12-15.md` plus this §77 and the matrix/TD/OI updates. |

**Phase 7 sub-item (denominator unchanged):** B8 time-dependent membership/subscription fixtures replaced with fixed/relative dates (`ed27f198`) and verified by the full unit run on the Production host.

**Phase 7 acceptance:** **MET (2026-12-15)** — CI configuration is trustworthy and verified by static execution contracts; test isolation is enforced fail-closed and verified by executed policy suites; security and coverage checks cannot silently pass. Limitation: GitHub Actions execution itself is **NOT RUN** under the owner CI prohibition (documented in the evidence package).

## 10. Checklist — Phase 8 (1/10)

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P8-01 | Measure bundle/loading | **DONE** | Main `index-CsUjtNSV.js` 1,287.8 KB (1.32 MB raw / 311.3 KB gzip); CSS 98.4 KB; largest lazy chunk 168.2 KB. |
| P8-02 | Bundle reduction/code splitting | TODO | No `manualChunks`. |
| P8-03 | Query performance review | TODO | — |
| P8-04 | Background jobs/realtime review | TODO | — |
| P8-05 | Production logging/PII review | TODO | 41 `console.log` in production source; ErrorBoundary telemetry unwired. |
| P8-06 | Accessibility audit | TODO | No axe/automated a11y tooling. |
| P8-07 | Responsive review | TODO | — |
| P8-08 | Error/loading/empty states review | TODO | — |
| P8-09 | Technical-debt register | TODO | — |
| P8-10 | Re-measure improvements | TODO | — |

**Phase 8 acceptance:** not met.

## 11. Checklist — Phase 9 (0/10) — gated

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P9-01 | Gate: all prior phases accepted | TODO | Blocked until Phases 1–8 acceptance is recorded. |
| P9-02 | Rebuild required backend/frontend images | TODO | Requires authorization; no Docker lifecycle now. |
| P9-03 | Recreate local containers | TODO | — |
| P9-04 | Verify health/logs/DB/Redis/services | TODO | — |
| P9-05 | Run critical smoke/regression on Docker build | TODO | — |
| P9-06 | Confirm payment config cannot use live gateway | TODO | — |
| P9-07 | Verify persistent volumes/data intact | TODO | — |
| P9-08 | Run post-build E2E smoke | TODO | — |
| P9-09 | Rehearse rollback (image + database) | TODO | — |
| P9-10 | Produce phase evidence package | TODO | — |

**Phase 9 acceptance:** not met; no Docker action permitted yet.

## 12. Checklist — Phase 10 (0/10) — gated

| ID | Task | Status | Evidence / notes |
|---|---|---|---|
| P10-01 | Review final diffs/secrets/generated artifacts | TODO | — |
| P10-02 | Ensure Git history/commits are clear and auditable | TODO | — |
| P10-03 | Run final build/type-check/lint/architecture gates | TODO | — |
| P10-04 | Run final security scan gates | TODO | — |
| P10-05 | Run final E2E acceptance gates | TODO | — |
| P10-06 | Sign off the dependency audit | TODO | — |
| P10-07 | Produce release notes/limitations/risk register | TODO | — |
| P10-08 | Obtain explicit user authorization to push | TODO | — |
| P10-09 | Push to GitHub only after authorization | TODO | — |
| P10-10 | Produce final release-readiness report | TODO | — |

**Phase 10 acceptance:** not met; no push/deploy permitted.

## 13. Test / verification status (actual evidence)

| Category | Passed / run | Status |
|---|---|---|
| Focused backend unit tests (RBAC publication 16 + rating 6 + brand-image 8) | 38 / 38 | PASS (executed earlier 2026-10-26) |
| E2E cleanup/target guard (P1-07/P1-09) | 14 / 14 | PASS (`npx vitest run src/tests/e2e-cleanup-guard.spec.ts`) |
| Backend compatibility review (P2-03) | 7 packages + 1 supporting | NOT A TEST: `npm view` registry checks, lockfile/manifests, code usage; no runtime proof |
| Integration setup target guard (P7-01) | 3 / 3 negative checks + 1 positive | PASS (no DB connection; wrong DB/port/host refused) |
| Architecture validator | 0 errors, 31 warnings (26 EventBus + 5 Notification) | PASS (errors), warnings open |
| Backend build (`npm run build`) | 1 / 1 | PASS (re-executed for P2-05) |
| Stage A focused unit tests (P2-04) | 63 / 63 | PASS (7 files: auth routes/DTO, payment, booking, RBAC, cleanup guard) |
| Stage A integration (P2-05) | 40 / 40 | PASS — 4 files: payment, payment-reference-id, upload RBAC, coach-profile (Fastify/Zod/mysql2/find-my-way) |
| Stage A focused unit (P2-05) | 70 / 70 | PASS (includes new cleanup/helper tests) |
| Stage B build (P2-04) | 1 / 1 | PASS (`npm run build`, `tsc` clean) |
| Stage B plugin compatibility + auth routes (P2-04) | 15 / 15 | PASS (`fastify-plugin-compat.spec.ts` + `auth-route-rate-limit.spec.ts`): `/uploads` 200/nested/404/traversal×4, `decorateReply:false`, `/docs` 200, OpenAPI 3, production docs gate |
| Stage B focused regression set (P2-04) | 77 / 77 | PASS (10 files, re-run after install: plugin compat, cleanup guards, auth routes/DTO, payment, booking, RBAC) |
| Stage B integration regressions (P2-04) | 24 / 24 | PASS (upload RBAC + coach-profile; scoped cleanup, zero residue) |
| Stage C build + mailer tests (P2-04) | build PASS; **10 / 10** | PASS — SMTP success/defaults/overrides, transport error propagation, default log path (no import/send), real `import('nodemailer')` + `jsonTransport`; no DB/network |
| Stage C regression set (P2-04) | 36 / 36 | PASS (6 files: mailer ×2, notification dispatch/contract, plugin compat, auth rate-limit) |
| Stage D build + sharp/brand-image tests (P2-04) | build PASS; **18 / 18** | PASS (`sharp-processor.spec.ts` 10, `brand-image.spec.ts` 8): lossless WebP alpha preservation, opaque PNG output, brand favicon spec through `SharpProcessor` |
| Stage D upload RBAC integration (P2-04/P2-05) | 15 / 15 | PASS (scoped cleanup, zero residue, reused period `#12245`) |
| Stage A timeout pair (P2-05) | 36 / 36 | PASS (individually and together) |
| Stage A date-sensitive files (P2-05) | 22 / 28 | 6 deterministic failures (expired fixtures); not upgrade-related |
| Full backend unit suite (P2-04) | 3705 / 3713 | 8 failures: 6 date-expired fixtures (pre-existing) + 2 timeouts that PASS in isolation |
| Frontend type-check (`tsc -p tsconfig.app.json --noEmit`) | 1 / 1 | PASS |
| Frontend ESLint | 3,493 findings (3,408 errors, 85 warnings) | FAIL (not gating CI) |
| Integration tests | 40 run (Stage A set) + 24 rerun (Stage B set) | **PASS**; remaining 32 container-based suites BLOCKED by no-container rule; other persistent suites not exercised |
| E2E / browser tests | 0 run | NOT RUN |
| Dependency audit (after Stage D) | backend prod **6** (5 high, 1 moderate, 0 low); backend full **20** (13 high, 6 moderate, 1 low) | OPEN — `@fastify/static`, `@fastify/swagger-ui`, `nodemailer`, `sharp` **cleared**; no direct vulnerable production target remains |
| Frontend compatibility review (P2-06) | 6 upgrade targets + 1 classification | NOT A TEST: `npm ls`/`npm explain`/`npm view`/changelog + import and `dist` artifact inspection; **no install performed** |
| Dependency audit (frontend, baseline for P2-07) | prod **46** (15 high, 29 moderate, 2 low); full **50** (16 high, 32 moderate, 2 low) | OPEN — 29 entries are the unused `@tiptap/*`+`prosemirror-view` subtree; 6 are the PWA→Vite prod-tree inflation |
| Frontend build after upgrades (P2-07) | 1 / 1 | **PASS** — `tsc -b` + `vite 8.3.5` build + `inject-push-sw.js`, built in 8.66 s; PWA `generateSW` 651 precache entries |
| `services/api.ts` contract tests (P2-07) | **11 / 11** | **PASS** — request interceptor (content type + fingerprint), FormData multipart, blob passthrough, single-flight refresh, session-expiry logout, non-401 propagation |
| Full frontend suite (P2-07) | **1347 / 1356** then **1346 / 1356** | 9–10 failures: 7 deterministic nav-parity source drift, 1 date-expired fixture (`endDate 2026-09-22`), 1–2 load timeouts in the 46-test tournament wizard (46/46 PASS in isolation) |
| Frontend artifacts (P2-07) | main **782.97 kB / 223.43 kB gzip**; CSS **98.4 KB byte-identical**; `sw.js` 44.7 KB; `workbox-5b3f2944.js` 22.6 KB; `manifest.webmanifest` 1,408 B; 340 JS chunks | **PASS** — tiptap/ProseMirror absent; notification SW handlers injected |
| Dependency audit (after P2-07) | frontend prod **2** (2 high, 0 moderate, 0 low); frontend full **12** (6 high, 4 moderate, 2 low) | OPEN — `follow-redirects@1.16.0` (not in browser bundle) and `socket.io-parser@4.2.6`; both fixable in-range via `npm update` |
| Navigation parity after reconciliation (P2-08) | **98 / 98** | PASS — legacy org fixture gained the Membership section, legacy player fixture gained My Memberships; strict deep-equality and id-map assertions retained with authoritative counts |
| `OrgSubscriptionPage` date fixture (P2-08) | **10 / 10** | PASS — `startDate`/`endDate` now `localDateOffset(-30/+30)`; production "Expired:" logic untouched |
| `TournamentCreatePage` wizard (P2-08) | **46 / 46** | PASS in isolation; `walkTo()` no longer overshoots to Review and back, cutting ~2–5 step transitions per call (no timeout change) |
| `tsc -b` after test changes (P2-08) | 1 / 1 | PASS |
| Full frontend suite (P2-08, after fixes) | **1356 / 1356** (134/134 files) — two consecutive runs | **PASS** (96.96 s and 97.19 s) |
| P2-10 in-range transitive updates | `follow-redirects` 1.16.0→**1.16.2**; `socket.io-parser` 4.2.6→**4.2.7** | PASS — both satisfy parent ranges (`^1.16.0`, `~4.2.4`); single copy each; `npm ls --depth=0` exit 0; no invalid peers |
| Frontend focused after update (P2-10) | **103 / 103** (6 files: api + realtime/socket stores) | PASS |
| Frontend full suite after update (P2-10) | **1356 / 1356** (134/134 files) | PASS (98.15 s) |
| Backend build (P2-10) | 1 / 1 | PASS (`tsc` clean) |
| Backend focused realtime/notification (P2-10) | **20 / 20** (4 files) | PASS |
| Audit — frontend (P2-10) | prod **0**; full **10** (4 high, 4 moderate, 2 low) | Production **clean**; remainder is dev/build-only |
| Audit — backend (P2-10) | prod **6** (5 high, 1 moderate); full **20** (13 high, 6 moderate, 1 low) | Unchanged; all six prod entries have in-range non-breaking fixes (B13) |
| Audit — root (P2-10) | prod 0 / full 0 | PASS |
| Audit composite (de-duplicated) | prod **6** packages / **23** advisories; full **25** unique packages (5 shared) / **79** package+GHSA pairs (78 GHSA) | Reconciled — no double counting across trees |
| `OrgAccountingRecordsPage` focused (P3-02) | **16 / 16** | PASS — 14 existing + 2 new hook-order regression tests |
| Accounting-page regression set (P3-02) | **47 / 47** (7 files) | PASS — accounting records/periods/financial position/finance/reports + accounting components |
| `tsc -b` after P3-02 | 1 / 1 | PASS (exit 0) |
| Full frontend suite after P3-02 | **1358 / 1358** (134/134 files) | PASS (93.67 s) |
| Hook-order regression proof (P3-02) | 2 tests fail on the pre-fix code (0 hook calls on the denied path) and pass after | Evidence captured by temporarily restoring the early return |
| P3-03 focused regression set | **51 / 51** (8 files) | PASS — 5 finance/accounting pages, Messages, BookingSettlement (7), UnifiedSettlementList (3), plus settlement create/detail + ledger/accounting component suites |
| P3-03 regression proof | restored gates fail: 0 query-hook calls (AccountingDashboard, UnifiedSettlementList) and **16 vs 18** mutation hooks (MessagesPage) | Verified, then reverted to the fixed code |
| `tsc -b` after P3-03 | 1 / 1 | PASS (exit 0) |
| Full frontend suite after P3-03 | **1367 / 1367** (136/136 files) | PASS (91.22 s) |
| `react-hooks/rules-of-hooks` repo scan after P3-03 | **25** findings, **all** in `src/realtime/useRealtimeCacheUpdates.ts` | Page-level gates cleared; remaining 25 = P3-04 |
| P3-04 realtime focused suite | **84 / 84** (4 files) | PASS — existing hub/G11.10/handler suites + new `useSocketEvents.test.tsx` (8) |
| P3-04 `rules-of-hooks` scan | **0** findings repo-wide (was 25) | PASS — no suppression, no config change |
| `tsc -b` after P3-04 | 1 / 1 | PASS (exit 0) |
| Full frontend suite after P3-04 | **1375 / 1375** (137/137 files) | PASS (103.02 s) |
| P3-05 route-guard regression suite | **18 / 18** (`src/permissions/routeGuards.test.tsx`) | PASS — unauthenticated → login; `dashboard.view` allow; `platform.admin` fallback allow; wildcard allow; legacy role strings **denied**; permission without role string **allowed**; revocation while mounted; `/notifications` + `/org` stay reachable; no `/app`↔`/admin` loop |
| P3-05 focused set (guards + full-App redirects) | **30 / 30** (4 files) | PASS — includes `AdminTournamentsRedirect.spec.tsx` (full `<App/>`) and `OrgJournalRedirect.test.tsx` |
| `tsc -b` after P3-05 | 1 / 1 | PASS (exit 0) |
| `react-hooks/rules-of-hooks` after P3-05 | **0** repo-wide | PASS (unchanged) |
| Full frontend suite after P3-05 | **1393 / 1393** (138/138 files) | PASS (91.67 s) |
| P3-06 ESLint baseline (re-measured) | total **3,437** — `set-state-in-effect` **57**, `refs` **37**, `purity` **10**, `static-components` **8**, `exhaustive-deps` **29**, `rules-of-hooks` **0** | Captured from `npx eslint src --format json` (not inferred from earlier notes) |
| P3-06 ESLint after remediation | total **3,377** — `set-state-in-effect` **54**, `refs` **0**, `purity` **3**, `static-components` **0**, `exhaustive-deps` **26**, `rules-of-hooks` **0** | PASS — **−60** findings; no rule disabled/suppressed; only remaining `purity` = `Date.now()` display in subscription screens (B17) |
| P3-06 `InstallPrompt` regression | **5 / 5** | PASS — hidden before install event, shown on landing path, hidden on dismiss/complete, not shown off-landing |
| P3-06 focused set (changed components) | **57 / 57** (9 files) | PASS — InstallPrompt, CommandPalette, UnifiedSettlementCreate, LoginSplash, CartPage, BookingModal, AcademyPaymentPanel, OrgSubscriptionPage, finance hook-order |
| `tsc -b` after P3-06 | 1 / 1 | PASS (exit 0) |
| Full frontend suite after P3-06 | **1398 / 1398** (139/139 files) | PASS (99.31 s) |
| P3-07 configured ESLint baseline (`npx eslint .`) | **3,377** findings (3,295 errors, 82 warnings) / **706** files | Exit 1 (unchanged `npm run lint`); 3 warnings are pre-existing unused directives |
| P3-07 baseline gate (`npm run lint:gate`) | 706 files / 3,377 findings, 0 differences | **PASS** (exit 0) |
| P3-07 gate self-test (`npm run lint:gate:selftest`) | **6 / 6** scenarios | PASS — unchanged pass; existing-file violation fail; new-file violation fail; new clean file pass; removed/ignored file fail; new `eslint-disable` fail |
| `tsc -b` after P3-07 | 1 / 1 | PASS (exit 0) |
| Full frontend suite after P3-07 | **1398 / 1398** (139/139 files) | PASS (91.02 s) |
| P3-08 type-check baseline | FE app **0**, FE node **0**, BE **0** (all exit 0) | PASS — TS **6.0.3** / Node **22.14.0** |
| P3-08 CI type-check gap | FE `npx tsc --noEmit` exit 0 but `--listFilesOnly` = **0 files** | **GAP** — root config is references-only; `tsc -b` (build) checks both projects, 0 errors (B19) |
| P3-08 strict-default proof | Temp probe outside repo: default `tsc` → TS2322 (null) + TS7006 (implicit any); `--strict false` → 0; project `--strict` → +0 errors | PASS — probe removed; strict is already effective (B20) |
| P3-08 flag measurements | FE/BE: `noUncheckedIndexedAccess` 304/764; `exactOptionalPropertyTypes` 140/761; `noPropertyAccessFromIndexSignature` 332/2,234; `noImplicitOverride` 3/0; `noImplicitReturns` 1/1; `noUnusedLocals` —/196; `noUnusedParameters` —/105; `allowUnreachableCode=false` 0/1; `allowUnusedLabels=false` 0/0 | Measured individually; all error runs exit 2, zero-error runs exit 0 |
| P3-08 combined bundles | FE big **455** (205 tests / 250 src); BE big **1,528**; FE Stage-1 **4**; BE Stage-1 **2**; BE unused **301** | PASS — counts used for staged plan |
| P3-08 residual static checks | `allowUnusedLabels=false` **0 / 0**; `skipLibCheck=false` **7 / 0**; explicit `any` **3,163** (**2,594** src / **569** tests) | **PARTIAL** — the 7 frontend `skipLibCheck:false` errors are `@dnd-kit/*` `.d.ts` TS2503 (dependency drift under React 19), not project code; explicit `any` is not detectable by any `tsc` flag (B21) |
| P3-08 independent re-verification (post-interruption) | Re-ran every baseline and per-flag command; reproduced the recorded counts exactly (baselines 0/0/0; 304/764, 140/761, 332/2,234, 3/0, 1/1, 0/1, 196/105, 455/1,528, 4/2, 301) | PASS — carried-forward record confirmed; no discrepancy, no correction required |
| P3-07 gate re-check after P3-08 | 706 files / 3,377 findings, 0 differences | PASS (exit 0) — gate intact |
| P3-09 mapped regression set (targeted) | **65 / 65** (9 files) | PASS — 8 P3-02…P3-06 files + new `ProductCardImage.test.tsx` |
| P3-09 pre-fix mutation proofs | 7 mutation runs → **11 defects detected** (+ gate self-test = **12 / 17**): org 2, finance 5, Messages 2, Booking 1, Unified 1, guard 7, image 1 failures as expected | PASS — files restored byte-exactly (SHA-256), `P3-09-PREFIX` scan = 0 |
| P3-09 new regression test | `ProductCardImage.test.tsx` **1 / 1** now; **1 / 0** on the pre-fix `Date.now()` line | PASS — added for a previously untested P3-06 fix |
| P3-09 `tsc -b --force` | 1 / 1 | PASS (exit 0) |
| P3-09 `npm run lint:gate` | 707 files / 3,377 findings | PASS — new test file lint-clean, baseline **not** modified |
| P3-09 `npm run lint:gate:selftest` | **6 / 6** scenarios | PASS |
| P3-09 full frontend suite | **1399 / 1399** (140/140 files) | PASS (103.15 s) |
| P3-09 realtime `rules-of-hooks` (P3-04 evidence) | **0** (`no-explicit-any` 84, `exhaustive-deps` 2 remain) | PASS — unchanged from P3-04 |
| P3-10 focused access-path suites | **108 / 108** (14 files) | PASS — org accounting 16, finance hook-order 5, settlements 7/3/14/13, Messages 2, route guards 18, AdminLayout 5, Navbar 5, payment polling 2, wiring 3, InstallPrompt 5, OrgSubscription 10 |
| P3-10 card-payment poller regression | pre-fix **1 failed / 0 passed** (`Unable to find [data-testid="payment-poller"]`); post-fix **2 / 2** | **FOUND + FIXED** — affects subscription + both registrations |
| P3-10 Navbar mirror pre-fix proof | legacy role-string mutation: **3 failed / 2 passed**, file restored (SHA-256) | PASS — permission-driven visibility proven |
| P3-10 `tsc -b --force` | 1 / 1 | PASS (exit 0) |
| P3-10 `npm run lint:gate` | 711 files / 3,377 findings | PASS — 4 new test files lint-clean, baseline **not** modified |
| P3-10 `npm run lint:gate:selftest` | **6 / 6** scenarios | PASS |
| P3-10 full frontend suite | **1414 / 1414** (144/144 files) | PASS (94.43 s) |
| P3-10 static invariants (P3-04/P3-06) | `rules-of-hooks` **0**, `refs` **0**, `static-components` **0**, `purity` **3**, `set-state-in-effect` **54** | PASS — refreshed via `npx eslint . --format json` |
| P4-01 test inventory (`npx vitest list`) | **3,740** unit test entries; **308** unit spec files; **163** integration spec files | PASS (discovery only; integration excluded by default config) |
| P4-01 messaging coverage probe | `npx vitest run src/modules/community` → **"No test files found"** (exit 1) | GAP — REST authorization untested (B25) |
| P4-01 negative-coverage probes | HMAC forged-signature tests **0**; brute-force/lockout tests **0**; notification failover/DLQ refs **0** | GAP — confirmed (B5, B27) |
| P4-01 permission mapping probe | `requirePermission` **777** call sites; B24 route/page/nav table (10 routes) | Evidence recorded; no permission changed |
| P4-02 authoritative grant audit (read-only) | Docker `courtzon_v3` (127.0.0.1:3307): 26 role slugs; SELECT-only queries for 19 permission keys | PASS — grants recorded in §5E.4; no schema/data change |
| P4-02 marketplace order IDOR | pre-fix **2 failed** (unrelated user received the order); post-fix **4/4** | **FOUND + FIXED** — buyer-only fallback |
| P4-02 logout all-devices | pre-fix **1 failed** (`revokeAllForUser` not called); post-fix **2/2** | **FOUND + FIXED** — owner resolved from refresh session |
| P4-02 B24 page-gate alignment | reverting the FinanceDashboard gate → **1 failed** (FinanceDashboardPage); current **5/5** | **FIXED** blank-page class; 5 page gates aligned; no DB grant changed |
| P4-02 B25 messaging authorization | **15/15** new tests; removing the participant check → **1 failed / 14 passed** | **B25 CLOSED** |
| P4-02 focused backend suites | **364 / 364** (35 files: auth, rbac, community, marketplace) | PASS |
| P4-02 backend type-check | `npx tsc -p tsconfig.json --noEmit` → exit 0 | PASS |
| P4-02 frontend `tsc -b --force` | exit 0 | PASS |
| P4-02 `npm run lint:gate` | 711 files / 3,377 findings | PASS (baseline untouched) |
| P4-02 full frontend suite | **1414 / 1414** (144/144 files) | PASS (94.35 s) |
| P4-02 proxy-contract spec | **2 failed** (`/demo`, `/protected`, `/broken` from frontend test fixtures) | **PRE-EXISTING** (B28); not caused by P4-02 |
| P4-03 Redis lock primitive | **13 / 13** (`redis-lock.spec.ts`) | PASS — key isolation, 15 s / 10 min TTL, prepare refresh, compare-and-delete, partial rollback, budget exhaustion |
| P4-03 lock-ownership wiring | **3 / 3** (pre-fix mutation: **1 failed / 2 passed**, SHA-256 restore) | PASS — all production owners use `createLockOwner(...)` |
| P4-03 booking + scheduling unit | **336 / 336** (25 files) | PASS |
| P4-03 real concurrency integration (persistent DB + Redis) | **16 / 16** (2 files: service + repository) | PASS — identical/partial-overlap/adjacent/duplicate/terminal-rebooking under `Promise.all` |
| P4-03 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-03 DB index verification (read-only) | `SHOW INDEX` on `bookings`, `booking_slots` | `bookings`: series-occurrence unique only; `booking_slots`: non-unique — matches migration 140 |
| P4-04 checkout inventory/eligibility suite | **9 / 9** (`checkout-inventory-integrity.spec.ts`) | PASS — B26 ×5, gateway failure, no-URL, decrement rollback, duplicate failure event |
| P4-04 pre-fix mutation proofs | 3 mutations, each **1 failed / 8 passed** | PASS — double restore, over-restore, duplicate-event restore; SHA-256 restored |
| P4-04 real stock concurrency | **3 / 3** (`marketplace-stock-concurrency.integration.spec.ts`, running MySQL) | 10 parallel decrements vs qty 5 → 5 succeed, stock 0; qty 3 with 2-unit decrements → 1 wins; parallel restores additive |
| P4-04 marketplace unit suite | **218 / 218** (21 files) | PASS |
| P4-04 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-05 notification failover/DLQ/replay/digest suites | **21 / 21** (4 files) | PASS — preferences/failover 6, DLQ 5, replay 7, digest 3 |
| P4-05 pre-fix mutation proofs | 6 mutations, each detected (1–2 failures) | PASS — sources restored byte-exactly (SHA-256) |
| P4-05 notifications module suite | **222 / 222** (28 files) | PASS |
| P4-05 subscription/membership suites | **126 / 129** | 3 failures are **pre-existing date-expired fixtures** (B8); not caused by P4-05 |
| P4-05 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-06 transaction-hook isolation suite | **6 / 6** (`src/tests/database.transaction.spec.ts`) | PASS — cross-transaction flush, rollback discard, post-commit ordering, ALS flag, provided-conn path, outside-tx immediacy |
| P4-06 pre-fix file swap | old `database.transaction.ts` → **2 failed / 4 passed**; restored byte-exactly (SHA-256) | PASS — phantom-event + never-flushed defects reproduced |
| P4-06 focused shared/realtime suites | **284 / 284** (22 files) | PASS |
| P4-06 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-07 accounting invariant suite | **25 / 25** (`accounting-ledger-invariants.spec.ts`) | PASS — domain lines, balance predicate (missing/duplicated leg), engine merge/org split, zero/negative/unknown/missing-mapping rejections, 13 concept inversions |
| P4-07 posting idempotency suite | **6 / 6** (`accounting-posting-idempotency.spec.ts`) | PASS — `true`/`false` contract, no-transaction skip, `ER_DUP_ENTRY` rollback, retry after hard failure, duplicate refund advances recovery once |
| P4-07 pre-fix recovery-gating mutation | guards → `if (true)` → **1 failed / 5 passed** (4 updates vs 2); source restored byte-exactly (SHA-256 `62c2c417…`) | PASS — B34 defect reproduced |
| P4-07 DB mapping integrity (read-only) | **31 / 31** (`accounting-mapping-integrity.integration.spec.ts`, running `courtzon_v3`:3307) | PASS — 13 chart-account inversions, settled refund pays 1120, gateway 1100→1120+5210, settlement 2202/1120, correction 1120/2200, active COA rows, `uk_dedup` unique columns |
| P4-07 focused financial suites | **404 / 404** (42 files; `src/modules/financial`, `src/modules/accounting`, `src/modules/settlement`) | PASS |
| P4-07 booking refund/recovery integration | **27 / 27** (3 files, running MySQL) | PASS |
| P4-07 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-08 GL period-lock/boundary suite | **9 / 9** (`gl-period-lock.spec.ts`) | PASS — org authoritative even when closed, closed rejection, platform fallback, platform scope, missing period, closed fallback, `validateOpenPeriod`, org isolation |
| P4-08 booking refund boundary suite | **9 / 9** (`booking-refund-boundaries.spec.ts`) | PASS — over-refund clamp, zero refund, 2-dp proration, null cases, capacity splits, exhausted capacity, recovered > settled |
| P4-08 B35 characterization | **3** (posting identity), **2** (recovery offset) | PASS — limitations pinned, no production change |
| P4-08 focused financial/booking suites | **729 / 729** (65 files) | PASS |
| P4-08 marketplace/payment/notifications suites | **478 / 478** (56 files) | PASS |
| P4-08 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-09 baseline ↔ live schema diff (read-only) | **0** baseline tables/columns missing live; **45** live columns + `payment_allocations` absent from baseline | FINDINGS — S-01 baseline stale vs migrations 149/158–161/177/193 |
| P4-09 static schema audit | 210 migrations / 209 `CREATE TABLE` / 314 column adds / 6 later-dropped tables / 8 seeds / 735 TS files | 0 runtime DDL; 0 invented reachable table refs; 4 endpoints + 2 dead-code column/table mismatches |
| P4-09 migration history integrity | 211 rows (baseline + 210), 0 duplicate filenames, 0 pending, 1 applied-but-missing file (`103b`), 179/210 hash mismatches, 201/211 modified after apply | PARTIAL — live schema verified; chain-to-repo byte equality unproven (needs Phase 9 rebuild) |
| P4-09 schema/migration unit suites | **68 / 68** (6 files: migration guard, baseline integrity, control-account direction, accounting mapping, period lock) | PASS |
| P4-09 read-only mapping integration | **31 / 31** (`accounting-mapping-integrity.integration.spec.ts`) | PASS |
| P4-09 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P4-10 evidence reconciliation | Doc-invariant checks: Phase totals **10+10+10+10+0+2+1+1+0+0 = 44/100**; 10/10 Phase 4 rows DONE; 36-row matrix; all preserved risk IDs present; one count mismatch found (D-1) and re-measured | PASS (with D-1/D-2 disclosed) |
| P4-10 read-only reconciliation re-run | `npx vitest run src/modules/booking src/modules/scheduling` → **336 / 336** (25 files) | PASS — confirms §17E/§13 record, not the §6 typo (D-1) |
| P5-01 payment lifecycle mapping | 12 flows traced (booking card/prepare/cash, recurring, marketplace, org subscription, membership, academy, tournament, wallet top-up, refunds, settlement/reconciliation); schema read-only (`payment_transactions` 24 cols / 10 indexes) | COMPLETE — map + 45-row matrix in §5N |
| P5-01 payment unit suite | `npx vitest run src/modules/payment` → **38 / 38** (7 files, no DB writes) | PASS |
| P5-01 external/integration evidence | Sandbox, DB-writing payment integration suites, container suites, fresh-DB (B36) | **NOT RUN** |
| P5-02 HMAC unit suite | `paymob-webhook-hmac.spec.ts` → **55 / 55** | PASS — 2 valid shapes, 20 Intention + 23 Accept field mutations, null/absent fields, unsigned-field tolerance, invalid/empty/truncated/over-long/non-hex/uppercase/whitespace, null/undefined, missing/empty secret, no secret logging |
| P5-02 service/controller signature handling | `webhook-signature-handling.spec.ts` 3 + `payment-webhook-controller.spec.ts` 7 → **10 / 10** | PASS — invalid signature 401, no repo read, no payment events, no success audit; query/header extraction; 400/500 mapping |
| P5-02 pre-fix defect | first run: **1 failed** (`TypeError … reading 'slice'`, `paymob-gateway.ts:387`) | FIXED — B41; exact-equality semantics preserved |
| P5-02 combined payment/gateway suites | **103 / 103** (10 files) | PASS |
| P5-02 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| P5-03 gateway failure/idempotency suite | `gateway-failure-idempotency.spec.ts` → **11 / 11** | PASS — failure/timeout, paid/pending idempotency, duplicate insert, confirm idempotency, final/race state; **B38 reproduced** (2 gateway calls for 1 key) |
| P5-03 webhook replay suite | `webhook-replay-ordering.spec.ts` → **4 / 4** | PASS — SET-before-processing ordering, failed-then-retry dropped, duplicate key, Redis-down continues; **B39 reproduced** |
| P5-03 payment route authorization | `payment-routes-authorization.spec.ts` → **37 / 37** | PASS — 12 protected routes × 401/403/200 + public webhook; permissions from `payment.routes.ts` |
| P5-03 combined payment/gateway suites | **155 / 155** (13 files) | PASS |
| P5-03 backend type-check | `npx tsc -p tsconfig.json --noEmit` | PASS (exit 0) |
| CI workflows | not executed locally | NOT VERIFIED |

**Security findings (reconciled 2026-10-26):** no vulnerable **production** package remains in the
frontend (**2 → 0**); backend production has **6** transitive packages (**23** advisories) — all with
in-range, non-breaking fixes recorded as B13. Frontend full audit is **10** dev/build-only packages
(B14). Whole-workspace de-duplicated totals: **25** unique vulnerable packages, **79** package+GHSA
pairs (78 unique GHSA), and **23** production advisories in **6** packages. The previous "32 = 20 + 12"
figure double-counted 5 shared packages and is superseded. Fixed in this plan: fastify/zod/mysql2/
find-my-way (Stage A), `@fastify/static`/`@fastify/swagger-ui` (Stage B), `nodemailer` (Stage C),
`sharp` (Stage D), frontend axios/zod/react-router-dom/postcss/vite/`@tiptap/*` + PWA production-tree
inflation (P2-07), and `follow-redirects`/`socket.io-parser` (P2-10). Accepted risk: AR-1, AR-2.

**UI/E2E scenarios:** passed 0 / failed 0 / blocked 0 executed / not run — the traceable matrix is now persisted
(`docs/release/E2E_SCENARIO_MATRIX.md`, P6-02) and the approved DB target/safety gates are in place (P6-03); no
scenario has been executed yet.

## 14. Blockers and accepted risks

| ID | Item | Classification | Phase |
|---|---|---|---|
| AR-1 | All E2E/integration tests write directly to the **local development database** `courtzon_v3` @ `127.0.0.1:3307` (user-approved). The environment is persistent, not a disposable sandbox; rows are not deleted per test and any cleanup is a separate, explicitly authorized operation (plan §10.5) naming the target and affected tables. No separate DB/directory is permitted. **No writes to Live.** | **ACCEPTED_RISK** (user decision) | 1, 6, 7 |
| AR-2 | Alpine/musl runtime proof for the upgraded native modules (`sharp`, `bcrypt`, `mysql2`) and Docker image verification are **deferred to Phase 9** — no container rebuild was authorized in Phase 2. No native-module evidence exists on Alpine yet. | **ACCEPTED_RISK (deferred)** | 2, 9 |
| B2 | **Reconciled in P2-10.** Per-scope `npm audit`: backend prod **6** (5 high, 1 moderate) / full **20** (13 high, 6 moderate, 1 low); frontend prod **0** / full **10** (4 high, 4 moderate, 2 low); root 0/0. De-duplicated across the two npm trees: production **6** unique packages / **23** advisories (no overlap); full **25** unique packages (5 shared: `@vitest/mocker`, `brace-expansion`, `fast-uri`, `undici`, `vitest`) / **79** package+GHSA pairs (**78** unique GHSA). The former "32 = 20 + 12" figure double-counted the shared packages and is superseded. | High | 2 |
| B3 | **RESOLVED (P3-02…P3-06).** All page-level conditional-hook gates removed, the 25 loop-bound `useSocketEvent` calls replaced by `useSocketEvents`, repo-wide `rules-of-hooks` **0**, and the remaining ref/purity/static-component defects remediated (`refs` **37→0**, `static-components` **8→0**, `purity` **10→3**). The remaining `set-state-in-effect` **54** + `purity` **3** are classified as intentional patterns (B17), not correctness violations. | Resolved | 3 |
| B4 | **Partially resolved (P3-07).** Frontend ESLint now has a real CI gate (`npm run lint:gate` in `.github/workflows/lint.yml`) that fails on new findings, coverage loss, and new suppressions. Secret scanning (`trufflehog … || true`) and audit severity gates remain ineffective — Phase 7 (P7-04/P7-05). | High (remaining) | 7 |
| B5 | **Partially resolved (P5-02).** HMAC positive/negative coverage now exists for both Paymob Intention (20 fields) and Accept (23 fields) payloads, including per-field mutation, invalid/empty/truncated signatures, missing secret and the 401 controller path (**§5O**). Still open: upload magic-byte, headers/CORS negatives, brute-force (**0** tests) and rate-limit negatives (rate-limit coverage exists separately), and the HMAC comparator is not timing-safe (tests-only decision in P5-02). | High (remaining) | 5/7 |
| B6 | DB root user + unused least-privilege script; `trustProxy: true` with IP rate limiting | High | 2 |
| B7 | Paymob Sandbox use unapproved; local provider is `paymob` | Medium | 5 |
| B8 | **Frontend part RESOLVED in P2-08** (date-relative `OrgSubscriptionPage` fixture; `TournamentCreatePage` walk optimized, 46/46 and full suite green twice). **Backend part remains**: 6 date-expired unit fixtures (membership/subscription) + 2 suite-load timeouts that pass in isolation — Phase 7 (P7-02). | Medium (test debt, backend only) | 7 |
| B9 | **RESOLVED for Stage A.** Global teardown no longer deletes; selected specs use unique markers + scoped FK-ordered cleanup with zero-residue assertions; Stage A integration 40/40 PASS. Remaining 32 container-based suites stay unrun under the no-container rule; other persistent suites were not exercised. | Resolved (Stage A) | 2/7 |
| B10 | **RESOLVED in P2-07.** `vite-plugin-pwa` moved to `devDependencies`; frontend production tree no longer contains `vite`, `postcss`, `workbox-build`, `browserslist`, `@babel/core`, `fast-uri`, `serialize-javascript`, `baseline-browser-mapping`, `filelist`, `minimatch` or `brace-expansion`. Frontend production audit **46 → 2**. Residual caveat: a frontend build using `npm ci --omit=dev` would now fail — no such path exists (Docker/CI use full `npm ci`; Phase 9 must preserve this). | Resolved (P2-07) | 2 |
| B11 | **RESOLVED in P2-07.** New `frontend/src/services/api.test.ts` (**11/11 PASS**) exercises the real axios pipeline with a scripted adapter: request interceptor (JSON content type, device fingerprint), FormData kept as `FormData` (not JSON-serialized), `responseType: 'blob'`, 401 → single shared refresh → replay, no refresh on `/auth/me` & `/auth/refresh`, `INVALID_REFRESH_TOKEN`/`SESSION_EXPIRED` → clear session + `auth:logout`, other refresh failures keep session, non-401 propagated. | Resolved (P2-07) | 2 |
| B12 | **RESOLVED in P2-08.** Legacy org fixture now includes the Membership section (Plans/Settings/Subscriptions) and legacy player fixture includes My Memberships, matching the authoritative registries. Strict parity/id-map assertions preserved with updated counts (org 46 ids / 39 id→key; player 21 ids / 15 key maps); parity suite **98/98 PASS**. No test skipped, weakened, or deleted. | Resolved (P2-08) | 2/3 |
| B13 | **Backend production transitives — DEFERRED (not accepted).** 6 packages / 23 advisories: `@fastify/busboy@3.2.0` (→3.2.4), `brace-expansion@5.0.6` (→5.0.12), `engine.io@6.6.9` (→6.6.11), `fast-copy@4.0.3` (→4.3.1), `fast-uri@3.1.2` (→3.1.9), `socket.io-parser@4.2.6` (→4.2.7). Every fix is **in-range and non-breaking**; none was applied in P2-10 because the task scope was limited to the two frontend targets. Requires a dedicated in-range backend transitive pass. | High (deferred, fix available) | 7/8 |
| B14 | **Frontend dev/build-time advisories — ACCEPTED for Phase 2.** 10 packages (`@babel/core`, `@vitest/mocker`, `baseline-browser-mapping`, `brace-expansion` ×2 copies, `browserslist`, `fast-uri`, `postcss-selector-parser`, `serialize-javascript`, `undici`, `vitest`), none shipped in `dist`; all have in-range fixes (no breaking upgrade). Revisit with the Phase 7 dependency-scan gate (P7-05) / P8-09 debt register. | Low–High (no production exposure) | 2, 7 |
| B15 | **RETAINED as explicit defence-in-depth (P3-06 decision).** `src/app/layouts/AdminLayout.tsx:22` still uses `roles.includes('accountant')` for the deny-list. DB evidence: the accountant grant set contains **none** of the route permissions behind `ADMIN_DENY_PREFIXES` (`users.view`, `roles.view`, `ui-permissions.view`, `organisations.view`, `app-settings.view`, `security.dashboard`, `sidebar.audit`, `sidebar.subscription`), so `getAdminRoutePermission` + `can()` already denies every listed section today. Removing the role check changes no current behaviour and would weaken protection against future grant drift for a restricted finance role, so it is retained and documented. | Low (defence-in-depth) | 3 |
| B17 | **Remaining react-hooks quality findings — classified intentional (P3-06).** `set-state-in-effect` **54**: editable-form drafts initialised from query/prop data (`OrganisationForm` ×7, product modals ×6, app-settings/accounting/design/countries/BI/…), pagination resets on filter change (`CountriesPage`, `BranchListPage`; `CoachDirectoryPage` was safely moved to its handlers), request-lifecycle loading/error state (`BIDashboardPage`, `ObservabilityPage`, `LandingPage`, `SubscriptionPlanDetailPage`), and browser/socket/timer subscriptions (`ConnectionStatus`, `InstallPrompt`, `ReloadSplash`, `SocketContext`, `LandingLayout`). `purity` **3**: `Date.now()` in subscription-expiry display (`SubscriptionCard` ×2, `SubscriptionPage` ×1) — needs a shared ticking-clock abstraction; speculative per-component rewrites were avoided. Callback-scoped `[TRACE]` logs remain in `BookingModal.tsx` (payment-flow diagnostics; not flagged by these rules) and are covered by the P8-05 production-logging/PII review. | Low (intentional; no correctness defect observed) | 3, 7 |
| B18 | **Lint-baseline governance (P3-07).** The gate compares against committed `frontend/lint-baseline.json`; a contributor could hide a regression by updating the baseline in the same change. Mitigation: baseline updates are explicit (`npm run lint:baseline`) and must be reviewed as policy changes; the gate still prevents accidental/undeclared regressions, new files with findings, removed coverage, rule/severity weakening, and new `eslint-disable` directives in TS/TSX. Directive scanning is deliberately limited to TS/TSX (the configured rule scope); `.mjs` tooling is inventoried for coverage but not directive-policed. | Low (process risk) | 7 |
| B16 | **P3-05 permission delta — documented, not a defect.** Replacing the stale role list with `dashboard.view` lets five additional platform roles (`auditor`, `content-manager`, `event-manager`, `finance-manager`, `read-only-admin`) reach the coarse `/admin` gate and the consumer→`/admin` redirect. They already held `dashboard.view` plus per-route admin permissions (`getAdminRoutePermission` still enforces every section), so UI entry now matches the authoritative grant set; **no permission was created or granted** and no player/org/coach/referee role gained access. Multi-role platform+player users are redirected to `/admin` exactly as before for the legacy roles. | Low (intended semantics) | 3 |
| B19 | **Type-check coverage gaps (P3-08).** Frontend `npx tsc --noEmit` (used in `.github/workflows/lint.yml`) checks **0 files** because `tsconfig.json` is references-only (`files: []`); the real check is `tsc -b` in `npm run build` (`ci.yml`). Backend `tsconfig.json` excludes tests (`__tests__`, `*.spec.ts`, `src/tests`), so backend test files are transpiled by Vitest but not type-checked. Recommendation: run `npx tsc -b` in the frontend lint job and add a test tsconfig in a later task. | Medium (CI coverage) | 7, 8 |
| B20 | **Frontend strictness relies on the TS 6 default (P3-08).** `tsconfig.app.json` does not pin `strict`; TS 6.0.3 enables the strict family by default (verified: project `--strict` adds 0 errors; `--strict false` clears probes; standalone default `tsc` reports TS2322/TS7006). A future compiler-default change could silently weaken checking. Recommendation: pin `"strict": true` explicitly (0 errors) before dependency upgrades. | Low–Medium | 8 |
| B21 | **Explicit `any` backlog + no type-aware lint (P3-08).** `@typescript-eslint/no-explicit-any` **3,163** (2,594 source / 569 tests; `src/pages` 2,415 incl. `src/pages/admin` 1,652) cannot be detected by any `tsc` flag, and `tseslint.configs.recommended` runs **without** `projectService`, so no type-aware rule exists to catch unsafe `any` propagation. Every strictness stage in §17 is therefore necessary but not sufficient. Recommendation: a dedicated `no-explicit-any` ratchet (per-module budget) and a separate type-aware-lint evaluation — P7-08/P8-09, not Phase 3. | Medium (typing debt) | 7, 8 |
| B22 | **Frontend `skipLibCheck: false` blocked by dependency typings (P3-08).** Backend is clean (**0**), frontend reports **7** TS2503 `Cannot find namespace 'JSX'` errors, all inside `@dnd-kit/core` / `@dnd-kit/sortable` `.d.ts` files (React 19 JSX namespace). This is dependency drift, not project code, and cannot be fixed without a dependency change (P7-05). No action in Phase 3. | Low | 7, 8 |
| B23 | **Regression-map evidence gaps — mostly closed (P3-09 → P3-10).** (1) P3-04 loop hooks: the 433-line pre-fix file cannot be reverted safely; evidence remains the deleted `for (…) useSocketEvent(…)` lines plus `rules-of-hooks` **25 → 0**. (2) P3-06 debug-instrumentation, render-time ref reads, `KPI` hoist and `InstallPrompt` are behaviour-preserving by design (the `InstallPrompt` test passes on the old code too); evidence is the refreshed lint deltas (`refs` 0, `static-components` 0, `purity` 3) plus the full suite. **CLOSED in P3-10:** the Navbar admin-link mirror now has 5 full-App tests (3 fail under the legacy role-string mutation) and the payment-id wiring has a behavioural test plus a 3-file source guard. **Remaining:** the two registration pages are only source-guarded (mounting them needs a brittle multi-step harness); real card flows belong to Phase 5/6. | Low (evidence gap, no open defect) | 3, 6, 8 |
| B24 | **Permission-key drift — core resolved in P4-02, nav residual.** Authoritative read-only DB grants (`courtzon_v3`, 26 role slugs) confirmed the divergence: `/admin/finance*` route `financial.view`/`reports.view` vs page/nav `sidebar.finance-*`; `/admin/accounting/dashboard` route `sidebar.accounting` vs page `accounting.dashboard` vs nav `sidebar.accounting-dashboard`; settlement routes `settlements.view` vs nav `sidebar.settlements(-bookings)`. Confirmed effects: **blank pages** for master-admin (finance/ledger/ops) and auditor/read-only-admin (accounting dashboard); finance-manager denied by route on accounting; ops/org-admin/accountant settlement links missing from the menu. **Fixed (deny-safe, no grant changed):** five page gates now use the canonical route keys (`financial.view` ×3, `reports.view`, `sidebar.accounting`) — every nav-key holder already held the route key, so no role lost access. **Residual (cosmetic):** master-admin still has no `sidebar.*` nav keys; finance-manager accounting nav hidden; ops/org-admin/accountant settlement menu links absent. Full table in **§5E.4**. | Medium → Low (residual) | 3, 4 |
| B25 | **CLOSED in P4-02.** `modules/community/__tests__/community-authorization.spec.ts` adds **15** tests: participant-only message read/send (no write/emit when denied), group creator/admin invite/remove/update/delete matrix (cannot remove creator; only creator removes admins), invitation ownership and duplicate-response rules, group info/members and pin/read-receipt participant checks. Removing the participant check makes exactly the mapped test fail (**1 failed / 14 passed**), proving the suite catches the regression. Socket-room coverage was already present. | Resolved | 4 |
| B26 | **CLOSED in P4-04.** `checkout-inventory-integrity.spec.ts` exercises the real gate at `marketplace.service.ts:429-440`: `exists:false` (no plan), `expired`, `suspended`, `cancelled` are rejected **before any order row is created**; an `active` seller completes the normal two-order checkout. No production change was needed for eligibility — the gate already existed; only the negative coverage was missing. | Resolved | 4 |
| B31 | **Marketplace inventory atomicity limits (P4-04, Medium, not changed).** (1) Order/item/history inserts and the stock decrement are separate autocommit statements — a process crash between them can leave an order without a stock movement (or a partially restored cart). (2) The cancel/refund stock restore is not atomic with the status write: two **concurrent** cancels of the same pending order, or two overlapping 30-minute cleanup workers, can restore the same order twice (sequential retries and duplicate events are now safe). (3) `reserved_quantity` is not used for soft reservation — stock leaves inventory at checkout, not when the cart/payment starts. Fixing (2) properly needs a claim/lease or a durable “stock restored” marker (schema change); recorded for the Phase 5/9 hardening pass. | Medium (design limitation) | 4, 5 |
| B27 | **CLOSED in P4-05.** The notification delivery path had **7 real defects** behind the missing tests, all fixed with red→green proofs: provider `success:false` treated as success (silent loss), DLQ persisted only on the success path, failed attempts never incremented (`attempts`), replay created a delivery but never enqueued it and deleted the dead letter, retried jobs could re-send a delivered notification, malformed preference JSON crashed dispatch, and the digest payload used legacy fields the worker could not read. New suites: `notification-failover` (6), `notification-dlq` (5), `notification-replay` (7), `digest-scheduler` (3) = **21**; notifications module **222/222**. Remaining limitations tracked in **B32**. | Resolved | 4, 7 |
| B32 | **Notification reliability residuals (P4-05, Medium, not changed).** (1) `processDigest` re-selects unread notifications without marking them digested or claiming a digest window — overlapping hourly/daily runs can send duplicate digests (the `notification_digest_windows` table exists but this path does not use it). (2) `retry_failed_deliveries` is a `JobType` with **no registered handler or schedule**. (3) The user `failover_chain` is pre-delivery channel expansion, not a post-failure cascade (documentation now matches code). (4) Two workers processing the same notification concurrently can both pass the delivered-lookup before either writes `delivered`; a fully atomic guard needs a unique key on `(notification_id, user_id, channel)` (schema change deferred to Phase 9 hardening). | Medium (design limitation) | 7, 9 |
| B33 | **Event-bus reliability limits (P4-06, Medium, not changed).** (1) **255 of 366** `eventBusV2.emit(...)` call sites are neither awaited nor `void`-ed; emit performs a DB insert, so a transient failure becomes an unhandled rejection (Node 22 may terminate) and the event is lost — a repo-wide await audit is deferred to P8-09. (2) No durable event dead-letter store: after BullMQ exhausts attempts the subscriber only logs `event.dead_letter`, and the outbox will not re-send (cursor advanced). (3) Delivery is at-least-once: `processed_events` is written after the handler succeeds, so a crash between side effect and record can re-run a handler — handlers must stay idempotent. (4) `subscribe()` initialises outbox cursors fire-and-forget, so an early poll during startup could replay history for a `latest` subscriber. (5) Domain events are not replayed to Socket.IO on reconnect (reconcile-by-refetch is deliberate). | Medium (design limitation) | 7, 9 |
| B34 | **CLOSED in P4-07.** Booking refund accounting advanced `coach_recovered_amount`/`org_recovered_amount` even when `postAccountingEvent` idempotently skipped the posting (duplicate `payment:refunded` + `booking:refunded`), consuming recovery capacity with no journal entry. `postAccountingEvent` now returns `boolean` and both updates are gated on it. Proof: new `accounting-posting-idempotency.spec.ts` **6/6**; mutation to `if (true)` → **1 failed / 5 passed** (4 vs 2 updates), restored byte-exactly. | Resolved | 4 |
| B35 | **Accounting posting-identity and recovery residuals (P4-07, Medium/Low; (1)–(3) characterized, (4) open, (5) closed in P4-08).** (1) **Posting identity has no occurrence ordinal:** `(source_type, source_id, event_type)` is the whole idempotency key, so a second *legitimate* posting of the same event type for the same source cannot post. Today single-booking card/wallet refunds are full-only and settlement recovery capacity is consumed once, so no live path is affected — but multi-partial single-booking refunds or repeated offset collections would silently drop a journal until a new event identity (or an ordinal/sequence column, i.e. schema change) exists. Characterization: `accounting-posting-idempotency.spec.ts` (second same-event posting with a different amount is skipped). (2) **Outer-connection callers ignore the posting result:** `booking-settlement.service.ts` updates `org_recovery_collected`/`coach_recovery_collected` without checking the boolean; safe only because the event identity is unique per booking today (same class as B34). Characterization: `booking-settlement-unification.spec.ts` (collected advances even when the posting is skipped). (3) **In-memory accounting handlers swallow errors** (log only); a transient DB failure completes the event with no posting and no DLQ replay — manual re-delivery works (tested), automatic retry does not. (4) **Legacy mapping rows coexist** (`booking_card_payment → org_payable 2200`, `booking_cod_payment → receivable_from_org 1160`); provenance confirmed in **§5L.4** (migrations 113/117 + seed 005, superseded by 2202/1161, ignored by `buildLedgerLines`); cleanup needs a seed/migration change (not authorized). (5) **Period lock/scope now covered** by `gl-period-lock.spec.ts` (9 tests, P4-08). | Medium/Low (design limitation) | 5, 9 |
| B36 | **Stale baseline + fresh-deploy stamping (P4-09, Critical, open).** `database/baseline/001_courtzon_v3.sql` contains **328** tables but is missing `payment_allocations` (migration 178) and **45** columns added by migrations 149, 158–161, 177 and 193 (all present in the live reference DB; 0 baseline objects are missing live). `backend/docker-entrypoint.sh:48-79` imports that baseline on an empty DB and then **stamps every migration filename into `migration_history` without executing it**, so a fresh Docker/DB (also any DR restore using the baseline alone) never receives migrations 149–203. Impact: Academy ownership/scheduling/confirmation columns, gateway-settlement columns, `bookings.series_id`, membership installments and `payment_allocations` are absent → those features fail on first query. The current running DB is migrated and unaffected; no current-session data loss. Fix requires regenerating the baseline from the full chain **and** changing the entrypoint/CI convergence check (baseline regeneration is a DB-derived artefact and must be authorized; not done in P4-09). Related observation: the entrypoint imports only `seeds/001_baseline.sql`, not the accounting seeds 004–006 (Phase 9). | **Critical (release/deploy)** | 4, 9, 10 |
| B37 | **Code ↔ schema mismatches in reachable endpoints (P4-09, High, open; discovered pre-existing).** (1) `org-portal.controller.ts:962,980-986` — org payment-settings GET/PUT use `account_holder_name`, `account_number`, `swift_code`, `tax_id`; the table has `bank_account_name`, `bank_account_number`, `swift` and no `tax_id` (the correct repository `branch-financial.repository.ts:31-46` already exists). (2) `mobile.controller.ts:16-19,70` — push register/list use `push_tokens.device_id`, which does not exist. (3) `resource.repository.ts:174,182,193-204` — maintenance CRUD uses `title/description/start_date/end_date/start_time/end_time/status`, but the table is `reason/date_from/date_to/is_active/...`. All three are routed (`org-portal.routes.ts:115-116`, `mobile.routes.ts:9-11`, `organisation.routes.ts:117-120`) and have **no schema-backed tests** (the payment-settings spec mocks SQL text). Also low-impact dead code: `hr.repository.ts:21-24` (invented `description`/`head_user_id`) and `activities/commands/update-activity-status.command.ts:41-45` (table `activities` does not exist anywhere; only referenced by `transaction-conn.integration.spec.ts`). Code-only fixes are possible; **not applied in P4-09** (verification-only task, and the maintenance mapping needs a product decision). | **High (endpoint failures)** | 4, 7, 9 |
| B38 | **Duplicate-charge window on concurrent same-idempotency-key payments (P5-01/P5-03, High, OPEN).** `PaymentService.chargeByGateway` calls the gateway **before** creating the local `payment_transactions` row (`payment.service.ts:250-292`; same pattern in `createGatewayIntention` `:1751-1788`), and the idempotency pre-check (`:233-246`) runs outside any lock. Paymob's `special_reference` includes `Date.now()` (`paymob-gateway.ts:83`), so two concurrent requests with the same client idempotency key create two distinct gateway intentions; only the second **local** insert fails on `uk_idempotency_key` — potentially after the customer was charged twice. **Reproduced at unit level in P5-03** (`gateway-failure-idempotency.spec.ts`: 2 gateway calls for 1 key, 1 fulfilled / 1 `ER_DUP_ENTRY`); no provider/live reproduction and **no fix** (a correct fix needs a reservation/pre-insert state or provider idempotency). | **High (duplicate charge/idempotency)** | 5, 8 |
| B39 | **Webhook replay protection marks before processing (P5-01/P5-03, Medium, OPEN).** `handleWebhook` writes `webhook:processed:<id>` to Redis (24 h TTL) **before** resolving/processing (`payment.service.ts:335-351`); if processing then fails, retries are answered as duplicates and skipped. Redis unavailability disables replay dedupe entirely (only DB final-state guards remain). **Reproduced at unit level in P5-03** (`webhook-replay-ordering.spec.ts`: failed processing → retry dropped; Redis down → no dedupe); no fix (a correct fix changes replay semantics: mark-after-success or `SET NX` + delete-on-failure). | **Medium (recovery gap)** | 5, 7 |
| B40 | **No partial-refund representation for single payments (P5-01, Medium, open).** Card (`payment.service.ts:1592`) and wallet (`:978`) finalisation set `payment_status='refunded'` for any amount; `payment_transactions` has no `refunded_amount`/`partially_refunded`; multi-partial exists only for recurring allocations via `gateway_response` intents (`payment.repository.ts:257-312`). A second normal partial refund is impossible, and reporting cannot read the refunded amount from the payment row. Schema change may be required; not implemented. | **Medium (limitation/boundary)** | 5, 9 |
| B41 | **CLOSED in P5-02.** `PaymobGateway.verifyWebhook` threw `TypeError: Cannot read properties of null (reading 'slice')` for a null/undefined signature because the mismatch logger sliced the expected value after comparison; a malformed signature produced a crash instead of a fail-closed rejection. New tests failed first (`rejects null/undefined signatures`, `paymob-gateway.ts:387`), then the expected signature was normalized to an empty string in both Intention and Accept branches. Exact string-equality semantics preserved; no lifecycle/accounting/idempotency/refund change; 65 new tests pass. | **Resolved (Low/Medium robustness)** | 5 |
| B28 | **Proxy-contract test scans frontend test files (P4-02, pre-existing).** `backend/src/tests/proxy-contract.spec.ts` extracts every `api.<verb>('/prefix')` call from `frontend/src` (including `.test.tsx`) and requires nginx/vite proxy coverage, so fixtures such as `services/api.test.ts` (`/demo`, `/protected`) and the complaints test (`/broken`) fail both assertions in the current working tree. Not caused by P4-02; the spec needs a test-file exclusion or fixture renaming. Owner: P7-02/P7-09. | Low (test infrastructure) | 7 |
| B29 | **RESOLVED (P4-03).** The Redis booking lock had **no tests** and used non-unique ownership tokens (`user:<id>`, `tournament:<user>:<match>`, `scheduling:<user>:<now>`), so a stale release after TTL expiry could delete a newer same-principal acquisition. Fixed with `createLockOwner()` (UUID per acquisition) at all four sites + `redis-lock.spec.ts` (13) and `lock-owner-wiring.spec.ts` (3, red on the pre-fix form). | Resolved | 4 |
| B30 | **Booking concurrency design limitations (P4-03, Low, DB-authoritative).** (1) `prepareGatewayBooking` runs its availability pre-check outside a transaction (the `FOR UPDATE` is a no-op in autocommit); the 10-min window relies on the Redis prepare lock and is re-validated inside the confirm transaction. (2) The 15 s create lock has **no renewal**; if it expires during the post-commit gateway charge another request may acquire it, but the committed `pending_payment` booking still blocks the slot. (3) Recurring-series creation takes no Redis lock and locks multiple `resources` rows in plan order → a concurrent series can deadlock; InnoDB rolls one back (fails safe/retryable). No data-integrity impact observed; the `resources FOR UPDATE` + overlap count remains authoritative. | Low (design limitation) | 4 |

**B36 update (2026-11-03, read-only — documentation only, nothing changed).** The **baseline half** of the **B36**
entry above is **stale**. `database/baseline/001_courtzon_v3.sql` (last changed in commit `700bfe91`, 2026-10-31) now
contains **329** distinct `CREATE TABLE` statements, includes `payment_allocations`, `booking_series`,
`academy_schedules`, `membership_installments`, `gateway_settlements` and `capacity_override_reason`, and every
`ADD COLUMN` name from migrations 149, 158–161, 177 and 193 was found in it (**0 missing**). The only live table
absent from the baseline is `migration_history`, which the application creates itself.

**What stays open:** `backend/docker-entrypoint.sh` still imports the baseline and then **stamps every migration
filename** into `migration_history` without executing the migrations, so **fresh-DB convergence is unproven**.
B36 therefore remains **OPEN (Critical, release/deploy)**; only its baseline description is corrected here. No
file, database, migration or Docker change was made to establish this.

**Additional test-target hygiene (low risk):** 12 unit specs still hardcode `DB_PORT=3306` in their
local env setup, but they mock MySQL and do not open a pool; `unified-settlement.service.spec.ts`
(the only one that constructs a pool) was moved to 3307. Normalize the rest during Phase 7 (P7-02/P7-09).

## 15. Audit trail

| Date | Operation | Result / evidence |
|---|---|---|
| 2026-10-26 | Phase 4B-1: migrated 10 legacy RBAC EventBus emissions to `eventBusV2` with explicit rejection handling | 10/10 `.catch`, transaction ordering preserved |
| 2026-10-26 | Phase 4B-1.1: added 16 RBAC publication contract tests | 16/16 PASS |
| 2026-10-26 | Phase 4C: reviewed Layer Architecture validator scope | 18 errors traced to frontend test files |
| 2026-10-26 | Phase 4C-2: added test-file exclusion + 8 validator regression tests | 8/8 PASS; Layer 18 → 0 errors |
| 2026-10-26 | Phase 4B-2: removed domain→infrastructure import in brand-image | backend build PASS; architecture warning resolved |
| 2026-10-26 | Phase 5: full local verification | 38/38 focused tests, backend build PASS, frontend tsc PASS, architecture 0 errors |
| 2026-10-26 | Local commit `184aa6e0` (5 files) | not pushed; origin unchanged |
| 2026-10-26 | Pre-release audit: lint, architecture, test tooling, DB/E2E safety | 3,493 lint findings; E2E writes to `courtzon_v3`; no teardown |
| 2026-10-26 | Dependency & security audit | 78 vulnerable entries; CI gates weak; no Dependabot |
| 2026-10-26 | Plan adoption: created canonical plan + progress; updated `AGENTS.md` pointer | documentation only; no source/DB/Docker changes |
| 2026-10-26 | P1-09: fail-closed E2E cleanup guard | Added `e2e/helpers/cleanup-guard.ts`; `database.ts::cleanup()` delegates before connecting; 9/9 focused tests PASS |
| 2026-10-26 | Phase 1 amendment + execute (Amendment A1) | User-approved existing-DB strategy; target pinning, deferred explicit cleanup, seed port fix; 14/14 guard tests + 4 setup guard checks PASS; Phase 1 DONE |
| 2026-10-26 | P2-03: backend dependency compatibility matrix | `docs/release/DEPENDENCY_COMPATIBILITY_MATRIX.md`; registry/lockfile evidence for 7 targets; no installs |
| 2026-10-26 | P2-04 Stage A: backend security upgrades | fastify 5.12.7, zod 4.6.7, mysql2 3.24.6; find-my-way 9.10.0; build PASS; 63/63 focused; full unit 3705/3713 (8 pre-existing) |
| 2026-10-26 | P2-05: post-upgrade validation | build PASS; 36/36 timeout pair; 6 date failures confirmed pre-existing; integration BLOCKED (DELETE/new-DB); audit prod 10 / full 24 |
| 2026-10-26 | B9 investigation: integration safety | 163 specs (32 container-based, 131 persistent; 129 destructive, 1 SELECT-only, 1 writes templates); global setup INSERT/DELETE; B9 remains BLOCKED; `docs/release/INTEGRATION_SAFETY_ASSESSMENT.md` |
| 2026-10-26 | B9 remediation + Stage A integration | Global teardown DELETE removed; unique markers + scoped cleanup for payment/upload/coach-profile; new helper/unit tests; integration **40/40 PASS**; build PASS; 70/70 focused unit |
| 2026-10-26 | P2-04 Stage B: coupled Fastify plugins | `@fastify/static` 9.1.3→**10.1.7**, `@fastify/swagger-ui` 5.2.6→**6.1.2**; `@fastify/swagger` 9.7.0 evaluated, retained; single static copy; build PASS; plugin/docs/uploads **15/15**; integration **24/24**; static + swagger-ui advisories cleared (prod 8 / full 22) |
| 2026-10-26 | P2-04 Stage C: nodemailer | 8.0.7→**10.2.1**; `@types/nodemailer` removed (bundled types); new mailer mock-transport + real-ESM tests **10/10**; regression **36/36**; build PASS; nodemailer advisory cleared (prod 7 / full 21) |
| 2026-10-26 | P2-04 Stage D: sharp | 0.34.5→**0.35.5**; deprecated `@types/sharp` removed (bundled conditional types resolved via `tsc --traceResolution`); local win32-x64 prebuilt / libvips 8.18.7; sharp-processor **7→10** tests; sharp/brand-image **18/18**, upload RBAC integration **15/15**; build PASS; sharp advisory cleared (prod 6 / full 20) |
| 2026-10-26 | P2-06: frontend compatibility assessment (analysis only) | Installed→target verified: axios 1.16.1→1.20.0, zod 4.4.3→4.6.7, react-router-dom 7.15.1→7.18.4, `@tiptap/*` 3.23.5→3.32.0 (5 packages + exact peers), postcss 8.5.14→8.5.31, vite 8.0.13→8.3.5 — all same-major. Tiptap **unused** (0 imports, absent from `dist`); `vite-plugin-pwa` classified **devDependency** (config-only, workbox bundled, Docker builder installs dev). Frontend audit baseline prod **46** / full **50**. No install/manifest/lockfile change |
| 2026-10-26 | P2-07: frontend upgrades + validation | `vite-plugin-pwa`→devDependencies; axios **1.20.0**, zod **4.6.7**, react-router-dom **7.18.4**, postcss **8.5.31**, vite **8.3.5**, `@tiptap/*` **3.32.0** (all five, single core/pm). Tiptap `ERESOLVE` handled by uninstall/reinstall (no `--force`). New `services/api.test.ts` **11/11**; build **PASS**; full suite **1347/1356** then **1346/1356** (7 nav-parity drift + 1 date fixture + 1–2 load timeouts, all pre-existing/flaky); audit prod **46→2**, full **50→12**; tiptap absent from `dist`, CSS byte-identical, main entry 1,287.8→782.97 kB |
| 2026-10-26 | P2-08: frontend test stabilization | Nav fixtures reconciled to the authoritative registries (org Membership + player My Memberships; counts 46/39 and 21/15) → parity **98/98**; `OrgSubscriptionPage` fixture made date-relative → **10/10**; `TournamentCreatePage` `walkTo` overshoot removed → **46/46**; full suite **1356/1356 (134/134)** twice; `tsc -b` clean. No production logic, dependency, DB or Docker change |
| 2026-10-26 | P2-10: final dependency audit + risk acceptance | In-range lockfile updates `follow-redirects` 1.16.0→**1.16.2**, `socket.io-parser` 4.2.6→**4.2.7** (no manifest change, no force flags). Frontend focused **103/103**, full **1356/1356**, backend build PASS + focused **20/20**. Audits: frontend prod **0**/full **10**; backend prod **6**/full **20**; root 0. De-duplicated: **25** unique packages, **79** pkg+GHSA pairs, prod **23** advisories in **6** packages. Phase 2 acceptance **MET** with B13/B14 + AR-2 (Alpine/Phase 9) deferrals |
| 2026-10-26 | P3-02: fix conditional React hooks | Moved the `org.accounting.view` gate in `OrgAccountingRecordsPage` **after all 17 hooks**; `canView` now gates both queries (`enabled`), preserving no-request behaviour when denied. 2 regression tests (revoked-while-mounted, granted-after-denied) counting `useQuery` calls — verified failing on the old code and passing now. Focused **16/16**, accounting set **47/47**, full **1358/1358**, `tsc -b` clean. No dependency/backend/DB/Docker change |
| 2026-10-27 | P3-03: remaining page-level conditional-hook gates | Fixed all 8 documented candidates (7 finance/accounting pages + MessagesPage mid-render gate): `canView` value, `enabled` guards, gate after the last hook. New regression tests for 5 pages + Messages, and 1 each added to BookingSettlement/UnifiedSettlementList suites; proven to fail on the pre-fix code. Focused **51/51**, full **1367/1367**, `tsc -b` clean; repo `rules-of-hooks` 25 → all in `useRealtimeCacheUpdates.ts` (P3-04). No dependency/backend/DB/Docker change |
| 2026-10-27 | P3-04: loop-safe realtime subscriptions | New `useSocketEvents` (one effect per event list, handler ref, full cleanup) + module-level event lists; replaced 25 in-loop `useSocketEvent` calls in `useRealtimeCacheUpdates.ts` (25 `useSocketEvents` calls). Test mocks updated; new `useSocketEvents.test.tsx` **8/8**. Realtime **84/84**, full **1375/1375**, `tsc -b` clean, `rules-of-hooks` **25 → 0 repo-wide** (no suppression). No dependency/backend/DB/Docker change |
| 2026-10-27 | P3-05: permission-based route guards | Extracted `ProtectedRoute`/`AdminRoute` to `src/app/routes/RouteGuards.tsx`; replaced both role-string checks in `App.tsx` with `dashboard.view` (canonical `/admin` route permission) OR `platform.admin` (backend adminGuard parity). `AdminRoute` shows an explicit Access-denied surface (no redirect loop); `ProtectedRoute` no longer bounces `/app` to `/admin` without the permission; Navbar uses the same predicate. No new permission key or registry sync. New `routeGuards.test.tsx` **18/18**; focused **30/30**; full **1393/1393**; `tsc -b` clean; `rules-of-hooks` 0 |
| 2026-10-27 | P3-06: remaining react-hooks triage/remediation | Re-measured baseline **57** set-state / **37** refs / **10** purity / **8** static-components (3,437 total). Removed debug instrumentation (`ProductCategoriesPage`, `TagsPage`, `BrandsPage`, `BookingConfirmationPage`, `usePaymentConfirm`); moved render-time ref reads into state/effects (`App`, `LoginSplash`, `useDetectedCountry`, `PaymobPixelCard`, org/seller registration, `SubscriptionRequestModal`, `UnifiedSettlementCreatePage`); hoisted `FinanceDashboardPage` KPI; removed `ProductCardImage` `Date.now` cache-buster. After: refs **0**, static **0**, purity **3**, set-state **54**; total **3,377** (−60). B15 retained with DB evidence; B17 records the intentional remainder. New `InstallPrompt` **5/5**; focused **57/57**; `tsc` clean; full **1398/1398**; `rules-of-hooks` 0. No dependency/backend/DB/Docker change |
| 2026-10-27 | P3-07: ESLint baseline + CI gate | Confirmed `npx eslint .` = **3,377** findings (3,295 errors / 82 warnings) across **706** files. Rejected ESLint bulk suppressions (errors-only). Added `scripts/lint-baseline.mjs` + `lint-baseline.json` (per-file/rule/severity counts, file inventory, TS/TSX suppression directives) and `lint-gate-selftest.mjs`; wired `npm run lint:gate` into `lint.yml`. Gate **PASS**; selftest **6/6**; `tsc` clean; full **1398/1398**. Normal `npm run lint` preserved. No dependency/backend/DB/Docker change |
| 2026-10-27 | P3-08: TS strictness measurement + staged plan | TS **6.0.3** / Node **22.14.0**; baselines FE app/node **0**, BE **0**. Confirmed TS 6 defaults `strict` on (probes; `--strict false` clears; project `--strict` +0). Found FE `npx tsc --noEmit` checks **0 files** (references-only root) and BE tests excluded from tsc (B19). Measured FE/BE candidates: noUncheckedIndexedAccess 304/764, exactOptionalPropertyTypes 140/761, noPropertyAccessFromIndexSignature 332/2,234, noImplicitOverride 3/0, noImplicitReturns 1/1, noUnusedLocals —/196, noUnusedParameters —/105, allowUnreachableCode=false 0/1. Proposed F0/B0 prerequisites + F1/B1 small flags → B2 unused → F3/B3 exactOptional → F4/B4 noUnchecked → defer F5/B5 noPropertyAccess. No flag/config/dependency/DB/Docker change |
| 2026-10-27 | P3-08 re-verification after power interruption (session resume) | Re-read AGENTS.md + the plan/progress/matrix/safety documents; re-ran **every** baseline and per-flag command from scratch on the on-disk tree: FE app/node/BE all **0** (exit 0), `tsc -b --force` **exit 0**, and every candidate flag reproduced its recorded count (304/764, 140/761, 332/2,234, 3/0, 1/1, 0/1, 196/105) plus unions (455/1,528) and stage bundles (4/2, 301). Newly measured items added: `allowUnusedLabels=false` **0/0**, `skipLibCheck=false` **7/0** (all `@dnd-kit` d.ts, B22), explicit-`any` inventory **3,163** (2,594 source / 569 tests, B21). ESLint gate re-run **PASS** (706 files / 3,377 findings). **No discrepancy found** in the carried-forward P3-08 record; only additive findings. Changed path: this progress file only. No flag/config/dependency/DB/Docker/`.env` change, no commit/push |
| 2026-10-27 | P3-09: defect→test regression map + pre-fix proofs | Mapped **17** defects (P3-02…P3-07) to **43** Vitest tests in **9** files + **6** gate scenarios (**§5B**). Re-ran targeted set **65/65**. Proved pre-fix failure for **12/17** defects — 11 by minimal scoped mutation (7 runs: org 2, finance 5, Messages 2, Booking 1, Unified 1, role-string guard 7, ProductCardImage 1 failures as expected) plus the gate self-test; every file restored byte-exactly from an in-memory+on-disk backup (SHA-256 verified, marker scan 0). Added **1** new test (`ProductCardImage.test.tsx`) for a previously untested P3-06 fix — **1/0 failed** on the old `Date.now()` line, **1/1** now. Documented **5** non-demonstrable defects (B23). `tsc -b --force` **exit 0**; `lint:gate` **PASS** (707 files / 3,377 findings, baseline untouched); gate self-test **6/6**; full suite **1399/1399** (140/140). No production-code/dependency/DB/Docker/`.env` change, no commit/push |
| 2026-10-27 | P3-10: access-path re-verification + payment-poller fix | Matrix **§5C** (22 rows). **Found + fixed a critical regression:** P3-06 gated the card-payment fallback poller on `paymentInfo?.paymentId`, but `handlePaymentComplete` clears `paymentInfo` before polling, so the poller never mounted in `SubscriptionRequestModal`, `OrganizationRegisterPage`, `SellerRegisterPage`. Restored with `pollingPaymentId` state (3 files, pre-P3-06 behaviour, render stays pure). New tests: payment polling **2/2** (1 failed on the P3-06 version), wiring guard **3/3**, Navbar mirror **5/5** (3 fail under the role-string mutation; SHA-256 restore), AdminLayout **5/5** (incl. accountant deny-list). Focused **108/108** (14 files), `tsc -b --force` **0**, `lint:gate` **PASS** (711 files / 3,377 findings), selftest **6/6**, full **1414/1414** (144 files). **Phase 3 acceptance MET.** No dependency/DB/Docker/`.env` change, no commit/push |
| 2026-10-27 | P4-01: business-rule & coverage inventory | **§5D**: 45 rules across 8 areas; baseline re-measured (**308** unit spec files / **3,740** unit tests; **163** integration files; 471 total), per-module distribution, 10-route **B24** mapping table, ranked gap list, verified risk status. Findings: messaging REST authorization **0 tests** (B25, High), seller-subscription rejection untested (B26), notification failover/DLQ **0 refs** (B27), HMAC negative path still mocked (B5), brute-force **0 tests**, upload/CORS negatives absent. `npx vitest run src/modules/community` → “No test files found”. No test executed for correctness, no production/test/DB/Docker/`.env`/config change, no test modified |
| 2026-10-27 | P4-02: auth/session/RBAC/tenant audit + fixes | **§5E**. Read-only SELECT audit of Docker `courtzon_v3` (26 role slugs) → authoritative B24 grants; aligned 5 page gates to the canonical route keys (blank-page class fixed, no grant changed). **Fixed 2 confirmed defects:** marketplace order **IDOR** (unfiltered fallback; unrelated user received the order — red 2 failed → green 4/4) and **logout-all-devices no-op** (public route never set userId — red 1 failed → green 2/2). **B25 closed** with 15 community REST authorization tests (mutation proof 1 failed/14 passed). Focused backend **364/364** (35 files), backend `tsc --noEmit` 0, frontend `tsc -b --force` 0, `lint:gate` PASS (711/3,377), full frontend **1414/1414**. New pre-existing test defect documented: `proxy-contract.spec.ts` scans frontend test fixtures (B28). No DB schema/data, `.env`, Docker, dependency or commit/push change |
| 2026-10-27 | P4-03: booking concurrency, locks, transactions | **§5F**. Traced create/prepare-confirm/recurring/tournament/scheduling/expiry chains. Verified lock keys/TTLs (15 s create, 10 min prepare), NX + Lua compare-and-delete, 5 s budget, partial-acquisition rollback; DB authority = `resources FOR UPDATE` + overlap count (migration 140 dropped status-blind unique keys — confirmed by `SHOW INDEX`). **Fixed the non-unique lock owner token** with `createLockOwner()` at 4 sites. New tests: `redis-lock.spec.ts` **13/13**; `lock-owner-wiring.spec.ts` **3/3** (pre-fix mutation 1 failed/2 passed, SHA-256 restore). Real concurrency: service + repository integration **16/16** against running MySQL/Redis. Booking+scheduling unit **336/336**, backend `tsc` 0, `lint:gate` PASS. Documented residuals (prepare pre-check outside tx, no renewal, recurring deadlock window) as B30 |
| 2026-10-27 | P4-04: marketplace inventory, overselling, stock restoration | **§5G**. Traced checkout → per-seller orders → conditional decrement → payment → fulfil/cancel/refund/cleanup. Oversell guard verified with 10 real concurrent decrements (qty 5 → exactly 5 succeed) and stock-3/2-unit races (1 wins). **3 restoration defects fixed** (double restore on card failure, over-restore of non-decremented items, duplicate failure-event restore), each with a scoped mutation proof (1 failed/8 passed; SHA-256 restore). **B26 closed** with 5 eligibility tests. Evidence: new `checkout-inventory-integrity.spec.ts` 9/9, `marketplace-stock-concurrency.integration.spec.ts` 3/3 (real MySQL), marketplace 218/218 (21 files), `tsc` 0, `lint:gate` PASS. Residuals **B31** |
| 2026-10-27 | P4-05: subscriptions, notifications, reporting jobs, failover/DLQ | **§5H**. Traced subscription request → approve/reject/reopen → activation → renewal → expiry/reminders and the notification pipeline (dispatcher → queue → worker → providers → DLQ → replay). **B27 closed with 7 defects fixed** (provider `success:false`, DLQ-on-success-only, missing attempt increment, replay never enqueued, retried delivered notification, malformed preferences, digest payload contract); 6 mutation proofs. Evidence: 21 new tests, notifications 222/222 (28 files), subscription/membership 126/129 with **3 pre-existing date-expired fixtures (B8)**, `tsc` 0, `lint:gate` PASS. Residuals **B32**; external providers mocked |
| 2026-10-27 | P4-06: EventBus/Socket.IO/idempotency audit | **§5I**. Traced emit → `published_events` (same transaction conn) → after-commit enqueue → subscriber workers (`processed_events` unique) → Socket.IO rooms → frontend cache/reconnect reconcile, plus the 5 s outbox poller. **Fixed the global after-commit hook queue:** overlapping transactions could publish each other's events (phantom events on rollback) and events emitted outside a transaction were never flushed. Hooks are now ALS-scoped per transaction and immediate outside one. New `database.transaction.spec.ts` **6/6**; pre-fix file swap **2 failed / 4 passed**, restored byte-exactly. Focused shared+realtime **284/284** (22 files), `tsc` 0, `lint:gate` PASS. Durable-vs-best-effort idempotency documented; residuals (unawaited emits 255/366, no event DLQ, at-least-once window, cursor-init race, no socket replay) as **B33** |
| 2026-10-27 | P4-07: accounting integrity audit + B34 fix | **§5J**. Traced every posting path (booking card/wallet/COD/series, marketplace card/wallet/cash, academy, membership, tournament, gateway clearing/settlement, merchant payouts, historical corrections) through `postAccountingEvent`. Verified by tests: balanced journals on every shape, 13 refund/reversal pairs as exact inversions (concept level + DB-resolved chart codes), active-COA-only mapping, zero/negative/unknown/missing-mapping rejections, org attribution, and DB-enforced `ledger_entries.uk_dedup` UNIQUE over `(source_type, source_id, event_type, chart_account_id, side)`. **Fixed B34:** booking-refund recovery counters advanced on an idempotently skipped posting → `postAccountingEvent` now returns `boolean`, both counter updates gated (mutation proof **1 failed / 5 passed**, 4 vs 2 updates, SHA-256 restore). New tests **25 + 6 + 31**; focused financial/accounting/settlement **404/404** (42 files); booking refund/recovery integration **27/27**; `tsc` 0; `lint:gate` PASS (711/3,377). Read-only DB mapping checks; no schema/data, COA, journal-semantics or settlement-rule change; no Docker/`.env`/dependency/commit/push. Residuals as **B35** |
| 2026-10-27 | P4-08: business-rule coverage gap matrix + focused tests | **§5K**. Re-walked the 45-rule inventory (§5D) against current spec files → **34-rule gap matrix** classified `N/F/C/X/L` across booking, marketplace, payments/refunds, subscriptions, notifications, settlements, accounting. **23 new tests, 0 production changes, 0 new defects:** `gl-period-lock.spec.ts` **9/9** (org period authoritative even when closed, closed rejection, platform fallback/scope, missing period, `validateOpenPeriod`, org isolation), `booking-refund-boundaries.spec.ts` **9/9** (over-refund clamp, zero refund, 2-dp proration, null cases, exhausted/negative capacity), `accounting-posting-idempotency.spec.ts` **+3** (B35 occurrence identity, handler swallow, manual re-delivery), `booking-settlement-unification.spec.ts` **+2** (B35 recovery projection vs posting skip). Focused financial+accounting+settlement+booking **729/729** (65 files), marketplace+payment+notifications **478/478** (56 files), `tsc` 0, `lint:gate` PASS. Remaining gaps routed: B5→P5-02, B8→P7-02, B28→P7-02/P7-09, B31/B32/B35 documented; no schema/data/Docker/`.env`/dependency/commit/push |
| 2026-10-27 | P4-09: schema integrity vs baseline, migrations and live metadata (read-only) | **§5L**. Parsed the baseline (328 tables), **210** migrations (209 `CREATE TABLE`, 314 column adds, 6 later-dropped tables), 8 seeds, `docker-entrypoint.sh`, `migrate.sh` and the migration guard; diffed against live `courtzon_v3` metadata (330 tables / 3,674 columns / 1,334 indexes, `information_schema` SELECT only); extracted SQL table/column references from **735** production TS files. **Verified:** 0 baseline tables/columns missing live; 0 runtime DDL; 0 invented reachable table refs; Phase-4 columns/indexes (`uk_dedup`, recovery, `payment_allocations`) present; 6 retired tables correctly absent; chain fully production-safe. **Confirmed defects:** **S-01 Critical** — baseline missing `payment_allocations` + **45** migration-added columns while the entrypoint stamps the chain as applied on a fresh DB; **S-02/03/04 High** — org payment-settings, mobile push and resource-maintenance endpoints use non-existent columns; **S-05/06 Low** — dead HR/activity code. **B35 provenance** traced to migrations 113/117 + seed 005 (2200/1160), harmless because only supplied concepts materialise. **Unresolved:** 179/210 hash mismatches, 201/211 files edited after apply, `103b_coa_cleanup.sql` missing from repo/archive/git, duplicate numeric prefixes. **No DB writes, no production change.** Validation: focused **68/68**, read-only mapping integration **31/31**, `tsc` 0, `lint:gate` PASS. Risks **B36** (baseline/deploy) and **B37** (endpoint schema mismatches) added |
| 2026-10-27 | P4-10: Phase 4 evidence package (documentation-only) | **§5M**. Consolidated P4-01…P4-09 into a 10-row evidence summary and a **36-row traceability matrix** (task/area, defect/risk, evidence + test refs, status, follow-up); derived totals: **15 fixed defects**, **161 recorded new focused tests**, **6 open P4-09 code/schema defects**, 5 closed/resolved risks, 8 open Phase-4-relevant risks + all global risks preserved. Reconciliation: **D-1** — §6 P4-03 recorded 333/333 vs §13/§15/§17E 336/336; a read-only re-run produced **336/336 (25 files)**, §6 corrected with a pointer and the discrepancy disclosed; **D-2** — §15 missing P4-04/P4-05 rows, backfilled from §17F/§17G; no other numeric/status contradictions. **B36 (Critical)** and **B37 (High)** recorded as open release-blocking follow-ups; Phase 4 marked 10/10 with acceptance met for the audit scope only. Documentation-only; no DB/Docker/Git operation, no commit/push |
| 2026-10-27 | P5-01: payment lifecycle map + Phase 5 test matrix (analysis-only) | **§5N**. Traced 12 payment flows (booking card/prepare/cash, recurring series, marketplace, org subscription, membership, academy, tournament, wallet top-up, refunds, settlement/reconciliation) and recorded the authoritative `payment_transactions` model (8-state enum, final-state guard, conditional `FOR UPDATE` outcome, `uk_idempotency_key`/`uq_gateway_reference`, no partial-refund column). Produced the **45-row Phase 5 matrix** (`EXISTS/EXTEND/MISSING/BLOCKED`, owning task) and scoped P5-02 (HMAC) / P5-04 (Sandbox). **New open findings:** **B38** (gateway charge before local row + `Date.now()` in `special_reference` → concurrent same-key double-charge), **B39** (webhook replay marked before processing → failed retries skipped), **B40** (single-payment partial refunds terminal/no refunded amount). **B5/B7** scoped, **B36** preserved as fresh-DB prerequisite. Validation: payment unit suite **38/38** (7 files, no DB writes); read-only schema inspection; no integration/Sandbox/fresh-DB run. No code/schema/DB/Docker/commit changes |
| 2026-10-27 | P5-02: Paymob webhook HMAC positive/negative tests | **§5O**. Added **65 unit tests in 3 files**: 55 for `PaymobGateway.verifyWebhook` (Intention 20-field and Accept **23-field** exact order; both valid; every signed field mutated individually; absent/null fields → `''`; unsigned fields ignored; incorrect/empty/truncated/over-long/non-hex/uppercase/whitespace/null/undefined signatures; missing/empty secret fails closed; no secret logging), 3 service-level (invalid signature → no repository read, no payment events) and 7 controller-level (401 + no success audit, query/header signature precedence, 400/500 mapping). **Confirmed and fixed B41:** null/undefined signature threw `TypeError … reading 'slice'` in the mismatch logger; normalized to `''` in both branches with exact string-equality preserved (new test failed first; `paymob-gateway.ts:387`). Results: new files **65/65**; payment+gateway **103/103** (10 files); backend `tsc` 0; `lint:gate` PASS (711/3,377). No Paymob/Sandbox calls, no DB writes, no Docker/commit. **B5 partially resolved** (HMAC portion; timing-safe compare and other negatives remain); B38/B39/B40 untouched |
| 2026-10-27 | P5-03: gateway failure/retry/idempotency + route authorization | **§5P**. Added **52 unit tests in 3 files**: gateway failure/timeout/idempotency **11**, webhook replay **4**, `/payments/*` authorization **37**. **B38 reproduced at unit level** (two concurrent same-key charges both reach the gateway before persistence; only the second local insert fails) — remains **OPEN**, no fix. **B39 reproduced at unit level** (replay key persists after processing failure → retry dropped; Redis down skips dedupe) — remains **OPEN**, no fix. Covered explicit failure/timeout, paid/pending idempotency short-circuits, duplicate insert, already-paid confirm, final/lost-update state handling; real `authMiddleware`/`requirePermission` over 12 protected routes × 401/403/200 + public webhook, permissions derived from `payment.routes.ts`. Results: new **52/52**; payment+gateway **155/155** (13 files); `tsc` 0; `lint:gate` PASS (711/3,377). No production change, no provider/DB/Docker/commit |
| 2026-10-28 | P5-04 decision + P5-05 offline Sandbox lifecycle | **§5Q**. Recorded the user's explicit approval of **limited, user-confirmed evidence** for P5-04 (Paymob dashboard in Test mode, Test-labelled Public/Secret keys, integration `5663993`, successful Hostinger test), with limitations: credential scope and HMAC availability unverified, `PAYMOB_SANDBOX` is config state only, host unchanged, and no payment/refund/webhook path exercised by the assistant. Began P5-05 within local-only limits: new `paymob-sandbox-lifecycle.spec.ts` drives the real gateway (intention → checkout URL → webhook HMAC → status poll → refund → refund-state recovery) against a **fully stubbed `fetch`**, asserting the allowlisted origin, fail-closed behaviour and rejection of a disallowed base-URL override. Results: new file **15/15**, gateway+payment group **102/102** (6 files), `src/modules/payment` **100/100** (12 files), `tsc --noEmit` **exit 0**. **Deferred** (never PASS): real Sandbox charge/3DS, real webhook delivery, provider refund timing, credential-scope proof, fresh-DB evidence (**B36**). Score per §6: 47 → **48** DONE, Phase 5 **4/10 (40 %)**. No secrets/network/DB/Docker/Git operations; no production-code change |
| 2026-10-28 | P5-06: booking-slot protection + single-booking expiry path | **§5R**. Verified the two protection layers offline: `booking-slot-availability.spec.ts` (**8**) asserts the real `checkSlotAvailability` SQL contract against a stub connection — `resources` `FOR UPDATE` first, `pending_payment` still blocking (only `cancelled/expired/no_show` excluded), strict overlap operators, multi-slot summation, overnight wrap branch, academy-hold blocking with expired-hold/self exclusion. Matrix **#21 closed** by `booking-payment-expiry-listener.spec.ts` (**10**): one `CancelBooking`/`PAYMENT_TIMEOUT` for `pending_payment`/`pending`, terminal/missing/unrelated skipped, `booking_series` delegated, no throw on command failure, no double-cancel on duplicate events or double registration. Mutation proof: adding `pending_payment` to the exclusion list → **1 failed / 7 passed**, file restored byte-exactly (SHA-256 verified). Results: new **18/18**; with expiry specs **31/31** (4 files); booking unit module **320/320** (23 files); `tsc --noEmit` **exit 0**. Real-concurrency proof remains the P4-03 run (**16/16**, not re-executed — DB writes forbidden). No production change, no DB/Docker/Git/network/secret operation. Score per §6: 48 → **49** DONE, Phase 5 **5/10 (50 %)** |
| 2026-10-28 | P5-07: no duplicate accounting postings (idempotency) | **§5S**. Verified the posting guard offline with the **real** listener + `postAccountingEvent`: true **concurrent duplicate race** (2 and 4 simultaneous postings → exactly one journal, one commit, one `accounting:entry-recorded`; losers roll back on `ER_DUP_ENTRY`; GL projection once), **identity scope** (different event type / source id / source type each post independently), **retry semantics** (hard failure throws + claims nothing, retry posts once; duplicate rejection never re-posts), and **duplicate domain-event delivery** (`settlement:paid` → `settlement_paid` + `settlement_org_receipt` once each; `payment:gateway-settled` once; settlement + reversal distinct and each once; zero-id/zero-amount ignored). Mutation proof: disabling the `ER_DUP_ENTRY` rollback branch → **4 failed / 10 passed**, file restored byte-exactly (SHA-256 verified). Results: new **14/14**; with P4-07/P4-08 idempotency specs **23/23**; financial unit suite **375/375** (37 files); `tsc --noEmit` **exit 0**. **Limitations:** race simulated at the persistence boundary (no DB writes); durable guarantee = `uk_dedup` read-only evidence (P4-07); **B35-1** (no occurrence ordinal → a second legitimate same-event posting is skipped) and **B35-3** (no automatic retry) remain open. No production change, no DB/Docker/Git/network/secret operation. Score per §6: 49 → **50** DONE, Phase 5 **6/10 (60 %)** |
| 2026-10-28 | P5-08: stock restoration, refunds and reconciliation | **§5T**. Offline verification. **Stock guards confirmed** (`stock-restore-race.spec.ts` **7**): sequential duplicate failure restores once, paid/terminal/missing orders never restore, multi-line restore uses ordered quantities. **B31 CONFIRMED (open, characterized):** two concurrent `payment:failed` deliveries both pass the guard → stock 10 → 14 for two 2-unit lines; minimal fix (order `stock_restored_at` conditional claim or order-row lock) proposed in §5T.2, **not implemented**. **Refund boundaries** re-run `booking-refund-boundaries.spec.ts` **9/9**; DB-writing refund crash-window/race suites **NOT RUN**. **Reconciliation (L-5 gap closed)** `reconciliation-invariants.spec.ts` **16**: gateway-paid CRITICAL/auto-fixable vs failed/unreachable fail-safe, booking mismatch WARNING, wallet CRITICAL, orphan WARNING, COD INFO, settled-refund 1120/1100 invariant (pass/violation/rounding), missing settled variant, tournament lineage, counters, autoFix only on auto-fixable and never report-only, contained auto-fix failure, escaped date filters, `RECONCILIATION.RUN` audit. Mutation proof: bypassing the settled-refund invariant → **2 failed / 14 passed**, file restored byte-exactly (SHA-256 `797AC776…C922`). Results: new **23/23**; combined **41/41** (4 files); payment+marketplace unit **341/341** (35 files); `tsc --noEmit` **exit 0**. **B40** and **B31** remain open; reconciliation SQL not executed (stubbed pool); gateway totals/fees/payables → P5-09. No production change, no DB/Docker/Git/network/secret operation. Score per §6: 50 → **51** DONE, Phase 5 **7/10 (70 %)** |
| 2026-10-28 | B31 fix: atomic cancel claim + transactional stock restore | **§5U**. **Root cause:** cancel/failure/cleanup paths restored stock then wrote the terminal status with no claim or transaction; `updateOrderStatus` was unconditional. **Fix (no schema change):** terminal `updateOrderStatus` is now a conditional claim (`AND status NOT IN ('cancelled','refunded')`, returns `affectedRows > 0`); new `_cancelOrdersWithStockRestore()` runs claim → restore → history in ONE `withTransaction`, used by `handlePaymentFailed`, `_cancelOrdersAfterFailedCheckout` and `cancelAbandonedOrders`; manual cancel/sibling paths skip restore when the claim is lost; removed the unused read-then-write helpers. Deadlocks avoided by locking order rows ascending first, then product rows. **Tests:** `stock-restore-race.spec.ts` **10/10** (2/4 concurrent duplicates, sequential retry, independent orders, group, crash-rollback+retry, paid/terminal guards, multi-line, overlapping cleanup), marketplace+payment **344/344** (35 files), `tsc` **0**; full backend suite **4055 passed / 8 failed (all pre-existing: B28 proxy-contract 2 + B8 date fixtures 6)**. Fail-before: removing the claim gate → **4 failed / 6 passed**, file restored byte-exactly (SHA-256 verified). No DB write/Docker/Git/network/secret operation; real-MySQL concurrency run **NOT RUN** |
| 2026-10-28 | P5-09: gateway clearing, fees, payables, settlements | **§5V**. Offline verification (no DB writes). **Fees/net:** real `_computeFee` **14 tests** (pct/fixed/mixed, 2-dp rounding, zero gross, missing config → `missing`, non-gateway methods, fee>gross boundary). **Batch creation:** real `create()` against a scripted transaction **18 tests** — header = Σ lines, one clearing→bank posting in-tx, duplicate-id dedupe, already-linked/ACTIVE-line/lost-UPDATE duplicates rejected with no insert/posting, eligibility+fee guards, later-line failure rolls back with no partial journal. **Reversal:** stored amounts posted once, already-reversed rejected, concurrent linkage change aborts without commit. **Reconciliation:** real `GatewaySettlementReconciliationService` **15 tests** — 9 report-only checks (header vs ACTIVE lines, count, ownership, linkage, refunded-active, pointer mismatch, refunded tournament, unsettled-after-draw-lock WARNING, duplicate ACTIVE ownership), 2-dp tolerance, 200 cap, counters, per-discrepancy audit. **NEW DEFECT B42 (High, OPEN):** mixed-currency selections are accepted — `create()` sums across currencies and stamps the batch/journal with `lines[0].currency`; minimal fix proposed in §5V.3 (**not implemented**, needs approval). Results: settlement **101/101** (9 files), `tsc` **0**. DB-writing settlement integration suites **NOT RUN**. No production change, no DB/Docker/Git/network/secret operation. **P5-09 = IN_PROGRESS**, score unchanged **51/100** |
| 2026-10-28 | B42 fix: single-currency gateway settlement guard | **§5V.3**. `create()` now rejects mixed-currency selections with the existing `ConflictError` **before** totals/inserts/accounting; no conversion, no schema change. Regression suite converts the characterization into 4 tests (mixed EGP/USD rejected before persistence and posting, order-independent; single-currency EGP+EGP and USD+USD still create correctly). Fail-before: removing the guard → **2 failed / 19 passed**; file restored byte-exactly (SHA-256 `57B2F3AB…CF179F`). **Fee-boundary decision:** `fee ≥ gross` is NOT established as invalid by any existing rule/constraint, so **no restriction added** — recorded as an accepted configuration risk (§5V.4). Results: settlement **104/104** (9 files), full backend **4105 passed / 8 pre-existing failures** (B28 2 + B8 6), `tsc --noEmit` **exit 0**. **P5-09 = DONE** (DB-writing settlement suites **NOT RUN**); score per §6: 51 → **52** DONE, Phase 5 **8/10 (80 %)** |
| 2026-10-28 | P5-10: Phase 5 evidence ledger (mocked vs Sandbox vs not-run) | **§5W**. Documentation-only. Six evidence classes defined (**A** offline automated, **S** source inspection, **I** earlier real-DB integration, **U** user-confirmed external, **X** independently executed Sandbox, **N** not run/deferred) and applied to every Phase 5 item with exact results and limitations. Aggregate re-executed in this task: **16 Phase 5 spec files → 246/246 PASS**; settlement module **104/104**; `tsc --noEmit` **exit 0**; full backend **4105 passed / 8 pre-existing failures** (B28 2 + B8 6). External ledger: **U** = Test-mode dashboard, Test-labelled Public/Secret keys, integration `5663993`, successful Hostinger test (no request/response evidence; not independently verified); **X = 0** — no Paymob call was ever made by the assistant; real Sandbox lifecycle **DEFERRED**; credential scope/HMAC **not established**; fresh-DB **BLOCKED (B36)**. Risks preserved: fee≥gross, B38/B39/B40, B5, B35, B36/B37, B7, DB-writing settlement/refund suites **NOT RUN**, 32 container suites **BLOCKED**. No mocked or user-confirmed item upgraded to Sandbox; Phase 5 acceptance **NOT MET**. Score per §6: 52 → **53** DONE, Phase 5 **9/10 (90 %)**. No production/DB/Docker/Git/network/secret operation; changed file: this progress document only |
| 2026-10-28 | P6-02: persist the E2E scenario matrix | **`docs/release/E2E_SCENARIO_MATRIX.md`** — new 33-row traceable matrix (role, setup, action, expected, cleanup, spec file:line, class, status) for P6-04…P6-09, plus env prerequisites, coverage gaps, data-safety model and execution gating. Static inspection only: 12 specs / **26 tests** (count verified), no test executed and no result claimed. Findings: **stale wallet fixture** (`e2e/data/courts.ts:108` vs `payment.service.ts:102–105`) blocks B2/B3/D1; **fake-card payment spec** (`4242…`) is MockGateway-only (C1 blocked by P5-05); **destructive SQL** in `tournament-venue-flow.spec.ts:38–40` blocks B6 (P7-02); **two Playwright configs** (root webServer vs `e2e/` projects) require explicit `--config`; missing coverage: RBAC/session/org isolation, marketplace/subscriptions/accounting/refund UI, reports/settlements, axe a11y, realtime. Gating: T1 read-only runnable, T2 needs DB-write approval, T3 mock-only or deferred Sandbox, T4 blocked. Score per §6: 53 → **54** DONE, Phase 6 **3/10 (30 %)**. No production code, DB, Docker, Git or network operation |
| 2026-10-28 | E2E stale wallet fixture fix (narrow scope) | Replaced the unsupported `paymentMethod:'wallet'` fixture with **`cash`** in `e2e/data/courts.ts:108` (`bookingPayload`) and the identical inline literal in `e2e/scenarios/notifications/notification-deeplink.spec.ts:46`. **Verified statically:** `cash` is an allowed `CreateBookingSchema` value (`booking.dto.ts:26`); wallet is explicitly rejected server-side (`booking.service.ts:371`, `payment.service.ts:102–105`); `cash`/`cod` are the non-gateway path (`booking.service.ts:373,478–480`), so the fixture no longer needs Paymob or a charge. **No test executed; no scenario claimed.** A safe `playwright test --list` (enumeration only, no execution) exposed two **pre-existing, unfixed** blockers: (a) 7/12 specs import `../../fixtures/auth` but only `e2e/fixtures/auth.fixture.ts` exists → **0 tests discovered**, so A3, B1, B2, B3, C1, C2, D1 cannot load; (b) the HTML reporter folder clashes with the test output folder. **B2** additionally calls a non-existent `PATCH /bookings/:id/confirm` (`booking.routes.ts:6–63`). B3/D1 remain **BLOCKED** (load failure), not runnable. Matrix updated accordingly. No production code/DB/Docker/network/Git; score unchanged **54/100** |
| 2026-10-28 | E2E auth-fixture import fix (narrow scope) | Corrected the import in the **7 affected specs** from `../../fixtures/auth` (non-existent) to `../../fixtures/auth.fixture` — the existing module that exports `test`/`expect` and the `authenticatedPlayer` / `authenticatedAdmin` fixtures each spec already uses: `admin-dashboard` (A3), `create-booking` (B1), `cancel-booking` (B2), `public-match` (B3), `payment-flow` (C1), `wallet-topup` (C2), `notification-deeplink` (D1). No duplicate fixture, no new exports, no test-logic change. **Verified:** static grep shows 0 remaining `fixtures/auth` imports; `npx playwright test --list --config e2e/playwright.config.ts` (discovery only, **no execution**) now reports **52 tests in 12 files** with **no module-load errors**. The pre-existing reporter/output-folder configuration error remains (**out of scope**); B2 still calls a non-existent `PATCH /bookings/:id/confirm`; B6 destructive SQL unchanged; C1/C2 remain mock-only or P5-05-dependent. **No test executed; no scenario claimed.** Score unchanged **54/100** |
| 2026-10-28 | Playwright reporter/output collision fix (config-only) | **Root cause:** `e2e/playwright.config.ts` put the HTML report at `test-results/e2e/html` while the test output folder defaulted to repo-root `test-results` — the report folder was nested inside the folder the HTML reporter clears, so Playwright refused with a configuration error. **Fix (one added line):** `outputDir: '../test-results/e2e/artifacts'`, making artifacts and html **siblings** under `test-results/e2e/`; reporters, `testDir`, `testMatch`, projects, timeouts and discovery are unchanged, and neither config was merged/removed. **Verification (discovery only, no tests executed):** `npx playwright test --list --config e2e/playwright.config.ts` → **52 tests in 12 files**, no configuration error; `npx playwright test --list --config playwright.config.ts` → **26 tests in 12 files**, no configuration error. No DB/network/Docker/Git; score unchanged **54/100** (discovery is not E2E evidence) |
| 2026-10-28 | B2 root-cause analysis (read-only) | Traced the scenario's `PATCH /bookings/:id/confirm` call (`cancel-booking.spec.ts:40–41`): **no such route is registered** (`booking.routes.ts:9–20`; routes are `POST /bookings`, `/prepare`, `/delete prepare`, `GET /:id`, **`POST /:id/cancel`** `:14`, `PATCH /:id/status` `:16` [admin/org only], `PATCH /:id/payment`). The correct contract is `POST /bookings/:id/cancel` (`bookings.cancel`, `{reason}`, response **200 + booking** — `booking.controller.ts:109–126`, `booking.service.ts:975–1037`); the frontend already uses it (`BookingDetailPage.tsx:69`, `MyBookingsPage.tsx:54`). The confirm step is **obsolete**: cash bookings are created `confirmed` (`booking.service.ts:478–480`; `:373`), and card/wallet confirm via the payment webhook. The same obsolete call exists in the unused fixtures `booking.fixture.ts:94` / `payment.fixture.ts:63–65`. **Conclusion: obsolete test contract, not an application defect.** Recommended (not applied): delete `cancel-booking.spec.ts:40–41` (optionally assert the created booking is `confirmed`). Note: a `409` is possible if a DB cancellation policy exceeds the ~3-day fixture lead time. No code/test/DB change; score unchanged **54/100** |
| 2026-10-28 | B2 correction (spec-only) | Removed the obsolete `PATCH /bookings/:id/confirm` request and its `200` assertion from `e2e/scenarios/booking/cancel-booking.spec.ts` (former lines 40–41). Creation → UI-cancel flow, all other assertions, fixtures and imports are unchanged; no `/confirm` endpoint was added and no production code was touched. **Verified:** the file no longer contains `api.raw`/`/confirm`; `npx playwright test --list --config e2e/playwright.config.ts` (discovery only, **no execution**) still lists the B2 test under `critical` and `all` and reports **52 tests in 12 files** with **no configuration error**. **B2 remains NOT RUN/unverified** and still needs DB-write approval + a running stack; a `409` is possible if a DB cancellation policy exceeds the ~3-day fixture lead time. No DB/network/Docker/Git; score unchanged **54/100** |
| 2026-10-28 | A6/A7/A8 readiness review (read-only) | Inspected auth routes/controllers/service, session repository/cookies, permission middleware and resolution, org-access guards, RBAC routes and existing tests. **A6 READY TO WRITE:** `requirePermission` 401/403 (`auth.middleware.ts:37–50`), `adminGuard` (`:73–74`), permission resolution (`app.ts:261–274`); denied player → `GET /admin/users` (adminGuard, `rbac.routes.ts:26`), `PATCH /bookings/:id/status` (`booking.routes.ts:16`), `POST /payments/:id/refund` (`payment.routes.ts:13`); admin allowed `GET /admin/users`; UI `Access denied` (`RouteGuards.tsx:7–14`, `AdminLayout.tsx:24–49`, `adminRoutePermissions.ts:27`). Only player/admin fixtures exist. **A7 READY:** DB-backed session resolution (`app.ts:226–248`) makes `logout {allDevices:true}` (`auth.service.ts:565–583`, `auth.controller.ts:201–217`) immediately revocable in a second context; refresh rotation (`:550–563`); expiry timing remains integration-only (`session-expiry.integration.spec.ts`, NOT RUN). **A8 READY TO WRITE:** `canAccessOrganisation`/`findAccessibleOrgIds` (`org-access.ts:25–69`), guards (`route-guard.ts:21–80`), representative routes (`booking.routes.ts:19`; `accounting.routes.ts:14–20`; `unified-settlement.controller.ts:58–63,72–77`). All three require **DB-writing** fixtures (class W); no test executed. Matrix §3.1/§3.1a updated; no score change (**54/100**) |
| 2026-10-28 | A6/A7/A8 E2E specs authored (not executed) | New `e2e/scenarios/auth/authz-session-isolation.spec.ts` (**7 tests**): **A6** player allowed `POST /bookings` + denied `GET /admin/users`, `PATCH /bookings/:id/status`, `POST /payments/:id/refund` (403) and the UI **Access denied** surface; admin `GET /admin/users` 200 + UI renders. **A7** two sessions for the same user: logout-all revokes the other immediately (`/auth/me` → `{user:null}`, protected call 401), single logout does not, refresh rotates and rejects old-token reuse, refresh after revocation 401 — no expiry wait. **A8** two orgs/users: B denied on A's bookings (403, no `data`) and accounting dashboard; owner A allowed on both. Sessions are seeded directly (hashed `user_sessions`, existing tournament-spec convention) and roles via inline `user_roles` inserts (existing convention) to bypass two **pre-existing fixture/login mismatches** discovered while authoring: `insertUser` stores local `full_phone` while login expects country-code-prefixed (`auth.service.ts:520–529`), and admin login uses an email rejected by `LoginSchema` (`auth.dto.ts:28–29`). **Verification:** static/discovery only — `playwright test --list --config e2e/playwright.config.ts` → **59 tests in 13 files**, all 7 new tests listed, no config/module errors. **Not executed** (DB-write window + stack approval); score unchanged **54/100**. No production code/DB/network/Docker/Git |
| 2026-10-28 | E2E auth-fixture fix (phone-only login contract) | **1)** `e2e/helpers/database.ts::insertUser` now reads `countries.phone_code`, normalizes it to a leading `+` (same normalization as `authService.login`, `auth.service.ts:520–523`) and stores `full_phone = +<code><local 11-digit>` instead of the bare local number; `phone_number` stays local. Registration parity: `auth.service.ts:58,103,151` stores `countryPhoneCode + local`. **2)** `e2e/data/users.ts::testUsers.admin()` now returns a valid 11-digit `phoneNumber` + password + full name/email (no email-based login). **3)** `e2e/fixtures/auth.fixture.ts::authenticatedAdmin` creates a dedicated user via `insertUser`, grants `super_admin` via the existing inline `user_roles` convention, logs in with phone/password and accepts the `/admin` landing (with `/app` fallback) — the `api.login(email)` call was removed. **4)** `authz-session-isolation.spec.ts` admin test now provisions its own admin actor instead of querying a seeded email. **Verified statically:** discovery (`playwright test --list --config e2e/playwright.config.ts`, no execution) → **59 tests in 13 files**, all 7 A6–A8 tests plus admin/cancel specs listed, no config/module errors. **No tests executed**; no DB/schema/seed/production changes; score unchanged **54/100** |
| 2026-10-28 | E2E `api.login` + test-phone format fixes (test helpers only) | **1) `e2e/helpers/api.ts::api.login`** now posts `{phoneNumber: <local digits>, password, countryCode}` — the production contract (`LoginSchema`, `auth.dto.ts:28–31`; `authService.login`, `auth.service.ts:520–529`; web client `LoginPage.tsx:58–63`). Default `countryCode = '+20'`, traced to country 1 = Egypt (`database/seeds/001_baseline.sql:154`), the same row `insertUser` reads, so seeded `full_phone` and the login prefix agree; callers may override it as a 3rd argument. A `+…` input now throws a clear error instead of being double-prefixed or wrongly re-split. **2) `e2e/data/users.ts`** — `player`/`coach`/`seller`/`secondPlayer` generated **16-digit** numbers (`'01000000' + 8 digits`), rejected by `localPhoneNumberSchema` (11 digits, `shared/validation/local-phone.ts:5,10`) and the form rule `localPhoneZod` (`frontend/src/utils/phone.ts:10`); all four now use a 3-digit Egyptian prefix + 8 digits (11 total), matching the already-correct `testUsers.admin()`. **Callers audited (9):** `e2e/fixtures/booking.fixture.ts:47,88`, `organisation.fixture.ts:44`, `payment.fixture.ts:57`, `scenarios/booking/cancel-booking.spec.ts:21`, `scenarios/match/public-match.spec.ts:25,57,88`, `scenarios/notifications/notification-deeplink.spec.ts:25`, `scenarios/payments/payment-flow.spec.ts:23` — all pass 11-digit local numbers sourced from `testUsers`/`insertUser` (countryId 1), none pass `+…`, so no caller change was required. **Verified statically:** grep → 0 international inputs at `api.login` call sites; arithmetic check of prefix + 8 padded digits = 11 for `010/011/012/015`; `npx playwright test --list --config e2e/playwright.config.ts` (discovery only, **no execution**) → **59 tests in 13 files**, no config/module errors. **Not executed** (needs DB-write window + running stack); no production code/DB/schema/seed change; score unchanged **54/100** |
| 2026-10-28 | Super Admin bootstrap corrected against the v3 schema (script-only, not executed) | **Mismatches found** in `backend/scripts/bootstrap-admin.js` vs `database/baseline/001_courtzon_v3.sql:6685–6720`: **(1)** `users.name` → real column `full_name`; **(2)** `users.role` → no such column (roles live in `user_roles`); **(3)** `users.is_active` → real column `account_status` ENUM; **(4)** `users.email_verified_at` → real column `is_email_verified` TINYINT; **(5)** five NOT NULL/no-default columns never supplied: `public_id`, `country_id`, `phone_number`, `full_phone`, `gender`; **(6)** the `salt:sha256(password)` hash is rejected by `verifyPassword`, which only accepts `$pbkdf2-sha512$…` (`backend/src/shared/utils/password.ts:16–27,29–34`); **(7)** email was treated as the login identity although login is phone-only (`full_phone` lookup — `auth.service.ts:520–529`, `user.repository.ts:68–84`); **(8)** `user_roles.created_at` does not exist (real: `assigned_at` default) so the grant insert would fail; **(9)** the role lookup also tried the non-seeded `super-admin` slug and ignored `organisation_id IS NULL`. **Correction (script only):** requires `SUPER_ADMIN_PHONE` (local 11 digits, mirroring `localPhoneNumberSchema`), `SUPER_ADMIN_COUNTRY_ISO`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_EMAIL` (profile only) plus optional `SUPER_ADMIN_NAME`/`SUPER_ADMIN_GENDER`; resolves `countries.id`/`phone_code` by ISO and `roles.id` by `slug='super_admin' AND organisation_id IS NULL` (no hardcoded IDs); builds `full_phone = +<code><phone>`, locates by `full_phone`, inserts exactly the 8 required `users` columns (`public_id` via `randomUUID()`), hashes with the same PBKDF2-SHA512 v2 layout, and grants with `INSERT IGNORE INTO user_roles (user_id, role_id, assigned_by) VALUES (?, ?, NULL)`. Never logs phone/email/password values. **Verified statically:** `node --check` → exit 0; column-set diff vs baseline → no unknown columns and no uncovered NOT NULL columns; hash constants/layout line-identical to `password.ts`. **Not executed — no DB connection/write and no Super Admin created.** Env samples still list only `SUPER_ADMIN_EMAIL/PASSWORD` (`deployment/env/.env.example:80–83`, `deployment/coolify/.env.production:60–61`, `docs/deployment/environment_matrix.md:41–42`) and must be updated before the script can run. Score unchanged **54/100** |
| 2026-11-03 | S0: documentation authority sync (owner-approved) | Plan/progress/matrix hierarchy fixed (plan §1.1); stale HEAD citations corrected; §18 "P6 not started" contradiction corrected against §8; B36 baseline description corrected (329 tables, `payment_allocations` present) while the entrypoint-stamping half stays OPEN; competing "single source of truth" claims demoted. P5-05/Phase 6 deviation **D-01** recorded with closure conditions (§25, plan §12.1). **Documentation only** — no code, DB, migration, seed, Docker, test, commit/push or Live access. Percentages unchanged (**54/100**) |
| 2026-11-03 | Push + Docker rebuild + Hostinger Live deployment of `a7d3805b` (docs-only S0 commit; owner authorization covered this commit only) | **Push:** `e0089b50..a7d3805b` on `origin/fix/courtzon-live-phase1`, ahead/behind `0/0`, working tree clean. **Docker (local):** backend image `578c66d6b29c` -> **`459b47b85051`** (container `f907ebfb1ace` -> **`dcffefbd371b`**), frontend image `b4c0f4d01a0f` -> **`224ab7cd9253`** (container `d3097b0aee45` -> **`bf1f4bb66dc3`**); both `running`/`healthy`, restart count `0`; pre-deploy snapshots `courtzon-backend:predeploy-20261103-1033-a7d3805b` and `courtzon-frontend:predeploy-20261103-1033-a7d3805b` resolve to the exact superseded IDs; mysql/redis/grafana/prometheus were not recreated. Build was supplied `SOURCE_COMMIT=a7d3805b...`; the image-baked `git-commit.txt` equals `a7d3805b...` and `build-time.txt` = `2026-11-03T08:34:34Z`. **Live (Hostinger/Coolify):** redeployed from branch `fix/courtzon-live-phase1` after the push (inferred from the new build time and commit; no Coolify API/UI credentials were used by this session) — `/health/version` was `e0089b50...` with `buildTime 2026-11-03T01:08:46Z` before and **`a7d3805b8bd9f197a5179a4b0e904133d91d4eac`** with `buildTime 2026-11-03T08:35:16Z` after, `gitCommitSource: image`, `gitCommitConsistent: true`, `gitCommitMismatch: false`, `platformGitCommit: unknown` (documented Coolify build-time-only behaviour). **Health:** Live `/health`, `/health/live`, `/health/ready`, `/health/database` (330 tables), `/health/redis`, `/health/storage`, `/health/socket` all returned **200** and `https://courtzon.cloud/` returned **200**; local `/health` and `/health/version` returned **200** with `gitCommit = a7d3805b...` (the local image no longer reports `unknown`; the `OI-06` issue entry itself is unchanged). **Database: unchanged** — local startup logged "No new migrations to apply" (last applied `205_tournaments_max_events_check.sql`) and Live `expectedMigration` stayed **`205_tournaments_max_events_check`**; no migration, seed or data write on either environment. **No status or decision changed:** Phase 5 remains **NOT MET**, P5-05 stays **OPEN / DEFERRED**, D-01 unchanged, overall completion stays **54/100 (54 %)**. No code, config, migration, seed or test change; the deployment was carried out under the separate explicit authorization for this commit and no further fix was applied |
| 2026-11-03 | Read-only post-deployment verification of Live at `9d33cfe1` (automatic Coolify deployment; no action taken by this session) | Verification window **2026-11-03 11:00:02 +02:00** (UTC `2026-11-03T09:00:02Z`) to `11:00:03 +02:00`. `GET https://api.courtzon.cloud/health/version` -> **HTTP 200** with `gitCommit = 9d33cfe1f4a7e139bd536f091ff9290c9c42d6cd`, `gitCommitSource: image`, `gitCommitConsistent: true`, `gitCommitMismatch: false`, `buildTime 2026-11-03T08:54:43Z`. `GET /health` -> **HTTP 200** (`status: ok`; database, redis and memory ok), `/health/live` -> **HTTP 200**, `/health/ready` -> **HTTP 200** (database + redis ok), and `https://courtzon.cloud/` -> **HTTP 200** (SPA served). `expectedMigration` stayed **`205_tournaments_max_events_check`**. No functional test was executed and no file, database, migration, seed, Docker, commit/push or redeploy change occurred in this step (read-only GET only). **No status or decision changed:** Phase 5 remains **NOT MET**, P5-05 stays **OPEN / DEFERRED**, D-01 unchanged |
| 2026-11-03 | P6-04 executed locally (A1–A8) | Ran A1 (1/1), A2 (1/1), A3 (3/3), A4 (G5), A5 (2/2), A6 (2/2), A7 (4/4), A8 (1/1) against the local Docker stack (`courtzon_v3` @ `127.0.0.1:3307`, `:5173`/`:3000`) — **all PASS**. Test-side blockers found and fixed in the working tree (later preserved in the local, not yet pushed, E2E commit): PBKDF2 password seeding in `insertUser`, `insertBranch`/`insertResource` schema alignment + `public_id`, `courts.ts` `sportId` 1 → 22, A2 locator, A3 retarget to `/admin`. Writes left in place (no cleanup/TRUNCATE). Phase 6 → **4/10 (40 %)**, overall → **55/100 (55 %)**. Phase 5 unchanged (**NOT MET**), P5-05 unchanged (**OPEN / DEFERRED**), D-01 unchanged. No Live/Docker/Git operation; documentation + working-tree test files only |
| 2026-11-03 | F2 executed locally (simultaneous identical booking) | `npx playwright test e2e/scenarios/realtime/simultaneous-booking.spec.ts --workers=1` → **1 passed (3.2s)**. Two different players with **independent API sessions** fired concurrent `POST /bookings` for the same resource/date/slot: **exactly one 2xx + one 409**, **no 429**, no retry. Winner booking **`59073`** (2026-11-06, 08:00–09:30, `confirmed`, cash); active-booking count for that slot = **1**. Rows left in place (no cleanup). P6-09 → **IN_PROGRESS** (F2 done; F1/F3 not run); Phase 6 DONE count and overall percentage unchanged (**55/100**). B3 and B5 untouched; no Live/Docker/Git operation |
| 2026-11-04 | F3 result recorded (documentation only; the run itself was executed 2026-11-03) | Recorded F3 `reconnect-duplicate-events` as **PASS with an evidence limitation** in §8 and in `E2E_SCENARIO_MATRIX.md` (§3.6/§3.6c). Available evidence: the Playwright-written `test-results/.last-run.json` = `{"status":"passed","failedTests":[]}` (2026-11-03 18:56:57 local) for the final `npx playwright test e2e/scenarios/realtime/reconnect-duplicate-events.spec.ts --workers=1` run (18:56:39–18:56:57), plus database rows matching **both** spec phases (1 writer user, 1 organisation, 1 branch, 2 resources, 2 bookings `59079`/`59080`). **Limitations recorded, not removed:** no HTML/JUnit/JSON report exists, so there is no assertion-level evidence; the spec does not inject synthetic duplicate frames, so it does not prove dedupe of injected duplicates. **F1 remains NOT RUN**; F2 result unchanged. No test was executed for this record, and no DB write/cleanup, Docker, backend/frontend, push or deploy operation occurred. Phase 6 DONE count and overall percentage unchanged (**55/100**) |
| 2026-11-05 | B6 executed locally — P6-05 complete; P7-02 sub-item closed | `npx playwright test e2e/scenarios/tournament/tournament-venue-flow.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` → **1 passed (3.5s)** (test 1.4s), 0 failed/flaky/skipped, no retries, on `courtzon_v3` @ `127.0.0.1:3307` only (**no Live**), backend API `http://localhost:3000`. Assertions: org-A court eligible and org-B court **not** eligible; forged cross-org schedule rejected with `code = TOURNAMENT_COURT_NOT_ELIGIBLE`; `resource_id/start_time/end_time` stayed **NULL** after rejection; external venue `Garden Arena` + maps URL `30.0444`; competition override `Teams Court` + `25.1` with inheritance and no leakage. **Prerequisite (operational, not a pass):** the backend image (`buildTime 2026-11-05T04:03:29Z`, `gitCommit=unknown`) predated `b13197fe` (`2026-11-05T04:36:26Z`), so the **Backend service only** was rebuilt/recreated (image `2026-11-05T20:36:32Z`; `/health` ok, `/health/database` 330 tables); MySQL/Redis/Frontend were not recreated. Data: INSERT-only run-unique fixtures, **no DELETE/TRUNCATE/FK-off/cleanup**, no pre-existing row deleted or modified. Phase 6 → **5/10 (50 %)**, overall → **56/100 (56 %)**; P6-05 → **DONE**, P7-02 → **IN_PROGRESS** (B6 sub-item resolved). Phase 5 / P5-05 unchanged. No Live/migration/seed/deploy/Git operation. |
| 2026-11-05 | D5 executed locally — P6-07 in progress | `npx playwright test e2e/scenarios/tournament/tournament-team-invitation.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` → **4 passed (9.5s)**, 0 failed/flaky/skipped, no retries, on `courtzon_v3` @ `127.0.0.1:3307` only (**no Live**): T1 2161 ms، T2 2036 ms، T3 1902 ms، T4 1685 ms. Evidence: 20-table allowlist only; 8/8 in-app notifications delivered; 24 audit-trail rows; 8 analytics; BullMQ completed 20540→20548 (failed 11، delayed 1 unchanged); 0 dead-letter; no external providers; no payment/wallet/booking/accounting writes; updates limited to run-created rows (0 pre-existing touched); no destructive SQL. P6-07 → **IN_PROGRESS** (D1–D4 remain). Phase 6 stays **5/10 (50 %)**, overall **56/100 (56 %)**. No source/DB/Docker-write/Git operation. |
| 2026-11-06 | F1 Realtime Docker shipment verified (read-only container inspection) | Direct inspection of the **running** containers: **Backend** `courtzon-backend` (image `sha256:4a8af27c…fad6`, running/healthy) — `/app/dist/modules/realtime/application/socket-event-mapper.js` contains `normaliseBookingDate` (L211), `value.toISOString().slice(0, 10)` (L215), date-part regex/slice (L220), `mapBookingEvent` (L222) and `bookingDate: normaliseBookingDate(p.bookingDate)` (L262), wired via `socket-publisher` → `realtime/index` → `server`/`app`. **Frontend** `courtzon-frontend` (image `sha256:1f135592…bfd8a`, running/healthy, no shadowing mounts) — `/usr/share/nginx/html/assets/BookingFormPage-CCu53MYO.js` contains `` queryKey:[`resource-slots`,e?Number(e):null,L] `` (minified equivalent of `['resource-slots', Number(resourceId), date]`), referenced by the served entry bundle, HTTP 200 with 7,896 bytes matching the in-container file. **Scope:** static artifact verification only — **no F1 end-to-end/runtime behavioural test executed**. Historical facts preserved: Backend rebuilt 2026-11-05 (Backend service only); Frontend **not** rebuilt during the B6 step yet already serves the fixed bundle. Statuses/percentages unchanged (B6 PASS, P6-05 DONE, P7-02 IN_PROGRESS, Phase 6 5/10 = 50 %, overall 56/100 = 56 %). No source/DB/Docker-write/test operation. |
| 2026-11-06 | D2 attributed to A3 (documentation only) | D2 marked **PASS by legitimate attribution** to the historical A3 run (2026-11-03, 3/3 PASS; matrix §3.1d): authenticated `super_admin` fixture, dashboard at `/admin` with `System Dashboard` heading, admin sidebar + first navigation button, `/admin/users` heading + table. **No D2-specific rerun**; raw A3 Playwright artifacts were overwritten by the D5 run, so attribution rests on the committed A3 spec + historical documentation (retry/failure/skipped counts not claimed). Scope limit: no KPI, Action Center, chart, or `/admin/dashboard` payload assertions. No test execution; no DB/Docker/Git operation. P6-07 remains **IN_PROGRESS** (D3, D4 remain). |
| 2026-11-11 | D4-A unauthenticated fail-closed verification on Live (read-only) | Deployed commit **`cc716b1791e9bf3b4dccc47edb74baddbf8cdc9d`** (`/health/version`: `gitCommitConsistent: true`, `expectedMigration: 206_financial_reports_view_permission`; migration 206 recorded `direction=up`; `financial.reports.view` held only by global `super_admin` + `finance-manager`). **D4-A PASS:** six unauthenticated GETs — `/reports/financial/{summary,by-source,timeline,payment-methods,settlements}` and `/unified-settlements/export` — returned **401** `AUTHENTICATION_ERROR`, no financial data, no redirects, **no sessions and no database writes**. D4 authenticated was NOT TESTED at that time (superseded later on 2026-11-11 by the authenticated run — matrix §3.4c). P6-07 remains **IN_PROGRESS** (D3, D4 open); overall **56%** unchanged. |
| 2026-11-11 | D4 authenticated executed on Live (authorization matrix, read-only reports) | Deployed `fb45f29e…`; **6 Live actors × 6 endpoints = 36 requests**. Super Admin: **200** on five JSON reports + **200 `text/csv`** export. QA Finance Manager (`financial.reports.view=true`): **200** on five reports, **403 FORBIDDEN** export (no `settlements.export` in DB). QA Accountant/Auditor/Master Admin/Read Only Admin: **403** on all six. Five global role grants (201) verified via `/users/:id/roles`; `player` retained; **no financial/accounting writes**. Consistency: C1–C4 **PASS** (summary↔by-source↔timeline), C5 **PARTIALLY PROVEN**, C6–C9 **NOT TESTED** (`settlements` empty). Isolation: access gate **PASS**, data-level **NOT TESTED**. Earlier Phase 2I.1 finance-manager run was local, not counted as a Live account. **D4 remains OPEN**; overall **56%** unchanged. Details: matrix §3.4c. |
| 2026-11-21 | Auth Batch 1D Owner Waiver documentation reconciliation | Auth Batch 1D Owner Waiver (Charter §4, CZ-041 row, Auth Batch 1D annotation): APPROVED, scoped to R-09 item 3 only and Auth Batch 1D only. Integration suites `auth.integration.spec.ts`, `session-expiry.integration.spec.ts`, and `app.http.integration.spec.ts` remain NOT RUN / BLOCKED. CZ-041 overall remains FAIL / BLOCKED. This waiver does not imply D-16 signature, broader integration completion, or phase closure. |
| 2026-11-28 | D3 controlled local evidence recorded (documentation only) | Recorded controlled local D3 result: **8/8 PASS**, `duration=27715.427 ms`, `expected=8 / unexpected=0 / flaky=0 / skipped=0`, retries 0. Spec SHA-256 `d718b22d837bc99ce90443604610aa4d8136e8cec0e9552e8cf23b827304e8ef`; raw results SHA-256 `e19f7f57758f253c027ffcbc91f6d6efcda764deb595b1351e53fb7db1aa5350`. Coverage: list/details, figures, auditor denial, payment, idempotent repeated payment, cancellation, cross-organisation isolation and audit trail. **Accepted setup deviation:** not exclusively pre-seeded; existing residual data reused; one ORG B settlement `3807` created via API and cancelled; result preserved as PASS, formal acceptance must record the deviation. State-changing run; no cleanup; no claim of read-only execution. D3 no longer `MISSING`; P6-07 remains **IN_PROGRESS**; Phase 6 5/10 = 50 % and overall 56/100 = 56 % unchanged. |
| 2026-11-28 | D4 controlled authenticated local evidence recorded (documentation only) | Recorded controlled authenticated local D4 result: **PARTIAL**. Org A/Org B isolation, Super Admin access, Auditor report/export restrictions and settlement-detail isolation PASS; all 9 CSV exports reconciled with zero mismatches; C6–C9 PASS per organisation; C5 PARTIAL; C1–C4 not freshly verified locally; D4-A not rerun to avoid Redis rate-limit keys outside scope. Supplied DB impact: 4 login sessions and 4 `USER.LOGIN` audit records added; no settlement, entitlement, wallet, payment, general-ledger, published-event or notification row-count changes; normal-login Redis cleanup only, no manual Redis writes. Authoritative artifacts: `execution-summary.json`, `csv-reconciliation-corrected.json`, `list-api-reconciliation.json`, `c5-independent-evidence.json`, `post-execution-verification-final.json`, 9 CSVs under `e2e/test-results/e2e/d4-controlled/`. D4 remains **PARTIAL**; P6-07 remains **IN_PROGRESS**; Phase 6 5/10 = 50 % and overall 56/100 = 56 % unchanged. |

## 16. Next task

> **Historical §16 snapshot (superseded by §8):** P6-04 is DONE (see current Progress §8, P6-04 row); the next planned item is P6-06 — Marketplace/payments/subscriptions/accounting (UAT NOT RUN). Execution was permitted only under the recorded limited exception **D-01** (item 1); the prerequisites below are historical and none was waived.

1. **Ordering (recorded deviation D-01, §25 / plan §12.1):** Phase 5 acceptance is still **NOT MET** because
   **P5-05's external Sandbox lifecycle is DEFERRED**. The owner has recorded a limited exception allowing Phase 6
   execution to continue. It does **not** accept Phase 5, does not mark P5-05 `DONE`, and does not let any Phase 6
   result stand as Phase 5 evidence. Phase 7+ acceptance, a Docker rebuild and any deployment remain blocked by the
   Phase 5 gate.
2. **Execution prerequisites for P6-04:** running frontend + backend (the task implies the local stack; this
   requires an explicit Docker/stack go-ahead), explicit approval for **DB-writing** fixtures on `courtzon_v3`, and
   the A6–A8 specs — now **authored but not executed** (matrix §3.1a; 7 tests in
   `e2e/scenarios/auth/authz-session-isolation.spec.ts`) — must be run and their results recorded. The
   fixture/login defects found earlier were fixed on 2026-10-28 (phone-format seeding, phone-based admin fixture,
   `api.login` sending `countryCode`, and 16→11-digit test phone numbers), so login-dependent specs no longer depend
   on a broken helper. One assumption stays **unverified**: the login page pre-selects the country from
   `useDetectedCountry`/`/public/geo/currency` (`LoginPage.tsx:51–53`). For a non-public client IP that endpoint falls
   back to the platform default currency (`geo.service.ts:171–174,237–238`, EGP → `EG`), which matches the seeded
   country 1; this must be confirmed in a real browser run before `admin-dashboard`/`cancel-booking` are trusted.
3. **Safe subset if authorised without the full campaign:** T1 read-only rows only — A2 (invalid login), A4
   (unauthenticated guards), A5 (health/frontend), B4/B7/E1/E2 (public tournament read-only) — provided at least one
   public tournament exists. No DB writes, no gateway.
4. **Blocked rows to fix before their P6 tasks:** the `cancel-booking` obsolete `PATCH /bookings/:id/confirm` call was
   removed on 2026-10-28 (spec-only; see matrix §3.2a) — B2 is now a normal T2 DB-writing row, **still unverified**
   until executed with approval. Destructive SQL in `tournament-venue-flow.spec.ts:38–40` blocks B6. The wallet
   fixture, the broken `fixtures/auth` imports, and the Playwright reporter/output-directory collision were fixed on
   2026-10-28 (discovery: **52 tests / 12 files** under `e2e/`, **26 / 12** under the root config, no config error);
   gateway rows C1/C2 remain mock-only or P5-05-dependent.
5. **B36** remains a release blocker for fresh-deploy/Phase 9 verification.
6. Preserve: no provider call without approval, no schema/data change, no Docker unless explicitly authorised, no
   commit/push, no `.env` change.
7. **Super Admin bootstrap:** `backend/scripts/bootstrap-admin.js` now matches the v3 schema and the phone-only login
   contract (2026-10-28, **verify-only**), but it was **not executed** and no account was created. Provisioning still
   needs `SUPER_ADMIN_PHONE` + `SUPER_ADMIN_COUNTRY_ISO` added to the deployment env samples
   (`deployment/env/.env.example`, `deployment/coolify/.env.production`,
   `docs/deployment/environment_matrix.md`) and an explicitly approved run.

Open items routed later: **P5-05 external / B7**, **E2E fixture fixes** (wallet payload, destructive SQL → P6-10/
P7-02), **fee≥gross guard** (accept-or-fix decision), **B40**, **B38**, **B39**, **B35-1/B35-3**, **B5 residuals**,
**B36**, **B37**, **B8 → P7-02**, **B28 → P7-02/P7-09**, **B30/B32/B33**, **B19–B22**, **B13/B14/AR-2**.

## 17. P3-08 compliance record (completed 2026-10-27)

- Operation type: **TypeScript strictness measurement + staged plan** (P3-08). Planning/measurement
  only: no tsconfig/flag/dependency/backend/DB/Docker/`.env` change, no application refactor, no Phase 4
  work.
- Tooling: TypeScript **6.0.3** in both trees (`npx tsc --version`), Node **22.14.0**. Existing
  type-check paths: frontend `npm run build` → `tsc -b`; backend `npm run build` → `tsc`; CI `lint.yml`
  → `npx tsc --noEmit`.
- Baselines (confirmed, exit 0 in all cases):
  - frontend `npx tsc -p tsconfig.app.json --noEmit --pretty false` → **0 errors**;
  - frontend `npx tsc -p tsconfig.node.json --noEmit` → **0**;
  - frontend `npx tsc -b` (app + node references) → **0**;
  - backend `npx tsc -p tsconfig.json --noEmit --pretty false` → **0** (tests are excluded by config).
  - `npm run build` was deliberately **not** executed (it writes `dist/` and runs
    `generate-translation-artifact.js`); `tsc -b --force` / `tsc -p … --noEmit` are its exact type-check
    step and were run instead.
- **Premise corrected:** TS 6 enables the `strict` family by default. Standalone probes outside the repo
  (deleted afterwards) failed with TS2322 (`null` → `string`) and TS7006 (implicit `any`) under default
  options; `--strict false` cleared both; `npx tsc -p tsconfig.app.json --noEmit --strict` added **0**
  errors. The frontend is therefore already strict, and the backend has explicit `strict: true`.
- **CI gap found:** frontend `npx tsc --noEmit` exits 0 but checks **0 files** (`--listFilesOnly` empty)
  because the root `tsconfig.json` is references-only (`files: []`). The real check is `tsc -b` in the
  build (and `ci.yml`), so `lint.yml` alone does not type-check the frontend (**B19**). Backend tests are
  excluded from `tsc` and only transpiled by Vitest.
- Per-flag measurements (each `npx tsc -p <config> --noEmit --pretty false --<flag>`; error runs exit 2,
  zero-error runs exit 0). All counts below are **confirmed**, not hypothetical.

| Frontend flag | Errors | Top error codes | Representative files | Stage |
|---|---:|---|---|---|
| `noUncheckedIndexedAccess` | 304 | TS2532 110, TS2345 75, TS18048 49, TS2322 47, TS2722 19 | `navigation/parity/parity.test.ts` 31, `OrgAccountingRecordsPage.test.tsx` 18, `FinancialPositionPage.tsx` 17, `BookingModal.tsx` 12 | F4 |
| `exactOptionalPropertyTypes` | 140 | TS2375 93, TS2379 34, TS2345 6, TS2412 4 | `LandingPage.tsx` 14, `TournamentCreatePage.tsx` 11, `TournamentDetailPage.tsx` 10 | F3 |
| `noPropertyAccessFromIndexSignature` | 332 | TS4111 332 | `RuleSetVisualEditor.tsx` 37, `PlayerRegisterPage.tsx` 36, `BankSettingsTab.tsx` 35 | F5 (defer) |
| `noImplicitOverride` | 3 | TS4114 3 | `components/ErrorBoundary.tsx` | F1 |
| `noImplicitReturns` | 1 | TS7030 1 | `components/ConnectionStatus.tsx:19` | F1 |
| `allowUnreachableCode: false` | 0 | — | — | F1 |
| `allowUnusedLabels: false` | 0 | — | — | F1 |
| `skipLibCheck: false` | 7 | TS2503 7 | `node_modules/@dnd-kit/core/**/*.d.ts`, `@dnd-kit/sortable/**/*.d.ts` | N/A — dependency d.ts, not project code (B22) |

| Backend flag | Errors | Top error codes | Representative files | Stage |
|---|---:|---|---|---|
| `noUncheckedIndexedAccess` | 764 | TS18048 421, TS2532 238, TS2322 35, TS2345 32, TS2769 29 | `accounting.controller.ts` 77, `hr.controller.ts` 70, `booking.service.ts` 47, `tournament.repository.ts` 32 | B4 |
| `exactOptionalPropertyTypes` | 761 | TS2379 688, TS2375 29, TS2322 28, TS2345 8 | `organisation.controller.ts` 56, `academy.controller.ts` 45, `marketplace.controller.ts` 40 | B3 |
| `noPropertyAccessFromIndexSignature` | 2,234 | TS4111 2,234 | `socket-event-mapper.ts` 336, `membership-subscription.service.ts` 106, `marketplace.service.ts` 101 | B5 (defer) |
| `noUnusedLocals` | 196 | TS6133 161, TS6196 32, TS6192 3 | `booking.service.ts` 8, `year-closing.service.ts` 5 | B2 |
| `noUnusedParameters` | 105 | TS6133 105 | `notification-engine.ts` 11, `activities.repository.ts` 7 | B2 |
| `noImplicitReturns` | 1 | TS7030 1 | `src/app.ts:598` | B1 |
| `allowUnreachableCode: false` | 1 | TS7027 1 | `marketplace.service.ts:752` (dead code) | B1 |
| `noImplicitOverride` | 0 | — | — | B1 |
| `noFallthroughCasesInSwitch` | 0 | — | — | B1 |
| `allowUnusedLabels: false` | 0 | — | — | B1 |
| `skipLibCheck: false` | 0 | — | — | N/A — already clean, no blocker |

- Blast radius for the four large candidates (production vs test split, measured):

| Flag | Project | Total | Source | Tests | Top directories |
|---|---|---:|---:|---:|---|
| `noUncheckedIndexedAccess` | frontend | 304 | 121 (42 files) | 183 (35 files) | pages 133, components 70, navigation 39, utils 19, realtime 13 |
| `noUncheckedIndexedAccess` | backend | 764 | 764 (115 files) | n/a (excluded) | modules 742, shared 21, `app.ts` 1 |
| `exactOptionalPropertyTypes` | frontend | 140 | 118 (54 files) | 22 (7 files) | pages 90, components 38, navigation 4, store 3 |
| `exactOptionalPropertyTypes` | backend | 761 | 761 (150 files) | n/a | modules 744, shared 15, infrastructure 2 |
| `noPropertyAccessFromIndexSignature` | frontend | 332 | 282 (44 files) | 50 (6 files) | pages 268, utils 20, components 19, realtime 13 |
| `noPropertyAccessFromIndexSignature` | backend | 2,234 | 2,234 (149 files) | n/a | modules 2,094, shared 110, infrastructure 13, `app.ts` 12 |

- Interaction (measured unions — flags are **not** additive): frontend
  `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess` = **455** while 140 + 304 = 444 (**+11**
  interaction errors); backend = **1,528** while 761 + 764 = 1,525 (**+3**). Running
  `exactOptionalPropertyTypes` first (F3/B3) and `noUncheckedIndexedAccess` second (F4/B4) keeps each
  stage's error list attributable to a single flag; the end state is identical.
- Explicit `any` inventory — the dominant typing gap, invisible to every `tsc` flag.
  `npx eslint . --format json` → `@typescript-eslint/no-explicit-any` **3,163** errors (**2,594** source /
  **569** tests): `src/pages` **2,415** (of which `src/pages/admin` **1,652**), `src/components` **419**,
  `src/realtime` **189**, `src/services` **101**, `src/store` **29**, `src/navigation` **3**, `src/utils`
  **3**, `src/hooks` **2**, `src/lib` **2**. Worst files: `OrganisationForm.tsx` 139, `CountriesPage.tsx`
  92, `useRealtimeCacheUpdates.ts` 81, `BranchListPage.tsx` 76, `UserEditModal.tsx` 57, `ProfilePage.tsx`
  52. ESLint uses `tseslint.configs.recommended` **without** `projectService`, so no type-aware linting
  exists today; no strictness stage below reduces this number (B21).
- `noUncheckedSideEffectImports` is **already active by compiler default** in TS 6 (verified: an
  unresolvable side-effect import reports TS2882 with *and* without the flag) and yields **0** project
  errors — not a candidate stage.
- Independent re-verification after the interrupted session (2026-10-27): all baselines re-run
  (`tsc -p tsconfig.app.json`, `tsc -p tsconfig.node.json`, `tsc -p tsconfig.json`, `tsc -b --force`, all
  exit 0), every per-flag command re-run, `allowUnusedLabels=false` and `skipLibCheck=false` measured for
  the first time, and the explicit-`any` inventory re-computed. **Every previously recorded count
  reproduced exactly**; the additions above are the only new findings.
- Already enabled (no additional errors): frontend `strict` family (incl. `noImplicitAny`,
  `strictNullChecks`, `strictFunctionTypes`, `strictPropertyInitialization`, `useUnknownInCatchVariables`),
  `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `erasableSyntaxOnly`,
  `verbatimModuleSyntax`; backend `strict` (explicit).
- Combined/stage measurements: frontend big pair (`noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`)
  **455** errors (**205 in test files / 250 in source**); backend big pair **1,528**; backend
  `noUnusedLocals` + `noUnusedParameters` **301**; frontend Stage 1 **4**; backend Stage 1 **2**.
- Root causes (with representative sites):
  - **Index access:** arrays/maps/regex `match`/`split` results treated as always defined —
    `BookingModal.tsx:502/504` (`split(':')` destructuring leaves `last`/`h`/`m` possibly `undefined`),
    `FinancialPositionPage.tsx` (17), `booking.service.ts` (47), `tournament.repository.ts` (32, row
    mapping via `rows[0]`). Frontend test fixtures dominate: 183/304 of the flag's errors and 205/455 of
    the big-pair union are in test files.
  - **Exact optional properties:** optional properties explicitly passed as `undefined` instead of being
    omitted — `OrgSidebar.tsx:144` (`src: string | null | undefined` → `src?: string`),
    `DynamicResultForm.tsx:83` (`| null | undefined` → `?: ParticipantSide | null`),
    `queue.service.ts:219` (`jobId: string | undefined` into BullMQ `JobsOptions`). Backend is 90 %
    TS2379 (688/761), concentrated in controller DTO/option objects, so the durable fix is explicit `?`
    semantics at the mapping boundary — not 761 local edits.
  - **Index-signature property access:** `process.env.X` (`app.ts:96`, `sync-favicon.ts:77` global) and
    config/event records — `socket-event-mapper.ts` alone is 336 of the backend's 2,234 (event payloads
    typed as index signatures). Highest churn on both sides; needs typed env access + typed row/payload
    mappers rather than mass bracket edits.
  - **Overrides/returns:** React class lifecycle methods missing `override`; effect cleanup returning only
    on one branch (`ConnectionStatus`); Fastify error handler not returning on all paths.
  - **Unused/dead code:** unused imports/locals/parameters in backend services/controllers; dead code
    after an exhaustive return in `marketplace.service.ts`.
- Proposed rollout (each stage is a separate future task; **nothing enabled here**):

| Stage | Project | Flags / work | Measured errors | Dependency / rationale |
|---|---|---|---:|---|
| F0 | frontend | Pin `"strict": true` explicitly; change the lint job to `npx tsc -b`; add a real `typecheck` script | 0 | Makes the TS 6 default explicit and closes B19; prerequisite for upgrades |
| B0 | backend | Add a test tsconfig so `__tests__`/`*.spec.ts` are type-checked | not measured | Tests currently excluded; prerequisite for trustworthy backend counts |
| F1 | frontend | `noImplicitOverride`, `noImplicitReturns`, `allowUnreachableCode: false`, `allowUnusedLabels: false` | 4 | Small, local, low risk; adopt first |
| B1 | backend | `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noImplicitReturns`, `allowUnreachableCode: false`, `allowUnusedLabels: false` | 2 | Small; `allowUnreachableCode` exposes dead code |
| F2 | frontend | Test-typing cleanup (no new flag) | part of 205 | Reduce test noise before F3/F4 |
| B2 | backend | `noUnusedLocals` + `noUnusedParameters` | 301 | Mechanical, module-by-module; keep `_`-prefixed callback params |
| F3 | frontend | `exactOptionalPropertyTypes` | 140 | After F2; touches form/DTO objects; per-directory rollout |
| B3 | backend | `exactOptionalPropertyTypes` | 761 | After B2; touches controller DTO/option objects |
| F4 | frontend | `noUncheckedIndexedAccess` | 304 | After F2; start with `lib`/`utils`, then pages |
| B4 | backend | `noUncheckedIndexedAccess` | 764 | After B2; start with repositories/services |
| F5/B5 | both | `noPropertyAccessFromIndexSignature` | 332 / 2,234 | Defer; requires an env/config access wrapper; low correctness value, highest churn |

- Flag dependencies: `exactOptionalPropertyTypes` and `strictPropertyInitialization` require
  `strictNullChecks` (already effective); `noUncheckedIndexedAccess` is meaningful with `strictNullChecks`
  (already effective); `noImplicitOverride`, `noImplicitReturns`, `noUnused*`,
  `allowUnreachableCode`/`allowUnusedLabels`, and `noPropertyAccessFromIndexSignature` are independent.
  `useUnknownInCatchVariables`/`strictBuiltinIteratorReturn` are already part of `strict`.
- Changed paths: **only** `docs/release/COURTZON_RELEASE_PROGRESS.md`. All probes were created in the
  approved temp directory (or briefly under `src` and removed in `finally`); no probe/config files remain.
  The P3-07 ESLint gate was re-run after measurement: **PASS** (706 files / 3,377 findings).
- Not done, by instruction: no flag enabled, no tsconfig/CI change, no dependency/backend/DB/Docker
  change, no commit/push/deploy, no Phase 4.
- Risks recorded: **B19** (frontend CI type-check no-op; backend tests excluded), **B20** (frontend
  strictness relies on the TS 6 default), **B21** (3,163 explicit `any` + no type-aware lint — strictness
  flags cannot reduce it), **B22** (frontend `skipLibCheck: false` blocked by `@dnd-kit` d.ts drift), plus
  test-heavy frontend counts and high-churn `noPropertyAccessFromIndexSignature`.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P3-08), 31 → 32.

## 17A. P3-09 compliance confirmation (this operation)

- Operation type: **regression-test mapping + pre-fix verification** (P3-09). Scope limited to
  P3-02…P3-08; no P3-10, no Phase 4.
- Method: read `AGENTS.md` + the four canonical release documents; derived the defect list from the
  **actual working-tree diff** (`git diff --stat`: 38 frontend files) and the current test files — not
  from the completion notes. Every mapped test was located and read before it was accepted as coverage.
- Matrix: **17 defects** (P3-02 … P3-07) → **43** Vitest tests in **9** files + **6** ESLint-gate
  self-test scenarios (**§5B**). P3-08 is recorded as measurement-only (no runtime behaviour, no test).
- Pre-fix proof: **7 mutation runs → 11 defects detected**, plus the gate self-test (#17) = **12 / 17**.
  Each run inserted only the original
  defective statement, executed the mapped test, and required a non-zero exit with the expected failures.
  Files were backed up in memory **and** on disk, restored in `finally`, and verified by SHA-256; a marker
  scan (`P3-09-PREFIX`) over all touched files returned **0**. No `git checkout`, `git stash`, reset, or
  broad revert was used; unrelated working-tree changes were never touched.
- New test added (smallest meaningful): `frontend/src/components/marketplace/ProductCardImage.test.tsx`
  (**1** case) covering the P3-06 `Date.now()` cache-buster. It asserts the exact retry URL
  (`?cz_retry=1`, no timestamp) and the terminal placeholder on the second failure; it **fails 1/1** on the
  pre-fix line and **passes 1/1** now. Lint-clean (no baseline update was needed).
- Verification actually executed:
  - targeted mapped set: **65 / 65 PASS** (9 files);
  - `npx tsc -b --force` → **exit 0**;
  - `npm run lint:gate` → **PASS** (707 files / 3,377 findings, 0 differences — baseline untouched);
  - `npm run lint:gate:selftest` → **6 / 6 PASS** (gate scenarios reviewed: unchanged pass, new/increased
    finding, new-file violation, new clean file, coverage loss, new suppression directive);
  - full frontend suite: **1399 / 1399 PASS** (140/140 files, 103.15 s);
  - `npx eslint src/realtime/useRealtimeCacheUpdates.ts src/realtime/useSocket.ts` →
    `react-hooks/rules-of-hooks` **0** (84 `no-explicit-any`, 2 `exhaustive-deps` remain, both pre-existing).
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md` and new
  `frontend/src/components/marketplace/ProductCardImage.test.tsx`. **No production source file, dependency,
  database/schema/data, `.env`, Docker file, or TypeScript configuration was changed** (the only mutations
  were transient and byte-restored).
- Not done, by instruction: no P3-10, no Phase 4, no commit/push/deploy, no Docker operation, no baseline
  rewrite, no `eslint-disable`, no test weakened or skipped.
- Risks recorded: **B23** — 5 / 17 defects cannot be demonstrated by revert (P3-04 loop implementation,
  P3-06 behaviour-preserving refactors), plus two coverage gaps (`Navbar` mirror, payment-id source switch).
  No open defect was found in the mapped fixes; the gap is evidential.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P3-09), 32 → 33.

## 17B. P3-10 compliance confirmation (this operation)

- Operation type: **access-path re-verification** (P3-10), the final Phase 3 item. No Phase 4 work.
- Method: read `AGENTS.md` + the four canonical documents; every matrix row was checked against the current
  source (route config in `App.tsx`, `adminRoutePermissions.ts`, `permissions/registry.ts`, nav registries,
  page gates/`enabled` flags) and re-run in this session. No value was carried over from a report.
- Matrix: **§5C** — 22 rows covering allowed/denied access, permission changes while mounted, route guards,
  query enablement, loading/empty states, navigation visibility (incl. the accountant deny-list) and the
  three card-payment flows; evidence classes A/S/L stated per row.
- **Critical regression found and fixed:** the P3-06 purity change gated the fallback payment poller on
  `paymentInfo?.paymentId`, but `handlePaymentComplete` clears `paymentInfo` before polling → the poller
  never mounted in `SubscriptionRequestModal`, `OrganizationRegisterPage` and `SellerRegisterPage`. Fixed by
  holding the polling id in state (`pollingPaymentId`) — behaviour identical to pre-P3-06, render stays pure.
  Proof: the new behavioural test failed on the P3-06 version (`Unable to find [data-testid="payment-poller"]`)
  and passes after the fix.
- Tests added (**4 files / 15 tests**, all lint-clean so the baseline was not touched):
  `SubscriptionRequestModal.paymentPolling.test.tsx` (2), `paymentPollerWiring.test.ts` (3, source guard for
  the two registration pages), `NavbarAdminLink.test.tsx` (5, full App; 3 fail under the legacy role-string
  mutation, byte-exact restore verified), `AdminLayout.access.test.tsx` (5, per-section gate + accountant
  deny-list).
- Verification actually executed: focused **108 / 108** (14 files); `npx tsc -b --force` → **exit 0**;
  `npm run lint:gate` → **PASS** (711 files / 3,377 findings, 0 differences); `npm run lint:gate:selftest` →
  **6 / 6**; full suite **1414 / 1414** (144/144 files, 94.43 s); `npx eslint . --format json` →
  `rules-of-hooks` **0**, `refs` **0**, `static-components` **0**, `purity` **3**, `set-state-in-effect` **54**.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`; the three production components above
  (state-only fix); four new test files. **No dependency, backend, database/schema/data, `.env`, Docker,
  TypeScript-config or lint-baseline change**; no broad revert; the one temporary mutation (Navbar) was
  restored byte-exactly (SHA-256).
- Not done, by instruction: no Phase 4, no commit/push/deploy, no Docker operation, no Paymob Sandbox call
  (**B7** / P5-04 remains BLOCKED), no RBAC key remapping (**B24** needs approval).
- Risks recorded: **B23** (remaining static-only evidence for P3-04/P3-06; registration flows source-guarded),
  **B24** (route/page/nav permission-key drift — deny-safe, needs a dedicated RBAC task), plus the unchanged
  Phase 2/3 deferrals (B13, B14, AR-2, B16–B22).
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P3-10), 33 → 34.
  **Phase 3 acceptance MET** (§5C.4).

## 17C. P4-01 compliance confirmation (this operation)

- Operation type: **business-rule / test-coverage inventory** (P4-01). No P4-02+ work.
- Method: read `AGENTS.md` + the four canonical release documents; derived every rule from the **current
  source** (`src/modules/**`, middleware, route maps, permission registry, role templates) and re-measured
  the test baseline with `npx vitest list` + spec-file counts instead of trusting the previous "302 unit +
  163 integration" note (now **308 unit spec files**, **3,740** unit tests, **163** integration files).
- Deliverable: **§5D** — 45 rules / 8 areas with source, tests, uncovered edges and evidence class; B24
  route/page/nav mapping for 10 routes; verified status for B5, B7/P5-04, B13, B14, AR-2, B19–B24; ranked
  gap list separating **missing tests**, **confirmed mapping defect (B24)** and **unverified external
  integrations** (B7, 32 container suites).
- Evidence actually executed: `npx vitest list` (3,740 entries); `Get-ChildItem *.integration.spec.ts`
  (163); `npx vitest run src/modules/community` → “No test files found” (exit 1, proving B25); targeted
  greps (`requirePermission` 777, HMAC negatives 0, brute-force 0, failover/DLQ 0, stock conditional
  update, journal balance, participant checks).
- No test was run for correctness and **no test was modified** to force a pass; the only write is this
  progress file.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md` **only**. No production code, tests,
  dependencies, database/schema/data, `.env`, Docker or TypeScript/lint configuration changed; no file
  reverted or deleted.
- Not done, by instruction: no P4-02+, no permission/grant change (B24 recorded only), no DB or Docker
  operation, no Paymob Sandbox call (B7), no commit/push/deploy.
- Risks recorded/confirmed: **B25** (High, messaging REST untested), **B26** (Medium, seller-subscription
  rejection untested), **B27** (Medium, notification failover/DLQ untested); **B24** mapped; **B5** confirmed
  open (HMAC/upload/CORS/brute-force); **B19–B22, B13, B14, AR-2, B23, B7** unchanged.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-01), 34 → 35.

## 17D. P4-02 compliance confirmation (this operation)

- Operation type: **authentication / session / RBAC / tenant-isolation audit** (P4-02). No P4-03+ work.
- Authoritative grant source: **read-only SELECT queries** against the already-running Docker MySQL
  (`courtzon_v3`, host `127.0.0.1:3307`) using the project’s own `DB_USER` from the root `.env`. No
  container start/stop, no schema/data change, no credentials printed. 92 role rows / **26 unique slugs**;
  19 permission keys audited (`§5E.4`).
- Audited: auth middleware + public-prefix bypass, session lookup (`is_revoked`, `expires_at`), refresh
  rotation/expiry, device cap, cookie flags, brute-force lockout, rate limits, per-request permission
  resolution (777 `requirePermission` sites), `adminGuard`, org access/manage/scoped-permission guards,
  and tenant isolation for booking, accounting, settlement, marketplace and messaging (read + write).
- **Confirmed defects fixed (red → green):**
  1. **Marketplace order IDOR** — `getOrderForUser` unfiltered fallback returned any order to any
     `marketplace.order.view` holder (coaches, org/shop admins, marketplace/audit roles), exposing `shipping_address` PII. Test failed
     **2/4** before, **4/4** after; the fallback is now buyer-only.
  2. **Logout-all-devices no-op** — `/auth/logout` is public so `request.userId` is never set; the flag
     degraded to a single-session revoke. Test failed **1/2** before, **2/2** after; owner now resolved from
     the refresh-token session.
  3. **B24 blank pages** — page gates used keys that contradicted the canonical route gates. Aligned five
     page gates (`financial.view` ×3, `reports.view`, `sidebar.accounting`); reverting one gate makes the
     mapped test fail (**1/5**). **No DB permission was granted/revoked** and no role loses access.
- **B25 closed:** 15 community REST authorization tests; removing the participant check fails exactly
  **1/15**, proving the suite guards the regression.
- Verification actually executed: focused backend **364/364** (35 files); backend `tsc --noEmit` **0**;
  frontend `tsc -b --force` **0**; `lint:gate` **PASS** (711 files / 3,377 findings, baseline untouched);
  full frontend **1414/1414** (144 files, 94.35 s). `src/tests/proxy-contract.spec.ts` fails **2** assertions
  on frontend **test fixtures** — recorded as pre-existing **B28**, not caused by this task.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`; `backend/src/modules/marketplace/application/marketplace.service.ts`;
  `backend/src/modules/auth/application/auth.service.ts`; new `backend/src/modules/community/__tests__/community-authorization.spec.ts`,
  `backend/src/modules/marketplace/__tests__/order-access-isolation.spec.ts`,
  `backend/src/modules/auth/__tests__/logout-all-devices.spec.ts`;
  `frontend/src/pages/admin/accounting/AccountingDashboardPage.tsx`,
  `frontend/src/pages/admin/finance/{FinanceDashboardPage,FinancialOpsDashboard,LedgerViewerPage,ReportCenterPage}.tsx`,
  `frontend/src/pages/admin/finance/permissionHookOrder.test.tsx`.
- Not done, by instruction: no P4-03+, no DB schema/data change, no permission grant, no `.env` change, no
  Docker start/stop/rebuild, no dependency change, no commit/push/deploy, no broad revert.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-02), 35 → 36.

## 17E. P4-03 compliance confirmation (this operation)

- Operation type: **booking concurrency / Redis-lock / transaction-boundary audit** (P4-03). No P4-04+ work.
- Traced the complete chains: `createBooking` (card and cash), `prepareGatewayBooking` →
  `confirmBookingFromPrepare`, `createRecurringSeries`, `CourtReservationService.reserve/reschedule/release`,
  coach scheduling and the expiry worker; read `redis-lock.ts`, `checkSlotAvailability`, the command handlers
  and the migration that removed the status-blind unique keys.
- Database authority verified read-only (`SHOW INDEX` on the running `courtzon_v3`): `bookings` keeps only
  `uk_booking_series_occurrence`; `booking_slots` keeps a non-unique index — the authoritative guard is
  `resources FOR UPDATE` + overlap count, exactly as migration `140_booking_history_preservation.sql` states.
  No schema/data change was made.
- **Confirmed defect fixed:** non-unique lock ownership tokens (player create/prepare, tournament, coach
  scheduling) allowed a stale release to delete a newer same-principal lock. Replaced with
  `createLockOwner()` (UUID per acquisition); no policy, pricing or accounting behaviour changed.
- Tests added: `redis-lock.spec.ts` (**13**) and `lock-owner-wiring.spec.ts` (**3**). Pre-fix proof: reverting
  one call site to the legacy token form fails the wiring guard **1/3**; the file was restored byte-exactly
  (SHA-256) and no unrelated file was touched. The lock test also encodes the defect mechanism (shared token
  → stale release deletes the newer lock) and the fixed behaviour.
- Real concurrency evidence (not sequential unit tests): `booking.concurrency.service.integration.spec.ts`
  and `booking.concurrency.integration.spec.ts` **16/16** with `Promise.all` against the running MySQL
  (`courtzon_v3` @ 3307) and Redis — identical, partial-overlap, adjacent, duplicate and terminal-rebooking
  races all resolve to exactly one booking.
- Verification executed: booking + scheduling unit **336/336** (25 files); backend
  `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate` **PASS** (711 files / 3,377
  findings — frontend untouched). **Skipped:** 32 container-based integration suites (no-container rule) and
  the remaining persistent integration suites outside booking concurrency.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`;
  `backend/src/modules/booking/infrastructure/redis/redis-lock.ts` (owner helper);
  `backend/src/modules/booking/application/booking.service.ts`,
  `backend/src/modules/booking/application/court-reservation.service.ts`,
  `backend/src/modules/scheduling/application/scheduling-booking.service.ts` (4 owner call sites);
  new `backend/src/modules/booking/infrastructure/redis/redis-lock.spec.ts`,
  `backend/src/modules/booking/__tests__/lock-owner-wiring.spec.ts`.
- Not done, by instruction: no P4-04+, no schema/data change, no Docker start/stop/rebuild, no `.env` change,
  no dependency change, no commit/push/deploy, no broad revert; all pre-existing working-tree changes intact.
- Residual risks recorded: **B29** resolved; **B30** design limitations (prepare pre-check outside a
  transaction, no lock renewal, recurring multi-resource deadlock window — DB guard remains authoritative).
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-03), 36 → 37.

## 17F. P4-04 compliance confirmation (this operation)

- Operation type: **marketplace inventory / overselling / stock-restoration / seller-eligibility audit**
  (P4-04). No P4-05+ work.
- Traced the full lifecycle: checkout → per-seller order creation → conditional stock decrement → payment
  (cash/card) → fulfil / failure / cancel / refund / abandoned cleanup. Read `decrementStock`, `restoreStock`,
  `updateOrderStatus`, `handlePaymentFailed`, `cancelAbandonedOrders`, `_restoreOrderStock` and the payment
  failure paths.
- **Oversell guard verified, not assumed:** `UPDATE products SET quantity = quantity - ? WHERE id = ? AND
  quantity >= ?` (variant path rolls back the product decrement). Real concurrency (integration, running
  MySQL, no containers): 10 overlapping unit decrements on qty 5 → exactly 5 succeed, stock 0; qty 3 with
  five 2-unit decrements → 1 succeeds, stock 1; concurrent restores are additive. No `reserved_quantity`
  soft-reservation is used (documented).
- **Confirmed defects fixed (red → green):** (1) card-checkout failure restored stock twice and left orders
  pending (inner restore + outer catch) — now one restore and terminal cancellation; (2) part-way decrement
  failure restored items that were never decremented — now restores only decremented items in reverse;
  (3) a repeated `payment:failed` event could restore twice — terminal guard in the restorer + early return
  in the handler. Three scoped mutations reproduced the pre-fix failures (**1 failed / 8 passed** each) and
  every mutation was restored byte-exactly (SHA-256, marker scan clean). No broad revert was used.
- **B26 closed:** five tests prove no-plan / expired / suspended / cancelled sellers are rejected before any
  order is created, and an active seller keeps normal checkout behaviour. The eligibility gate itself was
  unchanged (the gap was coverage).
- Verification executed: `checkout-inventory-integrity.spec.ts` **9/9**; stock-concurrency integration
  **3/3**; marketplace unit suite **218/218** (21 files); `npx tsc -p tsconfig.json --noEmit` **0**; frontend
  `npm run lint:gate` **PASS** (711 files / 3,377 findings — frontend untouched). Skipped: 32 container-based
  integration suites (no-container rule) and non-marketplace persistent suites.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`;
  `backend/src/modules/marketplace/application/marketplace.service.ts` (single failure path + cancel, reverse
  restore of decremented items, terminal-guarded restore, idempotent failure handler);
  new `backend/src/modules/marketplace/__tests__/checkout-inventory-integrity.spec.ts`,
  `backend/src/modules/marketplace/__tests__/marketplace-stock-concurrency.integration.spec.ts`.
- Not done, by instruction: no P4-05+, no schema/data change, no accounting-rule change, no `.env`/Docker/
  dependency change, no commit/push/deploy, no seller-eligibility weakening.
- Residual risks recorded: **B31** (no single transaction for order+stock; concurrent cancels/cleanup can
  double-restore; no soft reservation). **B26** resolved.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-04), 37 → 38.

## 17G. P4-05 compliance confirmation (this operation)

- Operation type: **subscriptions / notifications / reporting jobs / failover-DLQ audit** (P4-05). No P4-06+
  work.
- Traced the org-subscription lifecycle (request → approve/reject/reopen → activation → chained renewal →
  promote-before-expire → reminders) and the notification delivery pipeline (dispatcher → queue → worker →
  providers → DLQ → replay), plus the registered background workers and graceful shutdown.
- **B27 closed with 7 fixed defects:** provider `success:false` treated as success; DLQ written only on the
  success path (never on failure); failed attempts never incremented; replay created a delivery but never
  enqueued it and deleted the dead letter; retried jobs could re-send a delivered notification; malformed
  preference JSON crashed dispatch; digest payload did not match the worker contract. Fixes are
  application-level only — **no schema/data change** and no accounting/eligibility policy change.
- Pre-fix proof: **6 scoped mutations** (5 worker/repo + digest payload) all detected with the mapped tests
  failing (1–2 failures each); every mutation restored byte-exactly (SHA-256, marker scan clean). No broad
  revert.
- Verification executed: new suites **21/21**; notifications module **222/222** (28 files); subscription +
  membership suites **126/129** with 3 **pre-existing** date-expired fixtures (B8, P7-02); backend
  `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate` **PASS** (711 files / 3,377
  findings — frontend untouched). Skipped: 32 container-based integration suites; **no live email/SMS/push/
  webhook provider test** (providers mocked — external delivery remains unverified, stated explicitly).
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`;
  `backend/src/modules/notifications/infrastructure/notification.worker.ts`;
  `backend/src/modules/notifications/infrastructure/repositories/delivery.repository.ts`;
  `backend/src/modules/notifications/application/failover.service.ts`;
  `backend/src/modules/notifications/application/digest-scheduler.service.ts`;
  new `backend/src/modules/notifications/__tests__/notification-failover.spec.ts`,
  `notification-dlq.spec.ts`, `notification-replay.spec.ts`, `digest-scheduler.spec.ts`.
- Not done, by instruction: no P4-06+, no schema/data change, no `.env`/Docker/dependency change, no
  commit/push/deploy, no broad revert; all pre-existing working-tree changes intact.
- Residual risks: **B32** (digest duplication without a window claim, unregistered
  `retry_failed_deliveries`, failover-chain semantics, non-atomic duplicate guard). **B8** backend
  date-expired fixtures remain for P7-02.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-05), 38 → 39.

## 17H. P4-06 compliance confirmation (this operation)

- Operation type: **EventBus / Socket.IO / idempotency / race audit** (P4-06). No P4-07+ work.
- Traced the full chain: `eventBusV2.emit` → envelope (ULID) → `published_events` insert on the caller's
  transaction connection → after-commit enqueue (`jobId = eventId--queue`) → subscriber worker with
  `processed_events` unique dedupe → Socket.IO room delivery → frontend cache invalidation and
  reconnect reconciliation, plus the 5 s outbox poller/cursor recovery path.
- **Confirmed defect fixed:** after-commit hooks were stored in a module-global array with an index snapshot.
  Overlapping transactions could flush each other's hooks (a committed transaction published a still-open or
  later-rolled-back transaction's events → phantom realtime/notification events), and events emitted outside a
  transaction were buffered and never flushed. Hooks are now **ALS-scoped per transaction** and run
  immediately when no transaction exists.
- Proof: new `src/tests/database.transaction.spec.ts` **6/6**. Swapping in the pre-fix file produced exactly
  **2 failures** (cross-transaction flush; outside-transaction immediacy) / 4 passes; the file was restored
  byte-exactly (SHA-256). No broad revert, no unrelated file touched.
- Idempotency stated precisely: **durable** `published_events` event-id uniqueness and
  `processed_events(event_id, subscriber_id)` dedupe; **best-effort** BullMQ `jobId` window; delivery is
  **at-least-once**, not exactly-once (handlers must be idempotent). No claim of exactly-once was made.
- Verification executed: focused `src/shared` + `src/modules/realtime` + the new transaction spec **284/284**
  (22 files); backend `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate` **PASS**
  (711 files / 3,377 findings — frontend untouched; no frontend suite needed).
- **Skipped:** 32 container-based integration suites; the DB-dependent `published-events` /
  `processed-events` integration specs were not run; no live Socket.IO client/server test was performed.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`;
  `backend/src/database/database.transaction.ts` (ALS-scoped hooks); new
  `backend/src/tests/database.transaction.spec.ts`.
- Not done, by instruction: no schema change, no transactional-outbox migration, no `.env`/Docker/dependency
  change, no commit/push/deploy, no broad revert; all pre-existing working-tree changes intact.
- Residual risks: **B33** (unawaited emits 255/366, no durable event dead-letter store, at-least-once
  duplicate window, cursor-init startup race, no socket event replay). **B30–B32**, **B8**, **B5**, **B28**,
  **B19–B22**, **B13/B14/AR-2**, **B7/P5-04** unchanged.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-06), 39 → 40.

## 17I. P4-07 compliance confirmation (this operation)

- Operation type: **accounting integrity audit — double entry, idempotency, reversal, reposting** (P4-07).
  No P4-08+ work, no Phase 5.
- Scope traced: booking card/wallet/COD/series payments and refunds; marketplace card/wallet/cash orders,
  refunds and settled refunds; academy, membership and tournament card/wallet/cash flows and their reversals;
  gateway clearing/settlement and its reversal; merchant (org) payouts, offsets and historical corrections;
  coach/org recovery and settlement recovery offsets; org-book (merchant) mirror postings.
- Invariants verified by execution (not by reading alone): debits = credits on every shape; refunds/reversals
  are exact chart-account inversions (13 pairs, concept level **and** DB-resolved code level); every resolved
  account exists and is active in `chart_of_accounts`; zero amounts omitted, negative/unknown/missing-mapping
  concepts rejected; organisation attribution preserved (no cross-org merge); no partial journal on failure
  (single transaction, rollback on error / `ER_DUP_ENTRY`).
- Idempotency stated precisely: **durable** `ledger_entries.uk_dedup` UNIQUE over
  `(source_type, source_id, event_type, chart_account_id, side)` (columns verified via `information_schema`)
  plus the P4-06 `published_events`/`processed_events` guarantees; **application-level** only for the
  `hasPosting` pre-check (runs outside the transaction). No exactly-once claim.
- **Confirmed defect fixed (B34):** booking-refund recovery counters advanced even when the posting was
  idempotently skipped, so the duplicate `payment:refunded` + `booking:refunded` delivery consumed recovery
  capacity without a journal entry. `postAccountingEvent` now returns `Promise<boolean>` and both counter
  updates are gated on it.
- Proof: new `accounting-ledger-invariants.spec.ts` **25/25**; new `accounting-posting-idempotency.spec.ts`
  **6/6**; mutating the two guards to `if (true)` produced **1 failed / 5 passed** (4 updates vs 2) and the
  source was restored byte-exactly (SHA-256 `62c2c417…`). No broad revert, no production policy touched.
- DB-authoritative read-only evidence: new `accounting-mapping-integrity.integration.spec.ts` **31/31** against
  the running `courtzon_v3` (127.0.0.1:3307) — nothing written by the spec.
- Verification executed: focused `src/modules/financial` + `src/modules/accounting` + `src/modules/settlement`
  **404/404** (42 files); booking refund/recovery/idempotency integration **27/27** (running MySQL); backend
  `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate` **PASS** (711 files / 3,377 findings).
- **Skipped:** 32 container-based (Testcontainers) integration suites; no live gateway/Paymob Sandbox refund;
  no period-close/year-close execution; no re-posting/repair tool exercise (none exists).
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`;
  `backend/src/modules/financial/application/accounting-event.listener.ts` (boolean posting result + recovery
  gating); new `backend/src/modules/financial/__tests__/accounting-ledger-invariants.spec.ts`,
  `accounting-posting-idempotency.spec.ts`, `accounting-mapping-integrity.integration.spec.ts`.
- Not done, by instruction: no schema/data change, no COA mapping change, no journal/settlement policy change,
  no `.env`/Docker/dependency change, no commit/push/deploy, no broad revert; all pre-existing working-tree
  changes intact.
- Residual risks: **B35** (posting identity has no occurrence ordinal; outer-connection callers ignore the
  posting result; in-memory accounting handler failures are logged, not re-driven; legacy stale mapping rows;
  period-lock not re-tested). **B34 resolved.** **B33**, **B30–B32**, **B8**, **B5**, **B28**, **B19–B22**,
  **B13/B14/AR-2**, **B7/P5-04** unchanged.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-07), 40 → 41.

## 17J. P4-08 compliance confirmation (this operation)

- Operation type: **business-rule test-coverage completion** (P4-08). No P4-09+ work, no Phase 5.
- Built a **34-rule gap matrix** across booking, marketplace, payments/refunds, subscriptions, notifications,
  settlements and accounting, each gap classified: missing normal-path, missing failure-path, missing
  concurrency/boundary, external integration not verifiable locally, or documented architectural limitation.
- **No confirmed production defect was found in P4-08 and no production file was changed.** The only Phase 4
  production edit remains the P4-07 **B34** fix. No assertion was weakened and no business rule was invented.
- Gaps closed with new tests (**23 tests, 4 files**):
  - `gl-period-lock.spec.ts` **9** — organisation period authoritative even when closed (caller must reject),
    closed rejection, platform fallback/scope, missing period, closed platform fallback, `validateOpenPeriod`,
    org isolation.
  - `booking-refund-boundaries.spec.ts` **9** — over-refund clamp, zero refund, 2-decimal proration, null
    cases, settled/unsettled splits, exhausted capacity, recovered > settled.
  - `accounting-posting-idempotency.spec.ts` **+3** — B35 occurrence identity, handler swallows a hard
    failure (no automatic retry), manual re-delivery posts every leg and advances recovery once.
  - `booking-settlement-unification.spec.ts` **+2** — recovery offset succeeds with posting; **characterized**
    that the collected projection advances when the posting is skipped (B35-2).
- High-impact B35 items: (1) and (3) **characterized by tests, not fixed** (need occurrence identity / handler
  replay); (2) **characterized, not fixed** (fix would hide money movement until occurrence identity exists);
  (4) stale mapping rows documented (seed/migration cleanup not authorized); (5) period-lock coverage **closed**.
- B30–B33, B5, B8, B28 dispositions: unchanged/characterized, each routed to its plan-assigned phase
  (B5→P5-02, B7/P5-04→Sandbox, B8→P7-02, B28→P7-02/P7-09, B31/B32/B35 documented limitations).
- Verification executed: new files **18/18**; extended files **9/9** and **9/9**; focused
  financial+accounting+settlement+booking **729/729** (65 files); marketplace+payment+notifications
  **478/478** (56 files); backend `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate`
  **PASS** (711 files / 3,377 findings).
- **Skipped:** 32 container-based (Testcontainers) suites; Paymob Sandbox/live gateway; period-close and
  year-close execution; the three B8 date-expired subscription/membership fixtures (P7-02);
  `proxy-contract.spec.ts` fixture scan (B28).
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md`; new
  `backend/src/modules/financial/__tests__/gl-period-lock.spec.ts`,
  `backend/src/modules/financial/__tests__/booking-refund-boundaries.spec.ts`; extended
  `backend/src/modules/financial/__tests__/accounting-posting-idempotency.spec.ts`,
  `backend/src/modules/financial/__tests__/booking-settlement-unification.spec.ts`.
- Not done, by instruction: no schema/data change, no migration, no COA/journal/settlement/subscription-policy
  change, no `.env`/Docker/dependency change, no commit/push/deploy, no broad revert; all pre-existing
  working-tree changes intact.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-08), 41 → 42.

## 17K. P4-09 compliance confirmation (this operation)

- Operation type: **database-schema integrity verification** (P4-09). No P4-10+ work, no Phase 5.
- **Read-only only:** every database interaction was a SELECT against `information_schema` (tables, columns,
  statistics) and `migration_history`, plus `SELECT`s on `accounting_event_mapping_lines`/`chart_of_accounts` for
  B35 provenance. **No DDL, DML, migration, seed, cleanup or repair was executed**; no database, directory,
  container or test environment was created.
- Compared the authoritative baseline (**328** tables), **210** migrations (209 `CREATE TABLE`, 314 column adds,
  6 later-dropped tables), 8 seeds, `backend/docker-entrypoint.sh`, `scripts/migrate.sh` and
  `backend/scripts/migration-guard.sh` against the live `courtzon_v3` metadata (**330** tables, 3,674 columns,
  1,334 indexes) and against SQL references in **735** production TS files.
- **Verified:** 0 baseline tables/columns missing from live; 0 runtime DDL; 0 invented reachable table
  references; every Phase-4 object exists (`ledger_entries.uk_dedup`, booking recovery columns,
  `payment_allocations`, entitlement/settlement/notification tables); 6 retired tables correctly absent; the
  migration chain is fully production-safe (47 marked, 0 local-only, 163 default-safe).
- **Confirmed defects (documented, not fixed — verification-only task):**
  - **S-01 / B36 (Critical):** the baseline lacks `payment_allocations` and **45** migration-added columns
    (149, 158–161, 177, 193) that the live DB has, while `docker-entrypoint.sh` stamps every migration as
    applied on a fresh DB → fresh deploy/DR gap.
  - **S-02/S-03/S-04 / B37 (High):** three routed endpoints use non-existent columns
    (`branch_financial_details` payment settings, `push_tokens.device_id`, `resource_maintenance` shape).
  - **S-05/S-06 (Low):** dead HR repository method and an `activities` command referencing a table that does not
    exist anywhere (test-only reference).
- **Legacy/deprecated:** S-07 (6 tables dropped by 091/138/139), S-10 (duplicate numeric prefixes, additive).
- **Unresolved evidence gaps:** S-09 — 179/210 migration hashes differ from disk, 201/211 files have a commit
  after `applied_at`, and `103b_coa_cleanup.sql` is recorded as applied but exists nowhere in repo/archive/git.
  The live schema is verified against baseline+migrations+code, but the DB cannot be *proven* byte-identical to
  the repository chain from these records alone — a controlled rebuild/convergence run is required (Phase 9).
- **B35 provenance:** legacy mapping rows for `org_payable` 2200 / `receivable_from_org` 1160 stem from
  migrations `113_financial_custody_audit.sql:25` and `117_accounting_mapping_reconciliation.sql:49`, re-asserted
  by `seeds/005_accounting_defaults.sql:189-230`; superseded by the 2202/1161 custody model and harmless because
  `buildLedgerLines` only materialises supplied concepts. **No cleanup performed.**
- Verification executed: focused schema/migration/accounting unit suites **68/68** (6 files); read-only
  `accounting-mapping-integrity.integration.spec.ts` **31/31**; backend `npx tsc -p tsconfig.json --noEmit` **0**;
  frontend `npm run lint:gate` **PASS** (711 files / 3,377 findings).
- **Not run:** container/Testcontainers suites (`baseline-convergence.integration.spec.ts`,
  `migration-guard.integration.spec.ts`), no fresh-DB baseline import (would require writes), production schema
  not inspected.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md` **only** (no production, schema, seed, Docker or
  test changes).
- Not done, by instruction: no schema/data change, no baseline regeneration, no cleanup, no `.env`/Docker/
  dependency change, no commit/push/deploy, no broad revert; all pre-existing working-tree changes intact.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-09), 42 → 43.

## 17L. P4-10 compliance confirmation (this operation)

- Operation type: **Phase 4 evidence package and evidence reconciliation** (P4-10). Documentation-only; no
  Phase 5 work started.
- Reconciled **§5D** (P4-01), **§5E–§5I** (P4-02…P4-06), **§5J** (P4-07), **§5K** (P4-08), **§5L** (P4-09),
  the Phase 4 checklist, the evidence log (§13), the risk register (§14), the audit trail (§15) and the
  compliance records (§17D–§17K). Produced the **10-row evidence summary** and **36-row traceability matrix**
  in **§5M**, with task/area, defect/risk ID, evidence + test reference, status and follow-up.
- **Totals preserved from the record:** 15 fixed production defects (P4-02 ×2, P4-03 ×1, P4-04 ×3, P4-05 ×7,
  P4-06 ×1, P4-07 ×1), **161 recorded new focused tests** (P4-02…P4-08 suite-count sum), 6 confirmed **unfixed**
  P4-09 defects (S-01…S-06 → **B36/B37**), and 0 production changes in P4-08/P4-09/P4-10.
- **B36 recorded explicitly:** baseline lacks `payment_allocations` + 45 migration-added columns while the
  fresh-DB entrypoint stamps the chain as applied — **Critical**, open, release/deploy follow-up.
- **B37 recorded explicitly:** org payment-settings, mobile push and resource-maintenance endpoints use
  non-existent columns; dead HR/`activities` code references unsupported columns/table — **High**, open,
  code-only fix follow-up.
- **Reconciliation disclosed, not hidden:** **D-1** (P4-03 recorded 333/333 in §6 vs 336/336 in §13/§15/§17E;
  read-only re-run gave **336/336**, 25 files; §6 corrected with a pointer and the uncertainty stated);
  **D-2** (§15 lacked P4-04/P4-05 rows; backfilled verbatim from §17F/§17G). No other numeric/status
  contradictions were found; no result was upgraded from “not run” to “passed”.
- **Risk register unchanged:** B5, B7/P5-04, B8, B13/B14/AR-2, B19–B22, B28, B30–B37 and the remaining global
  risks are preserved with their existing statuses; P4-10 closes none and adds none.
- Validation: doc-invariant checks (phase arithmetic **44/100**, 10/10 Phase 4 rows, 36 matrix rows, all
  preserved risk IDs present) **PASS**; one read-only re-run **336/336** (25 files); no schema/DB/test change.
- **No database writes/DDL/DML, migrations, seeds or cleanup; no Docker operation; no commit/push; no `.env`,
  dependency or business/accounting-policy change.** All pre-existing working-tree changes remain intact.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md` **only**.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P4-10), 43 → 44; Phase 4
  **10/10**, acceptance met for the audit scope only (B36/B37 remain open).

## 17M. P5-01 compliance confirmation (this operation)

- Operation type: **payment lifecycle mapping and Phase 5 test-matrix preparation** (P5-01). Analysis and
  documentation only; **no P5-02 work, no fixes, no production code/test changes**.
- Traced **12 flows** from code, listeners, schema and tests: booking card (direct create), booking
  prepare/intention, booking cash/COD, recurring series, marketplace orders, organisation subscriptions,
  membership, academy, tournament, wallet top-up, refunds (wallet/card/allocation), settlement & reconciliation.
  For each: initiating action, state/transition set, authoritative persistence, emitted events, accounting
  effect and recovery path (**§5N.3**).
- Recorded the authoritative payment model: `payment_transactions` enum (8 states), `FINAL_STATES` guard,
  conditional `UPDATE … FOR UPDATE` outcome, `uk_idempotency_key` / `uq_gateway_reference`, and the absence of a
  refunded-amount/partial-refund column (**§5N.2**).
- **New findings recorded (not fixed):** **B38** — gateway charge occurs before the local row and Paymob
  `special_reference` embeds `Date.now()`, so concurrent same-key requests can double-charge (High);
  **B39** — webhook replay key is written before processing, so a failed processing blocks retries for 24 h
  (Medium); **B40** — single-payment partial refunds are terminal and no refunded amount is persisted (Medium).
  **B5** (no HMAC rejection tests; non-timing-safe comparator) and **B7/P5-04** (Sandbox unverified) are scoped
  for the next tasks. **B36** is preserved as a hard prerequisite for fresh-DB/rebuild verification.
- Produced the **45-row Phase 5 matrix** with `EXISTS / EXTEND / MISSING / BLOCKED` and the owning task
  (**§5N.5**), plus the intended P5-02 (HMAC) and P5-04 (Sandbox) scope (**§5N.6**) without executing either.
- Validation: `npx vitest run src/modules/payment` **38/38 PASS** (7 unit files; no DB writes); read-only
  `information_schema` inspection of the payment/settlement tables; no integration/Sandbox/fresh-DB run.
- **No database writes/DDL/DML/migrations/seeds; no Docker; no commit/push; no `.env`, dependency or
  payment/accounting-policy change.** `.env` was read only to confirm provider/sandbox flags and key presence
  (no secret values printed). All pre-existing working-tree changes remain intact.
- Changed paths: `docs/release/COURTZON_RELEASE_PROGRESS.md` **only**.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P5-01), 44 → 45; Phase 4
  remains 10/10, Phase 5 now 1/10 with acceptance **not met**.

## 17N. P5-02 compliance confirmation (this operation)

- Operation type: **Paymob webhook HMAC positive/negative unit tests** (P5-02). No P5-03+ work, no Sandbox,
  no database writes, no payment-policy change.
- Read `PaymobGateway.verifyWebhook`, both construction branches (Intention 20 values, Accept **23** values),
  the webhook controller and the existing tests (none covered the real verifier).
- Added **65 unit tests in 3 files** (**§5O**): 55 for the HMAC construction (valid shapes; each Intention field
  ×20 and Accept field ×23 mutated; null/absent fields; unsigned fields ignored; incorrect/empty/truncated/
  over-long/non-hex/uppercase/whitespace/null/undefined signatures; missing/empty secret; no secret logging),
  3 for service-level rejected-signature side effects (no repository read, no payment events), and 7 for the
  controller (401 + no success audit, query/header extraction, 400/500 mapping, accepted-webhook audit).
- **Confirmed defect found and fixed (B41):** a null/undefined signature threw
  `TypeError: Cannot read properties of null (reading 'slice')` in the mismatch logger. The new test failed
  first (`rejects null/undefined signatures`, `paymob-gateway.ts:387`); the minimal fix normalizes the expected
  signature to an empty string in both branches, preserving exact string-equality verification. No timing-safe
  comparison was added (B5 residual, tests-only decision).
- Verification executed: three new files **65/65**; combined `src/modules/payment` + shared gateway
  **103/103** (10 files); backend `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate`
  **PASS** (711 files / 3,377 findings).
- **Not run:** Paymob Sandbox/live calls, webhook delivery, DB-writing payment integration suites, container
  suites, fresh-DB (B36). The field order is verified against the implementation, not against a live Paymob
  delivery; if the provider’s published list differs, code and tests would be wrong together (P5-04 only can
  confirm).
- **Risks preserved:** **B5 partially resolved** (HMAC portion; upload/CORS/brute-force/rate-limit and
  timing-safe compare remain), **B7/P5-04** blocked, **B38/B39/B40** untouched, **B36/B37** unchanged,
  all other open risks unchanged.
- **No database writes/DDL/DML/migrations/seeds; no external provider calls; no Docker; no commit/push; no
  `.env`, dependency or accounting/payment-policy change.** All pre-existing working-tree changes intact.
- Changed paths: `backend/src/shared/services/gateway/paymob-gateway.ts` (non-string signature normalization);
  new `backend/src/shared/services/gateway/__tests__/paymob-webhook-hmac.spec.ts`,
  `backend/src/modules/payment/__tests__/webhook-signature-handling.spec.ts`,
  `backend/src/modules/payment/__tests__/payment-webhook-controller.spec.ts`;
  `docs/release/COURTZON_RELEASE_PROGRESS.md`.
- Roadmap preserved: 100-item denominator unchanged; exactly one item completed (P5-02), 45 → 46; Phase 5
  **2/10**, acceptance still **not met**.

## 17O. P5-03 compliance confirmation (this operation)

- Operation type: **mock-gateway failure/retry/idempotency and payment-route authorization tests** (P5-03).
  No P5-04+ work; no provider/DB/Docker/Git operation.
- Added **52 unit tests in 3 files** (**§5P**):
  - `gateway-failure-idempotency.spec.ts` **11** — explicit failure, throw/timeout, gateway-success/local-insert
    failure, paid/pending idempotency short-circuits, **B38 concurrency characterization**, duplicate local
    insert, already-paid confirmation, missing payment, terminal/lost-update outcome handling.
  - `webhook-replay-ordering.spec.ts` **4** — **B39 characterization**: SET-before-processing ordering,
    failure-then-retry dropped, duplicate key, Redis-unavailable continuation.
  - `payment-routes-authorization.spec.ts` **37** — real `authMiddleware` + `requirePermission`; 12 protected
    routes × (401/403/200) + public webhook; permissions read from `payment.routes.ts`.
- **B38 reproduced at unit level, not fixed:** two concurrent same-key charges both reached the gateway before
  either local insert; one insert succeeded and the other failed with `ER_DUP_ENTRY` (2 gateway calls for 1
  key). **B39 reproduced at unit level, not fixed:** a processing failure left the replay key, so the retry was
  answered as a duplicate and never processed; Redis-down skipped dedupe. No production change; both remain
  open with the required architectural fix documented.
- Verification: three new files **52/52**; `src/modules/payment` + shared gateway **155/155** (13 files);
  backend `npx tsc -p tsconfig.json --noEmit` **0**; frontend `npm run lint:gate` **PASS** (711 files / 3,377).
- **Not run:** Paymob/Sandbox, live webhook delivery, DB-writing payment integration suites, container suites,
  fresh-DB (B36). The B38/B39 tests are service-level with mocks, not provider reproductions.
- **Risks:** B38/B39 remain open (evidence now exists); B40/B5 residuals/B7/P5-04/B36/B37 and all other risks
  unchanged. No accounting/settlement/refund/payment policy change.
- Changed paths: new `backend/src/modules/payment/__tests__/gateway-failure-idempotency.spec.ts`,
  `backend/src/modules/payment/__tests__/webhook-replay-ordering.spec.ts`,
  `backend/src/modules/payment/__tests__/payment-routes-authorization.spec.ts`;
  `docs/release/COURTZON_RELEASE_PROGRESS.md`. **No production file changed.**
- Roadmap preserved: 100-item denominator unchanged; one item completed (P5-03), 46 → 47; Phase 5 **3/10** at
  that time, acceptance not met. (Superseded on 2026-10-28 by §5Q: P5-04 recorded DONE on limited evidence.)

## 5Q. P5-04 decision record + P5-05 offline Sandbox lifecycle (2026-10-28)

**Operation type:** documentation + tests only. No production code change, no `.env` read, no DB write, no
Docker, no Git operation, no external/provider request.

### 5Q.1 P5-04 — plan criterion and decision

| Field | Value |
|---|---|
| Plan item | **P5-04 — "Confirm Paymob Sandbox configuration is safe and usable."** (§11 Phase 5) |
| Governing rules | Plan §3 (the **User** owns release authorization and accepts residual risk), §5 status model (`DONE` = completed and supported by evidence), §4.11 (unrunnable tests must be reported `BLOCKED`/`NOT RUN`, never `PASS`) |
| Decision | **DONE — limited, user-confirmed evidence** |
| Authorized by | Explicit user instruction in this task: record their confirmation of a successful Hostinger Paymob test as limited evidence for P5-04, with limitations, and allow P5-05 to begin in safe local-only boundaries |
| Independent verification | **NO** — Hostinger was not inspected and no provider call was made by this assistant |

**Evidence recorded (source-tagged):**

| # | Evidence | Source | Strength |
|---|---|---|---|
| 1 | Paymob dashboard shown in **Test mode**; **Public Key** and **Secret Key** labelled **Test**; online-card integration **ID 5663993** exists | User-provided screenshots + explicit confirmation | **User-confirmed** |
| 2 | A Paymob test **succeeded on Hostinger** | User statement | **User-confirmed** |
| 3 | Integration ID `5663993` matches the project's documented/default integration (`docs/payment/paymob.md`, `.env.example`, refund-lookup fixture) | Repository inspection | **Repo-evidenced** |
| 4 | Gateway host fixed to `https://accept.paymob.com` with an allowlist; `PAYMOB_SANDBOX` is configuration state only and never selects a host | `paymob-gateway.ts` | **Repo-evidenced** |
| 5 | Factory fails closed without `PAYMOB_API_KEY`/`PAYMOB_SECRET`/`PAYMOB_HMAC_SECRET`; production requires explicit `PAYMOB_SANDBOX` when provider is Paymob | `gateway-factory.ts`, `env.ts` | **Repo-evidenced** |
| 6 | Health/connectivity probes make **no** network call under `NODE_ENV=test` | `payment.controller.ts` | **Repo-evidenced** |
| 7 | Hardening tests pass (**6/6**) and `tsc --noEmit` is clean | Executed 2026-10-28 (prior step) | **Executed** |

**Recorded limitations (carried forward, not resolved):**

1. **Credential scope is not independently verified.** `PAYMOB_SANDBOX=true` expresses configuration intent only;
   it does not prove the keys are test-scoped. The dashboard screenshot did **not** label the **API Key** as Test.
2. **HMAC availability is unverified** — the HMAC value was not available on the displayed Paymob screen. If it is
   absent, webhook verification fails closed (correctly blocking webhook processing).
3. **Not every lifecycle was verified.** No payment, refund, partial refund, replay, timeout or 3DS path was
   exercised by this assistant. Only one successful user-reported test is claimed.
4. **Host is unchanged** (`https://accept.paymob.com`); no sandbox-host switch was introduced, because the
   project's own documentation and API usage do not establish a separate host.
5. **B7 residual remains High** for external provider behaviour (Intention/order/refund APIs, HMAC field order,
   webhook delivery/reachability, timeouts, `notification_url` fallback).

### 5Q.2 P5-05 — Sandbox lifecycle: offline portion executed

Plan item: **P5-05 — "Run Sandbox lifecycle tests when P5-04 is confirmed."** P5-04 is now confirmed on the
limited evidence above, so the local, offline portion was started; the external portion is not permitted and is
recorded as **DEFERRED**.

| # | Lifecycle step | Test (all with stubbed transport) | Result |
|---|---|---|---|
| 1 | Intention creation (amount in minor units, currency, `payment_methods=[5663993]`, `special_reference`, webhook URL) | `paymob-sandbox-lifecycle.spec.ts` | **PASS** |
| 2 | Checkout URL returned on the allowlisted origin only | same | **PASS** |
| 3 | Fail-closed on intention response without `id`/`client_secret` | same | **PASS** |
| 4 | Fail-closed on transport rejection (`ECONNREFUSED`) without throwing | same | **PASS** |
| 5 | Webhook Intention HMAC accepted for the lifecycle transaction | same | **PASS** |
| 6 | Webhook rejected when a signed field (amount) is tampered | same | **PASS** |
| 7 | Webhook rejected when no HMAC secret is configured | same | **PASS** |
| 8 | Status polling → `paid` | same | **PASS** |
| 9 | Status polling → `failed` (and **no** intention/charge call) | same | **PASS** |
| 10 | Status polling → `pending` for an inconclusive response | same | **PASS** |
| 11 | Refund success (`amount_cents`, `transaction_id`, provider refund id) | same | **PASS** |
| 12 | Refund fail-closed when no provider id is returned | same | **PASS** |
| 13 | Refund-state recovery → `refunded`, cumulative cents, full-refund flag; refund child never matched | same | **PASS** |
| 14 | Non-numeric reference → `unknown` with **zero** transport calls | same | **PASS** |
| 15 | Full simulated lifecycle never leaves the allowlisted origin | same | **PASS** |
| 16 | Disallowed base-URL override (`accept.paymobsandbox.com`) rejected **before** transport use | same | **PASS** |

**Commands and actual results**

```bash
cd backend
npx vitest run src/shared/services/gateway/__tests__/paymob-sandbox-lifecycle.spec.ts   # 15/15 PASS (1 file)
npx vitest run src/shared/services/gateway/__tests__ \
  src/modules/payment/__tests__/paymob-refund-state-lookup.spec.ts \
  src/modules/payment/__tests__/gateway-failure-idempotency.spec.ts \
  src/modules/payment/__tests__/payment-charge-routing.spec.ts                          # 102/102 PASS (6 files)
npx vitest run src/modules/payment                                                      # 100/100 PASS (12 files)
npx tsc --noEmit                                                                        # exit 0, no output
```

**Deferred / not run (recorded in full — never counted as PASS)**

| Item | Status | Exact reason |
|---|---|---|
| Real Sandbox card charge + 3DS redirect | **DEFERRED** | Requires external Paymob calls with credentials; forbidden by this task |
| Real webhook delivery + HMAC from Paymob | **DEFERRED** | Same; also depends on public reachability of the Hostinger callback URL (unverified) |
| Provider refund settlement timing / partial refund | **DEFERRED** | Same; **B40** semantics undecided |
| Credential-scope proof (test vs live) | **BLOCKED** | Not provable locally; API Key not Test-labelled in the supplied screenshot |
| Fresh-DB / rebuilt-environment lifecycle evidence | **BLOCKED** | **B36** baseline/entrypoint convergence defect unresolved |
| DB-writing payment integration suites / container suites | **NOT RUN** | Out of scope under the no-DB-write / no-Docker constraints |

### 5Q.3 Score change and its calculation

Plan §6 defines `Overall % = DONE items / 100`. Exactly one item changed status to `DONE` (P5-04); P5-05 is
`IN_PROGRESS` and therefore **does not count**. Therefore **47 → 48** DONE items, **47 % → 48 %**, and Phase 5
moves **3/10 → 4/10 (40 %)**. No denominator change, no acceptance criteria rewritten, no task deleted.

### 5Q.4 Compliance confirmation (this operation)

- **Secrets:** none printed, inspected for output, or committed. No `.env` contents read.
- **Network/external:** none. Every lifecycle test replaced `globalThis.fetch`; provider calls: **0**.
- **Database:** no writes, migrations, seeds or schema changes.
- **Docker / Git:** none (no rebuild, start/stop, commit, push or deploy).
- **Production code:** unchanged in this operation; only one new spec file plus this document.
- **New/changed paths:** `backend/src/shared/services/gateway/__tests__/paymob-sandbox-lifecycle.spec.ts` (new),
  `docs/release/COURTZON_RELEASE_PROGRESS.md` (this record).

## 5R. P5-06 — booking-slot protection against duplicate bookings (2026-10-28)

**Operation type:** offline tests only. No production code change, no `.env` read, no DB write/migration/seed, no
Docker, no Git operation, no network/provider request.

### 5R.1 Plan criterion, dependencies and scope decision

| Field | Value |
|---|---|
| Plan item | **P5-06 — "Verify booking-slot protection against duplicate bookings."** (§11 Phase 5) |
| Phase acceptance link | Phase 5 acceptance requires **no unexplained duplicate bookings** (§11) |
| Dependency on P5-05 | **None in the plan** — P5-06 has no stated prerequisite and does not consume Sandbox evidence. P5-05 stays `IN_PROGRESS` (external lifecycle deferred) **without blocking P5-06**, because P5-06 is a booking/slot invariant, not a gateway-lifecycle test |
| Dependency on P5-04 | Satisfied (recorded DONE-limited, §5Q) — and not actually required for this item |
| Hard prerequisite (B36) | **Not triggered** — no fresh-DB or rebuilt-environment verification was performed |
| Authorized scope executed | Source inspection + mocked/stubbed unit tests (slot-availability contract, single-booking expiry listener) |
| Scope NOT executed | New DB-writing concurrency runs (forbidden by this task); the P4-03 real-concurrency evidence is cited as previously executed, not re-run |

### 5R.2 What protects a slot (verified in source)

| Layer | Mechanism | Verified by |
|---|---|---|
| Distributed lock | `redisLock.acquireAll` — `SET key owner PX 15000 NX`, compare-and-delete release, partial acquisitions released in `finally` | P4-03 `redis-lock.spec.ts` 13/13 (existing) |
| **Database guard (authoritative)** | `BEGIN` → `SELECT id FROM resources WHERE id = ? FOR UPDATE` → `COUNT` overlapping non-terminal bookings → `INSERT` | **new** `booking-slot-availability.spec.ts` (SQL/order/params) |
| Terminal exclusion | Only `cancelled`, `expired`, `no_show` are excluded; `pending_payment` **remains blocking** | same (asserted directly) |
| Boundary rule | Strict `start_time < ? AND end_time > ?` — adjacent windows do not overlap | same |
| Overnight | Wrap-midnight branch (`DATE_ADD(..., INTERVAL 1 DAY)`) instead of a plain TIME comparison | same |
| Academy holds | Active `pending_court`/`resolved`/`confirmed` court holds block; expired pending holds do not; the session being rescheduled excludes itself | same |
| Expiry release | `payment:expired-event` → one `CancelBooking` (`PAYMENT_TIMEOUT`) for `pending_payment`/`pending`; no release for already-terminal bookings | **new** `booking-payment-expiry-listener.spec.ts` |

**Behaviour note (intentional, not a defect):** a slot held by a `pending_payment` booking stays blocked until the
expiry/cancel transition makes it terminal — that is why duplicate bookings cannot slip in during the payment
window, and why the expiry listener path had to be tested (matrix #21).

### 5R.3 Evidence matrix

| # | Scenario | Class | Result |
|---|---|---|---|
| 1 | `resources` row `FOR UPDATE` issued before the overlap count | offline test | **PASS** |
| 2 | No resource id → no lock statement | offline test | **PASS** |
| 3 | Overlap count excludes only terminal statuses (`pending_payment` blocks) | offline test | **PASS** |
| 4 | Zero overlaps → slot available | offline test | **PASS** |
| 5 | Multi-slot: any overlapping slot rejects the whole request | offline test | **PASS** |
| 6 | Overnight slot uses the wrap-midnight SQL branch | offline test | **PASS** |
| 7 | Active academy hold blocks; expired pending hold does not | offline test | **PASS** |
| 8 | Rescheduled session excluded from its own conflict check | offline test | **PASS** |
| 9 | Single `pending_payment` booking expires → exactly one `CancelBooking`/`PAYMENT_TIMEOUT` | offline test | **PASS** |
| 10 | Generic `pending` booking also expires | offline test | **PASS** |
| 11 | `cancelled`/`expired` booking not re-cancelled | offline test | **PASS** |
| 12 | Missing booking → no command | offline test | **PASS** |
| 13 | Non-booking reference type / missing reference id → no command | offline test | **PASS** |
| 14 | `booking_series` → series branch, never single-booking path | offline test | **PASS** |
| 15 | Cancel command throws → handler resolves (event-safe) | offline test | **PASS** |
| 16 | Command returns `status: 'error'` → handler resolves | offline test | **PASS** |
| 17 | Duplicate expiry event after terminal → single cancel | offline test | **PASS** |
| 18 | Double listener registration → single cancel | offline test | **PASS** |
| 19 | Real concurrency: identical/partial/duplicate booking under `Promise.all` | **P4-03 integration (executed 2026-10-27, not re-run)** | **PASS (16/16)** |
| 20 | New DB-writing concurrency run in this task | — | **NOT RUN** (no DB writes permitted) |

### 5R.4 Commands and actual results

```bash
cd backend
npx vitest run src/modules/booking/__tests__/booking-slot-availability.spec.ts \
               src/modules/booking/__tests__/booking-payment-expiry-listener.spec.ts      # 18/18 PASS (2 files)
npx vitest run src/modules/booking/__tests__/booking-slot-availability.spec.ts \
               src/modules/booking/__tests__/booking-payment-expiry-listener.spec.ts \
               src/modules/booking/commands/expire-booking.spec.ts \
               src/modules/booking/commands/expire-booking.events.contract.spec.ts       # 31/31 PASS (4 files)
npx vitest run src/modules/booking                                                     # 320/320 PASS (23 files)
npx tsc --noEmit                                                                       # exit 0
```

**Mutation proof (scoped, reverted byte-exactly):** adding `pending_payment` to the SQL exclusion list
(`booking.repository.ts`) produced **1 failed / 7 passed** in `booking-slot-availability.spec.ts`; the file was
restored from a byte-exact backup and verified by SHA-256 (`3851328877A86196C670F68691EC3FEF9091BB55D2D64EFA0FCA8BF4C558BAA2`,
identical before/after).

### 5R.5 Limitations and residuals (not marked as passed)

1. **No new real-concurrency execution** in this task (DB writes forbidden). The authoritative proof remains the
   P4-03 run (16/16) recorded in §5F.6; this task adds contract-level coverage, not a replacement.
2. **B30 residual (Low):** the prepare-path availability pre-check runs outside a transaction (its `FOR UPDATE` is a
   no-op in autocommit); safety relies on the 10-minute Redis prepare lock and re-validation at confirm. No lock
   renewal for the 15 s create lock. Recurring series takes multiple resource row locks without Redis locks →
   possible InnoDB deadlock (fails safe, retryable).
3. **Sandbox/payment-provider duplicate-charge window (B38)** is a separate concern owned by P5-03/P5-08 and is
   **not** closed by this item.
4. No integration/container suite was run; `B36` remains a release blocker for fresh-DB verification.

### 5R.6 Score change

Plan §6: `Overall % = DONE items / 100`. Exactly one item changed to `DONE` (**P5-06**); P5-05 stays
`IN_PROGRESS` and does not count. Therefore **48 → 49** DONE items (**48 % → 49 %**), Phase 5 **4/10 → 5/10
(50 %)**. Denominator unchanged; no acceptance criterion rewritten.

### 5R.7 Compliance confirmation (this operation)

- **Secrets:** none printed/inspected/committed; no `.env` contents read.
- **Network/external:** none — no Paymob/provider/SMTP/SMS call; all new tests are stubbed/mocked.
- **Database:** no writes, migrations, seeds or schema changes (the new tests stub the pool/connection).
- **Docker / Git:** none (no rebuild, start/stop, commit, push, deploy).
- **Production code:** unchanged; the temporary mutation was restored byte-exactly and hash-verified.
- **Changed paths:** new `backend/src/modules/booking/__tests__/booking-slot-availability.spec.ts`,
  new `backend/src/modules/booking/__tests__/booking-payment-expiry-listener.spec.ts`,
  `docs/release/COURTZON_RELEASE_PROGRESS.md`.

## 5S. P5-07 — no duplicate accounting postings (idempotency), 2026-10-28

**Operation type:** offline tests only. No production code change, no `.env` read, no DB write/migration/seed,
no Docker, no Git operation, no network/external request.

### 5S.1 Plan criterion, dependencies and scope

| Field | Value |
|---|---|
| Plan item | **P5-07 — "Verify no duplicate accounting postings (idempotency)."** (§11 Phase 5) |
| Phase acceptance link | Phase 5 acceptance requires **no duplicate postings** (§11) |
| Dependencies | None stated; independent of P5-05 (Sandbox) and of **B36** (no fresh-DB/rebuild evidence used) |
| Authorized scope executed | Offline verification of the real posting guard with mocked persistence/engine |
| Scope NOT executed | New DB-writing concurrent inserts; DB constraint re-inspection (read-only `information_schema` evidence from P4-07 is cited, not re-run) |
| Production code changes | **None** (a temporary mutation was used for fail-before proof and restored byte-exactly) |

### 5S.2 The guarantee under test (existing implementation, not assumed)

| Layer | Behaviour | Source |
|---|---|---|
| Application pre-check | `ledgerRepository.hasPosting(source_type, source_id, event_type)` → skip, **no transaction opened** | `accounting-event.listener.ts:896`, `ledger.repository.ts:46` |
| Durable constraint | `ledger_entries.uk_dedup` UNIQUE `(source_type, source_id, event_type, chart_account_id, side)` | verified read-only in **§5J.3** (P4-07) |
| Constraint violation path | `ER_DUP_ENTRY` → rollback, return `false`, **no** `accounting:entry-recorded` | `accounting-event.listener.ts:997-1003` |
| Transactional scope | ledger lines + GL projection share one transaction; rollback removes every partial line | `:963-1006` |
| Posting identity | `(source_type, source_id, event_type)` — **no occurrence ordinal** | Limitation **B35-1** |
| Delivery layer | `processed_events(event_id, subscriber_id)` one handler run per subscriber | P4-06 evidence |

### 5S.3 Evidence matrix (new file, 14 tests)

| # | Scenario | Expected | Result |
|---|---|---|---|
| 1 | Two simultaneous postings, both pass `hasPosting` | exactly one `true` / one `false`, 1 journal, 1 commit, 1 rollback, 1 emit | **PASS** |
| 2 | Four simultaneous duplicates | exactly one journal + one emit; 1 commit / 3 rollbacks | **PASS** |
| 3 | Duplicate write vs GL projection | `projectEntries` called once; `validateOpenPeriod` twice (loser still prepared, never projected) | **PASS** |
| 4 | Repeat call after the winner committed | `false`, **no** new transaction, no second emit | **PASS** |
| 5 | `hasPosting` argument shape | exactly `('booking', 4242, 'booking_card_payment')` | **PASS** |
| 6 | Same source, different event type | both post (payment + refund) | **PASS** |
| 7 | Same event/source type, different source id | both post | **PASS** |
| 8 | Same id/event, different source type | both post | **PASS** |
| 9 | Hard failure then retry | first throws, nothing committed/emitted; retry posts exactly once | **PASS** |
| 10 | Stale pre-check then duplicate insert | `false`, no second journal, 1 rollback | **PASS** |
| 11 | `settlement:paid` delivered twice | `settlement_paid` + `settlement_org_receipt` once each; second delivery skips with **zero** transactions | **PASS** |
| 12 | `payment:gateway-settled` delivered twice | `payment_gateway_settlement` once | **PASS** |
| 13 | Gateway settlement + reversal, each delivered twice | two distinct postings (`…settlement`, `…settlement_reversal`), each once | **PASS** |
| 14 | Settlement event with zero id / zero amount | ignored: no posting, no `hasPosting` call, no throw | **PASS** |

### 5S.4 Commands and actual results

```bash
cd backend
npx vitest run src/modules/financial/__tests__/accounting-duplicate-postings.spec.ts                    # 14/14 PASS
npx vitest run src/modules/financial/__tests__/accounting-duplicate-postings.spec.ts \
               src/modules/financial/__tests__/accounting-posting-idempotency.spec.ts                  # 23/23 PASS
npx vitest run src/modules/financial                                                                    # 375/375 PASS (37 files)
npx tsc --noEmit                                                                                        # exit 0
```

**Mutation proof (scoped, reverted byte-exactly):** disabling the `ER_DUP_ENTRY` idempotent-rollback branch in
`postAccountingEvent` produced **4 failed / 10 passed**; the file was restored from a byte-exact backup and
verified by SHA-256 (`62C2C41724ED97F2324CD054575D5C5D0E9A24C017814A7B9487274EF7E6FCB3`, identical before/after).

### 5S.5 Remaining risks (explicitly not closed by this task)

1. **B35-1 (Medium) — posting identity has no occurrence ordinal.** A *second legitimate* posting of the same
   `(source, event)` (e.g. a later partial refund on the same booking) is skipped. This direction is **under**-posting,
   not duplication; the new "identity scope" tests confirm the guard does not over-skip across event types, source
   ids or source types, but cannot create a distinct key for a genuinely repeated occurrence.
2. **B35-3 (Medium) — handlers log failures without re-driving them.** A transient DB failure leaves the posting
   absent until manual re-delivery; retry works (test 9 / P4-08) but is not automatic.
3. **No new real-concurrency DB test.** Today's race is simulated at the persistence boundary; the durable
   guarantee is the `uk_dedup` UNIQUE key verified read-only in §5J.3. A live duplicate-insert run would require
   DB writes and is **NOT RUN** under this task's constraints.
4. **B38/B39/B40, B5 residuals, B36/B37, B7** unchanged; P5-05 external Sandbox lifecycle remains **DEFERRED**.
5. Settlement/gateway flows were verified at the posting-guard level only — not end-to-end settlement math
   (that is **P5-09**) and not stock/refund reconciliation (**P5-08**).

### 5S.6 Score change

Plan §6: `Overall % = DONE items / 100`. Exactly one item changed to `DONE` (**P5-07**); P5-05 remains
`IN_PROGRESS` and does not count. **49 → 50** DONE items (**49 % → 50 %**), Phase 5 **5/10 → 6/10 (60 %)**.
Denominator unchanged; acceptance criteria not rewritten.

### 5S.7 Compliance confirmation

- **Secrets:** none printed/inspected/committed; no `.env` read.
- **Network/external:** none — all boundaries mocked; no Paymob/provider/SMTP call.
- **Database:** no writes, migrations, seeds or schema changes.
- **Docker / Git:** none (no rebuild, start/stop, commit, push, deploy).
- **Production code:** unchanged; the temporary mutation was restored byte-exactly and hash-verified.
- **Changed paths:** new `backend/src/modules/financial/__tests__/accounting-duplicate-postings.spec.ts`,
  `docs/release/COURTZON_RELEASE_PROGRESS.md`.

## 5T. P5-08 — stock restoration, refunds and reconciliation (2026-10-28)

**Operation type:** offline tests only. No production code change, no `.env` read, no DB write/migration/seed,
no Docker, no Git operation, no network/external request. A temporary source mutation was used for a fail-before
proof and restored byte-exactly.

### 5T.1 Plan criterion, dependencies and scope

| Field | Value |
|---|---|
| Plan item | **P5-08 — "Verify stock restoration, refunds, and reconciliation."** (§11 Phase 5) |
| Phase acceptance link | Phase 5 acceptance requires **no duplicate postings / incorrect settlement balances** and no unexplained duplication (§11) |
| Dependencies | None stated; independent of P5-05 (Sandbox) and **B36** (no fresh-DB evidence used) |
| Authorized scope executed | Offline verification: stock-restore guards + B31 race characterization, refund boundary re-run, reconciliation invariants (previously untested — L-5) |
| NOT executed | DB-writing refund crash-window / group-race / stock-concurrency integration suites (need DB writes); gateway/provider calls; fresh-DB runs |
| Production code / schema | **Unchanged** |

### 5T.2 Stock restoration — verified guards

| # | Scenario | Expected | Result |
|---|---|---|---|
| 1 | Retried `payment:failed` after the order became terminal | one restore only | **PASS** |
| 2 | Order has a paid payment | never restores | **PASS** |
| 3 | Order already `cancelled` / `refunded` | never restores | **PASS** |
| 4 | Order rows missing | no-op | **PASS** |
| 5 | Multi-line order | each line restored once with its ordered quantity/variant | **PASS** |
| 6 | Two **concurrent** `payment:failed` deliveries | exactly one claim → **exactly one restore** | **PASS (fixed §5U)** |
| 7 | Second delivery after the status write | ignored | **PASS** |

**B31 — FIXED (2026-10-28, see §5U).** The previously characterized race (both deliveries passing the guard and
double-restoring) no longer reproduces: the terminal transition is a conditional atomic claim executed in one
transaction with the restore. The pre-fix behaviour is still reproducible by removing the claim gate (mutation
proof: **4 failed / 6 passed**).

### 5T.3 Refunds — verified evidence

| Layer | Evidence | Status |
|---|---|---|
| Refund arithmetic boundaries (over-refund clamp, zero, 2-dp proration, capacity exhaustion, recovered > settled) | `booking-refund-boundaries.spec.ts` **9/9** (re-run now) | **PASS (offline)** |
| Refund crash windows T1/T2/T3, stale intent, unknown state | `hardening-refund-crash-window.integration.spec.ts` (14) — executed in P4-07/P4-08 | **NOT RUN today** (DB writes) |
| Concurrent refunds of one payment → one gateway call | `hardening-group-card-refund-race.integration.spec.ts` (5) — executed earlier | **NOT RUN today** (DB writes) |
| Wallet refund credits once | `hardening-payment-refund.integration.spec.ts` (2) — executed earlier | **NOT RUN today** (DB writes) |
| **B40** partial-refund representation | single-payment partial refund sets `refunded`; no `refunded_amount` / `partially_refunded`; multi-partial only for recurring allocations | **OPEN limitation (unchanged)** |

### 5T.4 Reconciliation — invariants now covered (L-5 closed for the service)

| # | Invariant | Result |
|---|---|---|
| 1 | Gateway reports PAID, local pending → `CRITICAL`, `autoFixable: true`, gateway ref carried in detail | **PASS** |
| 2 | Gateway reports failed **or** unreachable → **no** issue (fail-safe, item still counted) | **PASS** |
| 3 | Paid payment + non-confirmed booking → `WARNING`, not auto-fixable | **PASS** |
| 4 | Wallet deducted without completed payment → `CRITICAL`, manual only | **PASS** |
| 5 | Paid payment with no reference → `WARNING` (orphan) | **PASS** |
| 6 | Confirmed booking without paid payment → `INFO` (COD is normal) | **PASS** |
| 7 | Settled refund credits 1120 by gross and leaves 1100 untouched → no issue | **PASS** |
| 8 | Settled refund booked against clearing → `CRITICAL`, report-only | **PASS** |
| 9 | 2-dp rounding before comparison (no float false positive) | **PASS** |
| 10 | Refunded payment after settlement with **no** settled-refund posting → `CRITICAL` | **PASS** |
| 11 | Gateway-settled tournament payment with no settlement lineage → `CRITICAL` | **PASS** |
| 12 | Counters (`critical/warning/info`) sum to `issuesFound` | **PASS** |
| 13 | `autoFix` acts **only** on auto-fixable issues; report-only financial checks untouched | **PASS** |
| 14 | A failing auto-fix is contained (run completes, `autoFixed = 0`, no `[AUTO-FIXED]` marker) | **PASS** |
| 15 | `dateFrom`/`dateTo` are escaped via `pool.escape`, never interpolated raw | **PASS** |
| 16 | `RECONCILIATION.RUN` audit record carries run counters | **PASS** |

**Scope limits of this evidence:** the service was exercised with a stubbed pool — the SQL itself was **not**
executed against MySQL, so query semantics (joins, series-awareness, `NOW() - INTERVAL 7 DAY`) remain verified only
by source inspection plus the earlier read-only integration mapping tests. Full gateway-settlement totals, fees and
payable reconciliation remain **P5-09**.

### 5T.5 Commands and actual results

```bash
cd backend
npx vitest run src/modules/payment/__tests__/reconciliation-invariants.spec.ts                      # 16/16 PASS
npx vitest run src/modules/marketplace/__tests__/stock-restore-race.spec.ts                         # 7/7 PASS
npx vitest run <both new> checkout-inventory-integrity.spec.ts booking-refund-boundaries.spec.ts     # 41/41 PASS (4 files)
npx vitest run src/modules/payment src/modules/marketplace                                       # 341/341 PASS (35 files)
npx tsc --noEmit                                                                                   # exit 0
```

**Mutation proof (scoped, reverted byte-exactly):** bypassing the settled-refund invariant
(`if (bankCredit === gross && clearingNet === 0) continue;` → `if (true) continue;`) produced **2 failed /
14 passed** in `reconciliation-invariants.spec.ts`; the file was restored from a byte-exact backup and verified by
SHA-256 (`797AC776631FD93F0FEF6F1AE293C1595D43DD1745180296265B2041F377C922`, identical before/after).

### 5T.6 Remaining risks (not closed)

1. **B31 — FIXED (2026-10-28, §5U)** for the automated cancel/failure/cleanup paths; the order-creation/decrement
   statements that precede payment remain non-transactional (pre-existing, unchanged).
2. **B40 (Medium, OPEN)** — no partial-refund representation for single payments; a second partial refund is
   impossible and reporting cannot read the refunded amount.
3. **DB-writing refund/stock integration suites NOT RUN** today (no DB writes), including the real-concurrency
   stock tests executed earlier in P4-04.
4. **Reconciliation SQL not executed** (stubbed pool); gateway totals/fees/payables → **P5-09**.
5. **B38/B39/B5 residuals/B36/B37/B7** unchanged; **P5-05 external Sandbox lifecycle DEFERRED**.

### 5T.7 Score change

Plan §6: `Overall % = DONE items / 100`. Exactly one item changed to `DONE` (**P5-08**); P5-05 stays
`IN_PROGRESS` and does not count. **50 → 51** DONE items (**50 % → 51 %**), Phase 5 **6/10 → 7/10 (70 %)**.
Denominator unchanged; acceptance criteria not rewritten.

### 5T.8 Compliance confirmation

- **Secrets:** none printed/inspected/committed; no `.env` read.
- **Network/external:** none — gateway, pool, audit and services stubbed; no Paymob/provider call.
- **Database:** no writes, migrations, seeds or schema changes.
- **Docker / Git:** none (no rebuild, start/stop, commit, push, deploy).
- **Production code:** unchanged; the temporary mutation was restored byte-exactly and hash-verified.
- **Changed paths:** new `backend/src/modules/payment/__tests__/reconciliation-invariants.spec.ts`,
  new `backend/src/modules/marketplace/__tests__/stock-restore-race.spec.ts`,
  `docs/release/COURTZON_RELEASE_PROGRESS.md`.

## 5U. B31 fix — atomic cancel claim + stock restoration (2026-10-28)

**Operation type:** production fix (2 files) + deterministic mocked tests. No schema change, no migration, no
`.env` read, no DB write, no Docker, no Git operation, no network/provider request.

### 5U.1 Root cause (exact locations)

| # | Location | Defect |
|---|---|---|
| 1 | `marketplace.service.ts::handlePaymentFailed` (was 1317-1350) | Read order status → `_restoreOrderStock` (unguarded read-then-write) → `updateOrderStatus` afterwards. Two overlapping deliveries both read a non-terminal order and both restored inventory. |
| 2 | `marketplace.service.ts::_restoreOrderStock` (was 1272-1292) | Guard (`orderHasPaidPayment`, status check) and restore were separate statements with no lock/claim — a TOCTOU window. |
| 3 | `marketplace.service.ts::_cancelOrdersAfterFailedCheckout` (was 1306-1315) | Restore → unconditional status write, same window. |
| 4 | `marketplace.service.ts::cancelAbandonedOrders` (was 2289-2294) | Restore → unconditional status write; two overlapping cron workers could both restore. |
| 5 | `marketplace.repository.ts::updateOrderStatus` (was 925-934) | Unconditional `UPDATE … WHERE id = ?`; no affected-rows result, so nothing could act as a claim. |
| 6 | `marketplace.service.ts::updateOrderStatus` (was 1144) + sibling branch (was 1181-1186) | Manual cancel/refund restored stock unconditionally after the status write — the same race for two concurrent manual cancels. |

**Impact:** inventory inflation (stock counted twice) → oversell risk, incorrect availability, and duplicate
cancellation side effects (history/events) for the same order.

### 5U.2 Fix (no schema change required)

| File | Change |
|---|---|
| `backend/src/modules/marketplace/infrastructure/repositories/marketplace.repository.ts` | `updateOrderStatus(id, status, reason?, conn?)` now returns `Promise<boolean>` and, for terminal targets only (`cancelled`/`refunded`), appends `AND status NOT IN ('cancelled','refunded')`. The `affectedRows > 0` result **is the claim**. `restoreStock(..., conn?)` and `createOrderStatusHistory(data, conn?)` accept an optional transaction connection (default = pool, so every existing caller is unaffected). |
| `backend/src/modules/marketplace/application/marketplace.service.ts` | New `_cancelOrdersWithStockRestore(orderIds, reason)` runs **one `withTransaction`**: phase 0 paid-payment safety check; phase 1 claims every order (conditional terminal UPDATE, ascending id); phase 2 restores stock only for claimed orders (ascending id, item order) on the same connection; phase 3 writes history on the same connection. `handlePaymentFailed`, `_cancelOrdersAfterFailedCheckout` and `cancelAbandonedOrders` now delegate to it; `handlePaymentFailed`/cleanup emit only when at least one order was claimed. `updateOrderStatus` returns early (`getOrder`) when a terminal transition loses the claim, and the sibling loop skips restore/history when `siblingClaimed === false`. Removed the now-unused `_restoreOrderStock`/`_restoreOrdersStock` read-then-write helpers. |

**Transaction boundaries**
- Begin/commit/rollback: `withTransaction` (existing helper, `database.transaction.ts`).
- Inside: claim UPDATEs + inventory UPDATEs + status-history INSERTs — all on the transaction connection.
- Outside: the paid-payment safety read (`orderHasPaidPayment`, pool), event emission (after the transaction
  returns), and the pre-existing refund/money movement in the manual `updateOrderStatus` path (money first,
  unchanged; refunds are already idempotent).

**Why no schema change is needed:** the order `status` column already distinguishes terminal states; a conditional
UPDATE on it is an atomic, durable claim. No new column/table is required, and there is no dependency on a Redis
lock (which would not survive process crashes).

**Deadlock analysis:** every transaction locks order rows **first, ascending id**, and only then product rows
(ascending id, item order). Two overlapping checkout groups therefore acquire shared order locks in the same
sequence; no order→product→order cycle can form. Concurrent groups sharing products can still wait on the same
product row, but the wait is one-directional (all order locks are already held). If InnoDB nevertheless reports a
deadlock, the transaction rolls back, the listener logs it, and the idempotent retry re-runs safely (claim + restore
are all-or-nothing).

**Behaviour preserved:** sequential retries are still no-ops; orders with a paid payment are never cancelled;
legitimate independent orders and group siblings are each restored exactly once; manual cancel/refund still refunds
before the status claim; the emitted event and status-history shape are unchanged.

### 5U.3 Tests and results

| Test | Proves | Result |
|---|---|---|
| 2 concurrent `payment:failed` (gated interleaving) | one claim → one restore, one emit | **PASS** |
| 4 concurrent duplicates | one restore | **PASS** |
| sequential retry | one restore, one emit | **PASS** |
| two independent orders | each restored once | **PASS** |
| checkout group + concurrent duplicates | one restore per order (2, not 4) | **PASS** |
| crash during restore | transaction rolls back claim + stock; retry restores once | **PASS** |
| paid order | never claimed/cancelled/restored | **PASS** |
| already terminal order | no transaction, no restore, no emit | **PASS** |
| multi-line/variant order | each line restored with its own quantity/variant | **PASS** |
| overlapping `cancelAbandonedOrders` runs | one restore, total `cancelled = 1` | **PASS** |

```bash
cd backend
npx vitest run src/modules/marketplace/__tests__/stock-restore-race.spec.ts     # 10/10 PASS
npx vitest run src/modules/marketplace src/modules/payment                      # 344/344 PASS (35 files)
npx tsc --noEmit                                                                # exit 0
npx vitest run                                                                  # 4055 passed / 8 failed — all 8 pre-existing
```

**Fail-before proof (scoped, reverted byte-exactly):** replacing the claim gate
`if (await repo.updateOrderStatus(id, 'cancelled', reason, conn)) claimed.push(id);` with an unconditional
claim-list push produced **4 failed / 6 passed** in the regression suite; `marketplace.service.ts` was restored from
a byte-exact backup and verified by SHA-256 (`8B82FDD3B257D43D710C38B063BDECDA845AC4F8BA65D72E53FD28F6EF2465E9`,
identical before/after). The 8 full-suite failures are **pre-existing and unrelated**: `proxy-contract.spec.ts`
(**B28**, 2), and date-expired subscription fixtures (**B8** class) in `membership-p2` (1),
`current-subscription-resolution` (2), `view-assignments-status` (3) — none import the marketplace module.

### 5U.4 Remaining risks

1. **No real-MySQL concurrency run** for the new guard (DB writes forbidden in this task). The guarantee rests on
   the conditional UPDATE semantics plus the mocked race/crash tests; the real concurrency suite remains **NOT RUN**.
2. **Order creation + stock decrement** (pre-payment) are still separate autocommit statements — a crash there is
   a pre-existing, documented residual, not part of B31.
3. The manual cancel/refund path still performs the money refund **before** the status claim; a losing concurrent
   request may attempt a refund that is idempotent (guarded by the unique order-refund transaction / paid-payment
   lookup) — no double money movement, but it does log a refund attempt.
4. **B40** (partial refunds), **B38/B39**, **B5**, **B35**, **B36/B37**, **B7** unchanged; **P5-05 external
   Sandbox lifecycle DEFERRED**.

### 5U.5 Score

No checklist item changes: P5-08 was already `DONE` (verification); this task fixes the defect it found. Overall
stays **51/100 (51 %)**, Phase 5 **7/10 (70 %)**.

### 5U.6 Compliance confirmation

- **Secrets:** none printed/inspected/committed; no `.env` read.
- **Network/external:** none.
- **Database:** no writes, migrations, seeds or schema changes.
- **Docker / Git:** none (no rebuild, start/stop, commit, push, deploy).
- **Changed files:** `backend/src/modules/marketplace/infrastructure/repositories/marketplace.repository.ts`,
  `backend/src/modules/marketplace/application/marketplace.service.ts`,
  `backend/src/modules/marketplace/__tests__/stock-restore-race.spec.ts`,
  `backend/src/modules/marketplace/__tests__/checkout-inventory-integrity.spec.ts` (mock now models the claim),
  `backend/src/modules/marketplace/__tests__/multi-seller-checkout.spec.ts` (claim-aware mock + 4-arg assertion),
  `docs/release/COURTZON_RELEASE_PROGRESS.md`.

## 5V. P5-09 — gateway clearing, fees, payables and settlements (2026-10-28)

**Operation type:** read-only review + offline tests. No production code change, no `.env` read, no DB write/
migration/seed, no Docker, no Git operation, no network/provider request.

### 5V.1 Plan criterion and scope

| Field | Value |
|---|---|
| Plan item | **P5-09 — "Verify gateway clearing, fees, payable balances, settlements."** (§11 Phase 5) |
| Phase acceptance link | Phase 5 requires **no incorrect settlement balances** (§11) |
| Dependencies | None stated for P5-09 itself; **B36** only affects fresh-DB evidence (not used) |
| Executed | Offline verification of fee/net math, batch creation/duplicate protection, reversal, and the settlement reconciliation service |
| NOT executed | DB-writing integration suites (`gateway-settlement.integration` 8, `gateway-settlement-reversal.integration` 6), fresh-DB runs, provider calls |
| Production code | **Unchanged** |

### 5V.2 Verified invariants (offline, mocked persistence/transport)

| # | Invariant | Evidence | Result |
|---|---|---|---|
| 1 | `fee = round2(gross·pct/100 + fixed)`, `net = round2(gross − fee)`, so **gross = fee + net** to the cent | `gateway-settlement-fees.spec.ts` | **PASS** |
| 2 | Batch header gross/fee/net equal the Σ of computed line snapshots | `gateway-settlement-create.spec.ts` | **PASS** |
| 3 | One clearing→bank journal per batch, posted **inside** the batch transaction with the same totals | same | **PASS** |
| 4 | Duplicate request: repeated ids deduped; already-linked payment, existing ACTIVE line, and a lost guarded `UPDATE` are all rejected with **no insert and no posting** | same | **PASS** |
| 5 | A failing later line rolls the whole batch back — no partial journal | same | **PASS** |
| 6 | Missing fee configuration is rejected (no silent 0% fee); non-gateway methods and unpaid/zero-amount payments rejected | same + fees spec | **PASS** |
| 7 | Reversal posts the exact inverse from the **stored** batch amounts, once; already-reversed rejected; concurrent linkage change aborts without commit | same | **PASS** |
| 8 | Reconciliation: batch header = Σ ACTIVE lines (gross/fee/net) with 2-dp tolerance | `gateway-settlement-reconciliation.spec.ts` | **PASS** |
| 9 | Reconciliation: transaction_count = ACTIVE lines, active-line ownership, payment↔batch linkage, duplicate ACTIVE ownership | same | **PASS** |
| 10 | Reconciliation: refunded payment never ACTIVE; refunded tournament detached; unsettled-after-draw-lock = WARNING | same | **PASS** |
| 11 | Reconciliation is strictly report-only (`readOnly`, `autoFixAvailable:false`), counters sum, 200-issue cap, audit per discrepancy, audit failure contained | same | **PASS** |

Commands and results:

```bash
cd backend
npx vitest run src/modules/settlement                                    # 104/104 PASS (9 files, post-fix)
npx tsc --noEmit                                                         # exit 0
```

### 5V.3 B42 — mixed-currency settlement batch (FIXED 2026-10-28)

| Field | Detail |
|---|---|
| **File** | `backend/src/modules/settlement/application/gateway-settlement.service.ts` |
| **Root cause** | `create()` built `lines` from any selected payment ids and never checked that they shared a currency. It computed `grossTotal`/`feeTotal`/`netTotal` across **all** lines and stamped the header with `lines[0].currency`; the clearing→bank journal (`:299`) and the later reversal reused that mixed header. |
| **Reachability** | `POST` create accepts an arbitrary `paymentTransactionIds[]` (`gateway-settlement.controller.ts:25-36`) and `listEligible()` returns payments of any currency (`:93-109`). No server-side currency filter existed. |
| **Impact (pre-fix)** | A batch could report `gross 300 EGP` composed of 100 EGP + 200 USD; header, journal, derived payable and reversal were currency-mixed — arithmetically balanced, economically meaningless. |
| **Fix (applied)** | After the per-payment validation loop and **before** totals / any INSERT / any accounting call, `create()` now derives `new Set(lines.map(l => l.currency))` and throws the existing `ConflictError` when more than one currency is present: *“All payment transactions in a gateway settlement must share the same currency (selected: EGP, USD)”*. No conversion, no schema change. The transaction is rolled back by the existing `catch` — no partial batch, line or journal. |
| **Fail-before proof** | Removing the guard (`if (currencies.length > 1)` → `if (false)`) produced **2 failed / 19 passed** (both mixed-currency tests); the file was restored byte-exactly, SHA-256 `57B2F3AB2207CABD6E533AE4B65AC575273A5DE45DEA43E630DBF7A0A2CF179F`. |
| **Regression tests** | `gateway-settlement-create.spec.ts` → *“P5-09 / B42 — single-currency settlement guard”*: mixed EGP/USD rejected before persistence/accounting; rejected regardless of order; single-currency EGP+EGP and USD+USD still create normally with correct header/journal. |

### 5V.4 Fee-boundary decision (no behaviour change)

`payment_methods.processing_fee_pct` is `decimal(5,2)` and `processing_fee_fixed` is `decimal(12,2)`; the baseline
and seeds define **no** check constraint or documented invariant that `fee < gross`, and seeded values are benign
(card = 2.5% + 1.00). A small gross with a fixed fee (or a misconfigured pct > 100) can therefore produce
`net <= 0`; this is **not established as invalid** by existing business rules. Per the task's rule, **no new
restriction was added** and behaviour is unchanged. The boundary stays recorded as an open configuration risk
(characterized in `gateway-settlement-fees.spec.ts`): a future guard would be `if (fee >= gross) throw ConflictError`
in `create()`, plus the same guard in `listEligible()` surfacing.

### 5V.5 Other residuals and status

1. **Fee ≥ gross is unguarded and was deliberately left unchanged** (see §5V.4): no existing rule establishes it as
   invalid. Characterized in `gateway-settlement-fees.spec.ts`; a future guard would be `fee >= gross` rejection.
2. **Real-DB settlement integration suites were NOT RUN** (no DB writes): the actual `FOR UPDATE` locking,
   `uk_gst_active_payment` unique key and rollback behaviour are verified only by source inspection + mocked tests.
3. **Payable balances** were verified only indirectly: the settlement posting (`Dr 2202/1161 / Cr 1120`) and the
   org-side receipt posting are covered by the P4-07 mapping audit; no new payable-balance computation test was
   added here.
4. **B38/B39/B40/B5/B35/B36/B37/B7** unchanged; **P5-05 external Sandbox lifecycle DEFERRED**.

### 5V.6 Status and score

**P5-09 = `DONE`** (2026-10-28). Verification is complete and the only defect it found (**B42**) is fixed with
deterministic offline tests. Explicit limitations carried forward: the DB-writing settlement integration suites are
**NOT RUN**, payable balances are evidenced indirectly through the P4-07 posting audit, and the fee ≥ gross
configuration boundary remains an accepted, unguarded risk (no rule makes such a settlement invalid).

Checklist arithmetic (plan §6): one item moved to `DONE` — **51 → 52** DONE items, **51 % → 52 %**; Phase 5
**7/10 → 8/10 (80 %)**. Denominator unchanged (100). Phase 5 acceptance is still **NOT MET** because P5-05's
external Sandbox lifecycle is **DEFERRED** and **P5-10** is `TODO`.

### 5V.7 Compliance confirmation

- **Secrets:** none printed/inspected/committed; no `.env` read.
- **Network/external:** none.
- **Database:** no writes, migrations, seeds or schema changes.
- **Docker / Git:** none.
- **Changed paths:** new `backend/src/modules/settlement/__tests__/gateway-settlement-fees.spec.ts`,
  new `backend/src/modules/settlement/__tests__/gateway-settlement-create.spec.ts`,
  new `backend/src/modules/settlement/__tests__/gateway-settlement-reconciliation.spec.ts`,
  `backend/src/modules/settlement/application/gateway-settlement.service.ts` (B42 guard),
  `docs/release/COURTZON_RELEASE_PROGRESS.md`.

## 5W. P5-10 — Phase 5 evidence ledger: mocked vs Sandbox vs not-run (2026-10-28)

**Operation type:** documentation/evidence only. No production code, schema, data, `.env`, network, Docker or Git
operation. Every number below was re-executed or re-read in this task; nothing is inferred from memory.

### 5W.1 Evidence classes (used consistently below)

| Class | Meaning | May be called "verified"? |
|---|---|---|
| **A** | Automated **offline** test — real implementation with mocked/stubbed persistence; no DB write, no network | Yes — as *offline/mocked* evidence only |
| **S** | Source inspection / static analysis (including read-only `information_schema` checks from earlier tasks) | Yes — as *static* evidence only |
| **I** | Integration test executed in an **earlier** session against the real local `courtzon_v3` MySQL; recorded result, **not re-executed** under the current no-write constraint | Yes — as *previously executed* evidence, clearly dated |
| **U** | **User-confirmed** external behaviour on Hostinger; not independently observed by the assistant | Only as *user-confirmed*; never as independently verified |
| **X** | **Independently executed external** Sandbox transaction by the assistant | **None in Phase 5** |
| **N** | NOT RUN / DEFERRED (DB-writing integration, container suites, fresh-DB, provider calls) | **Never** — reported as blocked/deferred, never `PASS` |

Rule applied throughout: **A ≠ X** and **U ≠ X**; mocks never upgrade to Sandbox, and user confirmation never
upgrades to independent verification.

### 5W.2 Phase 5 evidence per checklist item

| Item | Executed evidence (class) | Exact result | External/Sandbox status |
|---|---|---|---|
| **P5-01** lifecycle map + matrix | **S** (12 flows, 45-row matrix) + **A** (payment unit suite) | matrix in §5N.5; payment suite re-runs green (100/100 in P5-07/§5S runs) | none required |
| **P5-02** webhook HMAC ± | **A** — `paymob-webhook-hmac.spec.ts`, `webhook-signature-handling.spec.ts`, `payment-webhook-controller.spec.ts` | **65/65** (recorded §5O); HMAC construction pinned to the 20/23-field implementation, fail-closed rejections, 401 with no state change | provider field order **not** confirmed by Paymob — **DEFERRED (B7)** |
| **P5-03** gateway failure/timeout/idempotency | **A** — `gateway-failure-idempotency`, `webhook-replay-ordering`, `payment-routes-authorization` | **52/52** (recorded §5P); **B38/B39 reproduced**, characterised, **not fixed** | no provider call |
| **P5-04** Sandbox configuration safety | **U** (Test-mode dashboard, Test-labelled Public/Secret keys, integration `5663993`, successful Hostinger test) + **A** (`paymob-sandbox-config` **6/6**) + **S** (fixed host + allowlist, fail-closed factory, test-safe health checks) | `DONE` **limited** — §5Q | **No X.** Credential scope, API-key label and HMAC availability remain unverified; `PAYMOB_SANDBOX=true` is not proof of scope |
| **P5-05** Sandbox lifecycle | **A** — `paymob-sandbox-lifecycle.spec.ts` (**15/15**, fully stubbed `fetch`, every URL pinned to `https://accept.paymob.com`) | offline lifecycle: intention → checkout URL → webhook HMAC → status → refund → refund-state recovery | **External lifecycle DEFERRED** — real charge/3DS/webhook delivery/provider refund timing **never executed** |
| **P5-06** duplicate booking slot protection | **A** — `booking-slot-availability` (8) + `booking-payment-expiry-listener` (10) + **I** — P4-03 real `Promise.all` concurrency **16/16** (2026-10-27) | 18/18 offline; matrix #21 closed; SQL guard/claim contract pinned | DB-writing concurrency **not re-run** (N) |
| **P5-07** no duplicate accounting postings | **A** — `accounting-duplicate-postings` (**14/14**) + `accounting-posting-idempotency` (9) + **S** (`ledger_entries.uk_dedup` read-only, §5J) | concurrent duplicate race → one journal/one emit; identity scope; retry; settlement event duplicates | durable guarantee rests on the DB unique key (**S**), not a live duplicate-insert run |
| **P5-08** stock restoration / refunds / reconciliation | **A** — `reconciliation-invariants` (16) + `stock-restore-race` (10) + `checkout-inventory-integrity` (9) + `booking-refund-boundaries` (9) + **I** — P4-04 real stock concurrency 3/3, P4-07 refund integration 27/27 (earlier) | 26/26 current P5-08 files (44/44 with the two P4 suites); **B31 FIXED** (§5U, 10/10 regression) | DB-writing refund/stock suites **NOT RUN** today (N) |
| **P5-09** clearing/fees/payables/settlements | **A** — `gateway-settlement-fees` (14) + `gateway-settlement-create` (21) + `gateway-settlement-reconciliation` (15) + **S** (fee columns/constraints, posting model) | **50/50**; **B42 FIXED** (§5V.3, fail-before 2/19) | `gateway-settlement.integration` (8) and `-reversal.integration` (6) **NOT RUN** (N); payable balances evidenced via the P4-07 posting audit, not a live computation |
| **P5-10** evidence classification (this ledger) | **S** + **A** aggregates re-executed | see §5W.4 | n/a |

**Aggregate executed today (all Phase 5 offline spec files):**

```bash
cd backend
npx vitest run <16 Phase 5 spec files>       # 16 files, 246/246 PASS
npx vitest run src/modules/settlement        # 104/104 PASS (9 files)
npx tsc --noEmit                             # exit 0
npx vitest run                               # 4105 passed / 8 failed (4 pre-existing files)
```

The 8 full-suite failures are unrelated and unchanged: `proxy-contract.spec.ts` (**B28**, 2) and date-expired
subscription fixtures (**B8** class) in `membership-p2` (1), `current-subscription-resolution` (2),
`view-assignments-status` (3). Non-integration spec files in the backend: **335**.

### 5W.3 External evidence ledger — Sandbox vs user-confirmed (strict separation)

| Claim | Class | Detail / limitation |
|---|---|---|
| Paymob dashboard is in **Test mode** | **U** | User-provided screenshots; not inspected by the assistant |
| Public Key + Secret Key labelled **Test** | **U** | Same |
| Integration ID `5663993` exists and matches the project default | **U** (presence) + **S** (repo docs/tests) | Value appears in `docs/payment/paymob.md`, `.env.example`, a test fixture |
| A Paymob test **succeeded on Hostinger** | **U** | No request/response, log, transaction id or screenshot of the result was provided; **cannot** be independently verified |
| API Key is test-scoped | **Not established** | The API Key was **not** labelled Test in the supplied screenshot |
| HMAC secret is available/configured | **Not established** | HMAC was not visible on the displayed screen; webhook verification fails closed without it |
| Assistant executed any Paymob/Sandbox call | **No (X = 0)** | Every Phase 5 test stubs `fetch`; no external request was made in any task |
| Real Sandbox lifecycle (charge, 3DS, webhook delivery, refund) | **DEFERRED** | Requires authorised external calls with credentials; **not** covered by U or A evidence |
| Fresh-DB / rebuilt-environment evidence | **BLOCKED** | **B36** (baseline/entrypoint convergence) unresolved |

### 5W.4 Unresolved risks carried in the Phase 5 record

| Risk | State | Impact |
|---|---|---|
| **B7 / P5-05 external** | **DEFERRED** | Real provider behaviour, credential scope, webhook reachability and HMAC field order remain unverified |
| **B38** duplicate-charge window | **OPEN (characterised)** | Gateway called before the local row; concurrent same-key requests can double-charge |
| **B39** webhook replay ordering | **OPEN (characterised)** | Replay key written before processing → failed processing suppresses retries |
| **B40** partial refunds | **OPEN (limitation)** | Single-payment partial refund closes the payment; no `refunded_amount` |
| **B5** security negatives | **PARTIAL** | Timing-safe HMAC comparison, upload magic-byte, CORS/header and brute-force tests still missing |
| **B35-1 / B35-3** | **OPEN (characterised)** | No occurrence ordinal in posting identity; accounting handlers do not auto-retry |
| **B36** baseline convergence | **OPEN (Critical, release blocker for fresh deploy/DR)** | Baseline missing tables/columns; entrypoint stamps the chain on a fresh DB |
| **B37** endpoint/schema mismatches | **OPEN (High)** | Org payment settings, mobile push, resource maintenance reference non-existent columns |
| **fee ≥ gross** | **ACCEPTED RISK (unfixed by decision)** | No rule/constraint invalidates it (§5V.4); a misconfigured fee can produce `net ≤ 0` |
| DB-writing payment/refund/settlement integration suites | **NOT RUN** | Real locks, rollbacks and unique-key races verified only by source/mocks (or earlier dated runs) |
| 32 Testcontainers suites | **BLOCKED** | Violate the no-new-container/DB rule; not executed |

### 5W.5 Consistency checks actually performed

1. **Numbers:** the 246/246, 104/104, `tsc` exit 0 and 4105/8 figures were produced by commands in this task, not copied.
2. **No status inflation:** `DONE` items rely on executed evidence; P5-04 is explicitly `DONE (limited)` on **U**
   evidence; P5-05 remains `IN_PROGRESS`; no `DEFERRED`/`NOT RUN` item is counted as `DONE`.
3. **No mocked-as-Sandbox claim:** the only Paymob "success" in this record is labelled **U**; the assistant has
   executed **zero** provider calls.
4. **Plan arithmetic:** 100-item denominator unchanged; exactly one item (P5-10) moved to `DONE` → **52 → 53**
   items (**52 % → 53 %**), Phase 5 **8/10 → 9/10 (90 %)**; dashboard columns sum to 53
   (10+10+10+10+9+2+1+1).
5. **Phase 5 acceptance:** still **NOT MET** — plan rule 4.5 states unit tests and mocks do not replace
   integration/Sandbox/real-UI testing, and P5-05's external lifecycle is deferred. No production-readiness claim.

### 5W.6 Compliance confirmation

- **Secrets:** none printed/inspected/committed; no `.env` read.
- **Network/external:** **none** — the aggregate suite is fully mocked; the only external claim is user-confirmed (U).
- **Database:** no writes, migrations, seeds or schema changes.
- **Docker / Git:** none.
- **Changed paths:** `docs/release/COURTZON_RELEASE_PROGRESS.md` only.

## 18. Session handoff (resume here)

> **Partially superseded (2026-11-03).** This is the 2026-10-28 pause record, kept for history. Its statement that
> "P6-04…P6-10 not started" is **wrong for the current tree**: §8 (authoritative) records **P6-04, P6-05 and P6-08 as
> `IN_PROGRESS`** and P6-06/P6-07/P6-09/P6-10 as `TODO`; the A6–A8 specs are authored but not executed. Status,
> percentages and blockers are always read from the checklists above and from §25, never from this paragraph.

**State at pause (2026-10-28):** **Phase 3 DONE (10/10)**; **Phase 4 DONE (10/10, audit acceptance met —
B36/B37 open)**; **Phase 5 9/10 (90 %), acceptance NOT MET** — P5-04 `DONE` on limited, user-confirmed evidence
(§5Q); P5-05 **IN_PROGRESS**, external Sandbox lifecycle **DEFERRED** (still OPEN as of 2026-11-03, §25);
P5-06…P5-10 `DONE` (§5R–§5W; **B31** and **B42** fixed); **Phase 6 3/10 (30 %)** — P6-01, **P6-02** (matrix:
`docs/release/E2E_SCENARIO_MATRIX.md`), P6-03 `DONE`; P6-04/P6-05/P6-08 `IN_PROGRESS` and P6-06/P6-07/P6-09/P6-10
`TODO` per §8 (the earlier "not started" wording was corrected 2026-11-03); overall **54/100 (54 %)**. Next plan item
is **P6-04**, gated by the unresolved Phase 5 acceptance (P5-05 OPEN/DEFERRED — continuation only under deviation
**D-01**, §25) and by execution prerequisites (running stack, DB-write approval, A6–A8 execution).
Phase 2 remains closed with its deferrals (**AR-2** Alpine/Docker → Phase 9, **B13** backend production
transitives, **B14** frontend dev-only advisories). Frontend suite is fully green (**1414/1414**, 144/144
files), `tsc -b --force` clean, `react-hooks/rules-of-hooks` **0**, lint gate **PASS** (711 files / 3,377
findings, baseline untouched).

**P5-03 result to carry forward (gateway/idempotency — do not misread as fixed):**
1. **B38 remains OPEN.** The unit test proves the current flow can call the gateway twice for one idempotency
   key before either local row is inserted. Do not claim a fix; a reservation/pre-insert state or provider
   idempotency is required (P5-08/hardening).
2. **B39 remains OPEN.** The replay key is written before processing; a failed processing suppresses retries for
   24 h. A correct fix (mark-after-success or `SET NX` + delete-on-failure) must be designed/reviewed separately.
3. Payment-route guards are now pinned by tests: webhook public; charge/confirm/status/refund/transactions/
   sync/expire/recover/health/reconciliation/production-readiness require authentication + the permission keys
   in `payment.routes.ts`. Do not weaken or “broaden” these guards without updating the matrix.
4. Gateway failure/timeout creates no local row; a gateway success followed by a local insert failure leaves an
   un-compensated gateway charge (current behaviour, evidence for B38).
5. **P5-04 is closed on limited evidence (§5Q)** — user-confirmed Test-mode dashboard, Test-labelled
   Public/Secret keys, success on Hostinger — but credential scope and HMAC availability are still unverified and
   no lifecycle beyond that single test was observed. **P5-05 offline suite is done; the external Sandbox
   lifecycle is DEFERRED** (needs authorised external calls). **B36** is still required before fresh-DB/rebuild
   evidence. **B40** belongs to P5-07/P5-08.

**P5-02 result to carry forward (webhook HMAC — read before P5-03+):**
1. Signature construction is now pinned by tests: Intention = **20** values, Accept = **23** values, in the
   implementation’s exact order, `?? ''`, joined without separators, HMAC-SHA512 hex. A P5-01 note said
   “Accept 22” — corrected to 23 in this document; the tests follow the code, not the old note.
2. `verifyWebhook` must stay fail-closed: invalid/empty/truncated/non-string signatures return `false` and never
   throw. **B41** (null-signature TypeError) is fixed; do not remove the normalization.
3. Invalid signature must produce **HTTP 401** and no repository read/payment event/audit success — covered by
   `webhook-signature-handling.spec.ts` + `payment-webhook-controller.spec.ts`.
4. Do not weaken the fixtures into real credentials; keep the fake unit-test secret.
5. **B5 is only partially resolved:** timing-safe comparison remains unimplemented (tests-only decision), and
   upload/CORS/brute-force/rate-limit negatives are still open.
6. Still unverified externally: Paymob Sandbox delivery and field order (**B7/P5-04**), fresh-DB (**B36**).
   **B38/B39/B40** are untouched (P5-03/P5-07/P5-08).

**P5-01 result to carry forward (payment lifecycle — read before P5-02+):**
1. The authoritative map/matrix is **§5N** (12 flows, 45 scenarios). Use it to decide whether a scenario is
   `EXISTS`, `EXTEND`, `MISSING` or `BLOCKED`; do not re-infer states from memory.
2. **B38 (High):** gateway charge happens before the local row and Paymob `special_reference` includes
   `Date.now()`; concurrent same-key requests can double-charge. Owned by **P5-03/P5-08** — do not “fix” it
   inside P5-02.
3. **B39 (Medium):** webhook replay is marked in Redis before processing; a processing failure blocks retries
   for 24 h. Owned by **P5-03**.
4. **B40 (Medium):** single-payment partial refunds close the payment (`refunded`) and there is no refunded
   amount/partial state; multi-partial exists only for recurring allocations. Owned by **P5-07/P5-08**;
   a schema change may be required (do not implement without authorization).
5. **B5 / P5-02:** no `PaymobGateway.verifyWebhook` tests exist and every integration test mocks it true; the
   comparator is `===`. P5-02 is unit-level (both payload shapes, invalid/missing secret, 401 with no state).
6. **B7/P5-04:** P5-04 is now recorded on **limited, user-confirmed** evidence (§5Q) — Test-mode dashboard,
   Test-labelled Public/Secret keys, successful Hostinger test — but **no Sandbox call was made by the
   assistant**, credential scope/HMAC remain unverified, and the **external P5-05 lifecycle is DEFERRED**.
7. **B36** remains a hard prerequisite: do not treat fresh-DB/rebuilt-environment payment verification as
   evidence until baseline convergence is fixed (authorized task + Phase 9).

**P4-10 result to carry forward (evidence package — read before Phase 5):**
1. The authoritative Phase 4 evidence is **§5M** (10-row summary + 36-row matrix). Do not re-derive counts from
   memory; the per-task records are §5D–§5L and §17D–§17K.
2. **B36 (Critical) is a release blocker for fresh deploys/DR:** an entrypoint/CI convergence fix is still required
   before any rebuild/deploy verification (authorized task + Phase 9). Baseline regeneration appears to have landed
   in `700bfe91` (329 tables, `payment_allocations` present) — see the dated **B36 update** in §14; only the
   `entrypoint` stamping behaviour and fresh-DB convergence remain unproven.
3. **B37 (High) is a release blocker for three endpoints:** org payment settings, mobile push, resource
   maintenance; code-only fixes with schema-backed tests, plus removal/alignment of the dead HR/`activities`
   code. Do not “fix” by adding migration columns — the correct columns already exist.
4. **Do not claim release readiness from Phase 4 completion.** Phase 4 acceptance covers audit/documentation;
   external/Sandbox evidence, container suites, fresh-DB convergence and production schema remain unverified.
5. Reconciliation decisions are **D-1** (P4-03 count corrected to 336/336; the 333 figure was a doc typo, with
   the uncertainty disclosed) and **D-2** (backfilled P4-04/P4-05 audit rows). Keep §5M aligned if later
   corrections are made.

**P4-09 result to carry forward (schema — read before any deploy or rebuild):**
1. **B36 (Critical):** the baseline is stale (missing `payment_allocations` + 45 columns) and
   `docker-entrypoint.sh` stamps the migration chain as applied on a fresh DB. Do **not** treat a fresh
   baseline-only import as equivalent to the migrated DB until the baseline is regenerated from the full chain
   (authorized task) and the entrypoint/CI convergence check is fixed. The current running DB is migrated.
2. **B37 (High):** `org-portal.controller.ts` payment settings (GET/PUT), `mobile.controller.ts` push
   register/list and `resource.repository.ts` maintenance CRUD reference columns that do not exist; dead code in
   `hr.repository.ts` (departments) and the `activities` command. Fix code-only, with schema-backed tests.
3. **No invented reachable tables** and **no runtime DDL**; all table/column references otherwise resolve to
   baseline ∪ migrations ∪ live. Do not add a migration to "solve" B37 — the correct columns already exist.
4. **Do not clean up** the B35 legacy mapping rows without an authorized seed/migration change; they are
   seed/migration-backed (113/117 + seed 005) and ignored by the engine.
5. **Evidence limit:** migration `migration_history` hashes do not prove the DB matches the repo (179/210 drift,
   201/211 edited after apply, `103b_coa_cleanup.sql` missing). Only a controlled rebuild in Phase 9 can close
   that gap.
6. Reusable read-only audit artefacts: baseline↔live diff (0 missing baseline objects; 45 extra live columns),
   `migration_history` comparison (211 rows), static table-reference scan (735 files, 349 refs).

**P4-08 result to carry forward (coverage — do not regress):**
1. The gap matrix is **§5K** (34 rules). Only 23 of those rules were unprotected; 5 gaps were closed with
   tests, 3 are routed to later phases (B5→P5-02, B8→P7-02, B28→P7-02/P7-09), 4 are documented limitations.
2. Period handling is now covered: an org's own closed period must reject posting (never fall back to an open
   platform period), platform postings never read org periods, and a missing period is a hard error
   (`gl-period-lock.spec.ts`).
3. Booking refund arithmetic boundaries are pinned (over-refund clamp, zero, proration rounding, capacity
   exhaustion, recovered > settled) in `booking-refund-boundaries.spec.ts`.
4. B35-1/B35-2/B35-3 are **characterized, not fixed**: occurrence identity, recovery projection vs posting
   result, handler failure without replay. Do not "fix" one without the others — they are the same design
   decision (occurrence-level identity + durable posting retry, both schema/bus changes).
5. Keep the suites green: `gl-period-lock` (9), `booking-refund-boundaries` (9),
   `accounting-posting-idempotency` (9), `booking-settlement-unification` (9).

**P4-07 result to carry forward (accounting invariants — do not regress):**
1. `postAccountingEvent` returns **`boolean`** (`true` = this call wrote the journal; `false` = `hasPosting`
   skip or `ER_DUP_ENTRY`). Never revert it to `void`.
2. Booking-refund recovery counters (`coach_recovered_amount`, `org_recovered_amount`) must only advance when
   the recovery posting returned `true` — a counter without a journal entry is the B34 defect.
3. Posting identity is `(source_type, source_id, event_type)`; the durable guard is
   `ledger_entries.uk_dedup` UNIQUE over `(source_type, source_id, event_type, chart_account_id, side)`.
   `hasPosting` is only a pre-check outside the transaction — do not present it as concurrency proof.
4. Refunds/reversals must stay exact chart-account inversions of the payment (same accounts, opposite sides);
   settled refunds pay **1120**, never **1100**; gateway settlement is Dr 1120 + 5210 / Cr 1100; settlement
   payout is Dr 2202 / Cr 1120; `settlement_paid_reversal` intentionally targets the legacy 2200.
5. Keep the new suites green: `accounting-ledger-invariants.spec.ts` (25),
   `accounting-posting-idempotency.spec.ts` (6), `accounting-mapping-integrity.integration.spec.ts` (31,
   read-only against 127.0.0.1:3307).
6. **B35 residuals:** no occurrence ordinal in the posting identity (multi-partial single-booking refunds /
   repeated offset collections would drop a journal); `booking-settlement` offset counter updates ignore the
   boolean; accounting handlers log failures instead of re-driving them; legacy stale mapping rows
   (`org_payable` 2200 / `receivable_from_org` 1160) still present; period-lock not re-tested.

**Next command set (P5-04 recorded DONE-limited in §5Q; P5-05 external lifecycle DEFERRED — do not execute
provider calls without explicit authorisation):**

```bash
cd backend
# re-validate the retained payment/gateway evidence locally (no provider/DB writes)
npx vitest run src/modules/payment src/shared/services/gateway
npx tsc -p tsconfig.json --noEmit
```

P5-04 was a **configuration/approval confirmation** and, per the user's decision, is recorded on limited
user-confirmed evidence (§5Q). P5-05's offline lifecycle suite is complete; its **external** lifecycle
(real charge/3DS/webhook/refund) remains **DEFERRED** and must not be executed without explicit authorisation.
Do not claim P5-06…P5-10 until P5-05 is either externally executed or the limitation is explicitly accepted.

**P4-06 result to carry forward (event boundaries — do not regress):**
1. After-commit hooks are **ALS-scoped per transaction** (`database.transaction.ts`); never reintroduce a
   module-global hook array — it lets one commit publish another transaction's events (phantom events).
2. Outside a transaction `onAfterCommit` runs immediately; do not buffer events into a queue nobody flushes.
3. Event publication is durable only through `published_events` on the caller's transaction connection; the
   outbox poller (5 s) is the recovery path. Do not emit before the domain write commits.
4. Delivery is **at-least-once**: subscriber dedupe relies on `processed_events(event_id, subscriber_id)`;
   handlers must remain idempotent (no exactly-once claim).
5. **B33 residuals:** 255/366 emits unawaited, no durable event DLQ, cursor-init startup race, no socket replay
   on reconnect (refetch reconcile only).

**P4-05 result to carry forward (notification reliability — do not regress):**
1. Provider `success:false` **must throw** — never treat it as delivered.
2. DLQ is written only on terminal failure (`attempts >= max_retries`), after `attempts` is incremented on
   `failed`. Do not restore the old success-path DLQ block.
3. Dead-letter replay must **enqueue** `process_notification` and restore the DLQ row if enqueue fails; the
   claim is the guarded `DELETE` (`affectedRows`).
4. Keep `findDeliveredDelivery` duplicate suppression; a fully atomic guard needs a unique key (B32).
5. Digest payload must stay `{userId, categorySlug, eventName, windowId, count}` (worker contract).
6. **B32 residuals:** digest duplication (no window claim), unregistered `retry_failed_deliveries`, failover
   chain is channel expansion (not a failure cascade), concurrent duplicate sends.
7. **B8:** 3 pre-existing date-expired subscription/membership fixtures still fail — do not "fix" by weakening
   assertions; replace dates in P7-02.

**P4-04 result to carry forward (marketplace inventory — do not regress):**
1. Stock is decremented with the conditional `UPDATE … WHERE quantity >= ?`; never replace it with a
   read-then-write. Real concurrency evidence: `marketplace-stock-concurrency.integration.spec.ts`.
2. A failed checkout restores stock **once** and cancels the orders (`_cancelOrdersAfterFailedCheckout`);
   never restore stock in an inner try/catch branch plus the outer catch.
3. On a part-way decrement failure restore only `decrementedItems` (reverse) — never the whole order.
4. `_restoreOrderStock` skips `cancelled`/`refunded` (and paid) orders; `handlePaymentFailed` ignores
   terminal orders. Keep both guards (duplicate events are delivered).
5. **B26 closed:** seller must have `exists && effectiveStatus === 'active'`; do not weaken.
6. **B31 residuals:** order creation + stock decrement are not one transaction; concurrent cancels/cleanup
   workers can double-restore; `reserved_quantity` is unused.

**P4-03 result to carry forward (booking concurrency — do not regress):**
1. Lock owners are **per-acquisition UUID tokens** via `createLockOwner()`; never reintroduce
   `user:<id>` / `tournament:<user>:<match>` / `scheduling:<user>:<ts>` tokens (a stale release would
   delete a newer lock). Guards: `lock-owner-wiring.spec.ts`.
2. The Redis lock is only an optimisation. The authoritative guard is
   `SELECT id FROM resources … FOR UPDATE` + overlap count inside the booking transaction; the status-blind
   unique slot keys are intentionally absent (migration 140) — do not re-add them.
3. Lock TTLs: 15 s create / 10 min prepare; no renewal. Do not shorten the prepare TTL without re-checking
   the confirm path; the confirm transaction re-validates availability.
4. Real concurrency evidence must stay green:
   `booking.concurrency.service.integration.spec.ts` + `booking.concurrency.integration.spec.ts`
   (`npx vitest run --config vitest.integration.config.ts …`, persistent DB + Redis). Unit tests alone are
   not accepted as concurrency proof.
5. **B30 residuals:** prepare pre-check outside a transaction, no renewal, recurring multi-resource deadlock
   window (fails safe, retryable).

**P4-02 result to carry forward (security fixes — do not regress):**
1. `MarketplaceService.getOrderForUser` fallback is **buyer-only**; never re-open an unfiltered order read
   (IDOR; coaches, org/shop admins and platform finance/audit roles hold `marketplace.order.view`). Test: `order-access-isolation.spec.ts`.
2. `AuthService.logout` resolves the owner from the refresh session before `revokeAllForUser`; `/auth/logout`
   is a public route and never carries `request.userId`. Test: `logout-all-devices.spec.ts`.
3. Finance/accounting page gates now use the **canonical route keys** (`financial.view`, `reports.view`,
   `sidebar.accounting`) — do not reintroduce `sidebar.finance-*` / `accounting.dashboard` as page gates
   without re-running the grant audit.
4. **B24 residual is nav-only** (master-admin has no `sidebar.*` keys; finance-manager accounting nav hidden;
   ops/org-admin/accountant settlement menu links absent). No data exposure.
5. Authoritative grants for the audit came from a **read-only** query against Docker `courtzon_v3`
   (`§5E.4`); re-use that path, never infer grants from `role-permission-templates.mjs`.
6. **B28**: `src/tests/proxy-contract.spec.ts` fails on frontend **test fixtures** (`/demo`, `/protected`,
   `/broken`) — pre-existing, do not “fix” by weakening the proxy guard.

**P4-01 result to carry forward:** the inventory is **§5D** — 45 rules / 8 areas, **308** unit spec files /
**3,740** unit tests / **163** integration specs, per-rule source→test→gap mapping, B24 route/page/nav table,
and a ranked gap list. Remaining gaps: **B5** webhook HMAC negative path (mocked today), **B26**
seller-subscription checkout rejection, upload/CORS negatives, brute-force (0 tests), **B27** notification
failover/DLQ (0 refs). Do **not** treat these as tested.

**P3-10 result to carry forward:** the access-path matrix is **§5C** (22 rows). It found a real regression:
the card-payment fallback poller was dead in the subscription modal and both registration pages after the
P3-06 purity fix; it is fixed with `pollingPaymentId` state and covered by a behavioural test plus a
source guard. **Do not** gate payment pollers on `paymentInfo?.paymentId` — `paymentInfo` is cleared before
polling. Payment verification is **mocked-component only**; a real Paymob Sandbox completion belongs to Phase 5
(P5-04 recorded DONE-limited in §5Q; P5-05 external lifecycle **DEFERRED**).

**Phase 3 invariants to preserve:** permission gate **after every hook** + `enabled: canView && …` on every
query; `rules-of-hooks` 0; `refs`/`static-components` 0; lint baseline unchanged (`npm run lint:baseline`
only as a reviewed policy change); regression map in §5B, access matrix in §5C.

**P3-08 result to carry forward:** both trees are already `strict` (TS 6 default on the frontend,
explicit on the backend) with **0** baseline errors. Do **not** describe the frontend as non-strict.
The staged plan is F0/B0 prerequisites → F1/B1 small flags → B2 unused → F3/B3 `exactOptionalPropertyTypes`
→ F4/B4 `noUncheckedIndexedAccess` → defer F5/B5 `noPropertyAccessFromIndexSignature`. Fix **B19**
(frontend `tsc --noEmit` is a no-op; use `tsc -b`) and **B20** (pin `strict`) before enabling anything.
Re-verified after the power interruption: every recorded count reproduced exactly; the only additions are
**B21** (3,163 explicit `any` — 2,594 source / 569 tests — plus no type-aware ESLint, so strictness stages
are necessary but not sufficient) and **B22** (`@dnd-kit` `.d.ts` blocks `skipLibCheck: false` on the
frontend only; backend is already clean at 0).

**Audit baselines (unchanged):** frontend prod **0** / full **10**; backend prod **6** / full **20**.
Do not “fix” B13/B14 inside Phase 4 without a scoped, authorized task.

**Working-tree note:** all changes remain uncommitted (no commit/push authorized). Do not reset or
discard the working tree; release docs under `docs/release/` are untracked but authoritative. Docker
images were **not** rebuilt — running containers still serve the pre-upgrade frontend/backend build
until Phase 9 (or an authorized rebuild).

**Read before continuing:** AGENTS.md, COURTZON_RELEASE_READINESS_PLAN.md, this file,
DEPENDENCY_COMPATIBILITY_MATRIX.md (§10–§12), INTEGRATION_SAFETY_ASSESSMENT.md.

---

## 19. B36-B2-2 execution record (2026-10-29)

**Readiness unchanged: overall 54/100. B36 remains OPEN** — fresh-Compose/DR is still
blocked because `backend/docker-entrypoint.sh` replays all 210 migrations over a
baseline-hydrated database. This section records work done; it does not close B36.

### 19.1 Static audit (B36-B2-2-1A, read-only)

- **The 210-file chain is not self-contained.** It needs 38 base tables that no current
  migration creates (e.g. `payment_transactions`, `bookings`, `users`). 37 exist in
  `archive/database/schema/`; only **`migrations`** is created by no source at all, yet
  `017_notification_types.sql:5-6` reads/writes it.
- The archive chain is not directly runnable against `courtzon_v3`: 91 `USE courtzon_v2;`
  statements + 1 `CREATE DATABASE`.
- Confirmed MariaDB-only syntax on MySQL 8.0: `004_performance_indexes.sql:5`
  (`ADD INDEX IF NOT EXISTS`) and `016_monitoring_alerts.sql:53-55`
  (`ADD COLUMN/INDEX IF NOT EXISTS`).
- Replay traps: `061_academy_training.sql:9` (unconditional `RENAME TABLE`) and
  `140_booking_history_preservation.sql:45-50` (unguarded `DROP INDEX`).
- `073_mobile_platform.sql:37` `CREATE TABLE IF NOT EXISTS app_settings` is a silent
  no-op on any DB that already has the site-config `app_settings` (archive 070).
- Confirmed baseline gaps: `payment_allocations` (178) and indexes
  `idx_pt_status_created` (005:14), `idx_status_enddate` (038:8), `idx_ps_pp` (083:57).
  `idx_notifications_event` was already present (baseline:3429). The earlier
  “45 missing columns” note was **not** re-verified by a full column diff in P1; treat it
  as unverified, not fixed.
- Seed conflict: 004 and 005 both insert global codes 1100/2100/2200/4100 with different
  meanings; 006 duplicates `account_template_lines` on re-run (no unique key).

### 19.2 P1 (implemented, uncommitted)

- `database/baseline/001_courtzon_v3.sql`: appended `payment_allocations` using the exact
  178 definition (16 columns, 4 indexes, 3 FKs) and added the three missing indexes
  inline. Table count 328 → 329.
- P1-R1: removed `DROP TABLE IF EXISTS payment_allocations;`; the
  `CREATE TABLE IF NOT EXISTS` definition is unchanged.
- `backend/src/infrastructure/migrations/__tests__/migration-baseline-integrity.spec.ts`:
  added static assertions for `payment_allocations`, its 4 index names, its 3 FKs, and
  the four required convergence index names.
- P1 review: accepted **statically**; runtime import and FK validation were **not** run.

### 19.3 P2 (design only — not implemented)

Proposed, awaiting approval:

1. A generated baseline manifest (`database/baseline/001_courtzon_v3.manifest.json`) with
   `represented_migrations`, `required_tables`, `required_indexes`,
   `required_foreign_keys`, `baseline_sha256`, `migration_head`.
2. A `--bootstrap` state machine inside `scripts/migrate.sh` under the existing advisory
   lock: EMPTY → hydrate; baseline-like (T>0, no history) → verify objects then stamp;
   existing history → stamp only explicitly represented files, apply genuinely new ones;
   ambiguous/partial → fail closed. **Never stamp without object verification.**
3. `backend/docker-entrypoint.sh` delegates to one locked runner call; remove its
   duplicated `migration_history` DDL and direct stamps. `--fresh` stamps after the
   baseline instead of replaying.
4. Static tests for manifest↔baseline consistency and entrypoint delegation; runtime plan
   on isolated MySQL 8.0 (empty, pre-imported, partial, existing, failed, concurrent).

Open decisions: manifest depth (required objects vs full schema signature), keep vs remove
the MySQL init, seed set (P5), legacy-DB adoption policy, `--fresh` semantics, and the
missing `migrations` table.

### 19.4 Still blocked / next

1. **P2 implementation** (fresh path) — requires explicit approval.
2. **Runtime verification** on an isolated MySQL 8.0 (P1 import/FKs + P2 state matrix);
   nothing has been executed.
3. P3 (`app_settings` documentation/no-op), P4 (canonical history/idempotent stamps),
   P5 (seed strategy), P6 (CI/docs).
4. CI still uses `--fresh --seed` (`migration-validation.yml:42`,
   `restore-validation.yml:39`); `backend/package.json:11` `db:fresh` lacks the
   destructive-confirmation flag.

**Working tree:** the P1 changes are uncommitted:
`database/baseline/001_courtzon_v3.sql` and
`backend/src/infrastructure/migrations/__tests__/migration-baseline-integrity.spec.ts`.
No commit, push, Docker build, test, or database operation was performed. Do not reset or
discard the working tree.

---

## 20. Database TLS policy, seed integration, and backend deployment (P8.7.4 → P8.7.14.4)

**Date:** 2026-10-30 · **Status:** DEPLOYED LOCALLY, UNCOMMITTED, NOT ON HOSTINGER

### 20.1 Shipped and running

| Phase | Outcome |
|---|---|
| P8.7.4 | Migration checksum provenance verifier in `scripts/migrate.sh` (classify by `hash_kind`, 12/64 hex, case-insensitive, orphan/missing detection). Tests: shell harness + Vitest. |
| P8.7.7 / P8.7.7-D | Root cause of the TLS startup failure proven: the canonical runner's `mysql` client had **no TLS flags**; both MariaDB 11.4.12 and 11.4.13 fail identically without `--skip-ssl`. Client version is **not** implicated. |
| P8.7.8 / P8.7.8.1 | Unified DB TLS policy (`DB_TLS_MODE` = disable/require/verify-ca, `DB_TLS_CA_PATH`) in `backend/scripts/db-tls.sh` (POSIX) + `backend/scripts/db-tls.js` (mysql2), consumed by entrypoint, `migrate.sh`, `migrate.js`, `mysql.ts`, `sync-role-permissions.mjs`. Explicit `local` / `non-local` / `unknown` classification; unknown fails closed; trim-only normalisation. |
| P8.7.10 | `scripts/seed.sh` wired to the same policy (seed engine previously always failed with `ERROR 2026`). |
| P8.7.11 | Backend image built: `sha256:02b2184fee94…8dc1e4` (`courtzon-backend:latest`). |
| P8.7.13 | Backend container recreated on the new image: `a2159a2c…`, healthy, 0 restarts. |

**Deployment evidence:** `Database TLS policy: disable (plaintext)` ×3 · `330 tables — skipping baseline re-import` ·
`No new migrations to apply` · `Checksum verification: 212 checked, CONTENT_DRIFT=0, LEGACY_FORMAT_MISMATCH=0,
UNVERIFIABLE_LEGACY_HASH=22, ORPHAN_HISTORY_ROW=1, MISSING_HISTORY_ROW=0` · role sync `granted=0, pruned=0` ·
translations `up-to-date (hash match)` · 52 `tournament:*` templates refreshed (existing startup behaviour) ·
`/health`, `/health/live`, `/health/ready` = 200.

**Rollback assets (intact):** `courtzon-backend:rollback-p876` → `4ebd04ed7970…`; `courtzon-backend:failed-p876` → `9afdbc1998ba…`.

### 20.2 Open defect (blocking P8.7.14 Phase 1)

> **Update 2026-10-31 -- RESOLVED for the deployed line.** Implemented in P8.7.14.5 (`LEFT JOIN` in `findById()` +
> worker success/failure counters), image built in P8.7.14.7, deployed in P8.7.14.10, functionally verified in
> P8.7.14.11/12. Full record: [`P8.7.14_RELEASE_RECORD.md`](./P8.7.14_RELEASE_RECORD.md); status register:
> [`OUTSTANDING_ISSUES.md`](./OUTSTANDING_ISSUES.md). The text below is the **historical pre-fix measurement**.


`bookingRepository.findById()` (`booking.repository.ts:124-125`) INNER JOINs `resources`/`branches`, so an existing
booking whose `branch_id IS NULL` or whose `resource_id` has no `resources` row resolves to `null` →
`NotFoundError` → level 50, twice, every 5 minutes.

Measured (P8.7.14.4, SELECT-only): **25 bookings total**, **6 orphans** (5 confirmed + 1 cancelled tournament);
**100 % of `academy` bookings are orphaned, 0 % of `private_match`**; the 3 past-due candidates (`41458`, `41459`,
`41460`, all unpaid) recur every 5 min → the 18 level-50 lines = 3 bookings × 2 lines × 3 runs; **2 more**
(`58348`, `58928`) become candidates today → set grows to 5. **Zero** paid bookings affected, **zero** new
settlement eligibility, no accounting impact (`booking:completed` is not an accounting event).

**Historical: designed at that point, NOT implemented then** (implemented 2026-10-30 in P8.7.14.5; deployed in
P8.7.14.10): `LEFT JOIN` in `findById` only (matches existing `findAll`
precedent at lines 692-698) + success/failure counters in `booking-auto-complete.worker.ts:39-49`.
Do **not** fix by excluding the rows. Follow-ups: missing `FK bookings.resource_id`, `branch_id` backfill,
why 100 % of academy bookings reference removed courts, and list/detail consistency in
`findByUser`/`findByOrganisation`/`findBySeries`/`findPublicMatches`.

### 20.3 State to preserve

- Working tree: **223** dirty/untracked entries (as measured on 2026-10-30; **216** pre-existing entries as of
  2026-10-31, plus the six release documents added in section 21 = **222**), **nothing committed or pushed** at that
  time. Do not reset, stash, or clean. (Historical snapshot; superseded by section 21.7: HEAD `7b9ca362`, 213 entries.)
- Hostinger/Coolify runs the **old** backend image. Before deploying there: set
  `COURTZON_MIGRATION_ENV=production` **and** an explicit `DB_TLS_MODE` (`require` minimum; `verify-ca` blocked
  until the MySQL server certificate carries `SAN=DNS:mysql`), and reconcile that database's own migration history.
- Phase 1 smoke test was **stopped** on the level-50 condition; Phases 2-8 remain unexecuted.

---

## 21. P8.7.14.5 -> P8.7.14.13 - booking reachability fix: implementation, deployment, verification, documentation (2026-10-31)

**Status:** IMPLEMENTED + DEPLOYED LOCALLY + VERIFIED + DOCUMENTED -- **COMMITTED LOCALLY (two unpushed commits), NOT PUSHED, NOT ON HOSTINGER**
**Plan mapping:** Phase 9 items P9-02/P9-03 executed under explicit user authorization; **P9-01 gate NOT satisfied**,
Phase 9 acceptance remains **NOT MET**. No checklist item changed status, so the percentages in section 1 stand.

**Full record:** [`P8.7.14_RELEASE_RECORD.md`](./P8.7.14_RELEASE_RECORD.md)
**Registers:** [`OUTSTANDING_ISSUES.md`](./OUTSTANDING_ISSUES.md) - [`TECHNICAL_DEBT.md`](./TECHNICAL_DEBT.md) -
[`ROADMAP.md`](./ROADMAP.md) - [`DEPLOYMENT_GOVERNANCE.md`](./DEPLOYMENT_GOVERNANCE.md)
**Index:** [`README.md`](./README.md)

### 21.1 Sub-item outcomes

| Item | Outcome |
|---|---|
| P8.7.14.4 | Read-only root-cause measurement (recorded in section 20.2) |
| P8.7.14.5 | `LEFT JOIN` fix in `findById()` + worker counters; 3 modified + 2 new test files (**committed in `75f3c16d`**) |
| P8.7.14.6 | Deployment readiness assessment -- **READY WITH CONDITIONS**; integration path **BLOCKED** |
| P8.7.14.7 | Backend image built `sha256:5ae6bc9157131bdabe495ee3845a067f4c36fe37ae1fcb1abd8201a1377494aa`; container untouched |
| P8.7.14.8 | Rollback readiness assessment -- **READY WITH CONDITIONS**; previous image unaddressable |
| P8.7.14.9 | Not issued |
| P8.7.14.10 | Backend-only deployment; container `aeb9e434fb61af9daa3432bf3f5fbc99e7b52defdd42c63861ff7e2f4646cfdf`, healthy, 0 restarts |
| P8.7.14.11 | Post-deployment read-only functional assessment (repository, worker, payment listener, notifications, socket, accounting) |
| P8.7.14.12 | Isolated unit tests: focused **31/31**; backend **4,463/4,475** (12 unrelated failures); frontend **1,414/1,414**; TypeScript clean |
| P8.7.14.13 | This documentation set: release record + issues/debt registers + roadmap + deployment governance + index (six new files) |

### 21.2 Functional proof

- Worker first post-deploy run: `{"completed":5,"failed":0,"candidates":5}`; **0** `Booking not found` errors after deploy
  (the old image produced 4-6 per run).
- Five orphan bookings (`41458`, `41459`, `41460`, `58348`, `58928`) transitioned `confirmed -> completed`.
- Accounting unchanged: 0 `ledger_entries` and 0 `financial_journal_entries` created since deploy; the five bookings have
  `payment_status = pending` and 0 entitlements, so settlement eligibility is `NOT_ELIGIBLE`.
- `/health`, `/health/live`, `/health/ready`, `/health/database`, `/health/redis`, `/health/storage`, `/health/socket`,
  `/health/version` -- all HTTP 200.
- Migration history unchanged: 215 rows, max `205_tournaments_max_events_check.sql`, max `applied_at` unchanged.
- Permissions unchanged: `permissions` 965, `role_permissions` 13,043.

### 21.3 Warnings recorded

| ID | Summary | Register |
|---|---|---|
| W1 | 10 level-50 notification FK failures for 5 orphan-user bookings (non-fatal; no rows created) | [OI-01](./OUTSTANDING_ISSUES.md) |
| W2 | 52 existing `tournament:*` templates refreshed at `22:35:53Z`; count stayed 337 (UPDATE, not INSERT) | [OI-02](./OUTSTANDING_ISSUES.md) |
| W3 | Startup validator logs level-40 `Non-critical tables missing: courts, payments` on every boot | [OI-07](./OUTSTANDING_ISSUES.md) |

### 21.4 Rollback position (unchanged, with limitations)

- `courtzon-backend:rollback-p876` -> `sha256:4ebd04ed797049888e2eb50dee91486b8efb248fa00383e906a9200c02ecb95f`
  (2026-10-25; lacks `db-tls.sh`/`db-tls.js`, `scripts/migrate.sh`, and the confirmation-gated permission sync).
- The previously running image `sha256:02b2184fee94...` is **no longer addressable**; no like-for-like revert exists.
- Rollback mechanics and retention rules: [`DEPLOYMENT_GOVERNANCE.md`](./DEPLOYMENT_GOVERNANCE.md); issue
  [OI-05](./OUTSTANDING_ISSUES.md).

### 21.5 State to preserve (do not reset/stash/clean)

> **Historical snapshot (2026-10-31).** The values below describe the P8.7.14 line at that date and are preserved as
> history. For the current branch/HEAD/Live state, see **§21.7a** (verified 2026-11-02).

- **Historical snapshot (2026-10-31, before the release commits):** `HEAD = 184aa6e0b96c93b278f909d63eb7f4a88d28b424`;
  working tree **222** entries = **216 pre-existing** (including the five then-uncommitted P8.7.14.5 files and
  pre-existing modifications to `backend/docker-entrypoint.sh` / `scripts/migrate.sh`) plus the **6** release documents
  added by P8.7.14.13. Nothing was deleted or reset.
- **State after P8.7.14.20 (2026-10-31):** `HEAD = 7b9ca362696269edc43a9ddfc64072cc54645904`; two **local, unpushed**
  commits -- `75f3c16d` (booking fix, P8.7.14.5) and `7b9ca362` (baseline release documentation, P8.7.14.19/20).
  Working tree **213 entries** (the seven B2 release documents are still untracked); index empty. See section 21.7.
- Local backend container: `aeb9e434fb61af9daa3432bf3f5fbc99e7b52defdd42c63861ff7e2f4646cfdf` on the image above.
- Nothing pushed; Hostinger/Coolify still runs the old backend image.

### 21.6 Explicit non-actions (P8.7.14.5 -- P8.7.14.13 only)

During that span: no migrations, seeds, or manual SQL writes; no Git writes; no image retag/prune/rmi; no container
recreation outside the authorized backend recreate; no integration/E2E suite execution; no automatic rollback.
(Later, separately authorized commits are recorded in section 21.7.)

### 21.7 Historical Git state snapshot (2026-10-31, after P8.7.14.20) — HISTORICAL, NOT CURRENT

> **Historical snapshot — do not read as the current state.** This subsection records what was observed on
> **2026-10-31** for the P8.7.14 line and is preserved verbatim. It is **not** evidence about whether Live existed at
> that date, and it is superseded for "current" by **§21.7a** (verified 2026-11-02).

| Field | Value |
|---|---|
| Branch | `master` |
| HEAD | `7b9ca362696269edc43a9ddfc64072cc54645904` |
| History | `7b9ca362` (baseline docs) -> `75f3c16d` (booking fix) -> `184aa6e0` |
| Push state | Both commits are **local and unpushed**; `origin/master` remains `806177477cb687d90b37fe04c4184cbaeaf1d0a1` |
| Index | empty |
| Working tree | **213** entries = seven B2 release documents (untracked) + **206** other pre-existing changes |
| Deployed image | `sha256:5ae6bc9157131bdabe495ee3845a067f4c36fe37ae1fcb1abd8201a1377494aa` -- built from a **dirty build context** (numerous unrelated uncommitted changes at build time), therefore **not reproducible from the two commits alone** |
| Deployment target | **Local Docker only**; no production/Hostinger deployment exists |

### 21.7a Current state verified 2026-11-02 (read-only connection audit) — supersedes §21.7 for "current"

§21.7 is the **2026-10-31 historical snapshot** and stays as written. The current state below was verified read-only
during the database-identity audit (§22) on 2026-11-02:

| Field | Current value (2026-11-02) | Evidence |
|---|---|---|
| Branch | `fix/courtzon-live-phase1` | `git branch -vv` |
| HEAD / tracking | `9230b155da5584f3e3847b358d3913bb829d56c4`, local == `origin/fix/courtzon-live-phase1` | `git log -1`, `git branch -vv` |
| Live `gitCommit` | `9230b155…`, `gitCommitSource: image`, `gitCommitConsistent: true` | `GET https://api.courtzon.cloud/health/version` |
| Live schema expectation | `expectedMigration: 205_tournaments_max_events_check`; `connected`, **330** tables | `/health/version` + `/health/database` |
| Local Docker DB | `courtzon_v3` @ `127.0.0.1:3307`, **330** tables, **213** applied migrations, highest `205_tournaments_max_events_check.sql` | read-only queries (§22.1) |
| Working tree | documentation-only changes (this file, `E2E_SCENARIO_MATRIX.md`, untracked `P6_HANDOVER_2026-11-02.md`); nothing staged, nothing committed/pushed | `git status --short` |

**Interpretation:** the §21.7 line "no production/Hostinger deployment exists" is the **P8.7.14 scope as recorded on
2026-10-31**. It neither proves nor disproves whether Live existed then; it is simply not a statement about the
current state. Live is verified on 2026-11-02 as running `9230b155` with the schema expected at migration 205.

### 21.8 Historical integration evidence scope (do not misread)

The `40/40` Stage A integration result recorded in section 13 (2026-10-26) remains valid **only** for that selected,
test-owned set. It is a historical record, **not** blanket authorization to run integration tests: Amendment A1 and the
unresolved OI-09 decision still govern any future integration/E2E execution.

## 22. Database identity audit — read-only (2026-11-02)

Owner-directed read-only correction of the "test database" assumption. **No writes, no test execution, no code
change, no commit/push, no Docker build/deploy.** Evidence classes: **[VERIFIED]** = observed on this machine or a
public endpoint during this audit; **[DOCUMENTED]** = repository documentation/configuration; **[INFERRED]** = a
conclusion drawn from the evidence.

### 22.1 Local environment (this machine)

| # | Item | Evidence | Class |
|---|---|---|---|
| L1 | XAMPP MySQL listens on `127.0.0.1:3306`; Windows service `mysql`; binary `C:\xampp\mysql\bin\mysqld.exe --defaults-file=c:\xampp\mysql\bin\my.ini`; server 8.0.46 | `Get-NetTCPConnection -LocalPort 3306`, `Win32_Service`, container `SELECT @@port, @@version` | VERIFIED |
| L2 | XAMPP schemas: `courtzon`, `courtzon_test`, `courtzon_v2`, `courtzon_v3_cert`, `courtzon_v3_validate`, `familyclub`, `grand_sports_hub`, `padel_edge`, `phpmyadmin`, `test` | directory listing of `C:\xampp\mysql\data` (MySQL 8 stores one directory per schema) | VERIFIED |
| L3 | **No `courtzon_v3` schema exists on XAMPP 3306** (only `courtzon_v3_cert` / `courtzon_v3_validate`) | L2; root login on 3306 rejected the repo `.env` password (`ERROR 1045`), so `SHOW DATABASES` could not be used — directory evidence is the basis | VERIFIED (with the noted limitation) |
| L4 | Docker MySQL `courtzon-mysql` publishes `127.0.0.1:3307 -> 3306`; server 8.0.46 | `docker ps`, in-container `SELECT @@port` | VERIFIED |
| L5 | Docker schemas: `courtzon_v3` plus verification artifacts `courtzon_v3_baseline`, `courtzon_v3_restore_verify`, `courtzon_p41_docker_verify{1,2,3}`, `courtzon_p41_live_verify`, `courtzon_p42_current_verify`, `courtzon_p43_chain_verify`, `courtzon_p44_chain_only` | in-container `SHOW DATABASES` | VERIFIED |
| L6 | Docker `courtzon_v3`: **330** base tables, **213** applied migrations, highest `205_tournaments_max_events_check.sql` | read-only `information_schema` / `migration_history` queries | VERIFIED |
| L7 | Local Docker backend is healthy and reports `database: connected`, `tables: 330` | `GET http://localhost:3000/health/database` | VERIFIED |
| L8 | The Docker backend reaches `courtzon_v3` **inside** the MySQL container: `docker-compose.yml` forces `DB_HOST=mysql`, `DB_PORT=3306` over the `.env` file, and `DB_NAME` comes from `.env` (`courtzon_v3`) | `docker-compose.yml:73-81`, `.env` keys | DOCUMENTED |
| L9 | The non-Docker dev server (`npm run dev` -> `tsx watch --env-file=.env`) would target `localhost:3306` / `courtzon_v3` | `backend/package.json` dev script + `backend/.env` | DOCUMENTED |
| L10 | L9 is **misaligned**: that target schema does not exist on XAMPP 3306 (L3), so a host-run backend would fail to connect; the working local stack is the Docker one (L7) | L3 + L9 | INFERRED |

### 22.2 Live environment (Hostinger / Coolify)

| # | Item | Evidence | Class |
|---|---|---|---|
| V1 | `https://api.courtzon.cloud/health/version` -> `gitCommit 9230b155…`, `gitCommitSource: image`, `expectedMigration: 205_tournaments_max_events_check` | public read-only GET | VERIFIED |
| V2 | `https://api.courtzon.cloud/health/database` -> `connected`, **330** tables, latency ~99 ms | public read-only GET | VERIFIED |
| V3 | Live DB is the Coolify-managed MySQL service `courtzon-db`, `DB_NAME=courtzon_v3`, `DB_USER=courtzon_app`, `COURTZON_MIGRATION_ENV=production`, `DB_TLS_MODE` >= `require` | `deployment/coolify/.env.production`, `docs/deployment/coolify-deployment-runbook.md` §4.4, `DEPLOYMENT_GOVERNANCE.md` §8.5 | DOCUMENTED |
| V4 | Live is a **separate database instance** from the local Docker one (different host/service, different credentials), not a copy of it | V1–V3 | DOCUMENTED + INFERRED |

### 22.3 Conclusion — what `courtzon_v3` is

- `courtzon_v3` is the **application database name used in both environments** (local Docker and Live), not the name
  of an isolated test database.
- The local `courtzon_v3` on `127.0.0.1:3307` is the **local development database** of the Docker stack. It is
  persistent (`mysql_data` volume) and holds the data the campaign has been using.
- **No separate, disposable test database is proven to exist.** The integration/E2E suites deliberately target the
  same local `courtzon_v3` (`vitest.integration.setup.ts`, `e2e/helpers/database.ts`), which is why
  `DEPLOYMENT_GOVERNANCE.md` §6 records that execution there is an accepted risk, not isolation.
- The extra `courtzon_*` schemas on the Docker server are verification artifacts of migration/restore scripts, not
  application or test databases in use by the app.

### 22.4 How schema and data reach Live (documented mechanism)

| Change type | Mechanism | Automatic? |
|---|---|---|
| Schema | Commit a numbered SQL migration to `database/migrations/` -> deploy the backend image (Coolify build from the repo) -> `backend/docker-entrypoint.sh` runs `node /app/scripts/migrate.js` on every start when the DB is non-empty, under the advisory lock and the `migration-guard.sh` policy (`COURTZON_MIGRATION_ENV=production`; `LOCAL_DOCKER_ONLY` skipped and never recorded) | Yes, at container start |
| Permissions | Same entrypoint runs `sync-role-permissions.mjs` add-only (never revokes) | Yes, at container start |
| Fresh/empty DB | Entrypoint imports `database/baseline/001_courtzon_v3.sql` + `database/seeds/001_baseline.sql` and stamps `migration_history` | Only when table count is 0 |
| Reference/seed data | Separate, explicitly approved `node backend/scripts/seed.js --seed-file <file>` against the named target; seeds 002–006 are **not** part of the automatic first-run path | No |
| Business data | Never copied from local to Live; any Live data change requires an explicit, separately approved operation with a safe plan | No |
| Backups | Coolify scheduled backup of `courtzon-db` (retention 30) + `scripts/backup.js` encrypted with `BACKUP_ENCRYPTION_KEY`; restore via `scripts/restore.js` | Scheduled/approved |

**Prohibited by policy:** copying the local database over Live, `--fresh`/drop/recreate without written approval
naming the affected tables, and `docker compose down mysql` (destroys local data).

### 22.5 Corrections to prior Phase 6 wording

1. "Approved test database" is misleading. Correct wording: **local development database** `courtzon_v3` on
   `127.0.0.1:3307`, reused by the test suites under Amendment A1 / accepted risk.
2. Phase 6 writes are therefore **development-data writes on the local Docker volume**, not writes to a disposable
   sandbox. Approval for a "write window" must name that target explicitly and accept that its data persists.
3. No local data or schema is to be transferred to Live by copy; schema moves only through reviewed migrations in
   the deployed image, and Live data changes are separate approved operations.
4. Documentation defect found: §21.7 of this file states "no production/Hostinger deployment exists", which
   contradicts V1/V2. **Resolved 2026-11-02 without rewriting history:** §21.7 is now explicitly tagged as a
   2026-10-31 historical snapshot, and a separate **§21.7a** records the current verified state (Live runs
   `9230b155` at migration 205).

### 22.6 Explicit non-actions

No database write, no migration, no seed, no test suite, no code/config edit, no commit/push, no Docker build/deploy,
no Live write. Only read-only queries (local Docker MySQL, local health endpoint, public Live health endpoints) and
this documentation update.

### 22.7 Canonical wording adopted across release documents (2026-11-02)

This wording is now used in `COURTZON_RELEASE_PROGRESS.md` and `E2E_SCENARIO_MATRIX.md`; older sentences that call
`courtzon_v3` a "test database" are superseded by this section.

1. **`courtzon_v3` is the application database name** in both environments — local Docker and Hostinger Live. It is
   not the name of a test database.
2. **Local instance:** `courtzon_v3` @ `127.0.0.1:3307` (container `courtzon-mysql`) is the **local development
   database** on a persistent Docker volume. It is **not** an isolated test environment and **not** a disposable or
   freely deletable database.
3. **Tests reuse the local development database** under Amendment A1. That is an accepted risk, not isolation.
4. **Any write-producing test requires explicit approval that names the local target** (`courtzon_v3` @
   `127.0.0.1:3307`) **and the expected tables/impact**. Approval is per run; it is never blanket and never covers
   Live.
5. **No writes on Live.** Live remains read-only for the campaign.
6. **Schema changes reach Live only as reviewed numbered migrations inside the deployed backend image**, applied by
   `backend/docker-entrypoint.sh` → `node /app/scripts/migrate.js` under `migration-guard.sh` with
   `COURTZON_MIGRATION_ENV=production`. Copying the local database over Live is prohibited.
7. **Local business data is never transferred to Live automatically.** Any Live data change is a separate,
   explicitly approved operation with its own safe plan; seeds are never part of a deployment step.
8. **Historical shorthand:** phrases such as "disposable-data decision" (P1-04) and "approved DB-write window" are
   historical shorthand for the Amendment A1 decision and for explicit write approval on the local development
   database. They do **not** assert the existence of a separate test database or of disposable data.

### 22.8 This correction step — non-actions

Documentation-only. No database read/write, no migration, no seed, no test execution, no code/config/Docker change,
no commit/push, no Live action.

Files touched by the DB-identity/write-policy unification (2026-11-02): `COURTZON_RELEASE_PROGRESS.md`,
`E2E_SCENARIO_MATRIX.md`, `COURTZON_RELEASE_READINESS_PLAN.md`, `AGENTS.md`, `DEPLOYMENT_GOVERNANCE.md`.

## 23. E3 accessibility scan (axe) — local (2026-11-02)

**Verdict: PASS (after fixes)** — the E3 criterion "no critical/serious violations" is **met for the six public
pages in both colour schemes**: **48/48 scans PASS**, **0 critical**, **0 serious**, and **1 `moderate` per scan**
(`meta-viewport` → A11Y-007, excluded by decision). The first run (same day, dark scheme only) was **FAIL** with
1 critical + serious findings; that baseline is kept in §23.2 and the fixes are listed in §23.3.

### 23.1 Run configuration (actual values)

| Item | Value |
|---|---|
| Tool | `@axe-core/playwright` **4.14.0** (root `devDependency`, installed `--save-dev --save-exact`) |
| axe engine | `axe-core` **4.14.0** (read from `results.testEngine.version`) |
| Tags | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` |
| Spec | `e2e/scenarios/a11y/axe-public.spec.ts` (imports `test` from `@playwright/test`; no fixtures/DB helpers) |
| Project | `a11y` in `e2e/playwright.config.ts` (`testMatch: '**/a11y/*.spec.ts'`, excluded from `all`) |
| Command | `$env:E3_THEME='dark'` then `'light'` + `npx playwright test --config e2e/playwright.config.ts --project=a11y --workers=2` |
| Base URL | `http://127.0.0.1:5174` — local `npm run build` output served by `vite preview` behind a temporary loopback router that mirrors Nginx `Accept`-header routing. Docker `:5173` was **not rebuilt** and still serves the pre-fix bundle |
| API URL | `http://127.0.0.1:3000` (loopback guard) |
| Viewports | **1440×900** (E1), **390×844** (E2), **768×1024** (E4), **1024×768** (E4) |
| Themes | **light** and **dark** (`localStorage.theme_mode` + `emulateMedia`; the spec asserts the applied `html.dark`/`html.light` class before scanning) |
| Environment | Local only: fresh `npm run build` + `vite preview`. **Not** Docker, **not** Live |
| Commit | `9230b155da5584f3e3847b358d3913bb829d56c4` — **no commit/push**; fixes live only in the working tree |
| Outcome | **48 tests PASS** (6 pages × 4 viewports × 2 schemes) · 0 critical · 0 serious · 1 moderate per scan · **0 BLOCKED** · 0 harness/safety failures |

### 23.2 Per-page results

**Run 1 — pre-fix baseline (dark only, FAIL):**

| Page | Path | Critical | Serious | Moderate | Minor |
|---|---|---|---|---|---|
| Landing | `/` | 0 | 1 | 1 | 0 |
| Login | `/login` | **1** | 1 | 1 | 0 |
| Forgot password | `/forgot-password` | 0 | 2 | 1 | 0 |
| Register chooser | `/register` | 0 | 1 | 1 | 0 |
| Public tournaments list | `/tournaments/public` | 0 | 2 | 1 | 0 |
| Public tournament detail | `/tournaments/public/3632` | 0 | 1 | 1 | 0 |

**Run 2 — post-fix (light + dark, PASS):**

| Page | Path | Light (c/s/m/mi) | Dark (c/s/m/mi) | Verdict ×2 |
|---|---|---|---|---|
| Landing | `/` | 0/0/1/0 | 0/0/1/0 | **PASS** |
| Login | `/login` | 0/0/1/0 | 0/0/1/0 | **PASS** |
| Forgot password | `/forgot-password` | 0/0/1/0 | 0/0/1/0 | **PASS** |
| Register chooser | `/register` | 0/0/1/0 | 0/0/1/0 | **PASS** |
| Public tournaments list | `/tournaments/public` | 0/0/1/0 | 0/0/1/0 | **PASS** |
| Public tournament detail | `/tournaments/public/3632` | 0/0/1/0 | 0/0/1/0 | **PASS** |

24/24 PASS per scheme (48/48 total). The `moderate` in every scan is `meta-viewport` (A11Y-007, out of scope).
Detail id `3632` was discovered read-only via `GET /public/tournaments`.

### 23.3 Defects (001–006 FIXED locally, 007 OPEN)

| ID | Impact | Rule | Status | Fix applied (file:line) |
|---|---|---|---|---|
| A11Y-001 | critical | `select-name` (4.1.2) | **FIXED** | `LoginPage.tsx:77,81` — `htmlFor` + `id` |
| A11Y-002 | serious | `color-contrast` (1.4.3) | **FIXED** | `Button.tsx:14` — primary background → `--color-primary-dark` (5.02:1) |
| A11Y-003 | serious | `color-contrast` (1.4.3) | **FIXED** | `index.css:12/156` new `--color-primary-text` (`#15803D` / `#86EFAC`) on nav + chips |
| A11Y-004 | serious | `color-contrast` (1.4.3) | **FIXED** | links/CTAs → `--color-primary-text` (4.79 light / 10.93 dark) |
| A11Y-005 | serious | `color-contrast` (1.4.3) | **FIXED** | `index.css:656` `.cz-landing-btn-surface` → `--color-primary-text` |
| A11Y-006 | serious | `link-in-text-block` (1.4.1) | **FIXED** | permanent `underline` on the inline links |
| A11Y-007 | moderate | `meta-viewport` (1.4.4) | **OPEN** | not changed — excluded by decision |

**Supporting checks in the same step:** `npm run build` (frontend, tsc + vite) **PASS** · focused Vitest on the two
public tournament page specs **9/9 PASS** · `npx eslint` on the changed files **11 errors + 1 warning, all
pre-existing** (`no-explicit-any` on untouched lines, `set-state-in-effect` at `LandingLayout.tsx:80`) ·
`node scripts/ci-validate.js` **214 errors, all pre-existing backend architecture rules**. **Neither was fixed nor
claimed fixed.**

### 23.4 Safety evidence

- Every non-`GET`/`HEAD`/`OPTIONS` request was aborted: `unexpectedWrites = []`, `writesSentToServer = 0` in all **48** records.
- The SPA's own `POST /auth/refresh` was blocked on every page (`blockedWrites` length 1) — it never reached the server, so no token rotation or DB write occurred.
- No database connection, query, or write; no accounts/tournaments/bookings created; no session established.
- Evidence: `test-results/e2e/a11y/<page>__<viewport>__{light|dark}.json` (48 files; `test-results/` is gitignored) + per-test attachments under `test-results/e2e/artifacts/`.

### 23.5 Non-actions

The application code changed **locally** (8 files) but **Docker was not rebuilt**, so `:5173` still runs the
pre-fix bundle. **No commit, no push, no deployment, no Docker build/restart, no Live test, no DB access or write, no
migration/seed, and no theme change/publish** occurred in this step. Documentation plus the fixes listed in §23.3
now committed (`2d08621c`, `4568771f`) and pushed — see §24; this paragraph describes the E3 step itself.

## 24. Git state — G1–G4 committed and pushed (2026-11-03)

**Branch:** `fix/courtzon-live-phase1` · **HEAD:** `4568771f` · **remote:** `origin/fix/courtzon-live-phase1` ·
**ahead/behind:** `0/0` · **working tree:** clean · **staged:** none.

| Commit | Scope |
|---|---|
| `fc4871bf` | `docs(release): record E3 results, DB identity policy and P6 handover` |
| `b28127a9` | `test(e2e): add axe accessibility scan tooling and project` |
| `2d08621c` | `fix(a11y): associate labels and use accessible brand-text token on public pages` |
| `4568771f` | `fix(a11y): raise gradient and primary button contrast` |

**Done:** the public-page accessibility fixes, the axe tooling/spec, and the release documentation are in
GitHub (`MandoBee/courtzon`, branch `fix/courtzon-live-phase1`).

**Not executed:** no Docker rebuild, no deployment to Hostinger Live, no database change, and no test run
during the commit/push steps. The **local frontend image was rebuilt afterwards** from HEAD on 2026-11-03
(image `b4c0f4d01a0f`, container `d3097b0aee45`, healthy; backend/mysql/redis untouched), and the branch
is not covered by the CI workflows (they trigger on `master`/`main`/`develop` only).

**Remaining test work** is tracked in `E2E_SCENARIO_MATRIX.md` §7 (T2/T3/T4 + MISSING rows), §3.6a
(F1–F3), and `COURTZON_RELEASE_READINESS_PLAN.md` (P6-06…P6-10, P8-06/P8-07). No scenario status changed in
this step.

**Correction (2026-11-03):** HEAD is now `e0089b50` (adds `c4b49b07` and `e0089b50` on top of the G1–G4 commits
above), still `0/0` against `origin/fix/courtzon-live-phase1` with a clean working tree. The `4568771f`
values in this section describe the G1–G4 operation only and are **not** the current HEAD.

---

## 25. Phase 5 / Phase 6 decision record — S0 (2026-11-03)

Owner decisions recorded during the documentation authority sync. **Documentation only:** no test was run, no
database or migration was touched, no Docker command was executed, and no commit/push/deploy or Live access occurred.

| # | Decision |
|---|---|
| 1 | `COURTZON_RELEASE_READINESS_PLAN.md` is the **only** plan authority (phase order, scope, acceptance, rules) |
| 2 | This file is the **only** status authority (status, percentages, blockers, evidence, audit trail) |
| 3 | `E2E_SCENARIO_MATRIX.md` is the **only** scenario authority |
| 4 | Handovers, release records and snapshots are historical facts; they are never governing references |
| 5 | **P5-05 stays OPEN / DEFERRED**; Phase 5 acceptance remains **NOT MET**; Phase 6 may continue only as the recorded, limited deviation **D-01** (plan §12.1) |

### 25.1 P5-05 status and closure conditions

P5-05 remains `IN_PROGRESS` in §7 and counts as **not `DONE`**. It closes only when **all** of the following hold:

1. Explicit owner authorization for external Paymob Sandbox calls.
2. Confirmed Test-mode account with Test-labelled keys, and the exact credential scope recorded (P5-04 limit).
3. The P5-01 lifecycle scenarios (§5N) executed against Sandbox, with provider evidence retained.
4. Separate confirmation that live-mode gateway access is not possible (also a Phase 9 gate).
5. Results recorded here, separating Sandbox from mocked evidence (P5-10).

**2026-11-26 evidence note (updated after owner key change):** two owner-authorized local attempts reached real
Paymob Sandbox server-side APIs (auth `201`, intention `201`, order status `200`). The second attempt used an owner-
updated Public Key that was verified present, Test-shaped, equal across root backend/VITE values, baked into the
frontend assets and present in the recreated backend runtime environment. Paymob nevertheless still rejected the
intention-element endpoint with `403 {"detail":"Unable to authenticate this public key"}`; hosted checkout rendered
no card inputs and Pixel attached no card frame. No card form, charge, webhook delivery, wallet/ledger effect or
refund was obtained, so condition 3 is **not met**. Full detail in **§47** and **§48**; P5-05 and Phase 5 status
are unchanged.

### 25.2 Limits of the Phase 6 continuation

- No Phase 5 acceptance, no P5-05 `DONE`, no payment-lifecycle claim.
- No Phase 6 pass may be presented as Phase 5 evidence.
- Phase 7+ acceptance, the Phase 9 Docker rebuild and any deployment remain gated by Phase 5.
- T3 rows (gateway-dependent) and C1/C2 stay unavailable until P5-05 closes.

### 25.3 Explicit non-claims

Phase 5 is **not** accepted; P5-05 is **not** `DONE`; Phase 6 has **no** new pass result from this step; overall
completion stays **54/100 (54 %)**; no test, build, DB, Docker or deployment evidence was produced.

### 25.4 Documents aligned in this step (wording only)

Plan §1.1 / §9.2 / §12.1 / §14; this file (header, §8, §14 B36 update, §15, §16, §18, §24, §25); `README.md`;
`E2E_SCENARIO_MATRIX.md`; `P6_HANDOVER_2026-11-02.md`; `ROADMAP.md`; `DEPLOYMENT_GOVERNANCE.md`;
`docs/operations/production-readiness.md`; `docs/implementation-roadmap.md`; `docs/operations/launch-gate.md`.

## 26. Worktree consolidation, branch sync and deployment verification (2026-11-05)

**Scope:** reduce the local environment to one working copy, preserve every unique change, then sync GitHub,
local Docker and Live in that order. **No database change, no migration, no volume/image deletion.**

| Item | Result |
|---|---|
| Backup | `C:\Users\mniaz\CourtZon-Backups\20261104-2340` - `git bundle --all` verified (`is okay`), per-worktree patches verified by reverse-apply (exit 0), 11,166-file SHA-256 manifest with **0 mismatches**, full structural copies of all three worktrees. |
| Preserved work | The coalescer worktree was committed as **`3fd446dd`** on `wip/coalescer-f84f5c51` *before* consolidation, so no work existed only in a working tree. |
| Merge | 6 files taken from the coalescer worktree after proving they are a superset of the main worktree (0 main-only added lines lost for `notification.store.ts`; 16 "missing" lines in `useRealtimeCacheUpdates.ts` were all intentional replacements: private helpers, `coalescerId`, string-id support, reconnect de-duplication). The handler worktree was proven **byte-identical to `f84f5c51`** (all 3 files match HEAD blobs) - no unique content. No newer version was replaced by an older one. |
| Auth decision | `GET /auth/me` limited to **30/min** (was 60) per `docs/security/security_audit.md`; the policy test now asserts `max: 30` + `timeWindow: '1 minute'`; `PATCH /auth/profile` unchanged. |
| Commits | `8c543daa` auth rate limit; `333df345` realtime coalescer; `62d0afd1` notifications; `ebbaad6f` socket date + E2E selectors; `1cbad6ec` release docs. |
| GitHub | `origin/fix/courtzon-live-phase1` = **`1cbad6ec`** (pushed; 5 commits). |
| Tests | frontend `npm run build` PASS; frontend `npm test` **152 files / 1481 tests PASS**; backend `npm run build` PASS; backend `npm test` **358 files / 4510 tests PASS** (an earlier full run had 4 timeout failures; all 3 load-related suites passed individually, and the deterministic auth failure was fixed by the decision above). |
| Docker (local) | backend image **`f4ae9764afdb`** (`gitCommit=1cbad6ec`), frontend image **`458e09468f72`**; all six containers healthy; `/health` ok (DB 3 ms, Redis 2 ms), `/health/ready` ok, `http://localhost:5173` HTTP 200. The containers were started with a temporary external entrypoint override so the startup migration loop and role-permission sync did **not** run (0 migrations were pending). |
| Live | auto-deployed **`1cbad6ec`** (`buildTime 2026-11-04T22:05:42Z`); `/health` ok (DB 1 ms, Redis 1 ms); `https://www.courtzon.cloud` HTTP 200. |
| Deployment branch (observed) | Live followed the pushed branch `fix/courtzon-live-phase1`, **not** `master` as `docs/deployment/coolify-deployment-runbook.md` states. No `master` merge was performed and no Coolify setting was changed. |
| Worktrees | `CourtZon-V2-coalescer-fix-f84f5c51`, `CourtZon-V2-handler-fix-29bd7fac` and the Kilo pool worktree `reliable-tent` were removed with `git worktree remove` (no `--force`); only `C:\Users\mniaz\Desktop\CourtZon-V2` remains. |
| Database | Unchanged: `courtzon_v3` still has 330 tables, 0 pending migrations, no permission sync executed. The Docker volume `courtzon_mysql_data` and every `courtzon_*verify*` database were left untouched. |
| Not claimed | No payment-gateway test, no integration suite, no migration, and no Phase 5/6 acceptance change. `ci-validate` still reports its pre-existing 214 architecture findings (none in a file changed here). |

## 27. Final full-system simulation (2026-11-05)

**Scope:** executable end-to-end simulation against the real Docker stack and `courtzon_v3` (Amendment A1), using a new permanent harness `backend/scripts/final-simulation.mjs` and `e2e/scenarios/simulation/final-ui.spec.ts`. No new database, environment, container or temporary directory was created.

| Item | Result |
|---|---|
| Data set | 100 players, 2 clubs (+3 marketplaces), 9 courts (padel/tennis), 9 products, 20 bookings in the final run (87 SIM bookings overall), 10 market orders in the final run (38 overall), 4 tournaments, 3 academies, 23 enrollments |
| Recorded scenarios | **80** — **79 PASS / 1 FAIL** (evidence: `test-results/simulation/evidence.json`) |
| Booking integrity | 20/20 final bookings; duplicate slot 409; 5-way concurrency = 1 success + 4 conflicts; late cancellation retained 20% (refund 360/450) |
| Accounting | 20/20 final bookings journalised; every `(source_type, source_id, event_type)` balances; org A trial balance 51,218.00 debit = credit; marketplace 77 entries 42,616.00 balanced |
| Tournaments | 4/4 completed (knockout 7 matches ×2, round robin 28 ×2) with approved results and progression |
| Academies | 3/3 with two groups each, 6 enrollments, session + bulk attendance |
| UI | Playwright 4/4 PASS after fixes + smoke 2/2; mobile 390×844 BottomNav verified |
| Backend unit | **4510/4510 PASS** (358 files) |
| Frontend unit | **1481/1481 PASS** (152 files) |
| Integration (cancellation policy) | 6/6 PASS |

### 27.1 Defects found and fixed

| ID | Severity | Fix | Verification |
|---|---|---|---|
| D-CARD-WEBHOOK-RACE / D-BOOKING-ACCT | HIGH | Replay canonical `payment:succeeded` after linking a webhook-first prepared payment; confirm with `paymentStatus='paid'` | F-17: booking 59193 paid + 6 ledger rows |
| D-CANCELLATION-FEE | HIGH | Fallback to `organisations.cancellation_before_hours / _fee_percentage / _fee_fixed` when no tiered policy rows exist | C-06: refund 360 of 450 |
| D-PLAYER-MARKETPLACE-RBAC | HIGH | `PLAYER_PATTERNS` now matches `marketplace.cart.view`, `order.view`, `addresses.manage`, `wishlist.view`; permissions granted to `player` | D-01: 10/10 purchases |
| D-QUEUE-BACKOFF | HIGH | Registered the `custom` backoff strategy in both BullMQ workers | 0 `Unknown backoff strategy custom` after rebuild |
| D-SCOPES-401 | LOW | Retry `/my/scopes` once after 350 ms on 401 | UI 4/4 clean console |

### 27.2 Open defects

| ID | Severity | Description |
|---|---|---|
| D-UNPAID-REFUND | MEDIUM | Cancelling an unpaid cash booking writes `refunded_amount = total` (ledger nets to zero but the column implies money returned). |
| D-RESULT-500 | MEDIUM | Re-submitting an existing tournament match result returns HTTP 500 instead of 409/idempotent 200. |

### 27.3 Safety / non-claims

- No destructive DB operation, no TRUNCATE, no migration, no schema change. Database writes are simulation data only (marker `SIM-FINAL`).
- Paymob: Sandbox credentials/connectivity verified (`gatewayConnectivity=ok`, `egy_csk_test_…`), webhooks signed with the Sandbox HMAC and replay-protected. **No real card was charged**; hosted-checkout card entry and gateway settlement remain unverified and are routed to owner UAT.
- No production/Hostinger database access. Deployment verification is limited to what is recorded in §27.4.
- Phase 5 (P5-05) is **not** marked DONE by this simulation: the real Sandbox card lifecycle was not executed.

### 27.4 Build / Docker / Git

| Item | Value |
|---|---|
| Backend build | `npm run build` PASS; Docker image `821a3cda84bd`; container healthy |
| Frontend build | `npm run build` PASS; Docker image `1f13559287b7`; container healthy; `http://localhost:5173` HTTP 200 |
| Health | `/health` ok (DB 1–2 ms, Redis 1–2 ms) |
| Report | `docs/release/FINAL_SIMULATION_REPORT_2026-11-05.md` |
| Commit / push | `102ff15f` on `fix/courtzon-live-phase1` (verified with `git ls-remote`); documentation follow-up commits may follow |
| Live | auto-deployed `102ff15f` (`buildTime 2026-11-05T03:43:28Z`); `https://api.courtzon.cloud/health` ok (DB 3 ms, Redis 3 ms); `https://www.courtzon.cloud` HTTP 200. Docs-only follow-up commits do not change application code. |

**Overall completion is not changed by this section** (no checklist item is claimed DONE beyond what is evidenced above).

## 28. Final UAT closure (2026-11-05, second pass)

**Scope:** close D-UNPAID-REFUND and D-RESULT-500, attempt the genuine Paymob hosted-card flow, reconcile the simulation ledger, and re-synchronise Docker/Git/Live. No new environment, database, migration, or destructive operation.

| Item | Result |
|---|---|
| D-UNPAID-REFUND | **FIXED** — `_settleCODCancellation` distinguishes receivable reversal from a cash refund; unpaid COD cancellation keeps `refunded_amount=0` and posts balanced reversal events. Evidence CLOSE/U-01; new integration test passes. |
| D-RESULT-500 | **FIXED** — duplicate match result now throws `ConflictError` (HTTP 409) instead of unmapped `RulesValidationError` (500). Evidence CLOSE/U-02; unit suite 47/47. |
| Simulation evidence | **82/82 PASS** across A/C/CLOSE/E/F/H (no open defects in the simulation ledger) |
| Backend unit | **4510/4510 PASS** (358 files) |
| Frontend unit | **1481/1481 PASS** (152 files) |
| Playwright sequential (smoke+admin+simulation) | **18/18 PASS** |
| Playwright critical sequential | 15/20 — 5 legacy failures (login-rate/selector debt), not in the two closed defects |
| Playwright full parallel (RELAX on) | 69 PASS / 21 FAIL / 5 SKIP — dominated by the per-route `/auth/login` 10/min limit, which `RELAX_RATE_LIMIT` does not override; not a code regression |
| Paymob intention | **PASS** — `paymentId 9644526/9644527`, test client secrets issued |
| Paymob hosted card | **BLOCKED** — element endpoint returns 403 `{"detail":"Unable to authenticate this public key"}`; no card form, no charge, no hosted-card success claimed |
| Paymob failed-payment path | PASS (simulated signed webhook `success:false`): `payment_status=failed`, 0 ledger rows |
| Paymob public-key consistency | **CRITICAL OPEN CONFIG** — secret key creates intentions but `PAYMOB_PUBLIC_KEY` is rejected by Paymob; owner must align/regenerate the Test public key |
| Accounting reconciliation | 0 unbalanced events; org A ledger 76,176.00 = 76,176.00; trial balance 76,176.00 = 76,176.00; income statement net 35,256.00; marketplace last-10 77 entries balanced |
| Gateway settlements | 0 (no real Sandbox charge); not claimed |
| Docker backend | image `58dc6b595fef`, healthy; `RELAX_RATE_LIMIT` restored to `false` |
| Docker frontend | `1f13559287b7`, healthy, HTTP 200 |
| Git | `b13197fe` pushed to `fix/courtzon-live-phase1` (verified with `git ls-remote`) |
| Live | deployed `b13197fe` (`buildTime 2026-11-05T04:38:08Z`); `/health` ok (DB 0 ms, Redis 0 ms); frontend HTTP 200 |

**Not claimed:** real hosted-card success, gateway settlement, or full acceptance of Phase 5/P5-05. The public-key rejection is a hard blocker for hosted payments and must be resolved by the owner before acceptance.

## 29. UAT log — accessibility re-run and read-only route sweep (2026-11-05)

**Scope:** documentation only. This section records owner-supplied UAT results for the 2026-11-05 run. No test
was authored, modified or re-executed; no code, configuration, database, Docker image, commit or push was changed
by this operation. **No checklist item status and no completion percentage is changed.**

### 29.1 Accessibility (axe) — UAT results

| Theme | Scans | PASS | SKIP | Critical | Serious |
|---|---:|---:|---:|---:|---:|
| Dark | 24 | **24** | 0 | **0** | **0** |
| Light | 24 | **20** | 4 | **0** | **0** |
| **Total** | **48** | **44** | **4** | **0** | **0** |

- The 4 light-theme results are recorded as **SKIP**, not PASS (plan §4 rule 11 — a result that did not run is
  never reported as PASS).
- **Zero critical** and **zero serious** violations in both themes.
- This is a separate, later UAT observation; the earlier E3 light+dark run of 2026-11-02 (§8, P6-08, 48/48 PASS)
  is unchanged as history.
- **P6-08 stays IN_PROGRESS** (E2 drawer gap and unscanned consumer/admin pages remain open).

### 29.2 Read-only UI route sweep

- **8** read-only UI routes were swept: every route returned **HTTP 200** and reported **no page errors**
  (no uncaught page/console errors observed).
- The exact route list was not supplied with this instruction and is deliberately **not reconstructed** here;
  no result is claimed for any route outside the eight swept.
- Read-only only: no write action, no fixture, no database access, no gateway call.

### 29.3 Status impact — none

| Item | Recorded status | Change |
|---|---|---|
| Phase 6 | **4 / 10 = 40 %** (P6-01…P6-04 DONE; P6-05/08/09 IN_PROGRESS; P6-06/07/10 TODO) | none |
| Overall completion | **55 % (55 / 100)** as recorded in §1 | none |
| Phase 5 / P5-05 | **9 / 10 = 90 %, acceptance NOT MET**, P5-05 OPEN/DEFERRED | none |
| Paymob | **External Blocker** (B7; P5-05; public-key rejection, §28) | none |

> **Overall percentage — official (owner decision, 2026-11-05):** the official overall completion is
> **55 % (55 / 100)** — the plan formula (`Overall % = DONE items / 100`, plan §6) applied to the 55 `DONE`
> checklist items, matching the §1 dashboard (10+10+10+10+9+4+1+1 = 55). The **54 %** figure is a **historical
> number**: it is the pre-P6-04 state (Phase 6 = 3/10 → 54/100, §18/§19/§25.3) and also what a literal `**DONE**`
> count returns because P5-04's status is written `**DONE (limited, user-confirmed)**`. No checklist item was
> added, removed or re-statused, and no other percentage in this file is changed.
>
> **Superseded (2026-11-05):** B6 was subsequently executed and **PASSED** — see **§30**. Current figures: P6-05
> **DONE**, Phase 6 **5 / 10 = 50 %**, overall **56 % (56 / 100)**. The 55 % figure above remains the figure for that
> step.

### 29.4 External blocker — Paymob (unchanged)

Paymob remains an **External Blocker** and is **not** closed or reclassified by this log: `PAYMOB_PUBLIC_KEY` is
rejected by Paymob (`403 Unable to authenticate this public key`, §28) while the secret key can create
intentions; no hosted-card success, charge or gateway settlement exists. **P5-05 stays OPEN/DEFERRED** and
Phase 5 acceptance stays **NOT MET**.

### 29.5 B5 + B3 scenario execution (2026-11-05, local)

**Scope:** executed the two pending Phase 6 booking/match scenarios against the **local development database**
`courtzon_v3` @ `127.0.0.1:3307` only (frontend `:5173`, backend `:3000`, both **200** before the runs). The approved
target is asserted before any connection (`e2e/helpers/database.ts:27`), and a read-only check confirmed
`DATABASE() = courtzon_v3`. **No Live access, no Docker rebuild, no deployment, no data sync, no Paymob/config
change, no code/spec edit, no `cleanup()`/`TRUNCATE`/`DELETE`.** `CI` unset (retries = 0).

| Scenario | Command (verbatim) | Result | Evidence |
|---|---|---|---|
| **B5** | `npx playwright test e2e/scenarios/booking/slot-conflict.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` | **PASS** — 1 passed (31.7s), 20:54:23 → 20:54:58 (+02:00) | `test-results/e2e/results.json`, `junit.xml`, `html/`, `artifacts/` (gitignored) |
| **B3** | `npx playwright test e2e/scenarios/match/public-match.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1` | **PASS** — 2 passed (20.6s), 20:55:05 → 20:55:29 (+02:00) | same |

- **Command deviations (explicit):** `--project=critical --no-deps` was added because the exact requested command
  resolves the same test under both `[critical]` and `[all]` and runs the `smoke` project dependencies first (extra
  login/user writes); the flags keep one execution per scenario. The requested B3 path
  `e2e/scenarios/booking/public-match.spec.ts` **does not exist**; the real spec is
  `e2e/scenarios/match/public-match.spec.ts`.
- **B5 rows:** winning booking **`59289`** (`private_match`, `confirmed`, `pending`, 2026-11-08 08:00–09:30,
  resource `10050360`, 75.00) — exactly **1** active booking for that slot; the second player saw the conflict and
  stayed on the form.
- **B3 rows:** bookings **`59290`**/**`59291`** → matches **`1616`**/**`1617`** (`open`, `type=public`); the second
  player's join persisted as `join_requests` id **`7`** (`match_id=1617`, `user_id=780822526`, `status=submitted`,
  `submitted_at=2026-11-05T18:55:28Z`) — pending approval, not a participant row.
- **Data handling:** every row above (users `780822522`–`780822526`, organisations `276002813`–`276002815`, branches
  `10050387`–`10050389`, resources `10050360`–`10050362`, bookings `59289`–`59291`, matches `1616`/`1617`,
  `join_requests` `7`, notifications) was **left in place** — no cleanup/deletion.

**Status impact:** **none.** P6-05 stays **IN_PROGRESS** (only **B6** is still blocked by its destructive SQL,
P7-02), Phase 6 stays **4 / 10 = 40 %**, overall completion stays **55 % (55 / 100)**, and Phase 5 / P5-05 are
unchanged. Matrix rows B3/B5 and §3.2d are updated with the same facts.

> **Superseded (2026-11-05):** B6 was subsequently executed and **PASSED**; see **§30** — P6-05 is now **DONE**,
> Phase 6 is **5 / 10 = 50 %**, and overall completion is **56 % (56 / 100)**.

## 30. B6 scenario execution and P6-05 completion (2026-11-05, local)

**Scope:** executed the last pending Phase 6 / P6-05 scenario (B6 — tournament venue / courts / competition override /
cross-org isolation) against the **local development database** `courtzon_v3` @ `127.0.0.1:3307` only. Backend API
`http://localhost:3000`; **no Hostinger Live access**; no migration, seed, data sync, Paymob/config change or
deployment.

**Execution prerequisite (operational, not a test pass):** `/health/version` could not identify a commit
(`gitCommit=unknown`, `gitCommitConsistent=false`) and the running image (`buildTime 2026-11-05T04:03:29Z`) predated the
latest backend source commit **`b13197fe`** (`2026-11-05T04:36:26Z`). The **Backend service only** was rebuilt and
recreated (`docker compose build backend` → `docker compose up -d backend`; image created `2026-11-05T20:36:32Z`).
MySQL, Redis and Frontend were **not** recreated. `/health` returned `ok` (database + redis) and `/health/database`
reported **330 tables** after restart.

**Command:** `npx playwright test e2e/scenarios/tournament/tournament-venue-flow.spec.ts --config e2e/playwright.config.ts --project=critical --no-deps --workers=1`
→ **PASS — 1 passed (3.5s)**, test 1.4s, `expected=1 / unexpected=0 / flaky=0 / skipped=0`, retries **0**.

| Assertion group | Result |
|---|---|
| A — org-owned court eligibility | 200; the org-A court was returned and the org-B court was **not** returned |
| D — forged cross-org scheduling | status ≥ 400 with `code = TOURNAMENT_COURT_NOT_ELIGIBLE` |
| D — no partial side effect | `tournament_matches.resource_id/start_time/end_time` stayed **NULL** |
| B — external venue | `EXTERNAL_VENUE`, `Garden Arena`, maps URL containing `30.0444` |
| C — competition override | `Teams Court` + `25.1`; default competition inherits, no leakage |

**Data safety:** the executed spec is **INSERT-only** (run-unique `sports.slug`, `sport_formats(sport_id,slug)`,
`users.full_phone/email`, randomised `organisations.slug`; explicit preflight for seeded reference rows). **No
`SET FOREIGN_KEY_CHECKS`, no `DELETE`/`TRUNCATE`, no `cleanup()`**; no pre-existing row was deleted or modified; the only
updates touched rows created by this run (`tournament_competitions.venue_override`, `user_sessions.last_activity_at`);
no booking/payment/wallet/accounting/notification writes. Evidence: `test-results/e2e/results.json`, `junit.xml`,
`html/`, `artifacts/` (gitignored).

### 30.1 Status impact

| Item | Before | After | Basis |
|---|---|---|---|
| P6-05 | IN_PROGRESS (6 of 7 rows) | **DONE** | scenario matrix: B1–B7 all executed and PASS |
| P7-02 | TODO | **IN_PROGRESS** | B6 destructive-SQL sub-item resolved; other sub-items open |
| Phase 6 | 4 / 10 = 40 % | **5 / 10 = 50 %** | P6-01…P6-05 DONE (only `DONE` items count) |
| Overall | 55 / 100 = 55 % | **56 / 100 = 56 %** | 10+10+10+10+9+5+1+1 = 56 |
| Phase 5 / P5-05 | NOT MET / OPEN-DEFERRED | **unchanged** | no Phase 5 evidence produced here |

> **Supersession note:** the figures recorded earlier on 2026-11-05 (§29.3 and §29.5: Phase 6 4/10, overall 55 %) remain
> accurate for those steps and are **not** rewritten; they are superseded by this section. No checklist item was added,
> removed or re-statused beyond P6-05 (and P7-02's recorded progress), and no other percentage in this file is changed.

---

## 31. Refund Engine — institution-funded implementation (2026-11-13)

**Scope:** the approved Refund Engine (organisation bears the refund cost; cash / independent bank transfer only;
original payments, settlements, entitlements and journal entries untouched).

| Item | Evidence | Status |
|---|---|---|
| Migration `209_refund_engine.sql` | three additive tables (`refund_cases`, `refund_case_lines`, `refund_case_payouts`) + CHECK/FK constraints; applied to the **local Docker** database (`courtzon-mysql`, port 3307) | DONE (local only) |
| Migration `210_refund_engine_head.sql` | statement-free chain head | DONE |
| Baseline + manifest | baseline ships the three tables; `schemaHead=210`, tables **332**, migrations **217**, pins **79**; `baseline-manifest --check` exits 0 | DONE |
| Domain / repository / service | aggregate state machines, row locking, version guard, per-service-unit cap, idempotency | DONE |
| Cancellation-only contracts | Booking, Tournament, Academy, Marketplace, Membership — no gateway refund, no wallet credit, no settlement detach, no `payment:refunded` | DONE |
| Accounting | `refund_case_approved` (Dr 5220 / Cr 2101) and `refund_case_payout` (Dr 2101 / Cr 1120), org-scoped code defaults | DONE |
| API + RBAC | `/refunds` routes, 8 permissions, template grants (super_admin, master-admin, finance-manager, accountant, org-admin), separation of duties in service | DONE |
| Frontend | `/admin/refunds` list + detail/payout screens, permission-gated actions, EN registry + AR seed `009_refund_translations.sql` | DONE |
| Unit tests | backend `npm test` → **5418 passed / 0 failed / 8 skipped** (385 files) | PASS |
| Typecheck | backend `npm run build` and frontend `npm run build` | PASS |
| Docker rebuild | `docker compose build backend frontend` + `up -d`, health verification | see §31.1 |
| Live/Hostinger | not deployed; no production migration executed | NOT RUN (out of scope) |

### 31.1 Open items

- `node backend/scripts/migrate.js` cannot run on this Windows host (it delegates to `scripts/migrate.sh` via
  `bash`, and the available `C:\Windows\system32\bash.exe` has no WSL distro). Migration 209 was applied to the local
  Docker database directly via `docker exec courtzon-mysql mysql`; the runner will record it on the next Unix-based
  run (the DDL is `CREATE TABLE IF NOT EXISTS`).
- Organisation-scoped role clones are skipped by `sync-role-permissions.mjs`; existing organisations receive refund
  permissions when their role clones are next provisioned. Global templates (org-admin, accountant, finance-manager,
  master-admin, super_admin) already hold the keys.

---

## 32. Refund Engine hardening - organisation-scoped cancellation and retry-safe partial checkout groups (2026-11-13)

**Trigger:** an independent read-only audit of §31 returned two blockers (cross-tenant permission leakage and an
operationally incomplete refund line). Both were fixed, tested, committed and pushed; no schema change was required.

| # | Defect (audit finding) | Fix | Evidence |
|---|---|---|---|
| B1-A | `getUserPermissionKeys()` returns a global union of permissions across every active role. Combining it with `canAccessOrganisation()` allowed a cross-tenant bypass: a user holding `refunds.approve` in organisation A and any unrelated scope in organisation B could cancel B's order. | New `rbacRepository.hasOrganisationPermission(userId, orgId, permissionKey)`: the SAME active `user_roles` row must both grant the permission through `role_permissions` and own `user_role_scopes(scope_type='organisation', scope_id=orgId)`. No owner/super-admin role-slug bypass. `_canOperationallyCancelOrder()` checks `refunds.approve` per seller organisation for the main order and independently for every checkout-group sibling. | `backend/src/modules/rbac/infrastructure/repositories/rbac.repository.ts` (hasOrganisationPermission), `backend/src/modules/marketplace/application/marketplace.service.ts` (_canOperationallyCancelOrder, cancelOrderForRefund) |
| B2-A | `cancelServiceLine()` discarded the marketplace result, so a refund service line could be marked `COMPLETED` while a required checkout-group sibling remained uncancelled. The main-order early return also prevented any retry of remaining siblings. | `cancelOrderForRefund()` now returns `{ mainCancelled, cancelledSiblingIds, skippedSiblingIds, complete }`, skips already-terminal siblings, and still processes remaining siblings when the main order is already `cancelled/refunded`. `cancelServiceLine()` inspects `complete` and throws `ConflictError` otherwise, so the line becomes `FAILED`, the case becomes `FAILED`, and `REFUND.OPERATIONAL_CANCELLATION_FAILED` is audited (retry re-enters the remaining siblings after authorization is corrected). | `backend/src/modules/refund/application/refund-cancellation.contracts.ts`, `backend/src/modules/refund/application/refund-case.service.ts`, `backend/src/modules/marketplace/application/marketplace.service.ts` |

### 32.1 Verification (executed)

| Check | Result | Status |
|---|---|---|
| Backend full suite (`npm test`) | **5591 passed / 0 failed / 396 files** | PASS |
| Focused Marketplace + Refund + RBAC | **181 passed / 0 failed / 8 files** | PASS |
| `marketplace-operational-cancel.spec.ts` (incl. the exact cross-org exploit, retry, no-duplicate-work) | 11 passed | PASS |
| `refund-cancellation.marketplace.spec.ts` (partial throws, retry completes) | 3 passed | PASS |
| `refund-case.service.spec.ts` (partial line becomes FAILED + audit) | 21 passed | PASS |
| Backend `npx tsc --noEmit -p tsconfig.json` | exit 0 | PASS |
| `git diff --check` | exit 0 | PASS |
| CI validator (`node scripts/ci-validate.js`) | 216 errors / 1 warning - pre-existing baseline categories (185 SQL outside repository, 29 presentation-layer DB access, 2 guard-key false positives); not introduced by this change | CARRY-OVER |
| Real-MySQL concurrency test for the sibling retry path | not written | NOT RUN |

### 32.2 Delivery state

| Item | Value |
|---|---|
| Commit | `136318d8de9610f06d470ccda90fe38606f07078` - `fix(refunds): harden org-scoped marketplace cancellation` (55 files: 31 modified + 24 new) |
| Branch | `fix/courtzon-live-phase1`, pushed to `origin` and synchronized |
| Worktree after commit | clean (0 entries) |
| Docker images | `courtzon-backend:latest` = `5d92d6472641` (bakes `SOURCE_COMMIT=136318d8`; `/health/version` reports `gitCommitSource=image`, `gitCommitConsistent=true`); `courtzon-frontend:latest` rebuilt cache-identical (no frontend file in this commit) |
| Containers | `courtzon-backend` recreated, then restarted after migrations; `courtzon-frontend`, `courtzon-mysql`, `courtzon-redis` untouched (mysql/redis container IDs unchanged) |
| Local database | `courtzon_v3` on `courtzon-mysql` (127.0.0.1:3307): migrations **209** and **210** applied through the canonical runner inside the container (`node /app/scripts/migrate.js`), with `attempt_started` + `up` history rows; startup validator now reports `Last applied migration: 210_refund_engine_head.sql` |
| Health after restart | `/health` ok, `/health/ready` 200, `/health/database` ok (333 tables), no level 50/60 events, no missing-table errors |
| Production / Live | not deployed; no production migration executed |

### 32.3 Open items and residual risks

- **§31.1 first bullet is resolved:** migrations no longer depend on a host `bash`. The container runner executed
  209/210 and recorded them; the previously hand-created tables (identical DDL, zero rows) are now covered by history.
- **§31.1 second bullet unchanged:** organisation-scoped role clones still receive refund permissions only when the
  clone is next provisioned.
- Platform actors without an organisation scope are denied operational refund cancellation by design (fail-closed).
- The accounting replay cursor limitation for historical refund events and the permission-key TOCTOU window remain
  accepted risks recorded in §14.
- Local `.env` sets `COURTZON_SKIP_STARTUP_DB_SYNC=1`, so startup migrations/role sync were intentionally skipped;
  this is local-only configuration and must not be carried to production.
- Pre-existing local startup warnings remain (non-critical tables `courts`, `payments` absent; notification-engine
  no-op events `system:digest`, `setting:profile-applied`); unrelated to this change.

### 32.4 Percentage impact

**None.** No checklist item was added, removed or re-statused by this section. Phase 5 remains *acceptance NOT MET*
(P5-05 OPEN/DEFERRED) and Phase 6 remains IN_PROGRESS (5/10); overall completion stays at **56 %**.

### 32.5 Next task

Draft the approved **testing constitution** (coverage scope, methodology, role/organisation/branch scenario matrix,
defect management, and Live-data protection rules) for owner approval. **No test execution and no write operation
may start before that plan is approved.**

---

## 33. W1 read-only Live discovery — consolidated record (2026-11-14)

**Authority:** CourtZon Test Constitution **v0.5** (approved by the Project Owner 2026-11-14, committed `2771cfae…`
and pushed to `fix/courtzon-live-phase1`). W1 is a **read-only discovery wave**; this section records its output and
the owner-approved F-002 read-only investigation. **No write-enabled UAT was started. No checklist item was added,
removed or re-statused.**

**Environment:** Live frontend `https://www.courtzon.cloud`, API `https://api.courtzon.cloud`.
**Deployed build at measurement:** commit `313664d9b5600434cd8bbdb7a835b8a50a56aa6f`, buildTime `2026-11-13T07:37:19Z`,
expectedMigration `210_refund_engine_head`, node `v22.23.5`.
**Session:** authenticated as `super_admin`; all business calls were `GET`; automatic `POST /auth/refresh`
(session maintenance) only.
**Detailed report:** [`W1_READONLY_DISCOVERY_REPORT_2026-11-14.md`](./W1_READONLY_DISCOVERY_REPORT_2026-11-14.md).

### 33.1 Coverage

| Metric | Value |
|---|---:|
| Distinct admin routes inspected | **119** |
| PASS (loads cleanly; all page GETs 2xx) | **90** |
| FAIL — hard (primary data endpoint 404/500) | **22** |
| FAIL — partial (page loads, ≥1 widget/endpoint fails) | **7** |
| Groups covered | **9 / 9** (+ footer/profile) |

Inspection method: same-origin navigation per route, accessibility snapshot, console-error capture, and
per-navigation network classification (2xx vs 4xx/5xx). "Module present in navigation but data endpoint broken"
is distinguished from "explicit access-denied"; **no explicit 401/403 was observed for `super_admin`** — the
failures are broken/missing endpoints, not authorization denials.

### 33.2 Findings register

| ID | Severity | Area | Finding (one line) |
|---|---|---|---|
| W1-F-001 | S3 *(pre-existing)* | Platform/Security | `GET /metrics` reachable unauthenticated (route templates only; no PII observed); admin System-Health itself calls `/metrics` → 200 |
| **W1-F-002** | **S2** *(potential S1)* — **OPEN** | People/Auth | **Active QA/test accounts on Live**, incl. platform-privileged roles. **Owner decision 2026-11-14: retain all 16 unchanged/active pending the authorization test matrix; exposure accepted and kept visible; F-002 NOT resolved** — see §33.7 |
| W1-F-003 | S4 | Platform | `/health/version` over-discloses build metadata |
| W1-F-004 | S4 | Public/Auth | Raw i18n key `landing.nav.faq` rendered on the login footer instead of "FAQ" |
| W1-F-005 | **S2** | CRM | Entire CRM module 500: `crm/{dashboard,customers,segments,leads,campaigns,communications}` |
| W1-F-006 | **S2** | HR | Entire HR module 404: `hr/{dashboard,employees,departments,leave,attendance,payroll}` |
| W1-F-007 | **S2** | Inventory | Entire Inventory module 404: `inventory/{stock,warehouses,suppliers,purchase-orders}` |
| W1-F-008 | **S2** | Membership | `membership/campaigns` and `membership/rewards` 404 (only `plans` works) |
| W1-F-009 | **S2** | Finance | `/admin/withdrawals` list 500 (stats + assignable-admins 200); also breaks the Reception widget |
| W1-F-010 | **S2** | Notifications | `/admin/templates` 500 (template management unusable) |
| W1-F-011 | **S2** | BI | `/bi/dashboard` 500 |
| W1-F-012 | S3 | BI | `/bi/client-errors?limit=60` 500 (web-vitals 200) |
| W1-F-013 | S3 | Academy | Frontend sends `limit=200/500`; backend caps `limit ≤ 100` → 400 on program/group/session dropdowns |
| W1-F-014 | S3 | League | Divisions page calls `GET /admin/leagues/NaN/divisions` → 500 when no league is selected |
| W1-F-015 | S3 | Accounting | Invoices page calls `GET /users?limit=200` → 404 (wrong path; should be `/admin/users`) |
| W1-O-001 | S4 | Commerce | Brands page loads logos from third-party `placehold.co` (privacy/CSP/availability consideration) |

**Severity totals:** S1 = **0** · S2 = **8** · S3 = **5** (4 newly discovered in this sweep + 1 pre-existing
`W1-F-001`) · S4 = **3** (2 defects + 1 observation).

**W1 report count reconciliation (verified against the detailed report):** the detailed report tallies
`S2 = 8 · S3 = 5 · S4 = 3`. The owner-facing summary records **4 open S3 findings** as *newly discovered in the
Phase-2 page sweep* (`W1-F-012…F-015`); `W1-F-001` is the pre-existing S3 carried from the earlier Phase-1/auth pass.
Total open S3 = 5. No finding is double-counted.

### 33.3 Explicitly NOT RUN

| Dimension | State | Reason |
|---|---|---|
| Role × scenario matrix (any non-`super_admin` role) | **NOT RUN** | Requires approved test accounts; out of read-only scope. Super Admin access does **not** prove other roles. |
| Cross-tenant / organisation isolation | **NOT RUN** | No probing of other organisations by guessing IDs (prohibited). |
| Realtime RT-1…RT-6 (room scoping, event correctness, live UI refresh, tenant isolation, reconnect, idempotency) | **NOT RUN** | Requires a state change or a second session (write-enabled). Connection-only observation in §33.4. |
| Write scenarios (create/update/delete/approve/refund/…) | **NOT RUN** | Read-only wave. |
| Physical iPhone / Android device verification | **NOT RUN** | No device/simulator test performed. |

### 33.4 Responsive and realtime observations

| Check | Result |
|---|---|
| Desktop 1920×1080 | **PASS** — full sidebar + full data table |
| Mobile 390×844 | **PASS with UX note** — hamburger + off-canvas sidebar; table horizontally scrollable; filter row clipped at 390 px (needs horizontal scroll); no layout break, no console errors |
| Realtime connection | Realtime bundle loaded and the app showed a **"Connected"** indicator on `/admin/users` → transport established. **Event-level RT-1…RT-6 remain NOT RUN.** |

### 33.5 W1 Exit Gate

**NOT MET.** Reasons: 8 S2 findings open; role/tenant matrix NOT RUN; Realtime dimension NOT RUN; the §5.5
transition-to-write gate has not been passed. Write-enabled UAT must not begin until the W1 output is explicitly
approved and the §5.5 gate is recorded. **F-002 remains open by explicit Owner decision (§33.7.6) and is not counted
as closed.**

### 33.6 Percentage impact

**None — overall completion remains 56 % (56 / 100).**

Calculation/justification: the release percentage counts **only `DONE` items of the 100-item plan checklist** (§1).
W1 is a discovery wave defined by the approved Test Constitution; it is **not** a scored checklist item, and this
operation changed **no** item status (no item was added, removed or re-statused). Therefore the numerator and
denominator are unchanged. This follows the same documented precedent as §32.4. Recalculation would only be
required if a scored checklist item were re-statused; none was.

### 33.7 F-002 read-only investigation (owner-approved, 2026-11-14)

**Method (strictly read-only):** existing authenticated `super_admin` UI session; `/admin/users` list observation;
host `/admin/users` page source; the project's own documentation (`E2E_SCENARIO_MATRIX.md`, `P6_HANDOVER_2026-11-02.md`);
and `GET`-only page requests. **Not performed:** logging in as any QA account, password reset, deactivation,
deletion, role/permission changes, DB/SQL access, credential or hash inspection, cross-organisation ID probing.
**No phone numbers, emails, tokens or secrets are reproduced in this record.**

#### 33.7.1 Accounts observed (display labels only — no contact data)

Page 1 of the paginated `/admin/users` list showed **16** QA-named accounts, all with status **`active`**
(no `suspended`/`banned`):

| # | Display name (test label) | Roles shown | Status | Joined | Privileged? |
|---|---|---|---|---|---|
| 1 | QA Read Only | Read Only Admin, Player | active | 2026-11-11 | Yes (read-only admin) |
| 2 | QA Master Admin | Master Admin, Player | active | 2026-11-11 | **Yes (platform master admin)** |
| 3 | QA Auditor | Auditor, Player | active | 2026-11-11 | Yes (auditor) |
| 4 | QA Accountant | Accountant, Player | active | 2026-11-11 | Yes (accountant) |
| 5 | QA Finance Manager | Finance Manager, Player | active | 2026-11-11 | Yes (finance manager) |
| 6 | CZ QA D11 | Player | active | 2026-11-02 | No |
| 7 | CZ QA D09 | Player | active | 2026-11-02 | No |
| 8 | QA Padel Acceptance | Player | active | 2026-11-02 | No |
| 9–16 | CZ QA tpt05…tpt12 20261031 (8 accounts) | Player | active | 2026-10-31 | No |

The list is paginated (20/page); **the total number of QA-named accounts was not queried** (avoiding unnecessary
PII exposure). The five privileged accounts are **global-scope** roles: the list's role filter is populated from
`GET /roles?scope=global`, and these role slugs are the platform (global) roles in the permission templates.

#### 33.7.2 Provenance — confirmed

- **CONFIRMED:** the five privileged accounts (#1–#5) were **deliberately created on 2026-11-11** as dedicated QA
  actors for D4 authenticated authorization testing on Live. `E2E_SCENARIO_MATRIX.md` §3.4c records exactly five QA
  accounts with the mapped roles (`finance-manager`, `accountant`, `auditor`, `master-admin`, `read-only-admin`),
  states the existing `player` role was retained, and records that they were exercised against six financial-report
  endpoints on Live. Names, roles and creation dates match the live list.
- **CONFIRMED:** `P6_HANDOVER_2026-11-02.md` carries **D-05 — "QA/test data in production"** as **OPEN** (owner
  decision pending: soft-hide vs delete), covering a QA tournament, coach accounts and TEST products.
- **CONFIRMED (gap):** D-05 is dated **2026-11-02**, i.e. **before** the five privileged QA accounts were created
  (2026-11-11). D-05 therefore does **not enumerate** these five platform-privileged accounts. The account-level
  disposition is tracked only implicitly via the E2E matrix, not as a release open item.
- **CONFIRMED:** no seed/fixture script in the repository creates these accounts (repo-wide search matched only
  documentation). The handover records that QA credential/session files are stored **outside the repository**
  (paths omitted there); credentials were **not** inspected here.
- **CONFIRMED:** the account names are explicit QA labels (e.g. `QA …`, `CZ QA …`), and the E2E matrix documents
  their test purpose — evidence supports classifying them as **test accounts, not legitimate operational accounts**.

#### 33.7.3 Unknowns / assumptions (not established)

| Item | State |
|---|---|
| Organisation associations | **UNKNOWN** — the Users list has no organisation column; the edit modal can show an organisation selector, but it was not opened (avoiding PII). Not probed via `/admin/users/:id/organisations`. |
| Total count of QA accounts | **UNKNOWN** — page 1 only; total not queried. |
| Credential strength / custody / rotation | **UNKNOWN** — files are outside the repo; not inspected. |
| Recent authentication by these accounts | **UNKNOWN** — would require session/audit correlation (not performed). |
| Whether suspension revokes live sessions | **PARTIALLY VERIFIED** — new login is blocked (`AccountNotActiveError`) and refresh resolution requires `account_status='active'`; the auth middleware itself has no `account_status` check, so an already-issued access token may remain valid until expiry (TTL not measured). |

#### 33.7.4 Risk statement

Five **active, platform-privileged** QA accounts (including **master-admin**) exist in production, and their
credentials are held outside the repository. This is a credential-exposure / unauthorised-access risk. **No
cross-tenant exposure and no privilege anomaly were discovered** (each account holds exactly the documented roles;
no stop condition was triggered). Rated **S2**, with **potential S1** if credentials are weak, shared or leaked
(not tested — testing would require an authentication attempt, which is out of scope).

**Owner disposition (2026-11-14):** retain all 16 accounts active and unchanged pending the authorization test
matrix; the exposure above remains **open and documented** (see §33.7.6).

#### 33.7.5 Decision package (F-002) — inputs only (Owner decision in §33.7.6)

| Option | Supporting evidence | Operational impact | Data/audit risk | Approval / permission | Reversible? |
|---|---|---|---|---|---|
| **A. Keep active** | Accounts are documented test actors; may be needed for the remaining role-matrix (D4) and W2–W4 waves | None now; keeps matrix testing unblocked | Credential-exposure risk persists indefinitely; S2 stays open | Owner decision (explicit `ACCEPTED_RISK`) | n/a |
| **B. Disable / deactivate** (`account_status='suspended'` via `PUT /admin/users/:id`, `superAdminGuard`) | Removes login capability while retaining identity, roles and history; aligned with least privilege | Role-matrix tests using these actors pause until re-enabled | Lowest: user row, roles, scopes and history retained; emits `user:suspended`. Suspension blocks **new logins** (`AccountNotActiveError`, `auth.service.ts:537`) and **refresh** (session query requires `account_status='active'`, `auth.controller.ts:231`); an already-issued access token may remain valid until expiry (auth middleware has no `account_status` check; TTL not measured here) | `super_admin` | **Yes** — set back to `active` (emits `user:activated`) |
| **C. Soft-delete** (`DELETE /admin/users/:id` → `deleted_at`, `account_status='deleted'`) | Hides accounts from the admin list; matches "soft-hide" wording in D-05 | Accounts disappear from admin views; harder to reuse for tests | Retains the DB row (soft), **but** cascades coach/seller/referee profile deactivation **and auto-cancels the user's non-terminal bookings** — side effects on any QA account that holds real bookings (e.g. a "Padel Acceptance" actor). No UI restore path | `adminGuard` + `users.delete` permission (`super_admin`) | **Partially** — technically restorable via DB/manual, **no application restore path** |
| **D. Hard delete** (physical row removal) | Only if accounts are provably test-only **and** carry no financial/audit history | Full removal | Highest: may break referential/historical records; not supported by the current endpoint (which is soft) and contrary to the historical-data policy | Requires DB-level privileged action (prohibited without separate approval) | **No** |

**Decision package (analysis retained for audit).** Options A–D above were the decision inputs. The Owner has
selected **Option A — keep active** (see §33.7.6). **No option was executed** and no account was modified.

#### 33.7.6 Owner decision record — F-002 (2026-11-14) — **DECIDED**

The Project Owner reviewed the F-002 investigation and decision package and has **explicitly decided** to retain
the QA accounts. This is a recorded **Owner decision**, not an unresolved recommendation to disable them.

1. **Keep active** — all five privileged QA accounts remain `active`.
2. **No mutation** — do not suspend, deactivate, delete, soft-delete, re-role, or reset the password of any of them.
3. **Preserve** — all **16** observed QA accounts remain unchanged.
4. **Classification** — the five privileged accounts are **intentionally retained QA/UAT identities**, pending
   completion of the authorization test matrix.
5. **Status** — the security exposure remains **documented and visible**; **F-002 is NOT resolved** and remains
   **OPEN** (severity S2, potential S1).
6. **Revisit trigger** — re-evaluate only when the authorization test matrix is complete, or earlier if a concrete
   credential-exposure signal appears.

**Owner rationale (recorded):** the five privileged accounts may be required shortly for the upcoming role and
authorization testing, so disabling them now would block that work.

This decision authorizes **no write-enabled UAT** and **no production change**; the §5.5 transition gate still
applies. No account was modified while recording this decision.

### 33.8 No-production-change confirmation

- Business requests: **`GET` only**. No `POST`/`PUT`/`PATCH`/`DELETE` to business endpoints.
- Only automatic `POST /auth/refresh` (session maintenance) occurred; no business data touched.
- No SQL/DB access, no seeds, no migrations, no Docker build/restart, no Git staging/commit/push, no deployment.
- No QA account was logged into, reset, disabled, deleted or re-roled; no credentials/hashes inspected.
- **Owner decision recorded (F-002, 2026-11-14):** retain all 16 QA accounts active and unchanged pending the
  authorization test matrix; **no account was modified**, and F-002 remains open (§33.7.6).
- Working tree after this documentation operation: only ` M opencode.json` (pre-existing approved config) and this
  file's edits (verified by `git status`).

---

## 34. P1 Inventory implementation, migration 211 and access hardening (2026-11-16)

**Document role:** record of completed engineering work and its limits. **No UAT was executed for this work.**
No phase percentage, phase state, or earlier decision (including F-002) is changed by this section.

### 34.1 Commits (pushed to `origin/fix/courtzon-live-phase1`)

| Commit | Subject | Scope |
|---|---|---|
| `127a525d` | `feat(inventory): organisation-scoped Inventory backend` | `inventory-access.ts` + repository, `/org/:orgId/inventory/*` routes, policy/templates (TS + MJS), permission registry |
| `63ae5be0` | `fix(security): enforce platform and active-role authorization` | `requirePlatformAdmin`, global-only `isPlatformAdmin`/`hasGlobalPermission`, active-role predicates |
| `3d374691` | `fix(users): prevent credential fields in admin user responses` | `credentials.ts`, explicit user columns, service redaction, two regression specs |
| `31401e6f` | `feat(inventory): organisation Inventory workspace UI` | organisation scope context, capability-gated tabs/actions, org navigation + parity |
| `617cfdd0` | `fix(admin): redirect inventory index to stock levels` | `/admin/inventory` -> `/admin/inventory/stock` + route test |
| `ac0f0c2f` | `chore(deploy): make startup role-template sync opt-in` | entrypoint, compose, `.env.example` |
| `591df819` | `feat(inventory): add P1 permissions and role grants` | `database/migrations/211_inventory_p1_permissions_grants.sql` |

Verified at review time: `HEAD = 591df8198db217a4829b99e33693c28850de370f`,
`origin/fix/courtzon-live-phase1 = 591df819...`, divergence `0 0`.

### 34.2 Migration 211 (verified locally and inside the built image)

| Item | Evidence |
|---|---|
| File | `database/migrations/211_inventory_p1_permissions_grants.sql` - 754 lines, 38,154 bytes, SHA-256 `A714AC5FCCDECDED11AD3B39367FA82E36F25B2E6BC3C183A2BB88D0A9522EEA` |
| Classification | `-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE` (line 2) |
| Design | `CREATE PROCEDURE ... SQL SECURITY INVOKER`; `START TRANSACTION` first; `EXIT HANDLER ... ROLLBACK/RESIGNAL`; row/gap locks before the snapshot; no `-- DOWN:` |
| DML | exactly 8 permission inserts + 47 role grants (asserted with `ROW_COUNT`) |
| Postconditions | 16 `inventory.%` keys; 5 `sidebar.inventory*` preserved; per-role 16/15/9/6/3/7/7 = 63; org-scoped Inventory grants = 0 |
| Local execution (2026-11-15, local Docker DB only) | 8 rows (ids 22377-22384) + 47 grants; verified matrix 16/15/9/6/3/7/7; org-scoped = 0 |
| Image verification (2026-11-16) | `courtzon-backend:latest` = `sha256:43b15d4132a30e9d97ecf342ffa474d902ad9333b50326a6b80b3fce38edd4ab`; the file inside the image matches the same SHA-256; `/app/expected-migration.txt` = `211_inventory_p1_permissions_grants` |

**Not done:** migration 211 was **not** applied to Live from this session and no Live deployment occurred.
Prerequisites before any production run: (a) read-only `--status` proving 211 is the only `[PENDING]` file;
(b) the migration account must hold `CREATE ROUTINE` (211 creates a stored procedure); (c) explicit owner approval.

**Environment note:** the local backend **container** still runs the previous image (`4e7e18d874d5`, healthy);
the rebuilt image containing 211 exists but has not been activated (no restart was performed).

### 34.3 `password_hash` exposure fix

| Item | Evidence |
|---|---|
| Root cause | `RBACRepository.getUserById()` used `SELECT u.*`, so `users.password_hash` reached `GET`/`PUT /admin/users/:id` |
| Fix | Explicit 25-column selection plus fail-closed `stripCredentialFields()` at the service boundary; both `GET` and `PUT` covered |
| Files | `backend/src/shared/utils/credentials.ts`, `backend/src/modules/rbac/application/rbac.service.ts`, `backend/src/modules/rbac/infrastructure/repositories/rbac.repository.ts` |
| Tests | `user-detail-credentials.spec.ts` (payload) and `user-detail-query-columns.spec.ts` (query shape); RBAC suite 278 tests passed |
| Local runtime evidence | anonymised `GET /admin/users/:id` -> 200, 44 keys, 0 credential-like keys, `password_hash` absent |

**Not verified:** the Live runtime response (no platform-admin session was used).

### 34.4 `/admin/inventory` index redirect

| Item | Evidence |
|---|---|
| Fix | `<Route path="inventory" element={<Navigate to="/admin/inventory/stock" replace />} />` inside the admin route group |
| Files | `frontend/src/App.tsx` |
| Test | `AdminInventoryRedirect.spec.tsx` (5 tests passed) |
| Local runtime evidence | browser URL became `/admin/inventory/stock`; Stock Levels rendered; zero console errors |

### 34.5 Role-template startup sync is now opt-in

| Item | Evidence |
|---|---|
| Change | Sync wrapped by `COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP` (default `0`); migrations remain governed by `COURTZON_SKIP_STARTUP_DB_SYNC` |
| Files | `backend/docker-entrypoint.sh`, `docker-compose.yml`, `.env.example` |
| Verification | `bash -n` clean; startup log observed `COURTZON_SKIP_STARTUP_DB_SYNC=1 - skipping migrations and role-permission sync` |

### 34.6 Impact on P6-06 (no percentage change)

P6-06 requires **executing** marketplace/inventory/payments/subscriptions/accounting. The Inventory code and
migration are complete, but **no UAT was executed**, so:

| Sub-area | Status |
|---|---|
| Marketplace | NOT RUN |
| Inventory | NOT RUN (code/migration complete; execution pending) |
| Payments | NOT RUN (P5-05 remains BLOCKED) |
| Subscriptions | NOT RUN |
| Accounting | NOT RUN |

=> P6-06 stays **TODO**; Phase 6 remains **5/10**; overall remains **56%**. No PASS is recorded in this section.

### 34.7 Known UI/API discrepancy (found by code audit, not fixed here)

`auditor` and `read-only-admin` hold `dashboard.view` and all five `sidebar.inventory*` keys, so the admin sidebar
shows the Inventory section - but every `/admin/inventory/*` API call is rejected by `requirePlatformAdmin()`
(`403 Platform administrator access required`) because neither holds `super_admin` or `platform.admin`.
Server-side authorisation is correct; the UI is misleading. A separate ticket is required.

### 34.8 No-production-change confirmation

- No Live database write, no migration executed on Live, no seed, no account creation or modification.
- No deployment, no Coolify/Hostinger change, no container restart, no Docker build during this documentation step.
- No Git commit or push in this step; the working tree contains only this file's edit plus the pre-existing
  `M opencode.json` and the untracked `docs/release/W1_READONLY_DISCOVERY_REPORT_2026-11-14.md`.
- No UAT result is claimed; nothing in this section is evidence of a PASS.

---

## 35. Post-remediation RBAC verification — Scenario A (2026-11-17)

**Document role:** append-only record of one completed Live verification. **No phase state, checklist row, or
percentage is changed by this section.** Phase 6 remains **5/10**, overall remains **56 %**, **P6-06 remains TODO**
(the Inventory UAT C7–C12 statuses are unchanged), and no programme-wide completion is claimed.

**Deployment:** Hostinger Live · commit `5742fb45b2576a9583596de9fb56a20b7b69575e`
(`/health/version`: `gitCommitSource=image`, `gitCommitConsistent=true`, `buildTime 2026-11-17T06:45:58Z`) ·
`courtzon_v3` · MySQL 8.0.46.

### 35.1 Remediation applied before this verification (owner-authorised)

| Item | Value |
|---|---|
| Rows removed | **44** `role_permissions` (22 organisation roles × 2 keys) |
| Keys removed from organisation roles | `marketplace.moderate` (216) · `marketplace.player.activate` (22646) |
| Roles affected | 12 `org-admin` + 10 `shop-admin`, 21 organisations (6, 19–38) |
| `role_permissions` total | 7,726 → **7,682** |
| Organisation-role links for both keys after | **0** |
| Global links after | `marketplace.moderate` **5** · `marketplace.player.activate` **6** · `marketplace.complaints.approve` **4** |
| Global role 14 (`marketplace-manager`) | unchanged — **73** permissions, **3** keys |
| Policy guard | `org-permission-policy.ts` `PLATFORM_ONLY_PREFIXES` (`:151/:152/:157`), rejection before `ORG_ASSIGNABLE_PATTERNS` |

### 35.2 Scenario A — authenticated organisation-role denial

| Field | Value |
|---|---|
| Test identity | User **127** · TEST_ADMIN (existing documented identity) · role `org-admin` · role ID **1116** · organisation **35** |
| Executed by | **Project owner manually**, Chrome DevTools Console on `https://www.courtzon.cloud` (OpenCode did not execute) |
| Request shape | same-origin `fetch` · GET only · `credentials: 'include'` · `Accept: application/json` · no body read · no redirects |

| ID | GET route | Expected | Actual | `Content-Type` | UTC |
|---|---|---|---|---|---|
| A1 | `/marketplace/admin/products` | 403 | **403** | `application/json; charset=utf-8` | 2026-11-17T20:49:52.240Z |
| A2 | `/admin/marketplace/complaints` | 403 | **403** | `application/json; charset=utf-8` | 2026-11-17T20:49:52.603Z |
| A3 | `/marketplace/admin/orders` | 403 | **403** | `application/json; charset=utf-8` | 2026-11-17T20:49:52.744Z |
| A4 | `/marketplace/admin/sellers` | 403 | **403** | `application/json; charset=utf-8` | 2026-11-17T20:49:52.862Z |
| A5 | `/marketplace/admin/upgrade-requests` | 403 | **403** | `application/json; charset=utf-8` | 2026-11-17T20:49:52.969Z |
| A6 | `/marketplace/admin/reviews` | 403 | **403** | `application/json; charset=utf-8` | 2026-11-17T20:49:53.100Z |

**Scenario A result: PASS — 6/6 authenticated HTTP authorization checks.** See
`docs/release/COURTZON_LIVE_C7_C12_AUDIT.md` **A19** (linked to the earlier A14/A15/A18 blocked attempts).

### 35.3 Unchanged statuses (explicit)

| Item | Status |
|---|---|
| Scenario B — global Marketplace Manager | **BLOCKED** (no active user holds global role 14; no account created) |
| Scenario C — Inventory organisation isolation | **BLOCKED** (no organisation role holds `inventory.*`; no account created) |
| C7–C12 Inventory UAT | **Unchanged** (all still NOT RUN / PARTIAL as previously recorded) |
| Phase 6 / overall percentage | **Unchanged (5/10 · 56 %)** — not re-scored by this verification |

### 35.4 No-change confirmation

Documentation only: no application code, database, account, role, membership, scope or permission was modified; no
backup/temp files, migrations, seeds, Docker rebuild/restart, Git push or deployment were performed for this update.

---

## 36. C7 org-admin extension — Hostinger Live (2026-11-18)

**Document role:** append-only record of one read-only UAT execution. **No phase state,
checklist row, or percentage is changed by this section.** Phase 6 remains **5/10**,
overall remains **56 %**, **P6-06 remains TODO**, and **C7 remains PARTIAL**.

**Deployment:** `b894197ebb174af150a3f9b8a3e8eaf8cd7984f9` · Hostinger Live · migration 211.

**Identity:** TEST_ADMIN · User **127** · `org-admin` · role **1116** · organisation **35**
(existing documented account; no account created).

### 36.1 Observed results

| Check | Result |
|---|---|
| `/org/35/info`, `/org/35/dashboard` | **200** (org context `TEST_ORG`) |
| `/admin` | Visible **Access denied** |
| `/admin/inventory` | Final URL unchanged · visible **Access denied** |
| `/admin/inventory/stock` | Final URL unchanged · visible **Access denied** |
| Document navigation | **HTTP 200** SPA HTML — **not** an API 403 |
| XHR `/admin/inventory/*` | **0** |
| POST/PUT/PATCH/DELETE | **0** |
| Console errors / 403 loop | **0** |
| Admin sidebar / Command Palette | **NOT OBSERVABLE** (`/admin` denied first) |

### 36.2 C7 status (unchanged score)

**C7 — PARTIAL.** `super_admin` / `auditor` / `read-only-admin` / `accountant` verified
earlier; **org-admin PARTIAL** (admin shell denial verified, sidebar/palette not
observable); `marketplace-manager` / `receptionist` **BLOCKED**.

**No PASS is recorded for C7 or P6-06 by this section. No backend 403 is claimed.**
No database write, account/permission change, code edit, deployment or restart occurred.

---

## 37. Nov 18 Live real-user review — LOCAL-ONLY defect fixes (2026-11-18)

Scope: local code fixes for review findings UR-01…UR-08. Branch `fix/courtzon-live-phase1`,
base `c79aec19bf8d30a687d4bd5be3d82d2937ec466c`. **No Live write/deployment, no schema or seed
change, no role/permission assignment change, no Live or user-data modification. The local
integration test inserts and removes only its own fixture rows in the local `courtzon_v3`.** Pre-existing
uncommitted files (`opencode.json`, `docs/release/W1_READONLY_DISCOVERY_REPORT_2026-11-14.md`)
were left untouched and are excluded from the commit.

### 37.1 Fixes applied (executed evidence)

| ID | Class | Root cause | Fix | Evidence |
|---|---|---|---|---|
| UR-02 / W1-F-009 | S2 bug | `withdrawalService.list()` ran through `pool.query()` (text protocol) but passed `LIMIT`/`OFFSET` as strings → MySQL `ERROR 1064` and a 500 on `/admin/withdrawals` | Numeric, clamped `page`/`limit`/`offset` and numeric params; count-query joins aligned with the data query (`user_wallets`, `assigned`) | Local SQL reproduction: `LIMIT '20' OFFSET '0'` → 1064, numeric literals OK; `withdrawal-list.unit.spec.ts` **4 PASS**; `withdrawal-list.integration.spec.ts` **2 PASS** against local `courtzon_v3` |
| UR-01 / UR-04 | S2/S3 bug | HTTP 403 from dashboard/bookings/orders APIs was treated as empty query data → zero KPIs plus "No bookings/orders found" | New shared `AdminDataErrorState` (403 → "Access denied"; 401 → session expired; 5xx/network → retryable; never echoes backend text) wired into `AdminDashboard`, `BookingsTable`, `OrdersPage` | 4 new frontend test files (**14 PASS**) covering 403 vs genuine 200-empty; existing route-guard/AdminLayout suite **34 PASS** |
| UR-03 | S3 RBAC bug | Dashboard quick actions and Action Center links rendered regardless of the viewer's route permissions | Shared `canAccessAdminPath()` is now the single predicate for both the `/admin` route guard and links; "Create Organisation" additionally requires `organisations.create`; unauthorized actions are omitted (not CSS-hidden) | `AdminDashboard.access.test.tsx` allowed + denied cases PASS; `AdminLayout.access.test.tsx` / `routeGuards.test.tsx` **34 PASS** |
| UR-07 | S4 UI bug | Badge rendered only `roles[0]`, which is arbitrary on a multi-role account (admin session displayed "player") | Render all assigned roles, truncating visually with the full list in `title` | New regression assertion PASS (`player · accountant`) |

### 37.2 Reviewed — no code change justified

| ID | Finding | Disposition |
|---|---|---|
| UR-05 | Live gateway is `paymob` | Live configuration, not a code defect. No mock/simulation exists; gateway config and credentials untouched (out of scope). |
| UR-06 | `platformGitCommit: "unknown"` | Traced to `backend/src/app.ts:532` → env-only runtime `SOURCE_COMMIT`; Coolify supplies it at **build** time only. Canonical `gitCommit` / `imageGitCommit` with `gitCommitSource: "image"`, `gitCommitConsistent: true` is documented and correct (ADR-006, health contract §61). No reporting change made. |
| UR-08 | Consumer surfaces redirect to `/admin` | Intentional permission-based routing in `ProtectedRoute` via `hasPlatformAdminAccess()` (`dashboard.view` / `platform.admin`), already covered by `routeGuards.test.tsx:217`. This is account permission data, not a code defect; no role/permission assignments were changed. |

### 37.3 Verification (honest, includes failures)

| Check | Result |
|---|---|
| Targeted frontend tests (6 files) | **48 PASS** |
| Targeted backend tests (2 files) | **15 PASS** |
| Full frontend suite | **FAIL** — 17 failures/3 worker timeouts in 5 unrelated files (tournament eligibility 3×5s timeouts, tournament create wizard 10×5s timeouts, org accounting 3×5s timeouts, `AdminInventoryRedirect` 1 failure under load). `AdminInventoryRedirect` + `AdminTournamentsRedirect` re-run in isolation: **12 PASS**, confirming load-related flakiness, not a regression from this work. |
| Full backend suite | **FAIL** — 22 failures in 8 files, all outside the change set: manifest drift (`211_inventory_p1_permissions_grants.sql` present but pinned `schemaHead=210`, hash/count mismatch), 17 `bootstrap-preflight` assertions, bash/guard timeouts, 2 academy 5s timeouts; **5814 tests passed**. |
| `node scripts/ci-validate.js` | **FAIL — BUILD BLOCKED, 217 pre-existing errors** (SQL outside repository / presentation-layer DB access across hundreds of legacy files; guard keys `a`/`b` from test fixtures). No new violation was introduced by the changed files. |
| `npm run build` (frontend) | **PASS** (`tsc -b` + Vite + PWA injection) |
| `npm run build` (backend) | **PASS** (translation artifact + `tsc`) |
| Docker rebuild / health | see §37.4 |

### 37.4 Local container state (executed 2026-11-18)

| Check | Result |
|---|---|
| `docker compose build backend frontend` | **PASS** — exit `0`; backend config digest `sha256:25a6aef9afc3726a843d06c7f8e413900fd36de04e1efb3472a9b4a25b2e3be4`, frontend config digest `sha256:419044420ca99f757cbeb90653dcca86fd2b67ba45770f353787d62f4cd4c858`; no errors (only npm/Vite/Browserslist/chunk-size warnings) |
| `docker compose up -d backend frontend` | **PASS** — both containers recreated from the new images; MySQL/Redis remained up; `backend healthy`, `frontend healthy` |
| `curl http://localhost:3000/health` | **HTTP 200** — `status:"ok"`, database/redis/memory all `ok` |
| `curl http://localhost:3000/health/version` | **HTTP 200** — local image reports `gitCommit:"unknown"`, `gitCommitSource:"unknown"` because this local `docker compose build` has no `SOURCE_COMMIT` build argument; this does not alter the UR-06 Live finding or code |
| `curl http://localhost:5173` | **HTTP 200** |

No production/Live container, image, database or deployment was touched.

### 37.5 Status

No phase status or percentage changes: these are local defect fixes under the existing
**Phase 5 (9/10) + Phase 6 (5/10), D-01** state; overall completion stays **56 %**.
Live deployment is **NOT authorized** in this campaign; Hostinger was not contacted.
Code commit: `ce768f64` (`fix(uat): resolve Nov 18 live review defects locally`), pushed to
`origin/fix/courtzon-live-phase1`.

---

## 38. Post-deployment verification + frontend stabilisation + baseline governance review (2026-11-18)

**Document role:** append-only investigation record. **No phase state, checklist row or percentage changes.**
Phase 6 remains **5/10**, Phase 7 **10 %**, overall **56 %**, P6-06 **TODO**, P5-05 **OPEN/DEFERRED** under D-01.
This section is **NOT** an authorisation to change baseline artifacts, database structures or deployment.

### 38.1 Current state and preservation

| Item | Observed value |
|---|---|
| Branch / HEAD / remote | `fix/courtzon-live-phase1` · `d506fb12b83649421da864f1402ad4cc5a2876e8` (both local and remote) |
| Pre-existing uncommitted work | `M opencode.json`, `?? docs/release/W1_READONLY_DISCOVERY_REPORT_2026-11-14.md` — untouched, excluded from all work |
| Live API | `https://api.courtzon.cloud/health` **HTTP 200** (db/redis/memory ok); `https://www.courtzon.cloud/health` returns SPA HTML, not JSON |
| Live version | `/health/version` **HTTP 200** — `gitCommit=d506fb12…`, `gitCommitSource=image`, `gitCommitConsistent=true`, `buildTime=2026-11-18T03:26:15Z`, `expectedMigration=211_inventory_p1_permissions_grants`, `platformGitCommit=unknown` (ADR-006, UR-06) |
| Docker | all six containers up; `courtzon-backend`, `courtzon-frontend`, `courtzon-mysql`, `courtzon-redis` healthy |

### 38.2 Live read-only UAT result

| ID | Result | Evidence |
|---|---|---|
| UR-01 | **PASS** | `/admin/dashboard` XHR 403 → visible `Access denied` / `You don't have permission to view dashboard data.` after removing a stale service worker + 3 caches; both stale bundle `AdminDashboard-IRoQRbeW.js` and fresh `AdminDashboard-Bc-_yhtO.js` + `AdminDataErrorState-BChySxSk.js` checked |
| UR-02 | **PASS** | `/admin/withdrawals?page=1&limit=20`, `?page=2&limit=5`, `?page=999&limit=7` → **200** with JSON `{data:[],total:0,page,limit}`; withdrawal queue page renders `No withdrawal requests.` |
| UR-04 | **PASS** | `/admin/bookings` XHR 403 → visible `Access denied` / `…booking data.`; `/marketplace/admin/orders` XHR 403 → visible `Access denied` / `…marketplace order data.` |
| UR-03 | **BLOCKED** | Dashboard quick actions / Action Center not observable: the only account (`qa.acc@courtzon.test`, roles `player`+`accountant`, 199 permissions, `platform.admin=false`) is denied `/admin/dashboard` |
| UR-07 | **BLOCKED** | Deployed bundle contains the all-role rendering (`E.join(' · ')`), but the badge cannot be observed on a denied dashboard; no second account/OTP available |

No Live write, payment, gateway call, migration, seed, deployment or manual SQL was performed.

### 38.3 Frontend test stabilisation (test-only)

Five reported files were re-investigated. Only four were changed; `TournamentCreatePage.spec.tsx`
passed 46/46 in isolation, in the 5-file group and in two full runs — its 10 timeouts were worker/resource
pressure, and an attempted `findByText`→`getByText` rewrite broke 26 tests and was fully reverted.

| File | Root cause | Minimal fix |
|---|---|---|
| `EligibilityFormGenderAge.phase4.test.tsx` | live React Query `useQuery('/player-levels')` could settle after unmount under load | mock `useQuery` to return `{data:[]}` synchronously; drop wrapper |
| `OrgAccountingRecordsPage.test.tsx` | two `findByText('Accounting Records')` polled a heading rendered synchronously | `getByText` at those two assertions |
| `OrgAccountingPeriodsPage.test.tsx` | module-level `QueryClient` shared state; `confirm` stub could leak | fresh `QueryClient` per render; `afterEach(vi.unstubAllGlobals)` |
| `AdminInventoryRedirect.spec.tsx` | fixed 1500/800/500 ms sleeps instead of condition waits | `findByText` / `findAllByRole` / `waitFor` / `act` flush |

Verification (independently re-executed by the coordinator): 5 files together **84/84 PASS**;
full suite **172 files / 1649 tests PASS** (127.02 s); `tsc -b --force` clean (agent run).
No timeout was increased, no test skipped, no assertion weakened, no product source changed.

### 38.4 Backend baseline divergence — evidence

| Question | Evidence-backed answer |
|---|---|
| Source of 210 | `database/baseline/baseline-requirements.json:5` (`schemaHead`), `:8` (`schemaHeadEvidence.head`); committed `database/baseline/001_courtzon_v3.manifest.json:12`, `:13-21`, `:73897-73898`, `:75573-75574` |
| Source of 211 | `database/migrations/211_inventory_p1_permissions_grants.sql` (highest prefix, `PRODUCTION_SAFE`, DML-only); static validator `computedHead`; Docker-baked `expected-migration.txt`; Live `/health/version` `expectedMigration` |
| Why | Commit `591df819` changed **only** the 754-line migration file (`1 file changed`). Comparable migration commits (`f0795aca`, `427efa0b`, `7d2a7a56`) updated both baseline artifacts. This is an omission, not a deliberate earlier-baseline marker. |
| Implementation | §34.2: 8 permission inserts + 47 grants, fail-closed preconditions, local Docker execution verified, image SHA-256 verified |
| Applied on Live | **NOT OBSERVABLE** read-only. Documentary record §36 names deployment `b894197e` with migration 211; Live reports the baked *expected* migration. No `migration_history` row was inspected. |
| Code expectation | `baseline-manifest.ts:675-686` requires `schemaHead === max(migration prefix)`; `static-validation.ts:646-655`; `Dockerfile:63`; all expect 211 |
| Dependent checks | `baseline-manifest.spec.ts` (42 skipped, driver throws), `static-validation.spec.ts` (1 failure, 8 drift findings), `bootstrap-preflight.spec.ts` (17 cascading failures, `fatal.stage='static'`); **not** `scripts/ci-validate.js` (only checks file existence) |
| Read-only gate | `npx tsx backend/scripts/baseline-manifest.ts --check` → `requirement 'schemaHead' failed: highest migration prefix is 211, requirements pin 210`, exit 2 |
| Targeted reproduction | 3 spec files → **18 failed / 26 passed / 42 skipped**; full backend suite **5826 passed / 18 failed / 42 skipped** |
| Other failures | 4 former timeouts (rate-limit, academy G1/G3, checksum/guard) no longer reproduce; classified as load flakes, no timeout changes made |

**Conclusion:** the divergence is an **erroneous stale artifact**, not an intentional earlier baseline and not evidence of a
Live schema inconsistency. Updating it cannot hide a schema defect because the generator independently parses 211 and
rejects DDL in a content-only/PRODUCTION_SAFE head.

### 38.5 Baseline change proposal — NOT IMPLEMENTED, owner approval required

**Recommended: Option A (minimal).** No change may be applied without explicit owner approval.

1. `database/baseline/baseline-requirements.json`
   - line 5: `"schemaHead": "210"` → `"211"`
   - line 8: `"schemaHeadEvidence": { "head": "210" }` → `"head": "211"`
   - `contentOnly` is left unchanged: adding `"211"` is optional and would enlarge the diff; the validator does not require the head to be listed there.
2. `database/baseline/001_courtzon_v3.manifest.json` — regenerate only with
   `npx tsx backend/scripts/baseline-manifest.ts --write` (pure file-based, no DB connection). Expected derived changes:
   `schema.schemaHead 210→211`, `requirements.schemaHead 210→211`, `requirements.sha256` recomputed,
   `migrations.count 217→218`, `distinctPrefixes 208→209`, `migrations.sha256` recomputed, new file entry for 211.
3. Test pins (expectation updates, not weakened checks):
   - `backend/src/infrastructure/migrations/__tests__/baseline-manifest.spec.ts` lines 237, 511, 512, 550, 588, 624, 681, 708, 732-734, 977-978 (and the head test title/semantics: 211 is DML, not statement-free)
   - `backend/src/infrastructure/migrations/__tests__/migration-baseline-integrity.spec.ts` lines 138, 286-287
   - `backend/src/infrastructure/migrations/__tests__/static-validation.spec.ts` line 169

Alternatives: **B** (change manifest/reporting) is wrong — the manifest agrees with the migration chain;
**C** (preserve both) contradicts an explicit fail-closed invariant in the validator;
**D** (do nothing) keeps 18 backend failures and a red preflight permanently.
Risks of A: baseline files and test pins change, so they must be reviewed and the generator must remain the only writer.
No migration, seed, `migration_history`, schema, Docker or Live operation is part of this proposal.

### 38.6 CI classification (after comment correction)

`node scripts/ci-validate.js` → **216 errors / 1 warning / BUILD BLOCKED**. Breakdown:
**185** `SQL outside repository` + **29** `Presentation layer DB access` (genuine pre-existing layering debt)
and **2** `Backend guard key "a"/"b"` (pre-existing false positives from the comment at
`backend/src/modules/accounting/presentation/accounting.routes.ts:100`). Warning `AppLayout may need cz-pb-safe on main`
is pre-existing (`frontend/src/App.tsx` unchanged). Parent `c79aec19` already had 216/1.
The single release-attributable error (a new comment containing the literal `pool.query(` in
`withdrawal.service.ts:148`) was corrected by rewording it to `text-protocol query API`; the count returned
217 → 216 with no rule change. No new genuine violation remains.

### 38.7 Modified files in this investigation (all uncommitted)

`backend/src/modules/wallet/application/withdrawal.service.ts` (comment only),
`frontend/src/components/tournaments/EligibilityFormGenderAge.phase4.test.tsx`,
`frontend/src/pages/org/OrgAccountingRecordsPage.test.tsx`,
`frontend/src/pages/org/OrgAccountingPeriodsPage.test.tsx`,
`frontend/src/pages/admin/inventory/__tests__/AdminInventoryRedirect.spec.tsx`,
`docs/release/COURTZON_RELEASE_PROGRESS.md` (this section).
No baseline artifact, migration, seed, CI rule, Docker image, Git commit/push or Live state was changed.

---

## 39. Approved parser extension + baseline Option A completed (2026-11-18)

**Document role:** append-only evidence record. **No phase status, checklist row or percentage
changes.** Phase 6 remains **5/10**, Phase 7 **10 %**, overall **56 %**, P6-06 **TODO**,
P5-05 **OPEN/DEFERRED** under D-01. This section records owner-authorised file work only;
it is **NOT** a deployment or database authorisation.

### 39.1 Parser extension (`parse-baseline.ts`)

Prior failure: `unsupported CREATE target 'PROCEDURE' (line 51)`. Root cause was twofold:
`DELIMITER $$` was tracked, but `$` is a word character, so `END$$` was tokenised as one word
and the custom terminator was never emitted; `CREATE PROCEDURE` was then rejected in
migration mode.

Minimum change, file-only:
1. Word tokenisation stops at the active custom delimiter (`END$$` -> word `END` + delim `$$`).
2. `parseStatement` now receives the statement terminator and declared delimiter directives.
3. `parseProcedure` accepts ONLY a migration-mode, custom-delimiter-terminated routine; it
   validates routine name, balanced parameter list, `BEGIN`, final `END`, declared terminator,
   and rejects schema-mutating keywords anywhere in the routine body.
4. VIEW / EVENT / FUNCTION / other unsupported CREATE targets and baseline-mode PROCEDURE
   remain rejected; DDL outside the routine is still parsed and detected normally.

### 39.2 Option A artifacts

| Artifact | Before | After |
|---|---|---|
| `baseline-requirements.json:5 schemaHead` | `210` | `211` |
| `baseline-requirements.json:8 schemaHeadEvidence.head` | `210` | `211` |
| `contentOnly` | `196,197,198,199,200,201,206` | unchanged |
| manifest `schema.schemaHead` | `210` | `211` |
| manifest `requirements.schemaHead` | `210` | `211` |
| manifest `migrations.count` | `217` | `218` |
| manifest `distinctPrefixes` | `208` | `209` |
| manifest `PRODUCTION_SAFE` count | `217` | `218` |
| manifest `requirements.sha256` | `f4f4ec19…606ea` | `1ba53404…1cfe` |
| manifest `migrations.sha256` | `beb193ee…652a` | `3244fe9f…781c5` |

Manifest regenerated **only** by `npx tsx backend/scripts/baseline-manifest.ts --write`.
Migration 211 entry appears exactly once (`sha256 a714ac5f…2eea`, `PRODUCTION_SAFE`).
No baseline SQL, migration, seed, generator script or schema was changed.

### 39.3 Verification

| Command | Result |
|---|---|
| `npx vitest run .../parse-procedure.spec.ts` | 1 file / **15 passed** |
| 5-file targeted suite (parser, manifest, integrity, static, preflight) | 5 files / **123 passed**, exit 0 |
| `npx tsx backend/scripts/baseline-manifest.ts --check` | **OK**, schemaHead=211, migrations=218, exit 0 |
| `npm test` (backend full suite) | **407 files / 5901 tests passed**, 0 failed, exit 0, 72.51 s |
| `npx tsc --noEmit -p tsconfig.json` (backend) | clean, exit 0 |

Previous 18 baseline-drift failures and 42 skipped tests are resolved. New test file:
`backend/src/infrastructure/migrations/__tests__/parse-procedure.spec.ts` (supported routine,
semicolon handling, real 211 DML-only contract, baseline-mode rejection, CREATE
VIEW/EVENT/FUNCTION rejection, CREATE TRIGGER tracking, in-body DDL rejection, missing BEGIN,
missing END, wrong delimiter, undeclared delimiter, post-routine concealment).

### 39.4 Safety

Read-only file operations and local unit tests only. No DB connection/query/write, no SQL
execution against a database, no migration or seed, no schema or `migration_history` change,
no Live operation, no Docker build/restart, no CI rule change, no commit/push/deploy.
All pre-existing modifications were preserved; no unrelated file was changed.

---

### 40. UR-03 / UR-07 — Option A+ local authorization hardening (uncommitted)

**Status: IMPLEMENTED + LOCALLY VALIDATED; OWNER AUTHORIZED COMMIT/PUSH/LOCAL DOCKER (2026-11-18).**

Scope (owner-approved Option A+): dashboard access alignment, fail-open route mapping
closure, `ActionCenter`/`QuickActions` hardening, unified active-role resolution.

**Changes**

| Area | Result |
|---|---|
| `/admin` landing + `PLATFORM_ADMIN_PERMISSIONS` | `dashboard.view` → `platform.admin` |
| `ADMIN_ROUTE_PERMISSIONS` | +5 real routes mapped; unmapped paths now deny (`required !== null && can(required)`) |
| Nav / Search | Dashboard nav requires `sidebar.dashboard` **and** `platform.admin` |
| `ActionCenter` / `QuickActions` | `canAccess` + `can` mandatory; actions omitted unless both pass; debug `[deployed]` alert removed; keyboard activation added |
| Active-role predicate | `ur.is_active`, `ur.expires_at` unexpired, `r.is_active`, `r.deleted_at IS NULL` unified across auth, RBAC repo, route guard, realtime |
| Backend dashboard endpoints | UNCHANGED — `requireRole(['super_admin','super-admin'])` retained |
| DB / seeds / grants / permissions / cross-tenant scope | NO CHANGE — no new key, no sync, no migration |

Route-map audit: every `/admin/*` route declared in `App.tsx` resolves via longest-prefix
match; fail-closed therefore does not lock out super_admin on real routes.

**Verification (executed evidence)**

| Command | Result |
|---|---|
| Affected frontend suite (7 files) | **PASS** — 164 tests |
| Affected backend regression (active-role SQL) | **PASS** — 1 test |
| `npm test` (frontend full) | **PASS** — 174 files / 1665 tests |
| `npm test` (backend full) | **PASS** — 408 files / 5902 tests, exit 0 |
| `npm run build` (frontend, includes `tsc -b`) | **PASS** after fixing new test fixture type |
| `npm run build` (backend, includes `tsc`) | **PASS** |
| `node scripts/ci-validate.js` | **RE-RUN (2026-11-18): 216 errors / 1 warning, BUILD BLOCKED** — the documented pre-existing baseline (§38.6/§5273: 185 SQL-outside-repository + 29 presentation-layer DB access + 2 guard-key `a`/`b` false positives from the comment at `accounting.routes.ts:100`). Zero violations are in any Option A+ changed file. The earlier "PASS" cell in this table was inaccurate and is corrected here; this is a carry-over condition, not a regression. |
| `npm run test:int` (environment) | **RESOLVED** — root cause: `bash` on PATH was the WSL stub, and `scripts/seed.sh` invokes plain `mysql` (not `MYSQL_BIN`). Environment-only fix: temporarily prepend `C:\Program Files\Git\bin`, `C:\Program Files\Git\usr\bin`, `C:\xampp\mysql\bin` to PATH and set `MYSQL_BIN` for the test process. No source/test/data change. |
| `npm run test:int` (4 relevant specs, first run) | **RAN** — 4 files, 41 tests: **14 passed / 12 failed / 15 skipped**. Root cause was a pre-existing committed-fixture defect: `database/seeds/001_baseline.sql:154` gives country `id=1` (Egypt) phone code `+20`, while integration specs hardcode `countryCode: '+971'` at login — 11 `InvalidCredentialsError`, 5 cascading expected-200/got-401, 2 rate-limit expected-200/got-429. Both files were unchanged at HEAD; login code is untouched by this work. |
| Integration fixture corrections (test files only) | Four specs had `+971 → +20` aligned to the seeded country. `session-expiry.integration.spec.ts` also normalises mysql2 `Date` results to ISO strings and waits 1.1s before the strictly-later refresh assertion. `authorization-idor.integration.spec.ts` also assigns the seeded `org-admin` role/scope to fixture org owners, isolates each simulated login behind a deterministic `remoteAddress`, and reuses the wallet created by registration instead of inserting a duplicate. No assertion was removed/weakened; no production logic, seed, migration, DB, rate-limit setting, or authentication behaviour changed. |
| `npm run test:int` (4 relevant specs, final rerun) | **PASS** — 4 files / **41 passed / 0 failed / 0 skipped**, exit 0 (`int-subset-final2.log`). No failure is related to Option A+; the authoritative active-role predicate was exercised only indirectly and produced no regression. |
| Full-suite timeout classification (2026-11-18) | Runs executed concurrently with other heavy jobs produced 1 frontend and 5 backend failures, **all timeouts (not assertion failures)**. Solo frontend rerun: **174 files / 1665 tests PASS**, exit 0. The 3 backend timeout files rerun in isolation: **43/43 PASS**, exit 0. No assertion was weakened and no timeout value was increased. |
| `node scripts/ci-validate.js` changed-file audit | **216 errors / 1 warning** (pre-existing baseline, zero in changed files). Cross-check of all 216 ERROR lines against the 24 staged paths returned **0 matches**. |
| `npm run test:int` (2 additional org specs, first run) | **RAN** — 2 files / 13 tests: 11 passed / 2 failed (`int-rbac-new3.log`). `organisation-access-model` 9/9 PASS. Both `org-portal` failures were pre-existing and unrelated to Option A+: (a) lines 59/86 used `countryCode: '+971'` while registration uses `countryId: 1` (Egypt, `+20`); (b) line 139 expected `≥400` for an unknown webhook reference while `payment.controller.ts:223-226` deliberately returns 200 with `{received:true, note:'transaction not found'}` for idempotency. |
| `org-portal` corrections | **OWNER-APPROVED (2026-11-18)** — test file only: `+971` → `+20` at lines 59/86; unknown-ref assertion replaced with `expect(res.statusCode).toBe(200)` + `expect(res.json()).toMatchObject({received:true, note:'transaction not found'})`. `res.json()` is the Fastify-inject JSON accessor; `res.body` is a raw JSON string. Production webhook code, DB, seeds, migrations and CI rules untouched. |
| `npm run test:int` (org-portal rerun after corrections) | **PASS** — 4/4 tests, exit 0 (`int-org-portal-approved2.log`). |
| `npm run test:int` (all 6 relevant specs, final run) | **PASS** — 6 files / **54 passed / 0 failed / 0 skipped**, exit 0 (`int-all6-final.log`): 41 (four corrected specs) + 4 (org-portal) + 9 (organisation-access-model). Every failure was inspected individually; none remains. |

**Live status (unchanged):** UR-03 `BLOCKED` (no approved multi-role super_admin Live identity);
UR-07 `BLOCKED` (no approved partial-permission dashboard-capable Live actor). Local tests are
not treated as Live PASS evidence. The remaining ~159 integration spec files were **NOT EXECUTED**
in this task (full suite is serial and multi-hour).

**Delivery (owner-authorized 2026-11-18):** owner approved both `org-portal` corrections, final
diff review, staging of approved files only, commit + push to `origin/fix/courtzon-live-phase1`,
local Docker rebuild/recreate and `/health` verification. Unrelated pre-existing changes stay
unstaged. Live/Hostinger untouched; no DB, seed, migration, production-webhook or CI-rule change.

---

## 40. CZ-022 — explicit `COURTZON_NO_DB_MODE=1` diagnostic startup (2026-11-20, LOCAL SOURCE-ONLY)

**Scope / classification:** diagnostic startup mode (architecture improvement + missing safety gate).
No phase or percentage change — this is an isolated, owner-constrained source-only task with no
deployable release decision. The mode is **diagnostic only**: it is not a local, staging, or Live
operating mode and must never be set in `.env` or any deployment configuration.

**Zero-DB design (verified by static + mocked tests, no DB connection):**
- `backend/src/server.ts` rewritten as a dependency-light dispatcher; its only static import is the
  pure `config/no-db-mode.ts`. The normal runtime is loaded exclusively by a dynamic import AFTER
  the flag check; `COURTZON_NO_DB_MODE=1` loads `diagnostic-server.ts` instead.
- `backend/src/normal-server.ts` = the prior bootstrap moved verbatim, exported as
  `startNormalServer()` and guarded by `config/no-db-mode-app-guard.ts` as its FIRST import.
- `app.ts`, `normal-server.ts` guarded at first import by `no-db-mode-app-guard.ts` (ESM evaluation
  order aborts the normal import graph before `createPool()`/workers/validator can evaluate).
- `database/mysql.ts` hard-fails in `createPool()`, `getPool()` and `acquireConnection()`.
- `docker-entrypoint.sh` branches at line 10, before guard/TLS shell libs, MySQL/Redis waits,
  information_schema table count, baseline/seed imports, migration stamping/execution and
  role/permission sync — with `exec`, so it never waits for MySQL.
- Diagnostic health endpoints identify `mode: no-database`, `ready: false`, `status: degraded`;
  `/health/ready` answers **503** so Docker/Coolify/monitoring never treat it as fully ready.

**Exact-value semantics:** only the literal string `1` activates the mode. Unset / `0` / `true` /
`01` / whitespace / any other value preserve the previous normal startup path.

**Verification (all executed, no DB/Docker/Git state change):**
| Command | Result |
|---|---|
| `npx vitest run --config vitest.cz022-no-db.config.ts` | **PASS — 5 files / 47 tests** |
| `npx vitest run --config vitest.cz022-existing-regression.config.ts` (with Git Bash shell) | **PASS — 3 files / 38 tests** |
| `npx tsc --noEmit -p tsconfig.json` | **PASS — exit 0** |
| `Git Bash: bash -n backend/docker-entrypoint.sh` | **PASS — exit 0** |

**Count basis (2026-11-21 reconciliation):** 39 test declarations across the five configured spec files, with one nine-case `it.each` expansion at `backend/src/config/__tests__/no-db-mode.spec.ts:40`, produce 47 executed test cases. No skip/todo/only declarations were found. The separate 38-test existing regression suite and 11-test Alternative A integration suite are different scopes and are not merged into this count.

`baseline-convergence.integration.spec.ts` (Alternative A) was intentionally **NOT RUN** because it
requires a DB connection, which this task prohibits. No Docker build/recreate/restart, no Git
state change, no GitHub operation, no Live access, no SQL, no migration/seed/backup.

**Completion:** implementation + focused verification **COMPLETE**; Docker rebuild/recreate and
commit/push remain **NOT PERFORMED** pending separate owner authorization (per this task's constraints).
UAT gates (manual, Android, iPhone) and financial-flow verification are **NOT RUN** — this mode is a
diagnostic-only, DB-free startup path with no business/UI/financial behavior.

> **Superseding note (2026-11-21 documentation-only reconciliation):** the "no Docker build/recreate/restart, no Git state change" and "commit/push NOT PERFORMED" statements above remain accurate **only for this original source-only task**. Subsequent work is recorded in the CZ-022 canonical row in §4 (Unified Open Issues Register — Class A), CZ-022 row (currently around line 112) of `docs/release/COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md`: implementation commit `a2170e205d27720512372c4309898479406e5e0f`, evidence/documentation commit `349c2ebf543171a2fd51dc260818c983c6847cec`, and a recorded Docker image build and isolated runtime verification. Local commits exist, and no push was performed according to available local evidence. This reconciliation task did **not** independently verify Docker, container, HTTP runtime, or remote state.

---

## 41. Phase 6D.6 — booking `Confirm Booking` permission pair (2026-11-25)

**Document role:** append-only result record for the Phase 6D.6 permission pair. **No phase state,
checklist row, overall/phase percentage, or unrelated issue status is changed by this section.**
Phase 6 remains **5/10**, overall remains **56 %**, and P6-06 remains **TODO**. No Live write,
account/role/permission change, deployment, Docker operation, or Git commit/push was performed for
this documentation update.

**Evidence basis:** Hostinger Live `https://www.courtzon.cloud` / `https://api.courtzon.cloud`,
deployed SHA `c1c5340a3046366977afa0bb9db1ecd377a44a2b` (`/health/version`;
`buildTime 2026-11-25T07:29:56Z`).

| Pair | Status | Result |
|---|---|---|
| PAIR_A | **PASS** | Authorized user authenticated successfully; `/auth/me` = 200; `/my/permissions` = 200 with `bookings.create=true`; `/book/6` opened; `Confirm Booking` was visible (`count=1`). The control was **not clicked**; no booking, payment, upload or other transaction was created. |
| PAIR_B | **NOT APPLICABLE** | No valid negative identity exists under the current registration model. See §41.1. This is **not** a PASS and is **not** Live verification of the negative-user UI behaviour. |

### 41.1 PAIR_B — NOT APPLICABLE (owner-approved closure)

| Field | Value |
|---|---|
| Approved classification | **NOT APPLICABLE** |
| Reason | Every user created through the currently supported registration flows is automatically assigned the `player` role; `player` grants `bookings.create=true`; effective permissions are the union of all active roles. A normally registered user is therefore not a valid negative test identity for this permission. |
| Historical credential attempt | The attempted historical PAIR_B identity was **NOT VERIFIED** and must not be treated as valid evidence for this scenario. No value is reproduced here. |
| Additional Live identity | **Not required** for this test scenario. No account was created, modified, or deleted. |
| Negative-user UI verification | **NOT RUN on Live.** No claim is made that the hidden-button behaviour was observed on Live for a user lacking `bookings.create`. |
| Separate local evidence | The `<Can permission="bookings.create">` regression in `frontend/src/pages/booking/BookingFormPage.test.tsx` remains separate local evidence only; it does not change the PAIR_B classification. |
| Live writes | **None** — no registration, role assignment, permission change, booking, payment, upload, or other mutation. |

## 42. P6-06 — Inventory C8 executed locally (2026-11-25)

**Scope:** first executable P6-06 scenario after the owner's autonomous-test authorization. Local Docker stack only
(`courtzon_v3 @ 127.0.0.1:3307`, backend `:3000`, frontend `:5173`); **no Live access, deployment, Docker rebuild,
schema change, migration or seed operation**. Phase count and percentages are unchanged: Phase 6 **5/10**, overall
**56 %**. C11 remains **ACCEPTED** from A13/A15 and was not repeated.

### 42.1 Test identities and fixtures created

Eight clearly labelled local TEST users were created through `/auth/register-player` and each was verified by a real
phone+password login plus `GET /auth/me` = 200. No credential value is reproduced here.

| Reference | User id (redacted reference) | Role grant | Organisation scope | Purpose |
|---|---:|---|---|---|
| SA | `785924298` | `super_admin` (one-time bootstrap) | platform | positive platform control |
| ORG_ADMIN | `785924299` | global `org-admin` + org clone `org-admin` | `1001130` | full inventory capability |
| MARKETPLACE_MANAGER | `785924300` | global `marketplace-manager` + org clone | `1001130` | 9-capability matrix |
| ACCOUNTANT | `785924301` | global `accountant` + org clone | `1001130` | 6-capability matrix |
| RECEPTIONIST | `785924302` | global `receptionist` + org clone | `1001130` | 3-capability matrix |
| AUDITOR | `785924303` | global `auditor` | none | denial control |
| READ_ONLY_ADMIN | `785924304` | global `read-only-admin` | none | denial control |
| SHOP2 | `785924305` | global `shop-admin` + org clone `org-admin` | `1001131` | second-tenant isolation control |

Org-clone role ids created: `25819` (`org-admin`/1001130), `25820` (`marketplace-manager`/1001130),
`25821` (`accountant`/1001130), `25822` (`receptionist`/1001130), `25823` (`org-admin`/1001131).
Test warehouses `1`/`2` and pending stock transfer `1` were created through the org-scoped API using the verified
ORG_ADMIN session (variant `1001130` stock-bearing fixture, quantity `1`). All rows remain in place as active test
fixtures; no cleanup/deletion was performed.

### 42.2 C8 result — PASS

Command:
`C7_ENV_PATH=<local-only credential file> npx playwright test e2e/scenarios/inventory/c8-inventory-api-authorization.spec.ts --reporter=line --workers=1`.

| Role | Org capabilities | Org endpoints | Admin endpoints | Cross-org `/org/6/...` |
|---|---:|---|---|---:|
| `super_admin` | 15 | 8×200 | 5×200 | 200 (platform control) |
| `org-admin` | 15 | 8×200 | 5×403 | 403 |
| `marketplace-manager` | 9 | 6×200, suppliers/PO 403 | 5×403 | 403 |
| `accountant` | 6 | 6×200, suppliers/PO 403 | 5×403 | 403 |
| `receptionist` | 3 | 5×200, logs/suppliers/PO 403 | 5×403 | 403 |
| `auditor` | 0 | 8×403 | 5×403 | 403 |
| `read-only-admin` | 0 | 8×403 | 5×403 | 403 |
| unauthenticated | n/a | n/a | n/a | 401 |

All authorised roles saw the identical organisation-scoped stock total `11`; all 403 bodies were checked to contain
no inventory rows, row count or capability disclosure. **Result: 1 passed, 0 failed** (3.1m).

### 42.3 Harness-only changes and observed non-defect

- `e2e/scenarios/inventory/c7-inventory-navigation.spec.ts` and
  `e2e/scenarios/inventory/c8-inventory-api-authorization.spec.ts`: added optional `C7_ENV_PATH` override so the
  pre-existing `.env.c7.local` is preserved; increased harness delays (`20_000` ms C7, `30_000` ms C8) after the
  shared per-IP authenticated bucket produced one `429` during fixture setup. The rerun passed. This is a test
  harness timing adjustment, **not** an application defect.
- Credentials and fixture metadata were written only to `C:\Users\mniaz\AppData\Local\Temp\opencode\` with `0600`
  file mode; no secret value is recorded in this document, logs, commits or test output.

### 42.4 Files changed by this operation

- `docs/release/COURTZON_RELEASE_PROGRESS.md` (status authority; this record).
- `e2e/scenarios/inventory/c7-inventory-navigation.spec.ts` (harness env override + delay).
- `e2e/scenarios/inventory/c8-inventory-api-authorization.spec.ts` (harness env override + delay).

No application source, database schema, seed, migration, Docker configuration, or deployment file was changed.
No commit or push was made. Next task: C7 browser navigation/sidebar/palette gating using the same verified local identities.

---

## 43. P6-06 — Inventory C7/C9/C10 executed locally (2026-11-25)

**Scope:** local Docker stack only (`courtzon_v3 @ 127.0.0.1:3307`, backend `:3000`, frontend `:5173`).
No Live access, production write, schema change, migration, seed, Docker rebuild/recreate, commit or push occurred.
Phase 6 remains **5/10** and overall completion remains **56 %**; P6-06 stays **IN_PROGRESS** until all five
marketplace/payments/subscriptions/accounting sub-areas are accounted for. C11 remains **ACCEPTED** from A13/A15 and
was not repeated.

### 43.1 C7 — browser navigation and direct-URL gating: PASS

Command:
`C7_ENV_PATH=<local-only credential file> npx playwright test e2e/scenarios/inventory/c7-inventory-navigation.spec.ts --reporter=list --workers=1`.
Result: **7 passed / 0 failed (2.9 m)**; full log retained locally at
`C:\Users\mniaz\AppData\Local\Temp\opencode\cz_c7_output.txt`.

| Role | Admin shell | Admin inventory links | `/admin/inventory*` direct URL | `/org/1001130/inventory` |
|---|---|---|---|---|
| `super_admin` | allowed | 4 links | allowed, `/admin/inventory` → `/admin/inventory/stock` | redirected to `/admin` (platform admin uses admin surface) |
| `org-admin`, `marketplace-manager`, `accountant`, `receptionist` | denied | 0 links | denied | allowed; only `/inventory/access` and `/inventory/stock` XHR |
| `auditor`, `read-only-admin` | denied | 0 links | denied | redirected to `/app` |

Command palette checks were **BLOCKED (evidence limitation)**: no reachable palette trigger exists in the local
build for any role. No palette item was observed rendering inventory navigation; this is recorded as an evidence
limitation and not a failure.

### 43.2 C9 — organisation isolation: PASS

Command:
`C7_ENV_PATH=<local-only credential file> npx playwright test e2e/scenarios/inventory/c9-organization-isolation.spec.ts --reporter=line --workers=1`.
Result: **1 passed / 0 failed (2.6 m)**.

- Seven identities (`org-admin`, `marketplace-manager`, `accountant`, `receptionist`, `auditor`, `read-only-admin`,
  `shop2-org-admin`) each received **403** for all eight other-organisation endpoints
  (`access`, `stock`, `variants/search`, `stock/logs`, `stock-transfers`, `warehouses`, `suppliers`, `purchase-orders`)
  with the exact message `You do not have access to this organisation` and no `data`, `total` or `permissions` in the body.
- Own-organisation `/access` returned **200** for the four scoped roles and the second-org control.
- Authenticated non-existent organisation control: **403** with `Organisation not found`.
- Unauthenticated existing organisation control: **401** with `Missing or invalid token`.
- Browser denial for `org-admin` and `receptionist`: denial surface visible, access check **403**, zero inventory data requests to the other organisation, and no `Shop 2` text rendered.

### 43.3 C10 — transfer controls and retry: PASS

Command:
`C7_ENV_PATH=<local-only credential file> npx playwright test e2e/scenarios/inventory/c10-transfer-permissions.spec.ts --reporter=line --workers=1`.
Final result after the deterministic interception fix: **2 passed / 0 failed (1.9 m)** — the five-role capability suite
and the retry/recovery case both passed in one clean run.

| Role | Org | Pending rows | Creation form | Confirm | Cancel | Inventory writes |
|---|---|---:|---:|---:|---:|---:|
| `receptionist` | `1001130` | 1 | 0 | 0 | 0 | 0 |
| `accountant` | `1001130` | 1 | 0 | 0 | 0 | 0 |
| `org-admin` | `1001130` | 1 | 1 | 1 | 1 | 0 |
| `marketplace-manager` | `1001130` | 1 | 1 | 1 | 1 | 0 |
| `shop2-org-admin` | `1001131` | 0 | 1 | 0 | 0 | 0 |

Forced transfer-list failure showed the error surface with **Retry**, did not show the false empty state, and recovered
to a visible pending row after Retry. The application already implemented `InventoryErrorState` with `onRetry`; no
application fix was required.

### 43.4 Consolidated issue register (P6-06 inventory wave)

No application defect was confirmed. All four observations were harness defects in newly authored/edited specs and
were fixed and rerun to PASS.

| ID | Severity | Module / role | Repro | Expected | Actual | Evidence | Root cause | Proposed / applied fix | Regression test | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| P6-HARN-01 | Low | e2e harness / shared rate limiter | Rapid repeated logins during role matrix | 200 logins | One 429 during setup | C8 first run, `login status for org-admin` | Shared per-IP authenticated bucket exceeded | Increase C7/C8 inter-role delays to 20 s / 30 s; wait for window reset | C8 rerun: 1 passed; C7 rerun: 7 passed | **CLOSED — harness-only** |
| P6-HARN-02 | Low | C9 spec / control setup | Unauthenticated GET to non-existent org | Intended 403 control | 401 | C9 first rerun line 91 | Missing SA login in the control | Authenticate SA before missing-org control | C9 final run: `missing=403`, `unauth=401` | **CLOSED — harness-only** |
| P6-HARN-03 | Low | C9 spec / browser network assertion | Count every `/org/B/inventory/*` XHR | Only data endpoints must not be fetched | `/inventory/access` counted as data XHR | C9 second rerun | Over-broad URL matcher | Allow the 403 access check; assert zero data-endpoint XHR and `accessChecks=[403]` | C9 final run: `dataXhr=0`, `accessChecks=[403]` | **CLOSED — harness-only** |
| P6-HARN-04 | Low | C10 spec / forced error | Fulfil only first GET with 500 | Retry surface appears | Later parallel GET succeeded and masked error | C10 first run error-context snapshot | React Query multiple observers; one failure insufficient | Fail all list GETs until Retry is visible, then allow recovery | C10 retry rerun: `C10_RETRY PASS` | **CLOSED — harness-only** |

### 43.5 Files changed by this operation

- `docs/release/COURTZON_RELEASE_PROGRESS.md` (status authority; §42 and this record).
- `e2e/scenarios/inventory/c7-inventory-navigation.spec.ts` (env override + delay; modified).
- `e2e/scenarios/inventory/c8-inventory-api-authorization.spec.ts` (env override + delay; modified).
- `e2e/scenarios/inventory/c9-organization-isolation.spec.ts` (new).
- `e2e/scenarios/inventory/c10-transfer-permissions.spec.ts` (new).

No application source, database schema, seed, migration, Docker configuration, or deployment file was changed.
Next task: account explicitly for the remaining P6-06 sub-areas (marketplace checkout C3, subscriptions C4,
accounting C5, refund C6) and the externally gated payment/wallet scenarios C1/C2 before advancing to P6-07.

### 43.6 Supporting checks after the harness edits

- `git diff --check`: **exit 0**; only pre-existing LF→CRLF normalization warnings on already-modified files (no whitespace errors introduced by this wave).
- `node scripts/ci-validate.js`: **209 errors / 1 warning — BUILD BLOCKED**. All errors are the previously recorded
  pre-existing categories (`SQL outside repository` and `presentation-layer DB access`) plus one `AppLayout may need
  cz-pb-safe` warning; no new category was introduced by the C7–C10 harness changes. This is carried forward under
  P7-03 and is **not** evidence that the new specs failed.

---

## 44. P6-06 — C1/C2 gateway gate re-verified (2026-11-25)

**Result: C1 and C2 remain BLOCKED — NOT RUN.** No payment, wallet, booking, or provider call was made in this step.

- The local backend is running with `PAYMENT_GATEWAY_PROVIDER=paymob` and `PAYMOB_SANDBOX=true` (configuration flags only).
- Authenticated `GET /payments/health` returned **200** with
  `provider: "paymob"`, `gatewayConfigured: true`, `gatewayConnectivity: "ok"`, `migrationSynced: true`,
  `pending: {}`, `staleOver15min: 0`, `failedLastHour: 0`, `refundedCount7d: 0`, and
  `databaseMigrationVersion: 211_inventory_p1_permissions_grants.sql`. No secret value was read or printed.
- Because the active provider is Paymob, the existing C1 fake-card (`4242…`) spec is not valid Paymob evidence.
  C2 cannot complete without the hosted-card/webhook/confirm lifecycle. The last recorded Sandbox attempt was
  blocked by Paymob public-key authentication; no charge or settlement occurred (§28, rows `Paymob hosted card` and
  `Paymob public-key consistency`).
- P5-05 remains `IN_PROGRESS` with external Sandbox lifecycle **DEFERRED**; its closure conditions (§25.1) are
  still unsatisfied. Local mock/UI-only execution would not close P5-05 and is not counted as C1/C2 PASS.
- No spec was edited or executed for C1/C2 in this wave. The matrix status **BLOCKED** is confirmed, not changed.

---

## 45. P6-06 — C3/C4/C5/C6 executed locally and refund accounting defect fixed (2026-11-25)

**Scope:** local Docker stack only (`courtzon_v3 @ 127.0.0.1:3307`, backend `:3000`, frontend `:5173`).
Branch `fix/courtzon-live-phase1`, HEAD `c1c5340a3046366977afa0bb9db1ecd377a44a2b` (unchanged; no commit).
No Live host, payment/financial gateway call, `/payments/health` repeat, schema change, migration, seed, destructive
cleanup, commit, push or deployment occurred. All four matrix rows C3–C6 now have executed local evidence.

**Result:** C3 **PASS**, C4 **PASS**, C5 **PASS**, C6 **PASS**. Phase 6 remains **5/10 (50 %)** and overall
**56/100 (56 %)** because percentages count only `DONE` items; P6-06 stays **IN_PROGRESS** while C1/C2 remain
**BLOCKED / NOT RUN** under P5-05 / CZ-D01. Phase 5 remains **acceptance NOT MET**.

### 45.1 C3 — cash checkout: PASS

Command (all four specs used the same pattern):
`C7_ENV_PATH=<local-only credential file> npx playwright test e2e/scenarios/p6/c3-cash-checkout.spec.ts --config e2e/playwright.config.ts --project=all --no-deps --workers=1`
→ **1 passed / 0 failed (28.5 s)**, single run, no retries.

| Check | Result |
|---|---|
| Cash checkout | `POST /marketplace/orders` with `paymentMethod:"cash"` → order `confirmed`, `payment_status='unpaid'` |
| Stock | `products.quantity` decreased by **exactly 1**; the later status transition did not decrement it again |
| No premature accounting | **0** `general_ledger` rows for the order before the status transition |
| Accounting | `PUT /marketplace/orders/:id/status {status:"processing"}` posted `marketplace_org_cash_receivable` + `marketplace_cash_commission`; total debit = total credit |
| Card path | **NOT RUN** — covered by the C1/P5-05 Paymob gate; no gateway call was made |

### 45.2 C4 — cash membership purchase / confirm / renew: PASS

`npx playwright test e2e/scenarios/p6/c4-membership-cash.spec.ts --config e2e/playwright.config.ts --project=all --no-deps --workers=1`
→ **1 passed / 0 failed (28.4 s)**.

- A **draft** plan version could not be purchased (status ≥ 400) — activation gate enforced.
- A cash purchase produced a `pending` subscription with a payment row, scoped to org `1001130`; operator
  `confirm-cash` moved it to `active`.
- Cash renewal produced a **distinct** subscription that also reached `active` after confirmation.
- **Deviation D-02:** the matrix phrase "expired plan blocked" conflicts with the implemented P2 rule
  (`membershipRenewalService.renewSubscription` accepts both `active` and `expired`). The spec tests the real rule
  instead of forcing a false expectation; no application change was made for this wording mismatch.

### 45.3 C5 — permission-gated ledger and balanced figures: PASS

`npx playwright test e2e/scenarios/p6/c5-ledger-permissions.spec.ts --config e2e/playwright.config.ts --project=all --no-deps --workers=1`
→ **1 passed / 0 failed (1.7 m)**.

- `org-admin` and `accountant`: **200** on `/org/1001130/accounting/{trial-balance,journal-entries,income-statement,balance-sheet}`.
- `auditor` and `read-only-admin`: **403** on all four; `accountant` also **403** on the global
  `/admin/accounting/trial-balance` (strict global-role policy).
- `super_admin`: global trial balance **200** with **balanced debit/credit totals for the day's posted journals**.
- Org `1001130` has no org-scoped GL rows yet, so the balance proof was deliberately taken from the global ledger
  for a date-scoped window; the empty org balance was **not** presented as evidence of correctness.
- **Issue CZ-P6-001 (Medium, OPEN, pre-existing):** the all-time global trial balance is overstated by exactly
  **400.00** in the hierarchical report. Read-only probes showed raw `general_ledger` totals balanced
  (14,287,866.12 debit = 14,287,866.12 credit), each individual date balanced, and the same 400.00 discrepancy
  already present for `to=2026-11-23` and `to=2026-11-24`, i.e. before this wave. The discrepancy is at report
  hierarchy levels 0–1; no schema/data repair was performed and no application defect from this wave is claimed.
  **Subsequently root-caused and fixed locally in §46.3** (report-scope mismatch, not GL data).

### 45.4 C6 — refund approval and journal: PASS

`npx playwright test e2e/scenarios/p6/c6-refund-approval-gl.spec.ts --config e2e/playwright.config.ts --project=all --no-deps --workers=1`
→ **1 passed / 0 failed (53.5 s)**.

- Fresh cash order; refund case created through `POST /refunds` and approved by the org-scoped accountant using the
  case **`public_id`** (numeric ids return `404 Refund case not found`).
- Case `3` ended `status=PAYOUT_PENDING`, `operational_status=COMPLETED`, `payout_status=PENDING`,
  `approved_by=785924301`, `approved_refund_cents=12000`; source order became `cancelled`.
- Balanced approval journal posted for org `276002730`: `general_ledger` ids **179140** (Dr `5220` 120.00) and
  **179141** (Cr `2600` 120.00), `reference_type='refund_refund_case_approved'`, `reference_id=3`.
- No payout confirmation was submitted and no payout journal was asserted.
- **Final-image verification:** after the second (comment-only) backend rebuild, the same spec was rerun against the
  shipped container → **1 passed / 0 failed (53.6 s)**. Refund case `4` ended `PAYOUT_PENDING`/`COMPLETED`/`PENDING`
  with balanced GL ids **179149** (Dr 5220 120.00) and **179150** (Cr 2600 120.00). This confirms the final image,
  not only the earlier running process.
- **Deviation D-03:** the matrix wording "reversal journal" does not match the institution-funded Refund Engine,
  which posts approval (`Dr 5220 / Cr 2600`) and payout (`Dr 2600 / Cr 1120`) while intentionally preserving the
  original payment/settlement journals. The spec verifies the implemented model.

### 45.5 Confirmed defect and fix — stale refund-payable account code

| ID | Severity | Classification | Status |
|---|---|---|---|
| P6-R01 | High | Accounting / financial integrity (confirmed runtime defect) | **FIXED locally + regression test PASS** |

- **Symptom:** case `2` approval returned success but produced no journal; backend logs reported
  `Refund approval accounting failed` / `Incomplete mapping for event_type='refund_case_approved' … Missing concepts: refund_payable`.
- **Root cause:** `CONCEPT_ACCOUNT_CODE_DEFAULTS` in `accounting-engine.service.ts` used account code `2101` for
  `refund_payable`, but `2101` is absent from the current canonical chart of accounts. The active control is
  `2600 Refund Liability` (migration 118); no global DB mapping row exists for `refund_case_approved` /
  `refund_case_payout`, so the stale code fallback was the only resolution path.
- **Fix:** fallback codes changed to `2600` for both refund events; stale `2101` comments in
  `refund-accounting.listener.ts` corrected to `2600`.
- **Regression test:** `accounting-mapping-integrity.integration.spec.ts` now includes both refund events in the
  code-only mapping matrix and asserts `refund_case_approved → Dr 5220 / Cr 2600` and
  `refund_case_payout → Dr 2600 / Cr 1120`.
- **Verification:** focused integration **34 passed / 34**; focused unit suites **60 passed / 60**; C6 above PASS.
- **Replay observation:** after the rebuilt backend started, the previously failed case `2` event was also posted by
  the durable accounting replay path (`general_ledger` ids **179124** / **179125**, Dr `5220` / Cr `2600`, 120.00).
  No duplicate or re-approval API call was made.

### 45.6 Harness observations (not application defects)

| ID | Observation | Resolution |
|---|---|---|
| P6-HARN-05 | C3 first run assumed checkout status `pending`; cash checkout actually lands in `confirmed` | Spec expectation corrected; rerun PASS |
| P6-HARN-06 | C5 first run assumed org `1001130` had posted GL rows; second run assumed the all-time global trial balance was balanced | Fixture assumption corrected to a global date-scoped balance proof; CZ-P6-001 recorded as pre-existing; rerun PASS |
| P6-HARN-07 | A stale **temp-only** inspection helper queried `subscription_plans.name`; the real column is `subscription_plans.plan_name` (`organisations.name` is valid) | Helper corrected locally outside the repository; read-only schema probe confirmed the column. No repo file, spec, C3–C6 evidence or application code depended on this helper |
| P6-HARN-08 | Another stale **temp-only** helper selected `column_name` from `information_schema.columns` but read `x.column_name`; mysql2 returns the key as `COLUMN_NAME`, producing `undefined` in the generated SQL | Read-only probe confirmed `RAW_KEYS ["COLUMN_NAME"]` and real `organisation_types` columns `id/slug/name`. No repo file, spec, C3–C6 evidence or application code depended on this helper |
| P6-HARN-09 | A third stale **temp-only** helper filtered `product_variants` and `inventory_stock` by `organisation_id` | Read-only probe confirmed `product_variants` has no `organisation_id`, `products` has no `organisation_id`, and `inventory_stock` does not exist; org-scoped stock is exposed through `warehouses.organisation_id`. No repo file, spec, C3–C6 evidence or application code depended on this helper |

### 45.7 Supporting checks and Docker shipment

- `npm run build` (backend): **PASS** (`tsc` + translation artifact generation, 2,926 keys).
- `npx vitest run --config vitest.integration.config.ts …accounting-mapping-integrity.integration.spec.ts`: **34 passed**.
- Focused unit suites (`accounting-duplicate-postings`, `accounting-ledger-invariants`, `g8-accounting-mapping`): **60 passed**.
- `npm test` (backend full unit): **6,163 passed / 5 failed (6,168 total)**. All five failures are pre-existing and in
  files untouched by this wave: `paymob-sandbox-env.spec.ts` (2), `docker-entrypoint-stamping.spec.ts` (2),
  `tournament-settlement.g11-4.spec.ts` (1). No refund/accounting test failed.
- `node scripts/ci-validate.js`: **209 errors / 1 warning — BUILD BLOCKED**, the same pre-existing categories as §43.6;
  no new category introduced.
- `git diff --check`: **exit 0**, only the pre-existing LF→CRLF normalization warnings.
- Docker (local only, mandatory after backend TS change): first `docker compose build backend` + `docker compose up -d backend`
  → exit **0 / 0**, image `a2ebf9d45d68`, container healthy. A second identical rebuild after the comment-only
  `refund-accounting.listener.ts` edit → exit **0 / 0**, container `Up (healthy)` on port 3000. No other service was recreated.
  Post-rebuild probes: `GET /health` **200**, `GET http://localhost:5173` **200**, and the C6 spec rerun above **1/1 PASS**.

### 45.8 Files changed by this operation

- `backend/src/modules/financial/application/accounting-engine.service.ts` (refund fallback `2101` → `2600`).
- `backend/src/modules/financial/application/refund-accounting.listener.ts` (stale comments corrected).
- `backend/src/modules/financial/__tests__/accounting-mapping-integrity.integration.spec.ts` (regression coverage).
- `e2e/scenarios/p6/p6-helpers.ts` (new shared local-only helper).
- `e2e/scenarios/p6/c3-cash-checkout.spec.ts`, `c4-membership-cash.spec.ts`, `c5-ledger-permissions.spec.ts`,
  `c6-refund-approval-gl.spec.ts` (new specs).
- `docs/release/E2E_SCENARIO_MATRIX.md` (C3–C6 rows updated from `MISSING` to executed results).
- `docs/release/COURTZON_RELEASE_PROGRESS.md` (status authority; dashboard, §8 and this record).

### 45.9 Data impact and prohibited actions

- INSERT-only fixtures plus the C3 stock decrement and refund status updates on the approved local
  `courtzon_v3 @ 127.0.0.1:3307`. Tables touched: `marketplace_addresses`, `marketplace_cart_items`, `orders`,
  `products` (quantity), `membership_plans`, `membership_plan_versions`, `membership_subscriptions`,
  `payment_transactions`, `refund_cases`, `ledger_entries`, `general_ledger`, `audit_logs`, `user_sessions`.
- **No** DELETE/TRUNCATE/FK-off/cleanup, no Live write, no migration/seed/baseline change, no payment or wallet
  transaction, no commit, no push, no deploy. Test rows remain in place.

---

## 46. P6-06 — C12 executed, CZ-P6-001 fixed, baseline test debt classified (2026-11-25 Wave 2)

**Scope:** local Docker stack only (`courtzon_v3 @ 127.0.0.1:3307`, backend `:3000`, frontend `:5173`).
Branch `fix/courtzon-live-phase1`, HEAD `c1c5340a3046366977afa0bb9db1ecd377a44a2b` — **unchanged; no commit,
push, merge, deploy or Live access**. No schema change, migration, seed, baseline change, destructive cleanup,
payment/wallet transaction or gateway call. Phase counts remain Phase 6 **5/10 (50 %)** and overall **56/100 (56 %)**
because C1/C2 are still `BLOCKED / NOT RUN` and P5-05 remains open under recorded deviation D-01.

**Result:** C12 **PASS**; C7/C8/C9/C10 retain their executed PASS from §§42–43; C11 remains **ACCEPTED** from
A13/A15 (no concrete regression found, not re-run). CZ-P6-001, the pre-existing +400.00 platform trial-balance
artefact from §45.3, was root-caused and **fixed locally with regression coverage**. The five pre-existing full-suite
unit failures from §45.7 were fixed in test-only files and classified.

### 46.1 Authorization, target and fixtures

- C12 is the only write-class scenario in this wave and is approved **denied-path only** by the owner authorization
  and the matrix §3.3a C12 row. The target was explicitly `courtzon_v3 @ 127.0.0.1:3307`; `e2e/helpers/database.ts`
  fails closed on any other host/port/database.
- Watched tables: `product_variants`, `inventory_logs`, `stock_transfers`, `warehouses`, `suppliers`,
  `purchase_orders`, `purchase_order_items`, `audit_logs` (inventory action list only).
- Existing test fixtures reused (no new business rows): org `1001130` "Shop 1" with warehouses `1`/`2` and pending
  transfer `1` (variant `5`, qty `1`); org `1001131` "Shop 2" (empty). The complete row state of all eight tables was
  hashed before and after the scenario.

### 46.2 C12 — denied inventory writes: PASS

Command:
`C7_ENV_PATH=<local-only credential file> npx playwright test e2e/scenarios/inventory/c12-inventory-write-denial.spec.ts --reporter=line --workers=1`
→ **1 passed / 0 failed (2.6 m)** after the stack settled; log retained at
`C:\Users\mniaz\AppData\Local\Temp\opencode\cz_w2_c12.out`.

| Role class | Identities | Org write attempts | `/admin/inventory/*` attempts | Expected denial |
|---|---|---|---|---|
| Positive control | `super_admin` | 15 capabilities on `/org/1001130/inventory/access` (200) | 3 validation probes → **400** `VALIDATION_ERROR` | Routes alive, guards pass, no SQL reached |
| Member, no capability | `accountant`, `receptionist` | 7 × **403** | 5 × **403** | `Insufficient Inventory permissions for this organisation` |
| Partial capability | `marketplace-manager` | 2 × **403** (supplier, PO) | 5 × **403** | Same message; its allowed writes were deliberately not probed |
| Non-member | `auditor`, `read-only-admin` | 7 × **403** | 5 × **403** | `You do not have access to this organisation` |
| All six non-platform roles | — | — | — | Admin surface: `Platform administrator access required` |

- Every 403 body was asserted to contain **no** `data`, `total` or `permissions`; no 2xx was observed.
- The positive control used only empty bodies whose handlers raise `ValidationError` before any INSERT/UPDATE,
  so no successful business write was performed.
- `C12_DB_UNCHANGED tables=8`: all eight before/after snapshots were byte-identical, including zero new
  `audit_logs` rows for the seven watched inventory actions. The real pending transfer `1` was untouched
  (the probes used the non-existent id `999999999`).
- Harness-only observations, both fixed and re-verified: (a) the first run asserted `permissions` at the top level
  while `/inventory/access` nests it under `data`; (b) the second run hit `socket hang up` on the third login because
  the mandatory backend image rebuild recreated the container at the same moment. Neither is a product defect;
  the final run against the healthy container passed.

### 46.3 Confirmed defect fixed — CZ-P6-001 (platform trial balance scope mismatch)

| ID | Severity | Classification | Status |
|---|---|---|---|
| CZ-P6-001 | Medium | Accounting report scope (pre-existing) | **FIXED locally + regression PASS + served-image verification PASS** |

- **Root cause:** `backend/src/modules/accounting/presentation/accounting.controller.ts:52` built the chart-of-accounts
  tree with `organisation_id IS NULL`, but `buildHierarchicalReport`'s GL aggregation deliberately applies **no**
  organisation clause for the platform (unscoped) report. Org-owned account `4153` (`TX-FIXES-TAX`, org `1000548`)
  carried a `100.00` credit that was absent from the tree while its global counterpart remained; the imbalance was
  rolled up at hierarchy levels 0–3, producing the **+400.00** signature recorded in §45.3. Raw `general_ledger`
  was already balanced (45,952 rows, 14,288,394.12 dr = cr); this was never bad GL data or a refund-mapping fault.
- **Fix:** unscoped `coaWhere` changed from `organisation_id IS NULL` to `1=1`, so the tree contains every active
  account, matching the all-rows aggregation. Org-scoped reports keep `(organisation_id IS NULL OR organisation_id = ?)`,
  preserving tenant isolation. No schema, migration or seed change.
- **Regression coverage:** `backend/src/modules/accounting/__tests__/org-reports-scoping.integration.spec.ts` gained
  a test that creates an org-owned liability account under the global `LIABILITIES-TAX` node, posts a balanced
  three-legged GL entry (300 global DR / 200 global CR / 100 org-owned CR), asserts the platform report contains the
  org-owned row with a 100.00 credit and balanced totals, and asserts org A never sees org B's account. Its own
  fixture rows are deleted in `finally`.
- **Verification:** focused integration **6 passed / 6**; all accounting integration suites **11 files / 107 tests
  passed**; `npx tsc --noEmit` **exit 0**. After the backend image rebuild, a read-only API probe against the served
  container returned: all-time trial balance **358 rows, 57,162,376.48 debit = 57,162,376.48 credit** with
  `TX-FIXES-TAX` present; 2026-11-25 window **358 rows, 7,096.00 = 7,096.00**. The larger all-time total is expected:
  org-owned accounts are now included in the platform tree instead of being dropped from its rollup.

### 46.4 Five pre-existing baseline unit failures — classified and fixed

| File | Failures | Root cause | Fix |
|---|---:|---|---|
| `backend/src/config/__tests__/paymob-sandbox-env.spec.ts` | 2 | Test fixture `METRICS_TOKEN` was shorter than the SEC-001 32-character non-placeholder requirement | Added a test-only 45-character sentinel to `BASE_ENV`; never used outside the spec |
| `backend/src/infrastructure/migrations/__tests__/docker-entrypoint-stamping.spec.ts` | 2 | Windows process-spawn hooks exceeded Vitest's 10 s default | Raised the affected timeouts to 30 s |
| `backend/src/modules/financial/__tests__/tournament-settlement.g11-4.spec.ts` | 1 | Spec still targeted `src/normal-server.ts`, removed after CZ-022 | Retargeted to the existing source file |

All five were **pre-existing test-only debt**, unrelated to CZ-P6-001, C12 or the refund fix in §45. No application
behaviour changed. Targeted rerun of the three files: **3 files / 53 tests passed**. Full-suite rerun immediately after
the fixes: **6,161 passed / 1 failed / 6 skipped (6,168 tests; 438 passed / 2 failed files of 440)** — the two remaining
failures were load-related timeouts in `ci-validate-rule13.spec.ts` (`beforeAll` hook, 10 s) and
`g1-ownership.spec.ts` (test, 5 s). Both suites were rerun in isolation while idle: **2 files / 31 tests passed**,
confirming load sensitivity rather than a persistent defect. A final idle full-suite rerun then produced
**6,162 passed / 0 failed / 6 skipped tests** with **1 failed file / 439 passed of 440** — the sole remaining
failure was again the `ci-validate-rule13.spec.ts` 10 s `beforeAll` hook timeout under full-suite load (the same file
passes in isolation). The full suite is therefore **not fully green**; this is load-sensitive baseline test debt under
P7-03, not an application regression, and it is not suppressed.

### 46.5 Supporting checks

- `npm run build` (backend, §45.7) and `npx tsc --noEmit` after the CZ-P6-001 change: **exit 0**.
- `node scripts/ci-validate.js`: **209 errors / 1 warning — BUILD BLOCKED**, unchanged from §43.6/§45.7. Errors remain
  the pre-existing `SQL outside repository` / `presentation-layer DB access` categories plus one
  `AppLayout may need cz-pb-safe` warning; no new category was introduced by this wave. Carried under **P7-03**;
  the validator was not suppressed or modified.
- `git diff --check`: **exit 0**, only the pre-existing LF→CRLF normalization warnings on already-modified files.
- Docker (mandatory after the backend TS change): first `docker compose build backend` hit the 120 s Windows guard
  during image export (exit **143**, no image published); one retry succeeded (`courtzon-backend`, manifest
  `sha256:78a819a9…`). `docker compose up -d backend` exit **0**, recreating **only** the backend container;
  frontend, mysql, redis, prometheus and grafana were not touched. `curl /health` **200**, `curl :5173` **200**;
  backend `Up (healthy)`. An auxiliary `docker compose ps --wait` read failed with `unknown flag: --wait`
  (CLI version limitation, exit 1) and was not retried. The transient C12 login hang-up in §46.2 occurred during
  this recreation window.

### 46.6 Files changed by this operation

- `backend/src/modules/accounting/presentation/accounting.controller.ts` (CZ-P6-001 scope fix).
- `backend/src/modules/accounting/__tests__/org-reports-scoping.integration.spec.ts` (regression coverage).
- `backend/src/config/__tests__/paymob-sandbox-env.spec.ts`,
  `backend/src/infrastructure/migrations/__tests__/docker-entrypoint-stamping.spec.ts`,
  `backend/src/modules/financial/__tests__/tournament-settlement.g11-4.spec.ts` (test-only baseline repairs).
- `e2e/scenarios/inventory/c12-inventory-write-denial.spec.ts` (new, authorized denied-path spec).
- `docs/release/E2E_SCENARIO_MATRIX.md` (C7–C12 rows updated with executed local results).
- `docs/release/COURTZON_RELEASE_PROGRESS.md` (status authority; dashboard, P6-06 row and this record).

### 46.7 Data impact and remaining blockers

- C12 performed **no** successful write; all eight watched tables were unchanged. The CZ-P6-001 regression test
  created and deleted its own `chart_of_accounts` / `general_ledger` fixture rows inside its `finally` block.
  No Live write, schema change, migration, seed, payment or sandbox operation, commit, push or deploy occurred.
- **Blockers unchanged:** C1/C2 `BLOCKED / NOT RUN` pending owner-authorized Paymob Sandbox lifecycle evidence
  (CZ-D01 / CZ-E01, P5-05); Phase 5 acceptance **NOT MET**; Phase 7 (P7-03 CI debt), Phase 9 and Phase 10 remain
  gated. No completion claim is made for P6-06, Phase 6 or the release.

## 47. Authorized Paymob Sandbox attempt and Paymob hardening (2026-11-26)

**Scope:** act on the owner-authorized Paymob Sandbox verification for `P5-05` / `C1` / `C2` in the existing local
environment only. No new environment, database, stack, volume, backup or test infrastructure was created; no Live
endpoint, Live database, genuine customer record or real financial transaction was touched. No
schema/migration/seed/baseline change was made. No commit, push, merge, tag, stash, reset, clean, deploy or revert
of existing user changes occurred. All identifiers below are masked or expressed as shapes/classes; no key, token,
client secret, HMAC secret or card value is recorded.

### 47.1 C1 / C2 authorized Sandbox evidence

| Required evidence item | C1 — card booking payment | C2 — wallet top-up |
|---|---|---|
| Preconditions | Existing local stack healthy; existing `.env` classified locally; provider `paymob`, `PAYMOB_SANDBOX=true`; key shapes Test-labelled; frontend and backend public-key equality **true**; HMAC present; no credential value printed. Owner authorization covers Paymob Sandbox only. | Same preconditions; wallet top-up uses the same gateway intention path, so the same public-key gate applies. |
| Executed path | Real server-side Sandbox calls to the allowlisted `https://accept.paymob.com` origin; hosted checkout in Chromium; official Paymob Pixel loaded from its CDN with `VITE_PAYMOB_PUBLIC_KEY` and the server-issued client secret. | Same intention/checkout path; no wallet-specific bypass was attempted. |
| Actual gateway interaction | Auth token issued, intention created, order-status read. Card-element initialization failed before tokenization. | Same server-side interaction; no card token was produced. |
| HTTP / sanitized response class | Auth **201** (token present), intention **201** (`pi_test_…`, numeric order `66…`, 45-character client secret, `CZ-P5-…` reference shape), order status **200**. Hosted document **200** with a browser UA, but internal card-element endpoint **403** `{"detail":"Unable to authenticate this public key"}`. Pixel initialized but rendered no card inputs/buttons and hit the same **403**. | Identical response classes; no wallet-specific success response. |
| Webhook receipt / authentication / processing | **NOT RUN / no evidence.** `WEBHOOK_BASE_URL` is class `https://www.courtzon.cloud`; directing a provider callback there would contact Live, which was not authorized. Only offline signed/forged HMAC suites were used; they are mocked evidence, not provider evidence. | **NOT RUN / no evidence.** Same reason. |
| Booking state before/after | No local booking write or state transition occurred; the attempt stopped at the hosted card form. No slot release/recheck after payment was exercised. | Not applicable — no top-up request reached the application write path. |
| Wallet / transaction / ledger effects | **None.** No payment row, wallet transaction, journal entry, settlement, refund or ledger duplication was created locally. | **None.** Balance unchanged; no debit/credit or ledger entry. |
| Idempotency / duplicate notifications / expiry / retry | **NOT RUN.** No charge or provider webhook reached the application, so duplicate webhook handling, notification de-duplication, delayed/pending status polling and expiry paths were not exercised against Sandbox. | **NOT RUN.** Same reason. |
| Frontend status / polling | Hosted checkout showed a declined-session message caused by the element **403**; Pixel attached no DOM. No payment-result page, success polling or status refresh was reached. | No top-up result or balance update was reached. |
| Regression result | Targeted backend suites **151/151 PASS**, backend build **exit 0**. No previously passing C3–C12 scenario was rerun because no application regression was identified. | Same. |
| Verdict | **BLOCKED / NOT RUN.** Real Sandbox server-side evidence exists, but gateway acceptance and charge lifecycle do not. | **BLOCKED / NOT RUN.** |

**Root cause of the block:** the API/secret keys are accepted by Paymob's server-side APIs and create a real Test
intention, but the configured `PAYMOB_PUBLIC_KEY` / `VITE_PAYMOB_PUBLIC_KEY` is rejected by Paymob's card-element
endpoint. This is an external credential-scope/key-consistency defect, not a local host defect. Official Paymob
documentation confirms test and live share the regional host `https://accept.paymob.com`; mode is controlled by
keys and integration IDs. The existing host allowlist remains correct and was deliberately not changed. Changing
`PAYMOB_BASE_URL` to a sandbox-looking host would not fix the **403** and would weaken the existing guard.

**Explicit non-claims:** no real card charge, 3DS completion, settlement, provider-delivered webhook, wallet debit,
ledger entry, duplicate-notification test, refund, `C1` PASS or `C2` PASS. The `4242…` E2E card and all mocked
lifecycle suites remain non-evidence for gateway acceptance. `C1` and `C2` stay **`BLOCKED / NOT RUN`**; `P5-05`
stays `IN_PROGRESS`; Phase 5 acceptance stays **NOT MET**; percentages and phase counts are unchanged.

### 47.2 Low-risk Paymob hardening applied locally

The read-only integration map identified configuration and fail-closed gaps that are safe to fix without changing
runtime behaviour under the current complete `.env`. All values remain unlogged.

| Full path | Change | Reason |
|---|---|---|
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\shared\services\gateway\gateway-factory.ts` | Require `PAYMOB_PUBLIC_KEY` and `PAYMOB_MERCHANT_ID` in addition to API key, secret and HMAC; update error text and doc comment. | Both values are already consumed for checkout URL and integration id; startup must fail closed when either is missing. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\config\env.ts` | In production with provider `paymob`, require all five consumed Paymob variables after the existing `PAYMOB_SANDBOX` check; no value is logged. | Prevents production boot with a partially configured gateway; preserves the earlier SEC-001/SEC-002 changes in the same file. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\modules\payment\presentation\payment.controller.ts` | Health `gatewayConfigured` and readiness `gateway_configured` now include public-key and merchant-ID presence; detail reports presence markers only. | Readiness computed `hasPublicKey` but ignored it; health omitted both fields. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\shared\services\gateway\paymob-gateway.ts` | Add `res.ok` checks to auth-token, intention, refund-auth, refund and transaction-fallback responses; replace exact HMAC string equality with lower-case hex length validation plus `crypto.timingSafeEqual`. | Avoid parsing error bodies as success and close the B5 timing-comparison residual without changing field order or signature normalization. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\shared\services\gateway\payment-gateway.types.ts` | Add `booking_prepare` to the gateway `PaymentRequest.referenceType` union. | The booking prepare flow already sends this value; the gateway contract now matches its caller. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\shared\services\gateway\__tests__\paymob-sandbox-config.spec.ts` | Update fail-closed assertion to the new five-variable message and delete the newly required keys. | Keep regression coverage aligned with the factory contract. |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\config\__tests__\paymob-sandbox-env.spec.ts` | Add test-only Paymob sentinels to `BASE_ENV` and a test for a missing public key in production. | Preserve the existing `PAYMOB_SANDBOX` guard tests while covering the new production guard. |

No gateway host, credential value, notification URL, RBAC rule, database object, seed, migration, UI permission or
translation key was changed. Permission coverage is unaffected: no endpoint or UI element was added or removed.
No notification was emitted because no business state changed.

### 47.3 Verification

- Targeted backend unit suites (HMAC, sandbox config, sandbox lifecycle, refund-state lookup, env guards, payment
  route authorization): **7 files, 151/151 PASS**, exit 0. HMAC mismatch console lines in the output are expected
  negative-case output, not failures.
- `npm run build` in `backend/`: **exit 0** (`generate-translation-artifact.js` + `tsc`).
- `git diff --check` on the changed files: **exit 0**; only pre-existing LF→CRLF working-copy warnings on
  already-modified files.
- Full unit suite and `node scripts/ci-validate.js` were **not** rerun for this wave: the baseline load-sensitive
  `ci-validate-rule13.spec.ts` hook timeout and the `209 errors / 1 warning — BUILD BLOCKED` validator result are
  pre-existing `P7-03` debt, not a Paymob regression. They were not suppressed.
- Docker rebuild/recreate and container health verification for this backend-only change are recorded in §47.6.

### 47.4 Status impact — none

| Item | Recorded status | Change |
|---|---|---|
| P5-05 | **IN_PROGRESS** | none — external closure condition 3 not met |
| C1 / C2 | **BLOCKED / NOT RUN** | none — no card form, charge, wallet or webhook evidence |
| Phase 5 | **9 / 10 = 90 %, acceptance NOT MET** | none |
| Phase 6 | **5 / 10 = 50 %**, P6-06 IN_PROGRESS | none |
| Overall completion | **56 / 100 = 56 %** | none |
| `CZ-D01` / `CZ-E01` / `CZ-E02` | DEFERRED / BLOCKED / BLOCKED | none — blocker now more precisely identified as public-key rejection |

### 47.5 Owner unblock requirement

The owner must align or regenerate the Test `PAYMOB_PUBLIC_KEY` with the same Test integration as
`PAYMOB_SECRET`, and mirror it into `VITE_PAYMOB_PUBLIC_KEY`. Only after the card-element endpoint accepts that
key can the authorized lifecycle be repeated to collect real charge, webhook, idempotency, failure, wallet/ledger
and refund evidence for `C1`/`C2` and `P5-05`.

### 47.6 Docker verification

- `docker compose build backend` (delegated to a background general agent to avoid the Windows Docker hang): **exit
  `0`**, image `courtzon-backend:latest` built successfully. No other image was built.
- `docker compose up -d backend`: **exit `0`**. Output showed mysql and redis already `Running`, backend `Recreate`,
  then mysql/redis `Healthy`; **only** `courtzon-backend` was recreated. Frontend, mysql, redis, prometheus and
  grafana were not recreated or changed. `docker compose restart` was not used.
- Immediate status after recreate: `courtzon-backend Up … (health: starting)` and `health=000` / `ready=000` while the
  new process warmed up. After 12 seconds: `courtzon-backend Up (healthy)`, `GET /health` **200**,
  `GET /health/ready` **200**, `GET http://localhost:5173` **200**. An unauthenticated `GET /payments/health`
  returned **401** as expected for a protected route; it is not used as Sandbox evidence.
- Sanitized `docker logs --tail 80 courtzon-backend` showed normal startup only (`Server listening`,
  `Notification engine started`, `Outbox poller started`, `event-bus outbox.poller_started`); no `error`, `fatal` or
  `unhandled` line was observed in the checked window. No key, token, client secret or HMAC value appeared in the
  checked output.
- No database, migration, seed, backup, volume, stack, GitHub or deployment operation was performed in this Docker
  step.

## 48. Paymob Sandbox retry after owner Public Key update (2026-11-26, second pass)

**Scope:** resume the authorized `P5-05` / `C1` / `C2` wave after the owner updated `PAYMOB_PUBLIC_KEY` and
`VITE_PAYMOB_PUBLIC_KEY`. No environment value, token, client secret, HMAC secret or card value was printed in any
terminal output, log, screenshot or report. No new environment/database/stack/volume/backup was created; no Live
contact, real financial transaction, schema/migration/seed/baseline change, commit, push, merge, tag, stash,
reset, clean, deploy or discard of existing work occurred. The 55 pre-existing `git status` entries were preserved.

### 48.1 Environment detection and configuration verification

| Check | Result (values never printed) |
|---|---|
| `PAYMOB_PUBLIC_KEY` definitions | `.env:22` present; `backend/.env:26` present but stale; `.env.pre-parity:22` present historical. |
| `VITE_PAYMOB_PUBLIC_KEY` definitions | `.env:33` present; `frontend/.env:3` present but stale; `.env.pre-parity:33` present historical. |
| Root-level equality | `.env` `PAYMOB_PUBLIC_KEY` == `.env` `VITE_PAYMOB_PUBLIC_KEY`: **true**. |
| Test shape | Updated public key `egy_pk_test_*`: **true**; existing backend secret `egy_sk_test_*`: **true**. |
| Mode/provider | `PAYMOB_SANDBOX=true`: **true**; `PAYMENT_GATEWAY_PROVIDER=paymob`: **true**; merchant ID numeric and HMAC/API key present: **true**. |
| Effective Compose resolution | `docker compose config --format json`: frontend build arg equals root `VITE_PAYMOB_PUBLIC_KEY`: **true**; backend effective `PAYMOB_PUBLIC_KEY` equals root `PAYMOB_PUBLIC_KEY`: **true**. |
| Duplicate-file finding | `frontend/.env` and `backend/.env` still contain the previous key and do **not** match the updated root value. These files are **not consumed** by `docker-compose.yml` (backend uses `env_file: .env`; frontend uses `build.args.VITE_PAYMOB_PUBLIC_KEY: ${VITE_PAYMOB_PUBLIC_KEY:-}`), so they did not block the retry. They remain as owner-managed files and were not overwritten. |
| Same Test merchant integration | **Not confirmed.** Server-side APIs accept the Secret/API key and create a Test intention, but Paymob rejects the updated Public Key at `/v1/intention/element/…` with `403 {"detail":"Unable to authenticate this public key"}`. This is the exact remaining defect: the Public Key is not accepted for that intention/integration. |

### 48.2 Updated configuration applied

| Full path / operation | Evidence |
|---|---|
| `C:\Users\mniaz\Desktop\CourtZon-V2\docker-compose.yml` | Verified only: backend `env_file: .env` (lines 73–74); frontend `build.args.VITE_PAYMOB_PUBLIC_KEY` (lines 136–142). No compose change was made. |
| `docker compose build backend frontend` | **exit 0**; both `courtzon-backend:latest` and `courtzon-frontend:latest` reported `Built`. Delegated to a background agent per the Windows Docker policy. Some layers were reported `CACHED`; the resulting frontend assets were independently verified below. |
| `docker compose up -d backend frontend` | **exit 0** but Compose reported both containers `Running` without recreate (it did not detect the env-file change on that pass). |
| `docker compose up -d --force-recreate --no-deps backend frontend` | **exit 0**; only `courtzon-backend` and `courtzon-frontend` were recreated. MySQL and Redis were only waited on and reported `Healthy`; they were **not** recreated. No `docker compose restart` was used. |
| Backend runtime environment | `docker inspect courtzon-backend` parsed locally: runtime `PAYMOB_PUBLIC_KEY` equals root `.env` **true**; provider `paymob` **true**; sandbox `true` **true**; runtime key Test-shaped **true**. No value printed. |
| Frontend built assets | 356 built `.js` assets under `/usr/share/nginx/html` were scanned locally against the root VITE value: **2** assets contain the updated key. The frontend therefore serves the updated build-time value. |

### 48.3 Sandbox retry evidence (sanitized)

| Step | HTTP / class | Result |
|---|---|---|
| Auth token | `POST /api/auth/tokens` → **201** | Real Sandbox token issued; value discarded. |
| Intention | `POST /v1/intention/` with Test Secret → **201** | Real `pi_test_…` intention and numeric order `66…`; 45-character client secret; `CZ-P5-…` reference shape. |
| Order status | `GET /api/ecommerce/orders/{order}` → **200** | Order readable, `is_payment_locked=false`, no transaction. |
| Direct card iframe assets | `https://eg.checkout.paymob.com/iframe-card*` and JS/CSS → **200** | The earlier generic asset failure is gone. |
| Hosted checkout | Document **200**, title `Paymob checkout`; internal `GET /v1/intention/element/{key}/{clientSecret}/` → **403** twice | `publicKeyAuthError=true`; `inputCount=0`, `cardLikeInputs=0`, `buttonCount=0`, `frameCount=0`; body text class `declinedText=true`. Still no card form. |
| Pixel initialization | `new Pixel({publicKey, clientSecret, paymentMethods:['card']})` → `initialized=true` | Network showed 200 iframe/runtime/vendor requests, but DOM frames **0**, card inputs **0**, buttons **0**, pixel validity **null**, completion **null**. No charge submitted. |
| Intent element direct probe | `GET /v1/intention/element/{key}/{clientSecret}/` → **403** | JSON detail class string, `publicKeyAuthError=true`, `intentionNotFoundError=false`. The blocker is specifically public-key authentication, not an expired/missing intention. |
| Transaction lookup | `GET /api/acceptance/transactions?order_id=…` → **200**, `txCount=0` | No Sandbox transaction was created by any retry. |

### 48.4 C1 / C2 outcome

| Item | `C1` — card booking payment | `C2` — wallet top-up |
|---|---|---|
| Preconditions | Updated key correctly detected in backend runtime and frontend build; Test secret accepted by Sandbox server APIs. | Same. |
| Path executed | Server-side intention + hosted checkout + official Pixel. | Same intention/checkout path; no wallet bypass attempted. |
| Actual gateway interaction | Intention created; card-element endpoint rejected; no tokenization or charge. | Same; no card token produced. |
| HTTP / sanitized class | Auth `201`, intention `201`, order `200`, checkout doc `200`, element endpoint `403` public-key auth error. | Identical. |
| Webhook evidence | **NOT RUN / no evidence.** No provider callback was sent to the Live domain. An owner-approved publicly reachable **non-Live** callback is not available; direct probe used only `http://localhost:3000/payments/webhook`, which Paymob cannot reach from its cloud. Offline HMAC suites are mocked evidence only. | Same. |
| Booking state before/after | No local booking write or state transition; no card payment result reached the app. | Not applicable. |
| Wallet / transaction / ledger | **None.** No payment row, wallet balance change, wallet transaction, journal entry, settlement or refund. | **None.** |
| Idempotency / duplicate notifications / expiry / delayed response / retry-after-payment | **NOT RUN.** No charge or provider webhook reached the application. | **NOT RUN.** |
| Frontend status/polling | No app payment-result page or status polling was reached; hosted checkout showed only a declined session. | No top-up result or balance update. |
| Regression | Focused backend suites **7 files, 151/151 PASS**; no previously passing C3–C12 scenario was rerun because no application regression was identified. | Same. |
| Verdict | **BLOCKED / NOT RUN** | **BLOCKED / NOT RUN** |

**No real Sandbox charge occurred.** No `PAYMENT SUCCESS` claim is made. The official Sandbox test card was available
in the local probe, but the card form never rendered, so no card data was entered and no `pay` action reached Paymob.

### 48.5 Verification and status impact

- `npx vitest run …` focused on HMAC, sandbox config/lifecycle, refund-state lookup, env guards and payment-route
  authorization: **7 files, 151/151 PASS**, exit 0.
- Docker health after forced recreate: `courtzon-backend Up (healthy)`, `courtzon-frontend Up (healthy)`;
  `GET /health` **200**, `GET /health/ready` **200**, `GET http://localhost:5173` **200**.
- `git diff --check` on the changed release docs: **exit 0** with only pre-existing LF→CRLF normalization warnings.
- No code file changed in this second-pass wave; only release evidence was updated. No schema/migration/seed/database
  write, no Live operation, no commit/push/deploy.
- P5-05 remains **IN_PROGRESS**; C1/C2 remain **BLOCKED / NOT RUN**; Phase 5 remains **9/10 = 90 %, acceptance
  NOT MET**; Phase 6 remains **5/10 = 50 %**, P6-06 IN_PROGRESS; overall completion remains **56 / 100 = 56 %**;
  `CZ-D01` / `CZ-E01` / `CZ-E02` remain DEFERRED / BLOCKED / BLOCKED.

### 48.6 Owner unblock requirement (refined)

Propagation is proven and is no longer the blocker. The owner must provide a Public Key that Paymob actually accepts
for the **same Test integration** as `PAYMOB_SECRET` / `PAYMOB_MERCHANT_ID` — for example by regenerating/selecting the
integration card key in the same Paymob Test merchant and mirror it into root `.env` `PAYMOB_PUBLIC_KEY` and
`VITE_PAYMOB_PUBLIC_KEY`, then repeating the rebuild/recreate and authorized lifecycle. Separately, an owner-approved
publicly reachable **non-Live** webhook endpoint is required before provider webhook, idempotency and duplicate-
notification evidence can be collected; no Live callback was used.

---

## 49. Hosted Checkout URL correction and independent verification (2026-11-26)

**Scope and safety.** Continued the owner-authorized wave on branch `fix/courtzon-live-phase1` at HEAD
`c1c5340a3046366977afa0bb9db1ecd377a44a2b`. The 55 baseline `git status --short --untracked-files=all` entries
were preserved; no reset, clean, stash, revert, overwrite, commit, push, merge, tag or deployment occurred. No
credential value, masked secret, token, full payment URL or client secret is recorded here. No Paymob Sandbox
request was repeated with the already-rejected Public Key.

### 49.1 Root `.env` configuration audit (values not printed)

| Check | Result |
|---|---|
| `PAYMENT_GATEWAY_PROVIDER` | Present, non-empty, provider Paymob. |
| `PAYMOB_SANDBOX` | Present, non-empty; configuration state only, not credential-scope proof. |
| `PAYMOB_API_KEY`, `PAYMOB_SECRET`, `PAYMOB_HMAC_SECRET` | Present, non-empty. |
| `PAYMOB_PUBLIC_KEY`, `VITE_PAYMOB_PUBLIC_KEY` | Present, non-empty, equal. External acceptance by Paymob remains unproven. |
| `PAYMOB_MERCHANT_ID` | Present, non-empty, numeric; used as the Intention API Integration ID. Variable name unchanged. |
| `PAYMOB_BASE_URL` | Missing in root `.env`; no new variable introduced because the gateway fixes the API origin in code. |
| `APP_URL` | Missing in root `.env`; supplied by `docker-compose.yml:82` for the backend container. |
| `WEBHOOK_BASE_URL` | Present, HTTPS-shaped, with a **Live-domain token**. It was **not** used for Sandbox callbacks. |

**Matching Test Public Key availability: NO.** No owner-confirmed Paymob-accepted Test Public Key for the same
integration as the Secret Key and numeric Integration ID was supplied. The existing configuration was preserved
and the rejected key was not retried.

**Webhook endpoint availability: NO approved non-Live public endpoint.** A localhost endpoint cannot be reached by
Paymob's cloud service, and the configured callback base is Live-domain-shaped. Provider webhook, idempotency and
duplicate-notification evidence therefore remain **BLOCKED / NOT RUN**.

### 49.2 Documentation check and exact source correction

The previously confirmed official Unified Checkout documentation specifies regional hosts
(`eg.checkout.paymob.com`, `uae.checkout.paymob.com`, `om.checkout.paymob.com`, `ksa.checkout.paymob.com`) with
query keys `publicKey` and `clientSecret`. The legacy documentation URLs now redirect to the current Theneo-hosted
Paymob Developer Portal entry point; no updated host contradicting the Egypt regional URL was found. The Egypt host
was applied because this deployment's gateway default currency is EGP.

| Full path | Change | Evidence / line |
|---|---|---|
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\shared\services\gateway\paymob-gateway.ts` | Added `CHECKOUT_BASE_URL = https://eg.checkout.paymob.com` and used it only for the hosted checkout URL. Intention API origin and all API endpoints remain `https://accept.paymob.com`. | `:31` constant; `:151` URL construction |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\scripts\validate-payment-flow.mjs` | Added `PAYMOB_CHECKOUT_BASE` and used it for the validation-script URL construction. Intention API URL unchanged. | `:46` constant; `:148` URL construction |
| `C:\Users\mniaz\Desktop\CourtZon-V2\backend\src\shared\services\gateway\__tests__\paymob-sandbox-lifecycle.spec.ts` | Replaced the loose checkout assertion with an exact host/path/query-key test; API-call assertions remain pinned to the allowlisted API origin. | `:26–27`, `:155–163` |
| `C:\Users\mniaz\Desktop\CourtZon-V2\docs\payment\paymob.md` | Updated the internal Payment URL example to the documented Egypt regional host. | `:111` |
| `C:\Users\mniaz\Desktop\CourtZon-V2\docs\release\COURTZON_RELEASE_PROGRESS.md` | Appended this section and updated the "Last updated" header; no status or percentage change. | header `:8`; §49 |
| `C:\Users\mniaz\Desktop\CourtZon-V2\docs\release\E2E_SCENARIO_MATRIX.md` | Appended the URL-correction note to C1/C2 while preserving `BLOCKED / NOT RUN`. | C1/C2 rows |
| `C:\Users\mniaz\Desktop\CourtZon-V2\docs\release\COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` | Appended the correction evidence to `CZ-D01`, `CZ-E01`, `CZ-E02` while preserving their statuses. | Class C / Class D rows |

`publicKey` and `clientSecret` query names, the `client_secret` extraction, the Intention API URL, credential
handling and the Pixel configuration were not changed. `backend/src/app.ts` and `frontend/nginx.conf` already allow
`https://*.checkout.paymob.com`, so no CSP/Permissions-Policy change was required. No new environment variable was
introduced and `PAYMOB_MERCHANT_ID` was not renamed.

### 49.3 C1 / C2 and charge evidence

Neither `C1` nor `C2` was executed again in this wave. No intention was created, no card form was loaded, no Sandbox
card was submitted, and no charge occurred. There is **no actual charge evidence**: no Paymob transaction, payment
row, wallet balance change, wallet transaction, journal entry, settlement, refund or booking state transition was
created or modified by this wave. `C1` and `C2` remain **BLOCKED / NOT RUN**.

### 49.4 Webhook, idempotency and refund outcome

- Provider webhook delivery: **NOT RUN** — no approved non-Live public callback endpoint.
- Duplicate webhook / duplicate notification idempotency: **NOT RUN** — no provider callback and no charge.
- Sandbox refund and duplicate refund: **NOT RUN** — no charge to refund.
- Offline signed-webhook, refund and idempotency suites below are regression evidence only and are **not** external
  Sandbox evidence.

### 49.5 Regression verification

| Command | Result |
|---|---|
| `npx vitest run` — 8 focused Paymob/env/gateway/authorization/idempotency files | **8 files, 148/148 PASS**, exit 0 |
| `npx vitest run` — 6 focused accounting/booking/payment-regression files | **6 files, 87/87 PASS**, exit 0 |
| `npm run build` in `backend/` | **PASS**, exit 0 (`generate-translation-artifact.js` + `tsc`) |
| `node --check backend/scripts/validate-payment-flow.mjs` | **PASS**, exit 0 |
| `git diff --check` | **PASS**, exit 0; only pre-existing LF→CRLF warnings on already-modified files |
| `node scripts/ci-validate.js` | **FAIL**, exit 1: 209 errors, 1 warning, `BUILD BLOCKED` — pre-existing `P7-03` architecture debt, unchanged by this wave and not suppressed |

No C3–C12 scenario was rerun without a regression reason. No full unit suite was rerun for this wave.

### 49.6 Docker verification

| Check | Result |
|---|---|
| `docker compose build backend` | **PASS**, exit 0; image `courtzon-backend:latest` built, image ID `sha256:1a4175928ff1e4de29afe1361542a34f3002b04529aee3b6093c1e0abbdc2dd9`. |
| `docker compose up -d backend` | **PASS**, exit 0; only the existing backend service was recreated. |
| `docker compose ps backend` | `courtzon-backend` **Up (healthy)**. |
| `GET http://localhost:3000/health` | **200**. |
| `GET http://localhost:3000/health/ready` | **200**. |
| `GET http://localhost:5173` | **200**; frontend service remained **Up (healthy)** and was **not rebuilt** because no frontend code or VITE build argument changed. |
| MySQL / Redis / other services | Not rebuilt, not recreated; all remained running. |
| `docker compose logs --tail=200 backend` | 168 lines inspected; **0** error/fatal/exception/unhandled/ECONNREFUSED/failed matches. |

### 49.7 Status impact

No status or percentage changed: `P5-05` remains **IN_PROGRESS**; `C1` / `C2` remain **BLOCKED / NOT RUN**;
`CZ-D01` remains **DEFERRED**, `CZ-E01` and `CZ-E02` remain **BLOCKED**; Phase 5 remains **9/10 = 90 %**,
acceptance **NOT MET**; Phase 6 remains **5/10 = 50 %**, `P6-06` **IN_PROGRESS**; overall completion remains
**56 / 100 = 56 %**. No database schema, migration, seed, baseline, Docker volume, backup or Live resource was
changed.

---

## 50. D3/D4 controlled execution evidence — documentation only (2026-11-28)

This section records evidence only. It does **not** execute tests, modify the database, rebuild Docker, change Git history, deploy, or contact Live/Hostinger/Coolify/Paymob. It does **not** change any status, percentage, phase acceptance decision or gate.

### 50.1 D3 — Finance Settlements

| Item | Evidence |
|---|---|
| Result | **8/8 PASS**, controlled local |
| Duration | **27.715 seconds** (`27715.427 ms`) |
| Counts | `expected=8`, `unexpected=0`, `flaky=0`, `skipped=0`, retries 0 |
| Spec | `e2e/scenarios/settlements/d3-finance-settlements.spec.ts` |
| Spec SHA-256 | `d718b22d837bc99ce90443604610aa4d8136e8cec0e9552e8cf23b827304e8ef` |
| Raw results | `e2e/test-results/e2e/d3-controlled/results.json` |
| Raw results SHA-256 | `e19f7f57758f253c027ffcbc91f6d6efcda764deb595b1351e53fb7db1aa5350` |

Coverage confirmed from raw test titles: settlement list/details, figures verification, auditor access denial, payment, idempotent repeated payment, cancellation, cross-organisation isolation, and audit-trail verification.

**Accepted setup deviation.** The test did **not** use exclusively pre-seeded settlements. Existing residual local settlements were reused, and one Org B settlement (`3807`) was created through the API and then cancelled. The owner explicitly accepted this deviation. The literal ID `3807` is not retained in the raw D3 JSON; it is corroborated by D4 artifacts showing that settlement's creation time inside the D3 run window. The **8/8 PASS** result is preserved, but documentation must not describe the setup as fully seeded, and formal acceptance must explicitly carry the deviation and its residual-data implications.

**State effects.** The scenario is state-changing by design: session, settlement, entitlement, audit, event and ledger state is created or changed. It was not read-only. No cleanup was performed. Detailed before/after counts are not retained in the D3 evidence directory, so no exact counts are claimed from retained artifacts.

### 50.2 D4 — Financial Reports & Settlements

**Execution basis:** controlled authenticated local execution; no source files changed. Authoritative artifacts are limited to:

```text
e2e/test-results/e2e/d4-controlled/execution-summary.json
e2e/test-results/e2e/d4-controlled/csv-reconciliation-corrected.json
e2e/test-results/e2e/d4-controlled/list-api-reconciliation.json
e2e/test-results/e2e/d4-controlled/c5-independent-evidence.json
e2e/test-results/e2e/d4-controlled/post-execution-verification-final.json
e2e/test-results/e2e/d4-controlled/settlements-*.csv
```

Earlier uncorrected reconciliation and earlier post-execution-verification variants are superseded and are not used as evidence.

| Area | Result |
|---|---|
| Finance Org A / Org B isolation | PASS — Org A 22 settlements, Org B 5 settlements; cross-organisation overrides returned no foreign data |
| Super Admin access | PASS — 27 settlements across both organisations; all tested report/list/detail/export endpoints returned 200 |
| Auditor restrictions | PASS — all five financial reports and all export variants returned 403; scoped settlement list/details remained available |
| Settlement detail isolation | PASS — Org A `3703` and Org B `3807` denied to the other organisation with `FORBIDDEN` and no foreign identifiers in denial bodies |
| CSV exports | PASS — all 9 CSVs had the expected 15-column header and `mismatch_count=0` against independent database SELECT results |
| C6–C9 | PASS per organisation |
| C5 | PARTIAL — independent DB payment/wallet structure exists, but exact report values were not independently corroborated |
| C1–C4 | No fresh local verification |
| D4-A | Historical Live PASS only; not rerun locally because unauthenticated requests could create Redis rate-limit keys outside the approved scope |
| Overall D4 | **PARTIAL** |

**CSV totals recorded:** Org A 22 rows / final `5000.00` / online-net `7280.00` / COD fee `2280.00`; Org B 5 rows / final `1370.00` / online-net `1800.00` / COD fee `430.00`; Super Admin all 27 rows / final `6370.00` / online-net `9080.00` / COD fee `2710.00`.

**Database impact supplied for documentation:** 4 login sessions and 4 `USER.LOGIN` audit records were added as authorized. No settlement, entitlement, wallet, payment, general-ledger, published-event or notification row counts changed. Redis login-attempt cleanup was invoked through the normal login flow; no manual Redis writes were made. Evidence limitation: `post-execution-verification-final.json` directly retains the 4-session evidence only; the audit/count facts are prior supplied verification and are not attributed to that JSON artifact.

### 50.3 Governance impact

No status or percentage changed. Phase 5 remains **9/10 = 90 %**, acceptance **NOT MET**; Phase 6 remains **5/10 = 50 %**, `IN_PROGRESS`; overall progress remains **56/100 = 56 %**. `P6-07`, `P6-08` and `P6-09` remain **IN_PROGRESS**; `P6-10` remains **TODO**; deviation **D-01** remains active. D3/D4 evidence does not by itself close P6-07 or Phase 6.

---

## 51. F-01 refund COA/bootstrap and F-03 lint baseline — source/static only (2026-11-28)

**Scope:** approved source/static correction only. No migration, seed, baseline, manifest or database row was
executed or modified; no Docker build/recreate, Git stage/commit/push, Hostinger/Coolify/Live operation or Paymob
transaction was performed. All pre-existing uncommitted work was preserved.

### 51.1 F-01 — refund account hierarchy

- `database/seeds/005_accounting_defaults.sql` now supplies the refund-relevant canonical L1–L4 path using
  `INSERT IGNORE` and global rows only (`organisation_id = NULL`): `ASSETS → ASSETS-CURRENT → ASSETS-CASH`,
  `LIABILITIES → LIABILITIES-CURRENT → LIABILITIES-PAYABLES`, and
  `EXPENSES → EXPENSES-OPERATING → EXPENSES-GENERAL`.
- The postable L4 controls `2600 Refund Liability` and `5220 Refund / Chargeback Costs` are defined with the
  canonical names/types/descriptions from migration 118; `1120 Cash / Bank` is reparented under `ASSETS-CASH`.
- Parent repair updates affect only global rows whose `parent_id IS NULL`, so existing org-scoped rows, existing
  hierarchies and the supplier-payable account `2101` are untouched. Mapping codes remain
  `refund_expense = 5220`, `refund_payable = 2600`, `cash_bank = 1120`.
- `backend/docker-entrypoint.sh` now imports the six documented seeds (`001`–`006`) **only** in the genuinely
  empty-database branch, before baseline provenance/`baseline_covered` stamping. Populated databases and the
  migration-stamping contract are unchanged.

### 51.2 F-03 — stale ESLint baseline

- All 34 gate differences were traced to **30 unique, tracked, HEAD-clean files**; no difference came from an
  uncommitted/untracked source file. ESLint version, config hash and rule configuration were unchanged.
- `frontend/lint-baseline.json` was deliberately regenerated with the supported `--update` mechanism:
  **755 files / 3,461 findings (3,378 errors, 83 warnings)**. `npm run lint:gate` now **PASS** with zero
  differences. No lint rule was disabled, relaxed or suppressed.

### 51.3 Verification

| Command | Result |
|---|---|
| `node --test scripts/tests/fresh-bootstrap-static.test.mjs` | **PASS**, 6/6 tests |
| `npx vitest run` — F-01 refund accounts + duplicate postings + ledger invariants | **PASS**, 3 files / 49 tests |
| `npx vitest run src/pages/admin/marketplace/AdminShippingRatesPage.endpoint.test.tsx` | **PASS**, 1/1 test |
| `npm run lint:baseline` | **PASS**, baseline written (755 / 3,461) |
| `npm run lint:gate` | **PASS**, zero baseline differences |
| `npm run lint:gate:selftest` | **PASS**, 6/6 fail-closed scenarios |
| `backend npx tsc --noEmit` + `npm run build` | **PASS**, exit 0 |
| `frontend npm run build` | **PASS**, exit 0 |
| `node scripts/ci-validate.js` | **PASS**, 0 errors / 1 warning |

### 51.4 Status impact

No status or percentage changed. Phase 5 remains **9/10 = 90 %**, acceptance **NOT MET**; Phase 6 remains
**5/10 = 50 %**, `IN_PROGRESS`; overall progress remains **56/100 = 56 %**. Manual UAT, Android/iPhone
verification, financial sandbox lifecycle, integration tests, Docker runtime verification and Live UAT are
**NOT RUN** for this source/static wave; this section does not close any phase item.

---

## 52. Windows C: / Docker-WSL2 storage investigation — DiskPart compaction executed and verified (2026-11-29)

**Classification:** Operational storage investigation, outside the ten application phases. Logged as an
operational deviation **D-02** (no phase order or acceptance change). The initial read-only investigation
(§52.1–§52.4) changed no source, config, schema, seed, database row, image, container, volume, Git
commit/push, Docker rebuild or deployment, and ran no destructive command (no `docker volume prune`,
`docker system prune`, `docker compose down -v`, `wsl --unregister`, `wsl --shutdown`, `diskpart`,
`Optimize-VHD`, Docker Desktop stop/restart, factory reset or privilege escalation). The owner then
authorized an offline VHDX compaction, which **was executed on the same date**; §52.5 is the execution
record and the retained DiskPart log is its evidence.

### 52.1 Measured baseline (read-only)

| Item | Result |
|---|---|
| C: capacity / free at start | 221.83 GiB total; **4.18 GiB free (1.88 %)** |
| Windows | Windows 11 Pro, version 24H2, build 26100.9711 (`Win32_OperatingSystem` caption; the registry `ProductName` still reads "Windows 10 Pro") |
| Docker Desktop / engine | 29.9.3; Linux containers on WSL2; kernel `6.6.114.1-microsoft-standard-WSL2` |
| WSL | 2.7.3.0; only distro `docker-desktop` (Running, v2); no other distro |
| Docker data VHDX | `C:\Users\mniaz\AppData\Local\Docker\wsl\disk\docker_data.vhdx` — **49,887,051,776 bytes = 46.461 GiB** |
| Docker distro VHDX | `...\Docker\wsl\main\ext4.vhdx` — 109,051,904 bytes = 0.102 GiB (not the data disk) |
| Ownership proof | Inside `docker-desktop`: the data disk is mounted at `/mnt/docker-desktop-disk` (recorded as `/dev/sde` at investigation time; guest device letters are runtime-dependent, so the current letter may differ); overlay lowerdirs appear under `/var/lib/desktop-containerd/...`; Docker data therefore resides on the 46.461 GiB VHDX |
| Disk format evidence | Guest filesystem reports **1006.9 GiB virtual / 9.8 GiB used / 945.9 GiB available** while the host file is 46.461 GiB ⇒ dynamically expanding VHDX (not fixed) |
| Docker usage | 6 images 3.095 GB (all in use), 6 containers 6.533 MB, 31 local volumes 5.147 GB (2.622 GB reclaimable **inside** Docker, deliberately not touched), build cache 0 B |
| Container state | 6/6 running; backend/frontend/mysql/redis healthy; prometheus/grafana running without healthcheck; all six restart policy `unless-stopped` |
| Volume integrity baseline | 31 volumes; sorted-name SHA-256 `0ff43f1c27f49bab96e325a5f5d042d519eadb93ad457e074876163566c23938` |
| Permissions | Current process `Admin=False`; `Get-VHD` refused: “You do not have the required permission” |

### 52.2 Root cause of the unchanged Windows free space

`docker builder prune -a` freed blocks **inside** the ext4 filesystem on the dynamically expanding VHDX.
A dynamic VHDX grows when written but does not return freed blocks to the NTFS host file automatically.
The host file therefore stayed at its previous peak size (46.461 GiB) while its guest filesystem uses
about 9.8 GiB. Reclaiming on Windows requires an explicit, offline VHDX compaction; deleting volumes or
images is neither required nor permitted.

### 52.3 Safe procedure established (subsequently executed — see §52.5)

- `wsl --compact` does **not** exist in WSL 2.7.3.0. `wsl --manage docker-desktop --set-sparse` targets the
  distro VHD (`main\ext4.vhdx`, 0.102 GiB), **not** the separate Docker data VHDX, so it cannot solve this.
- `fstrim -vn /mnt/docker-desktop-disk` reported **0 B** eligible; no TRIM action was taken.
- The supported non-destructive method requires administrator privileges and a temporary WSL/Docker
  interruption:
  1. `wsl --shutdown` — stops every WSL workload, so the Docker engine and **all six** CourtZon containers
     (backend, frontend, mysql, redis, prometheus, grafana) stop temporarily. All have `unless-stopped`,
     so they are expected to return when the daemon restarts, but this must be verified.
  2. In an **elevated** CMD/PowerShell:
     `diskpart` → `select vdisk file="C:\Users\mniaz\AppData\Local\Docker\wsl\disk\docker_data.vhdx"` →
     `detail vdisk` → `attach vdisk readonly` → `compact vdisk` → `detach vdisk` → `exit`.
     This only rewrites free blocks; it does not delete files, volumes, images or database rows.
  3. `docker desktop start`, then re-run the container/health/volume checks and measure C: free space.

At this point execution was **blocked** because the agent session was not administrator and the owner had
not yet authorized the UAC elevation plus the temporary container interruption; no UAC was triggered and no
service was stopped during the read-only investigation. The owner subsequently authorized the procedure,
which was executed on the same date — see §52.5.

### 52.4 Status impact

No status or percentage changed. Phase 5 remains **9/10 = 90 %**, acceptance **NOT MET**; Phase 6 remains
**5/10 = 50 %**, `IN_PROGRESS`; overall progress remains **56 / 100 = 56 %**. D-01 remains active. Compaction
execution and verification are recorded in §52.5 (owner-authorized and executed on the same date); no Docker
volume was deleted (integrity hash recorded in §52.1).

### 52.5 Authorized execution and verified result (2026-11-29, same day)

**Authorization:** owner explicitly approved the temporary interruption of all six containers solely for
VHDX compaction. UAC was requested through the normal Windows consent prompt and approved; no elevation was
silent and no UAC mechanism was bypassed.

**Sequence actually executed:**

1. Pre-shutdown baseline re-recorded: 6/6 containers running — `backend`/`frontend`/`mysql`/`redis` healthy,
   `prometheus`/`grafana` without healthcheck; all `unless-stopped`. C: free **4,455,428,096 B (4.149 GiB)**.
   VHDX re-verified: exact path, **49,887,051,776 B (46.461 GiB)**, signature `vhdxfile`. 31 volumes,
   sorted-name SHA-256 `0ff43f1c27f49bab96e325a5f5d042d519eadb93ad457e074876163566c23938`.
2. `docker desktop stop` (exit 0) then `wsl --shutdown` (exit 0); no WSL VM processes remained.
3. Elevated `diskpart /s` with **only** the pre-verified script:
   `select vdisk file="...\docker_data.vhdx"` → `detail vdisk` → `attach vdisk readonly` →
   `compact vdisk` → `detach vdisk` → `exit`. DiskPart reported `successfully compacted` and
   `successfully detached`, exit code **0** (retained in the DiskPart log `courtzon-vhdx-compact.log`).
   `detail vdisk` confirmed virtual size 1024 GB, physical size 46 GB, `Is Child: No`, exact filename.
4. Wrapper false positive: its error-text regex matched the informational line `Associated disk#: Not found.`
   from `detail vdisk` and wrote a local `courtzon-vhdx-compact.error` marker. **No DiskPart command failed**;
   the marker was ignored after verifying the explicit success messages, exit 0 and the separately reported
   file-size reduction. No repeat compaction was attempted.
5. `docker desktop start` (exit 0). All six containers returned within 5 s and reached the original states.

**Execution verified; post-operation measurements reported.** The DiskPart execution is verified by the
retained `courtzon-vhdx-compact.log` (successful compact/detach messages and `DISKPART_EXIT=0`). The exact
C: free-space and VHDX-size figures below were reported at the time but are **not present in a retained
measurement artifact**, so they are shown as reported values rather than independently log-verified
measurements.

| Check | Result |
|---|---|
| C: free (reported) | **39,025,434,624 B (36.345 GiB)** — reported recovery of **34,570,006,528 B = 32.196 GiB** on NTFS; **no retained measurement artifact** |
| VHDX size (reported) | **14,935,916,544 B (13.910 GiB)** — reported reduction of **34,951,135,232 B = 32.551 GiB** (small post-restart growth vs. immediately after compaction); **no retained measurement artifact** |
| Containers | 6/6 running: `backend` healthy, `frontend` healthy, `mysql` healthy, `redis` healthy, `prometheus` running, `grafana` running |
| Backend HTTP | `GET /health` → **200**, `status=ok` |
| MySQL | `mysqladmin ping` → **exit 0** |
| Volumes | **31** volumes; hash unchanged `0ff43f...23938` — **no volume deleted or renamed** |
| Docker usage | images 3.095 GB (0 reclaimable), containers 6.533 MB, volumes 5.148 GB (2.622 GB internal reclaimable, untouched), build cache 0 B |

No source, config, environment, schema, seed, database row, Git commit/push, Docker rebuild or deployment was
performed. No pruning command was run. Status/percentages remain unchanged; D-02 is now **CLOSED — EXECUTED
AND VERIFIED** (execution and volume integrity verified; exact post-operation figures are as reported above).

---

## 53. D-06 — Live Booking #39 accounting backfill closure (2026-12-05)

**Classification:** Live financial recovery verification. This section records the verified closure of **D-06**
(the Live Booking #39 accounting backfill tracked by commits `ff524d35`, `40defd4e` and `06879620`). It is
**documentation only**: no source, config, schema, seed, database row, financial record, Docker image, Git
deployment or phase percentage was changed here. The Live read-only verification it records was executed before
this documentation update; that verification performed no INSERT/UPDATE/DELETE, no reversal, no event or job
replay and no extra journal.

### 53.1 Closure status

| Item | Result |
|---|---|
| D-06 status | **CLOSED — VERIFIED (Live)** |
| Live commit verified | `06879620` (backend/frontend images tagged `…:068796200207f6869558bd08ded2d5e3fbe1ff84`), all containers healthy; Live `/health` = **200** |
| Verification mode | Read-only SELECT verification plus the official reconciliation service behind `GET /admin/accounting/reconciliation/organisations/:organisationId` (`reconciliationService.reconcileOrganisation(39)`) |
| Financial writes in this documentation step | **None** |

**Provenance:** the D-06 identifier was used by commits `ff524d35`, `40defd4e` and `06879620`; this document had
no earlier D-06 row, so this section is the D-06 record.

### 53.2 Posting evidence

- **Booking #39:** `organisation_id=39`, `card`, `paid`, `completed`, `total=100.00`, club share `80.00`, commission `20.00`, tax `0.00`, coach share `0.00`, `series_id=NULL`.
- **Payment #82:** `booking_id=39`, `card`, `EGP`, `paid`, `100.00`, `paid_at=2026-12-02 06:53:02`; it is the only paid payment for Booking #39.

| Ledger | Transaction | Event | Side | Amount | Org | Period | Account | GL row |
|---:|---|---|---|---:|---:|---:|---|---:|
| 328 | `acct_booking_card_payment_booking_39_mx9z2od2` | `booking_card_payment` | credit | 80.00 | — | 5 | 2202 Merchant Payable | 294 |
| 329 | same | `booking_card_payment` | credit | 20.00 | — | 5 | 4100 Court Rental Revenue | 295 |
| 330 | same | `booking_card_payment` | debit | 100.00 | — | 5 | 1100 Payment Clearing | 296 |
| 331 | `acct_booking_org_receivable_booking_39_mx9z2ogh` | `booking_org_receivable` | debit | 80.00 | 39 | 5 | 1161 Marketplace Receivable | 297 |
| 332 | same | `booking_org_receivable` | debit | 20.00 | 39 | 5 | MKT-COMM-EXP | 298 |
| 333 | same | `booking_org_receivable` | credit | 100.00 | 39 | 5 | MKT-COURT-REN | 299 |

- Exactly **two** posting groups: one platform group (`booking_card_payment`, 3 lines) and one organisation group (`booking_org_receivable`, 3 lines).
- Each group balances at **Dr 100.00 / Cr 100.00**.
- Exactly **one** distinct transaction exists per event type; no duplicate posting group was found.
- All six entries have **exactly one** `general_ledger` row (294–299).
- Period `5` = FY2026 period 12, `2026-12-01` to `2026-12-31`, status `open`; `entry_date=2026-12-05`. The organisation rows posted to the same active period 5; no separate organisation-specific period was created.

### 53.3 Settlement preservation

Settlement #4 is unchanged: `completed`, `unified`, commission `20.00`, net `80.00`, final `80.00`, direction
`courtzon_to_org`, with exactly its original **four** ledger rows:

| Ledger | Account | Side | Amount |
|---:|---|---|---:|
| 324 | 2202 Merchant Payable | debit | 80.00 |
| 325 | 1120 Cash / Bank | credit | 80.00 |
| 326 | 1161 Marketplace Receivable | credit | 80.00 |
| 327 | ORG-CASH | debit | 80.00 |

### 53.4 Official reconciliation — Organisation 39

The official reconciliation service returned:

```json
{
  "organisationId": 39,
  "entitlements": { "payableToOrg": 0, "receivableFromOrg": 0, "net": 0, "openCount": 0 },
  "gl": {
    "accounts": [
      { "code": "2202", "accountId": 51,  "debits": 0,  "credits": 0,  "signedBalance": 0 },
      { "code": "1161", "accountId": 48,  "debits": 0,  "credits": 0,  "signedBalance": 0 },
      { "code": "2200", "accountId": 27,  "debits": 0,  "credits": 0,  "signedBalance": 0 },
      { "code": "1160", "accountId": 36,  "debits": 0,  "credits": 0,  "signedBalance": 0 },
      { "code": "1161", "accountId": 137, "debits": 80, "credits": 80, "signedBalance": 0 }
    ],
    "payableToOrg": 0, "receivableFromOrg": 0, "net": 0
  },
  "difference": 0,
  "direction": "SETTLED_UP",
  "reconciled": true,
  "sources": []
}
```

| Metric | Value |
|---|---|
| `reconciled` | **true** |
| `difference` | **0.00** |
| GL net | **0.00** |
| `payableToOrg` | **0.00** |
| `receivableFromOrg` | **0.00** |
| `openCount` | **0** |

The organisation-scoped 1161 account (id 137) holds **Dr 80.00 / Cr 80.00 = 0.00**: recognition entry 331 was
cleared by settlement entry 326. The zero difference is therefore explained by the normal settlement/clearing
lifecycle, not by residual drift.

### 53.5 Duplicate and unexpected-entry checks

| Check | Result |
|---|---|
| Posting groups for Booking #39 | **2** (one platform, one organisation), one distinct transaction each |
| `ledger_entries` total | **10** (6 Booking #39 + 4 Settlement #4) |
| `general_ledger` total | **10** (all six Booking #39 entries projected) |
| `financial_journal_entries` total | **0** (no legacy or unexpected journal) |
| Additional Booking #39 / Settlement #4 entries | **None** |

### 53.6 Status impact

No status or percentage changed. Phase 5 remains **9/10 = 90 %**, acceptance **NOT MET**; Phase 6 remains
**5/10 = 50 %**, `IN_PROGRESS`; overall progress remains **56/100 = 56 %**. `P5-05` remains **IN_PROGRESS**,
`P6-06` remains **IN_PROGRESS**, and deviation **D-01** remains active. This record closes **D-06** only; it
does not close Phase 5, P5-05, P6-06 or any other issue.

---

## 54. CZ-005 - Inventory Live failure read-only preflight and evidence reconciliation (2026-12-07)

**Scope:** read-only. No database connection, SQL, data change, code/config/schema/migration change, test run, Docker action, Git write, deployment or Live runtime change. No canonical issue status was changed.

### 54.1 Execution identity

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 10:32:53 +02:00 (2026-12-07T08:32:53Z) |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch | `fix/courtzon-live-phase1` |
| HEAD | `fd3045f7d5065f96631003c9aeda105305bae796` |
| Working tree baseline | 36 entries: 3 modified, 33 untracked (all pre-existing unrelated work) |
| Inventory-specific pre-existing changes | None found |
| Live image | `fd3045f7d5065f96631003c9aeda105305bae796` |
| Live containers | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T081316` and matching frontend, healthy |
| Node runtime | `v22.23.5` |
| Config names (safe states only) | `DB_HOST` SET, `DB_PORT` SET, `DB_NAME` SET, `DB_USER` SET, `DB_PASSWORD` SET, `REDIS_HOST` SET, `REDIS_PORT` SET, `REDIS_URL` MISSING, `REDIS_PASSWORD` MISSING, `NODE_ENV` SET |
| Secret handling | No secret value was read, printed or recorded. |

### 54.2 Canonical status and references

- Canonical charter row: **CZ-005 / W1-F-007**, S2, Inventory / Org, status **OPEN**.
- Historical finding: entire Inventory module returned 404 at `/admin/inventory/{stock,warehouses,suppliers,purchase-orders}`; W1 evidence body `Route . not found`; fix class recorded as `code (routes missing)`.
- Source records inspected:
  - `docs/release/COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` CZ-005 row.
  - `docs/release/W1_READONLY_DISCOVERY_REPORT_2026-11-14.md` W1-F-007.
  - `docs/release/COURTZON_LIVE_C7_C12_AUDIT.md` C7 Live partial evidence.
  - `docs/release/COURTZON_RELEASE_PROGRESS.md` sections 42/43/46 (local C7/C8/C9/C10/C12) and P6-06 status.
  - `docs/release/E2E_SCENARIO_MATRIX.md` C7/C8 definitions.
- Related fix commits: `7148baa7`, `617cfdd0`, `127a525d`, `591df819`, `19c685d2`. All are ancestors of HEAD `fd3045f7`.

### 54.3 Source trace

- Frontend routes: `frontend/src/App.tsx` lines 829-835 define `/admin/inventory`, `/admin/inventory/stock`, `warehouses`, `suppliers`, `purchase-orders`; `/admin/inventory` redirects to `/admin/inventory/stock`.
- Frontend route permission: `frontend/src/permissions/adminRoutePermissions.ts` maps `inventory` to `platform.admin`.
- Sidebar: `frontend/src/navigation/admin.registry.ts` defines `sidebar.inventory` and four child keys, all requiring `platform.admin`.
- Admin page calls: `InventoryPage.tsx`, `WarehousesPage.tsx`, `SuppliersPage.tsx`, `PurchaseOrdersPage.tsx` call `/admin/inventory/{stock,variants/search,stock/logs,warehouses,suppliers,purchase-orders}` with `orgId` scope.
- Backend registration: `backend/src/app.ts` registers `inventoryRoutes`; `backend/src/modules/marketplace/presentation/inventory.routes.ts` defines the `/admin/inventory/*` aliases and `/org/:orgId/inventory/*` routes.
- Guards: global `authMiddleware`; `/admin/*` is platform-admin-only via `requirePlatformAdmin()` plus granular `inventory.*` permissions; org routes use `requireOrgInventoryAccess`/`requireOrgInventoryPermission`.
- Handler/repository: `listStockLevelsHandler` resolves the organisation and calls `inventory-presentation.repository.listStockLevels`; SQL filters `p.seller_id = ?` and `p.deleted_at IS NULL`, joining `product_variants` to `products`.
- Schema metadata: baseline contains `product_variants` (`quantity`, `min_stock_level`, `max_stock_level`, `cost_price`, `sku`, `variant_name`), `products.seller_id`, `warehouses`, `suppliers`, `purchase_orders`, `stock_transfers`, `inventory_logs`.
- Migration 211 (`database/migrations/211_inventory_p1_permissions_grants.sql`) carries `COURTZON_MIGRATION_ENV: PRODUCTION_SAFE`; it defines the Inventory permission set and sidebar keys.

### 54.4 Root cause determination

**Confirmed root cause:** the historical 404 was a route-registration mismatch. The admin SPA already called the nested `/admin/inventory/*` namespace, but the backend aliases were missing. Commit `7148baa7` added those aliases and secured tenant scope; commit `617cfdd0` added the `/admin/inventory` index redirect to `/admin/inventory/stock`.

- Not an authorization-masking 404: current routes are registered and return 401 unauthenticated.
- Not a data/tenant defect: current source and local C8/C9/C10 evidence show scoped responses and explicit 403 denials.
- Not a schema mismatch for stock levels: the SQL columns exist in the baseline.
- Deployed drift is no longer present: all fix commits are ancestors of the deployed image `fd3045f7`.

### 54.5 Live evidence (2026-12-07)

Unauthenticated read-only GETs against `https://api.courtzon.cloud`:

| Endpoint | Status | CF-RAY | Classification |
|---|---:|---|---|
| `/admin/inventory/stock` | 401 | `a6622ac90bfcedac-MXP` | Route present; auth required |
| `/admin/inventory/warehouses` | 401 | `a6622aca7fa1eea5-MXP` | Route present; auth required |
| `/admin/inventory/suppliers` | 401 | `a6622acb6ad8edac-MXP` | Route present; auth required |
| `/admin/inventory/purchase-orders` | 401 | `a6622acbea86eea5-MXP` | Route present; auth required |
| `/admin/inventory/organisations` | 401 | `a6622acc7dfeedac-MXP` | Route present; auth required |
| `/admin/warehouses` (legacy) | 401 | `a6622accfc3beea5-MXP` | Route present; auth required |
| `/admin/inventory` | 401 | `a6622acd8933edac-MXP` | Route present; auth required |

All bodies were `AUTHENTICATION_ERROR` / `Missing or invalid token`. Browser navigation to `/admin/inventory/stock` ended at `/login`; no `Route ... not found` surface and no inventory data render. Console contained one expected pre-auth 401 on `/auth/refresh`.

Prior authenticated Live evidence (`COURTZON_LIVE_C7_C12_AUDIT.md`, 2026-11-17):
- C7-5: super-admin opened `/admin/inventory/stock`; heading **Stock Levels**, 21-organisation selector, 4 tabs, **11 stock rows** — **PASS**.
- C7-3: Inventory nav and four children present — **PASS**.
- C7 non-platform roles: **BLOCKED** (no sessions).
- C8 Inventory API authorization matrix: **NOT RUN** on Live.

### 54.6 Local evidence (prior, not re-run)

`COURTZON_RELEASE_PROGRESS.md` sections 42/43/46 record local Docker results on 2026-11-25:
- C7 browser navigation/gating: **7 passed / 0 failed**.
- C8 role/API authorization matrix: **1 passed / 0 failed** (3.1m), including 8 roles, 200/403/401 expectations, identical org stock total 11.
- C9 organisation isolation: **1 passed / 0 failed**.
- C10 transfer permissions/retry: **2 passed / 0 failed**.
- C12 denied-write safety: **1/1 PASS**.

No test was executed in this read-only task. Focused route-contract coverage exists at `backend/src/modules/marketplace/__tests__/inventory-routes-contracts.spec.ts` (asserts all frontend, legacy and org routes), plus security/authorization/integrity specs.

### 54.7 Conclusion and classification

**Classification: PARTIALLY VERIFIED.**

- The historical 404 defect is **fixed and deployed**: routes exist, are registered, and no longer return 404; the super-admin stock page was observed rendering 11 rows on Live.
- Full CZ-005/P6-06 acceptance is **not fully verified on Live**: C7 non-platform role gating and the C8 role/API authorization matrix remain unexecuted on Live; authenticated page proof for warehouses, suppliers and purchase orders is absent.
- Severity remains **S2**.
- No code implementation is indicated by current evidence.

**Closure criteria:** authenticated Live GETs for all four admin Inventory pages return 200 with scoped data; C8 Live role matrix passes; C7 Live non-platform denial passes; no 404; evidence recorded.

**Exact next action:** run the existing read-only C7/C8 Live scenarios with authorized QA identities (or a minimal temporary platform-admin plus organisation-role set), GET-only, no writes, then reconcile CZ-005. Do not implement code before that verification.

**Status/percentage impact:** none. Phase 5 remains 9/10, Phase 6 remains 5/10, overall 56%; CZ-005 canonical status was not changed by this read-only record.

### 54.8 Command and exit-code ledger (read-only)

| Command / action | Working directory | Exit / result |
|---|---|---|
| `git rev-parse --abbrev-ref HEAD`, `git rev-parse HEAD`, `git status --short`, `git diff --cached --name-only` | repository root | 0; branch/HEAD/working tree recorded |
| `git show --stat 617cfdd0 7148baa7 19c685d2 591df819`; `git merge-base --is-ancestor <commit> HEAD` | repository root | 0; all five Inventory fix commits included in HEAD |
| `node cz005-live-unauth.mjs` (read-only fetch of seven endpoints) | temp tooling directory | 0; all 401, CF-RAYs recorded |
| Playwright navigation to `https://www.courtzon.cloud/admin/inventory/stock` | browser | redirected to `/login`; no 404 surface; console 401 on `/auth/refresh` |
| `curl.exe https://api.courtzon.cloud/health`, `/health/ready`, `https://www.courtzon.cloud/` | shell | 0; 200, 200, 200 |
| Source/doc inspection via `Get-Content` / `Select-String` | repository root | 0; no application or database mutation |
| Database connection / SQL | not executed | **NONE** |
| Focused/full tests | not executed | **NONE** (inspection only) |
| Git write / Docker / deployment | not executed | **NONE** |

This is a working-tree documentation update only; no Git commit was made because this task prohibits Git writes. The final workspace state is HEAD `fd3045f7`, 37 entries (4 modified, 33 untracked): the one new modified entry is this progress record; the pre-existing unrelated entries remain.

---

## 55. CZ-005 - Final C7/C8 Live verification (2026-12-07)

**Scope:** authenticated GET-only Live verification. No stock adjustment, purchase, sale, transfer, mutation, schema, migration, permission/role definition, application code, Docker, Git commit/push or deployment was performed. Temporary QA identities were created and fully removed.

### 55.1 Execution identity

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 10:53:07 +02:00 (2026-12-07T08:53:07Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `fd3045f7d5065f96631003c9aeda105305bae796` |
| Working tree before | 37 entries (4 modified, 33 untracked); all pre-existing entries preserved |
| Live image/container | `fd3045f7...`; `backend-k10fyzmeoemrg9agnrr90zfk-20261207T081316`, healthy |
| Target organisation | `25` (Shop 1), 11 variants |
| Cross-organisation control | `26` (Shop 2) |

### 55.2 Temporary QA identities

Existing Live QA sessions were unavailable; minimum temporary identities were created using existing roles only. No role definition or permission configuration was changed.

| Role | User ID | Organisation scope | Login |
|---|---:|---|---|
| `super_admin` | 193 | platform | 200 |
| `org-admin` | 194 | 25 | 200 |
| `marketplace-manager` | 195 | 25 | 200 |
| `accountant` | 196 | 25 | 200 |
| `receptionist` | 197 | 25 | 200 |
| `auditor` | 198 | none | 200 |
| `read-only-admin` | 199 | none | 200 |
| `super_admin` (nav/palette check) | 200 | platform | 200 |

No password, cookie, token or secret value is recorded here.

### 55.3 C7 - authenticated browser navigation and gating: PASS

| Role | `/admin/inventory` / stock | Admin Inventory nav | Organisation workspace |
|---|---|---|---|
| `super_admin` | `/admin/inventory` redirected to `/admin/inventory/stock`; heading **Stock Levels**, **11 rows**; APIs 200 | Facilities expanded; **Inventory** parent visible; historical C7-3 four children and current source confirmed | n/a |
| `org-admin` | Admin direct URL: **Access denied** | Absent; no admin shell | `/org/25/inventory`: heading **Stock Levels**, 11 rows; `access` + `stock` 200 |
| `marketplace-manager` | Admin direct URL: **Access denied** | Absent | `/org/25/inventory`: 11 rows; `access` + `stock` 200 |
| `accountant` | Admin direct URL: **Access denied** | Absent | `/org/25/inventory`: 11 rows; `access` + `stock` 200 |
| `receptionist` | Admin direct URL: **Access denied** | Absent | `/org/25/inventory`: 11 rows; `access` + `stock` 200 |
| `auditor` | Admin direct URL: **Access denied** | Absent | redirected to `/app` |
| `read-only-admin` | Admin direct URL: **Access denied** | Absent | redirected to `/app` |

Super-admin page evidence (all API GETs 200):

| Page | Heading | Rows | Representative CF-RAY |
|---|---|---:|---|
| `/admin/inventory` -> `/admin/inventory/stock` | Stock Levels | 11 | `a662429b2aabea5c-FCO` |
| `/admin/inventory/warehouses` | Warehouses | 0 | `a66242aecee9ea5c-FCO` |
| `/admin/inventory/suppliers` | Suppliers | 0 | `a66242c1aa90ea5c-FCO` |
| `/admin/inventory/purchase-orders` | Purchase Orders | 0 | `a66242d47d3bea5c-FCO` |

Palette check: `Ctrl+K` opened the admin search input; query `inventory` returned **No results for `inventory`**. Non-platform roles have no admin shell/palette access. Result: **C7 PASS**.

### 55.4 C8 - Inventory API authorization matrix: PASS

105 GET checks: 8 organisation endpoints + 5 platform endpoints + 2 cross-organisation endpoints for each of 7 roles.

- Initial run: 100/105; the five read-only-admin requests were **429 RATE_LIMIT_EXCEEDED**.
- After the rate-limit window: exactly those five retried and returned expected **403**; final result **105/105 PASS**.
- Retry evidence: admin warehouses `a66240efbfe6ea49-FCO`, suppliers `a66240f21f28ea49-FCO`, purchase-orders `a66240f46de5ea49-FCO`; cross-organisation `a66240f6cc41ea49-FCO` / `a66240f91b71ea49-FCO`.

| Role | Access capabilities | Org endpoints | Admin endpoints | Cross-org |
|---|---:|---|---|---:|
| `super_admin` | 15, `isPlatformAdmin=true` | all 200 | all 200; organisations 22, stock total 11 | 200 |
| `org-admin` | 15 | all 8 endpoints 200 | all 403 | 403 |
| `marketplace-manager` | 9 | stock/variants/logs/transfers/warehouses 200; suppliers/PO 403 | all 403 | 403 |
| `accountant` | 6 | stock/variants/logs/transfers/warehouses 200; suppliers/PO 403 | all 403 | 403 |
| `receptionist` | 3 | stock/variants/transfers/warehouses 200; logs/suppliers/PO 403 | all 403 | 403 |
| `auditor` | 403 (no org access) | all 403 | all 403 | 403 |
| `read-only-admin` | 403 (no org access) | all 403 | all 403 | 403 |

Representative CF-RAYs: super-admin `access` `a6623e8ff8bcea56-FCO`; org-admin `access` `a6623e9c8bf6ea56-FCO`; super-admin admin stock `a6623e979b95ea56-FCO`; org-admin admin stock 403 `a6623ea288a6ea56-FCO`.

Authorised roles all returned the same organisation-scoped stock total **11**. No 401/404/5xx was observed with valid sessions; unauth 401 was already proven in section 54 and was not repeated.

### 55.5 QA cleanup

Deleted exactly user IDs **193-200**:

| Item | Deleted | Residual |
|---|---:|---:|
| Users | 8 | **0** |
| Sessions | 27 | **0** |
| `user_roles` | 8 | **0** |
| `user_role_scopes` | 4 | **0** |
| Devices / push tokens / notifications | 0 / 0 / 0 | **0 / 0 / 0** |

Temporary session files were deleted from the host and container. No business inventory rows, stock values, transfers, purchases, suppliers or warehouses were modified. No audit history was deleted.

### 55.6 Final classification

- **C7: PASS.**
- **C8: PASS (105/105 after five rate-limit retries).**
- **CZ-005: CLOSED - VERIFIED (Inventory C7/C8 Live).**
- The historical 404 is fixed and deployed; authenticated Live pages and role matrix pass; temporary QA residue is zero.
- P6-06 overall remains **IN_PROGRESS** for unrelated non-Inventory scenarios (not a CZ-005 blocker). Phase percentages and unrelated issue records are unchanged.
- This was a verification task: no code change, Docker action, commit, push or deployment was performed. The documentation/canonical-row updates are working-tree only.

### 55.7 Command and exit-code ledger

| Command / action | Result |
|---|---|
| `node cz005-provision-login.mjs` in Live backend container | Exit 0; 7 users created, all logins 200 |
| `node cz005-c8-matrix.mjs` (105 GETs) | Exit 0; 100 passed, 5 rate-limited |
| `node cz005-c8-retry.mjs` (5 exact retries after 65s) | Exit 0; 5 expected 403 (final 105/105) |
| `node cz005-c7-browser.mjs` | Exit 0; all four admin pages, six denials, four org workspaces captured |
| `node cz005-provision-nav.mjs` / `cz005-c7-nav-palette.mjs` | Exit 0; Facilities expansion showed Inventory; palette query returned no Inventory command |
| `node cz005-cleanup.mjs` | Exit 0; 8 users, 27 sessions, 8 user roles, 4 scopes deleted; all residual counts 0 |
| Database business mutations / schema / migrations / permission or role-definition changes | **NONE** |
| Application code / Docker / Git commit / push / deployment | **NONE** |


### 55.8 Closure commit, push and deployment record (2026-12-07)

| Item | Value |
|---|---|
| Closure commit | `5ecd196ff9f2366aed2b6570c7d0724e436a6ee6` |
| Message | `docs(release): close CZ-005 after verified C7/C8 Live checks` |
| Files committed | `docs/release/COURTZON_RELEASE_PROGRESS.md`; CZ-005 row only in `docs/release/COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` |
| Push | `fd3045f7..5ecd196f` to `origin/fix/courtzon-live-phase1`; success |
| Remote synchronization | branch synchronized after push |
| Working tree after commit | 36 entries (3 modified, 33 untracked); all pre-existing unrelated entries preserved |
| Docker | Coolify rebuilt/deployed docs-only image `5ecd196f...`; backend/frontend healthy; health/ready/version/frontend 200 |
| Application code | **unchanged**; docs-only rebuild |

The unrelated CZ-041/CZ-053 charter edits and all other pre-existing modified/untracked work were excluded from the commit by staging a HEAD-based blob containing only the CZ-005 row.

This log-only follow-up section is persisted by a separate documentation commit; the exact final HEAD is recorded in the final execution report.

---

## 56. CZ-003 - CRM Live verification preflight (2026-12-07)

**Scope:** authenticated GET-only Live verification of the six CRM pages. No POST/PUT/PATCH/DELETE against business endpoints, no CRM data mutation, no code/tests/config/Docker/Git/deployment changes. One temporary synthetic platform-admin QA identity is permitted and must be removed.

### 56.1 Baseline

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 11:47:25 +02:00 (2026-12-07T09:47:25Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `d000e9eedb0683fd85363815336846a78114a71a` |
| origin | synchronized, 0/0 |
| Working tree | 36 entries: 3 modified, 33 untracked; no staged changes |
| Live image | `d000e9ee...` |
| Live backend container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T090531` |
| Image build commit | `/app/git-commit.txt` = `d000e9eedb0683fd85363815336846a78114a71a` |
| Image build time | `/app/build-time.txt` = `2026-12-07T09:06:41Z` |

### 56.2 Canonical issue and fixes

- CZ-003 / W1-F-005, S2, CRM / Staff, status **OPEN**.
- Historical failure: `/admin/crm/{dashboard,customers,segments,leads,campaigns,communications}` returned `SYSTEM_INTERNAL_ERROR` (500); request IDs `1c2b6375-58d3-4a6b-83c0-0b4d57dbfcbb` and `7635cbfe-cd7d-4259-b673-cc4513822385`.
- Cited fixes: `869b74fa`, `f7e00b36`, and `a838bb2e`.
- **Discrepancy:** the task cited `a838b82e`; no such Git object exists. The actual commit is `a838bb2e` (`fix(crm): correct tournament_registrations columns in Customer 360`), and it is an ancestor of HEAD. This is a task-reference typo, not a missing fix.
- All three fix commits are ancestors of HEAD.
- Deployed `dist` code contains the expected fix markers: `buyer_id`, `tr.player_id`, `u.full_name`, and the CRM controller delegates to `crmPresentationRepository`. This confirms deployed code provenance beyond the image tag.

### 56.3 Planned verification

- One temporary platform-admin QA identity using the existing `super_admin` role; no custom role, no scope.
- Authenticated browser navigation to the six routes above.
- GET-only API requests already issued by the pages; record status and CF-RAY.
- Verify headings, row counts/legitimate empty state, error states, console errors, and absence of 5xx.
- No customer names/emails/phones recorded in evidence.
- Cleanup by exact user/session/role IDs; verify zero residual.

### 56.4 Authenticated Live verification (2026-12-07 11:48-11:50 +02:00)

Temporary QA identity:

| Field | Value |
|---|---|
| User ID | `201` |
| Role | existing `super_admin` (role id 1); required because AdminRoute uses `platform.admin` |
| Scope | platform (no organisation scope row) |
| Login | `/auth/login` 200; 2 cookies |
| Synthetic | `@courtzon.test` identity; no real customer |

Read-only browser navigation and API responses:

| Page | Route | Timestamp (UTC) | Nav | Relevant API | CF-RAY | Visible result | Result |
|---|---|---|---:|---|---:|---|---|---|
| CRM Dashboard | `/admin/crm/dashboard` | 09:48:59 | 200 | `GET /admin/crm/dashboard` 200 | `a6629e368bb6ea6f-FCO` | Heading **CRM Dashboard**; 24 cards; no error | **PASS** |
| Customers | `/admin/crm/customers` | 09:49:07 | 200 | `GET /admin/crm/customers` 200 | `a6629e510978ea46-FCO` | Heading **Customers**; 20 rows; no error | **PASS** |
| Segments | `/admin/crm/segments` | 09:49:11 | 200 | `GET /admin/crm/segments` 200 | `a6629e659b05ea46-FCO` | Heading **Segments**; legitimate empty state | **PASS** |
| Leads | `/admin/crm/leads` | 09:49:14 | 200 | `GET /admin/crm/leads` 200 | `a6629e79ead0ea46-FCO` | Heading **Leads**; legitimate empty state | **PASS** |
| Campaigns | `/admin/crm/campaigns` | 09:49:17 | 200 | `GET /admin/crm/campaigns` 200; `/admin/crm/segments` 200 | `a6629e8e5baaea46-FCO`; `a6629e93885aea46-FCO` | Heading **Campaigns**; legitimate empty state | **PASS** |
| Communications | `/admin/crm/communications` | 09:49:20 | 200 | `GET /admin/crm/communications` 200 | `a6629ea2bc47ea46-FCO` | Heading **Communication Log**; legitimate empty state | **PASS** |

- No HTTP 5xx, no `SYSTEM_INTERNAL_ERROR`, no error indicators, no login redirect, and no relevant browser console errors.
- Only headings/row counts/empty-state status were recorded; no customer names, emails, phones, or other PII were captured.
- The QA role is platform administrator; therefore platform-wide CRM data visibility is the expected model. CZ-003 is a 500 test, not a tenant-isolation test; no non-platform role claim is made.

### 56.5 Cleanup

Deleted exactly user `201`:

| Item | Deleted | Residual |
|---|---:|---:|
| Users | 1 | **0** |
| Sessions | 7 | **0** |
| `user_roles` | 1 | **0** |
| Devices / push tokens / notifications | 0 / 0 / 0 | **0 / 0 / 0** |

The local/container session artifact was deleted. No pre-existing QA identity was touched.

### 56.6 Classification

- **CZ-003: CLOSED - VERIFIED (CRM Live).**
- All six Live pages returned navigation 200 and their CRM API dependencies returned 200; no 500/5xx was observed.
- The deployed image is `d000e9ee...` with `/app/git-commit.txt` equal to `d000e9ee...`; its `dist` CRM repository contains the fix markers (`buyer_id`, `tr.player_id`, `u.full_name`) from `869b74fa`/`f7e00b36`/`a838bb2e`.
- Test coverage exists in `backend/src/modules/crm/__tests__/crm-customer-360.spec.ts` (list, dashboard, segments, leads, campaigns, communications, timeline, schema contracts). The full backend suite was previously **578 files / 7,745 tests PASS**; it was not rerun in this task.
- No blocker remains for CZ-003. No code, schema, Docker, Git, or deployment change was made.

### 56.7 Next action

No further CZ-003 verification is required. The next candidate issue, subject to owner authorization, is **CZ-004 (HR 404)**; it is outside this task's scope.

---

## 57. CZ-004 - HR Live verification preflight (2026-12-07)

**Scope:** authenticated GET-only Live verification of the six HR pages. No POST/PUT/PATCH/DELETE business calls, no HR data mutation, no code/config/Docker/Git/deployment changes. One temporary synthetic platform-admin QA identity is permitted and must be removed.

### 57.1 Baseline

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 12:09:30 +02:00 (2026-12-07T10:09:30Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `d000e9eedb0683fd85363815336846a78114a71a` |
| origin | synchronized, 0/0 |
| Working tree | 37 entries: 4 modified tracked, 33 untracked; no staged changes |
| Live image | `d000e9ee...` |
| Live backend container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T090531` |
| Image build commit | `/app/git-commit.txt` = `d000e9eedb0683fd85363815336846a78114a71a` |
| Image build time | `/app/build-time.txt` = `2026-12-07T09:06:41Z` |

### 57.2 Canonical issue and fix

- CZ-004 / W1-F-006, S2, HR / Staff, status **OPEN**.
- Historical failure: `/admin/hr/{dashboard,employees,departments,leave,attendance,payroll}` returned 404.
- Acceptance criteria: route reachable; test PASS; commit.
- Fix commit: `14f208fd` (`fix(hr): align admin routes and API contracts`), ancestor of HEAD.
- The fix registers `hrRoutes` both bare and with `prefix: '/admin'`, adds frontend-compatible aliases, and aligns HR controller SQL with canonical users columns.
- Deployed `dist/app.js` contains:
  - `app.register(hrRoutes);`
  - `app.register(hrRoutes, { prefix: '/admin' });`
- This confirms the route-prefix fix is present in the deployed image, not merely in Git history.

### 57.3 In-scope routes and APIs

| Page | Frontend route | Relevant GET API(s) |
|---|---|---|
| HR Dashboard | `/admin/hr/dashboard` | `/admin/hr/dashboard` |
| Employees | `/admin/hr/employees` | `/admin/hr/employees`; `/admin/hr/departments` |
| Departments | `/admin/hr/departments` | `/admin/hr/departments` |
| Leave | `/admin/hr/leave` | `/admin/hr/leave/requests`; `/admin/hr/leave/types`; `/admin/hr/employees` |
| Attendance | `/admin/hr/attendance` | `/admin/hr/attendance`; `/admin/hr/employees` |
| Payroll | `/admin/hr/payroll` | `/admin/hr/payroll/runs`; `/admin/hr/payroll/components`; `/admin/hr/employees` |

The admin routes are under `platform.admin` via AdminRoute, so one existing `super_admin` temporary identity is the minimum access model.

### 57.4 Authenticated Live verification (2026-12-07 10:10-10:11 UTC)

Temporary QA identity:

| Field | Value |
|---|---|
| User ID | `202` |
| Role | existing `super_admin` (role id 1); required by AdminRoute `platform.admin` |
| Scope | platform (no organisation scope) |
| Login | `/auth/login` 200; synthetic `@courtzon.test` identity |
| Re-auth | Performed only to re-check Leave/Payroll visible content after the first session expired |
| Password | Never recorded |

| Page | Route | Timestamp (UTC) | Navigation | Relevant API(s) | CF-RAY | Visible result | Result |
|---|---|---|---:|---|---:|---|---|
| HR Dashboard | `/admin/hr/dashboard` | 10:10:56 | 200 | `GET /admin/hr/dashboard` 200 | `a662be5d5b0129c8-FCO` | Heading **HR Dashboard**، 22 cards، بلا خطأ | **PASS** |
| Employees | `/admin/hr/employees` | 10:11:04 | 200 | `GET /admin/hr/employees` 200؛ `/admin/hr/departments` 200 | `a662be775aa9ea43-FCO` | Heading **Employees**، empty state مشروع، بلا خطأ | **PASS** |
| Departments | `/admin/hr/departments` | 10:11:07 | 200 | `GET /admin/hr/departments` 200 | `a662be8b7bb5ea43-FCO` | Heading **Departments**، empty state مشروع | **PASS** |
| Leave | `/admin/hr/leave` | 10:11:11 | 200 | `GET /admin/hr/leave/requests` 200؛ `/admin/hr/employees` 200 | `a662bea42ea6ea43-FCO` | تبويبا **Requests / Leave Types**، **No leave requests found**، لا يوجد خطأ | **PASS** |
| Attendance | `/admin/hr/attendance` | 10:11:14 | 200 | `GET /admin/hr/attendance` 200؛ `/admin/hr/employees` 200 | `a662beb36908ea43-FCO` | Heading **Attendance**، empty state مشروع | **PASS** |
| Payroll | `/admin/hr/payroll` | 10:11:17 | 200 | `GET /admin/hr/payroll/runs` 200؛ `/admin/hr/employees` 200 | `a662becc1d1bea43-FCO` | تبويبا **Payroll Runs / Components**، **No payroll runs found**، لا يوجد خطأ | **PASS** |

- لا 5xx، ولا `SYSTEM_INTERNAL_ERROR`، ولا `Failed to load`، ولا إعادة توجيه إلى `/login`، ولا أخطاء console مرتبطة.
- لم تُسجّل أي أسماء موظفين أو بريد أو هواتف أو بيانات رواتب؛ فقط العناوين/التبويبات/عدد الصفوف وحالة empty state.
- الجلسة `super_admin` تعني رؤية platform-wide؛ CZ-004 اختبار 404 وليس اختبار عزل تينانت.

### 57.5 Cleanup

Deleted exactly user `202`:

| Item | Deleted | Residual |
|---|---:|---:|
| Users | 1 | **0** |
| Sessions | 10 | **0** |
| `user_roles` | 1 | **0** |
| Devices / push tokens / notifications | 0 / 0 / 0 | **0 / 0 / 0** |

تم حذف ملفي الجلسة المؤقتين من الحاوية والمضيف. لم تُمس أي هوية QA سابقة.

### 57.6 Classification

- **CZ-004: CLOSED - VERIFIED (HR Live).**
- كل الصفحات الست وواجهات GET الخاصة بها أعادت 200 دون 404 أو 5xx.
- إصلاح `14f208fd` منشور فعلاً: `dist/app.js` يحتوي `app.register(hrRoutes)` و`app.register(hrRoutes, { prefix: '/admin' })`، وصورة Live تحمل `d000e9ee...`.
- تغطية العقد موجودة في `backend/src/modules/hr/__tests__/hr-routes-contracts.spec.ts`؛ والـfull backend suite السابق **578 files / 7,745 tests PASS** (لم يُعد تشغيله هنا).
- لا عائق متبقٍ لـCZ-004.

### 57.7 Next action

لا حاجة لمزيد من تحقق CZ-004. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-006 (Membership 404)**؛ خارج نطاق هذه المهمة.

---

## 58. CZ-006 - Membership Live verification preflight (2026-12-07)

**Scope:** authenticated GET-only Live verification of the admin Membership pages named by W1-F-008. No POST/PUT/PATCH/DELETE business calls, no membership data mutation, no code/config/Docker/Git/deployment changes. One temporary synthetic QA identity is permitted and must be removed.

### 58.1 Baseline

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 12:52:25 +02:00 (2026-12-07T10:52:25Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `d87fa5eae7510cd010ad288fd9c4a9caef23e02c` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live backend container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T102414` |
| Image build commit | `/app/git-commit.txt` = `d87fa5eae7510cd010ad288fd9c4a9caef23e02c` |

Preserved modified tracked files: charter (CZ-041/CZ-053 hunks), `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`. All 33 untracked entries untouched.

### 58.2 Canonical issue and historical fixes

- CZ-006 / W1-F-008, S2, status **OPEN**.
- Original finding (Section 33.2 of the W1 evidence): `membership/campaigns` and `membership/rewards` returned 404; only `plans` worked.
- Acceptance criteria: **Reachable for authorized roles; test PASS; commit**.
- In-scope frontend routes (admin surfaces named by the failure, per `TECH-UX-03` navigation map):
  - `/admin/membership/plans` (control - previously working)
  - `/admin/membership/campaigns` (previously 404)
  - `/admin/membership/rewards` (previously 404)
- Historical fixes, both ancestors of HEAD:
  - `aaad68e1` - `fix(membership): expose admin loyalty campaign routes`
  - `5a0c0c73` - `fix(membership): expose admin reward catalog routes`
- Each fix adds the missing `GET`/`POST /admin/membership/{campaigns,rewards}` handlers plus route-contract tests (`campaign-routes.spec.ts`, `reward-routes.spec.ts`) and frontend page tests.

### 58.3 Deployed provenance

The deployed image already contains the fix, independent of Git history:

- `/app/dist/modules/membership/presentation/membership.routes.js`:
  - `app.get('/admin/membership/campaigns', ... ctrl.listCampaignsHandler)`
  - `app.get('/admin/membership/rewards', ... ctrl.listRewardsHandler)`
- `/app/dist/app.js` registers `membershipRoutes`.
- Image commit `d87fa5ea...` includes both fix commits; the later docs-only build did not alter code.

### 58.4 Route guard and minimum role

- `/admin/membership/*` resolves through `getAdminRoutePermission()` to `sidebar.membership` (longest-prefix match).
- Page bodies are additionally gated by `membership.campaigns` / `membership.rewards`; the backend routes require the same keys.
- Live permission audit (read-only query):
  - `sidebar.membership`: `super_admin`, `auditor`, `read-only-admin`.
  - `membership.campaigns` / `membership.rewards`: `super_admin`, `master-admin`, org-scoped `org-admin` roles.
  - Only `super_admin` holds all four required keys; `auditor`/`read-only-admin` cannot exercise the campaigns/rewards APIs (403) and `master-admin`/`org-admin` fail the route guard.
- Therefore the minimum identity able to satisfy the full in-scope acceptance is the existing `super_admin` role. No permission definitions are changed.

### 58.5 Authenticated Live verification (2026-12-07 10:53 UTC)

Temporary QA identity:

| Field | Value |
|---|---|
| User ID | `203` |
| Role | existing `super_admin`; minimum role holding `sidebar.membership` + `membership.view` + `membership.campaigns` + `membership.rewards` |
| Scope | platform (no organisation scope) |
| Login | `/auth/login` 200; synthetic `@courtzon.test` identity |
| Password | Never recorded |

| Page | Route | Timestamp (UTC) | Navigation | Relevant GET API(s) | CF-RAY | Visible result | Result |
|---|---|---|---:|---|---:|---|---|
| Membership Plans | `/admin/membership/plans` | 10:53:21 | 200 | `GET /admin/membership/plans` 200 (x2 - React strict-mode refetch) | `a662fc809b41ed92-MXP` / `a662fc8a4f75edd4-MXP` | Heading **Membership Plans**، **Create Plan**، **No plans created yet.** | **PASS** |
| Loyalty Campaigns | `/admin/membership/campaigns` | 10:53:30 | 200 | `GET /admin/membership/campaigns` 200 (x2) | `a662fc9d3fbfedd4-MXP` / `a662fca18bc9edd4-MXP` | Heading **Loyalty Campaigns**، **Create Campaign**، **No campaigns yet.** | **PASS** |
| Rewards Catalog | `/admin/membership/rewards` | 10:53:33 | 200 | `GET /admin/membership/rewards` 200 (x2) | `a662fcb2adddedd4-MXP` / `a662fcb7097aedd4-MXP` | Heading **Rewards Catalog**، **Add Reward**، **No rewards created yet.** | **PASS** |

- لا **404** ولا **401/403** ولا **5xx** على أي صفحة أو واجهة.
- لا `SYSTEM_INTERNAL_ERROR`، ولا `Failed to load`، ولا `not found`، ولا إعادة توجيه إلى `/login`.
- لا أخطاء console في أي من الصفحات الثلاث.
- لم تُسجّل أي أسماء أعضاء أو بريد أو هواتف أو أرصدة؛ فقط العناوين والأزرار وحالة empty state.
- ظهور `Connected` في Campaigns/Rewards هو مؤشر Socket.IO، وليس حالة بيانات.
- الصفحات الثلاث كانت empty state مشروعاً لأن بيانات Membership الحالية فارغة، وليس بسبب فشل تحميل.

### 58.6 Cleanup

Deleted exactly user `203`:

| Item | Deleted | Residual |
|---|---:|---:|
| Users | 1 | **0** |
| Sessions | 4 | **0** |
| `user_roles` | 1 | **0** |
| Devices / push tokens / notifications | 0 / 0 / 0 | **0 / 0 / 0** |

حُذف ملف الجلسة المؤقت من الحاوية والمضيف. لم تُمس أي هوية QA سابقة (201/202 سبق حذفهما).

### 58.7 Classification

- **CZ-006: CLOSED - VERIFIED (Membership Live).**
- الصفحتان المذكورتان في W1-F-008 (`campaigns`, `rewards`) أصبحتا 200 مع واجهاتهما، وصفحة `plans` (المرجع) ما زالت 200.
- إصلاحا `aaad68e1` و`5a0c0c73` موجودان في صورة Live `d87fa5ea...`؛ و`dist` يحتوي مسجّلي `/admin/membership/campaigns` و`/admin/membership/rewards`.
- تغطية العقد موجودة في `campaign-routes.spec.ts` و`reward-routes.spec.ts` وتستمان `CampaignsPage.test.tsx` / `RewardsAdminPage.test.tsx`؛ والـfull backend suite السابق **578 files / 7,745 tests PASS** (لم يُعد تشغيله هنا).
- لا عائق متبقٍ لـCZ-006.

### 58.8 Next action

لا حاجة لمزيد من تحقق CZ-006. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-008 (Notification templates endpoint 500)**؛ خارج نطاق هذه المهمة.

---

## 59. CZ-008 - Notification templates Live verification (2026-12-07)

**Scope:** authenticated GET-only Live verification of `/admin/templates`. No write calls, no template data mutation, no source/config/Docker/Git/deployment changes. Two temporary synthetic QA identities were used (one for least-privilege API proof, one for the admin UI shell) and both were removed.

### 59.1 Baseline

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 13:33 +02:00 (2026-12-07T11:33Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `2780e851631bdf1ea060c3920e200f51ae70298a` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T110610` |
| Image commit | `/app/git-commit.txt` = `2780e851...` |
| Image build time | `/app/build-time.txt` = `2026-12-07T11:07:23Z` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, and all 33 untracked entries.

### 59.2 Canonical issue and fix

- CZ-008 / W1-F-010, S2, status **OPEN**.
- Original finding: `GET /admin/templates` returned 500 (template management unusable).
- Acceptance criteria: **No 500; test PASS; commit**.
- Fix `868d8971` - `fix(notifications): repair admin template list pagination` - ancestor of HEAD.
  - Root cause: mysql2 quotes string placeholders, producing invalid `LIMIT '20' OFFSET '0'` SQL.
  - Fix passes numeric `limit`/`offset` from `templateManagementService.list()` to `listByFilters(...)`.
  - Regression tests: `template-list-pagination.spec.ts` plus `TemplatesPage.test.tsx`.

### 59.3 Deployed provenance

- `/app/dist/modules/notifications/application/template-management.service.js:44` calls `listByFilters(filters, limit, offset, sortBy, sortOrder)` with numbers.
- `/app/dist/modules/notifications/infrastructure/repositories/template-management.repository.js:133-135` contains `LIMIT ? OFFSET ?` plus the mysql2 numeric-placeholder comment.
- `/app/dist/.../template-management.routes.js` registers `GET /admin/templates` behind `notification_templates.view`.
- Image commit `2780e851...` includes `868d8971`.

### 59.4 Role and permission context

- Backend API: `notification_templates.view`.
- Admin UI shell: `AdminRoute` requires `platform.admin`; `/admin/templates` additionally maps to `sidebar.notifications`.
- Live permission audit (read-only):
  - `notification_templates.view`: `super_admin`, `auditor`, `read-only-admin`.
  - `platform.admin`: **`super_admin` only**.
- Least privilege for the endpoint itself is `read-only-admin`; the admin page shell additionally requires `platform.admin`, which no narrower role holds. The observed `Access denied` on the page for `read-only-admin` is the route guard working as designed, not a defect.

### 59.5 API verification (read-only-admin, user 204)

| Case | Request | UTC | Status | CF-RAY | Pagination / rows | Result |
|---|---|---|---:|---|---|---|
| Page 1, limit 20 | `/admin/templates?page=1&limit=20` | 11:35:07 | 200 | `a6633998b9f6ea49-FCO` | total 337, page 1, limit 20, totalPages 17; 20 rows | **PASS** |
| Page 2, limit 20 | `/admin/templates?page=2&limit=20` | 11:35:08 | 200 | `a663399a1f6dea49-FCO` | total 337, page 2; 20 rows | **PASS** |
| Page 3, limit 7 | `/admin/templates?page=3&limit=7` | 11:35:08 | 200 | `a663399aca29ea49-FCO` | total 337, limit 7, totalPages 49; 7 rows | **PASS** |
| Search `booking` | `/admin/templates?page=1&limit=5&q=booking` | 11:35:08 | 200 | `a663399b7cbaea49-FCO` | total 23, 5 rows, all rows match query | **PASS** |
| Status `published` | `/admin/templates?page=1&limit=5&status=published` | 11:35:08 | 200 | `a663399c3f79ea49-FCO` | total 0, 0 rows (legitimate empty state) | **PASS** |
| Search + status, page 2 | `/admin/templates?page=2&limit=5&q=booking&status=draft` | 11:35:08 | 200 | `a663399cc9d4ea49-FCO` | total 23, page 2, 5 rows, all draft and match query | **PASS** |

- Newest requestId observed: `dd76ad4f-7fba-4f3f-b4d3-52179f21684a` (page 1).
- لا 500 في أي حالة؛ ولا خطأ SQL في الاستجابة.
- Observation (not an acceptance failure): الصفحات مرتّبة بـ`created_at DESC`، وعند تساوي القيم قد تتكرر صفوف بين صفحتين (id 334 ظهر في صفحتي 1 و2). هذا عدم استقرار ترتيب مرتبط بالبيانات، وليس 500 ولا يخص معيار CZ-008.

### 59.6 UI verification (super_admin, user 205)

| Check | Evidence | Result |
|---|---|---|
| `/admin/templates` navigation | 200، `a6633f906cb5a32b-FCO` | **PASS** |
| Page content | Heading **Notification Templates**، 20 صفاً، مربع بحث **Search templates...**، أزرار صفحات 1-8 | **PASS** |
| Page 2 click | `GET /admin/templates?page=2&limit=20` 200، `a6633fa9e8bdea52-FCO`، الزر 2 نشط | **PASS** |
| Search `booking` | `GET /admin/templates?page=1&limit=20&q=booking` 200، `a6633fb3b8a8ea52-FCO` | **PASS** |
| Errors | لا 5xx، لا `SYSTEM_INTERNAL_ERROR`، لا `Failed to load`، لا console errors | **PASS** |

### 59.7 Cleanup

| User | Role | Sessions | user_roles | Users | Residual (all tables) |
|---|---|---:|---:|---:|---|
| 204 | `read-only-admin` (API proof) | 4 | 1 | 1 | **0** |
| 205 | `super_admin` (admin UI shell) | 2 | 1 | 1 | **0** |

حُذفت ملفات الجلسات المؤقتة من الحاوية والمضيف. لم تُمس أي هوية QA سابقة.

### 59.8 Classification

- **CZ-008: CLOSED - VERIFIED (Templates Live).**
- لم يعد هناك 500؛ كل حالات GET الست أعادت 200 مع بيانات وترقيم صحيحين، والصفحة تعمل وتُرقّم وتَبحث دون أخطاء.
- الإصلاح `868d8971` منشور داخل صورة Live `2780e851...` (دليل `dist` أعلاه)، وتوجد اختبارات انحدار عقدية.
- الـfull backend suite السابق **578 files / 7,745 tests PASS** لم يُعَد تشغيله هنا، ولم يُستخدم كبديل عن دليل Live.

### 59.9 Next action

لا حاجة لمزيد من تحقق CZ-008. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-009 (BI dashboard 500)**؛ خارج نطاق هذه المهمة.

---

## 60. CZ-009 - BI dashboard Live verification (2026-12-07)

**Scope:** authenticated GET-only Live verification of `GET /bi/dashboard` (executive dashboard). No write operations, no export, no org-scoped dashboard call, no source/config/Docker/Git/deployment changes. Two temporary QA identities were used (least-privilege API proof plus the admin UI shell) and both were removed.

### 60.1 Baseline

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 13:55 +02:00 (2026-12-07T11:55Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `6990753943f4a5b5aed7a968a6e20d2a8de5b060` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T114603` |
| Image commit | `/app/git-commit.txt` = `69907539...` |
| Image build time | `/app/build-time.txt` = `2026-12-07T11:47:24Z` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 60.2 Canonical issue and fixes

- CZ-009 / W1-F-011, S2, status **OPEN**.
- Original finding: `GET /bi/dashboard` returned 500.
- Acceptance criteria: **No 500; test PASS; commit**.
- Fix commits (all ancestors of HEAD):
  - `fd5cf969` - `fix(bi): align executive dashboard SQL with payment schema` (uses `payment_status = 'paid'`; org revenue via `bookings` instead of a non-existent org column).
  - `3d09e54b` - `fix(bi): align BI dashboard and export SQL with production schema` (org dashboard/export/branch revenue, `u.full_name`, resources via branches).
  - `adaf2e2d` - `fix(bi): qualify organisation user-growth timestamp`.
  - `1e2c70d5` / `2a5cd5a4` - KPI/chart rendering follow-ups (UI, not the 500).
- Regression test: `backend/src/modules/bi/__tests__/executive-dashboard-schema.spec.ts` (CZ-LIVE-02 schema compatibility, 12 queries) plus `org-dashboard-schema.spec.ts` and `presentation-repository-parity.spec.ts`.

### 60.3 Deployed provenance

- Image commit `69907539...`, build `2026-12-07T11:47:24Z` (deployed after `3d09e54b`/`adaf2e2d`).
- `/app/dist/modules/bi/infrastructure/repositories/bi-presentation.repository.js`:
  - executive revenue uses `payment_status = 'paid'` (lines 12/14/16/28);
  - `topOrgs` joins `payment_transactions` with `pt.payment_status = 'paid'` (line 39);
  - org revenue and branch revenue go through `bookings` with `payment_status = 'paid'` (lines 59-96);
  - org `userGrowth` uses qualified `DATE_FORMAT(u.created_at, ...)` and `GROUP BY DATE_FORMAT(u.created_at, ...)` (lines 85-89).
- Therefore the fix is present in the running image, not only in Git history.

### 60.4 Role and permission context

- Endpoint guard: `bi.dashboard.view`. Admin UI shell: `AdminRoute` requires `platform.admin`; `/admin/bi/dashboard` maps to `bi.dashboard.view`.
- Live permission audit (read-only):
  - `bi.dashboard.view`: `super_admin`, `auditor`, `read-only-admin`.
  - `platform.admin`: **`super_admin` only**.
- API verified with `read-only-admin` (least privilege). UI page verified with `super_admin`, since no narrower role holds `platform.admin`.

### 60.5 API verification (read-only-admin, user 206)

| Check | Value |
|---|---|
| Endpoint | `GET https://www.courtzon.cloud/bi/dashboard` |
| UTC timestamp | 2026-12-07T11:57:37Z |
| HTTP status | **200** |
| CF-RAY | `a6635a8b9a8fea4c-FCO` |
| requestId | غير مُعاد من الـcontroller (الاستجابة `{data}` فقط)؛ CF-RAY هو المعرّف |
| Data keys | `revenue`, `bookings`, `activeUsers`, `activeOrganisations`, `revenueTrend`, `bookingTrend`, `topOrgs`, `userGrowth` |
| Shape | `revenue{last30d,last7d,today}`; `bookings{last30d,last7d,today}`; `revenueTrend` 2 صفوف؛ `bookingTrend` 2 صفوف؛ `topOrgs` 10 صفوف؛ `userGrowth` 8 صفوف؛ `revenue.last30d` غير صفري |
| Result | **PASS** (لا 500، لا خطأ في الاستجابة) |

لم تُسجّل أسماء مؤسسات أو مبالغ فردية؛ فقط بنية الاستجابة وأعداد الصفوف وحالة الصفر.

### 60.6 UI verification (super_admin, user 207)

| Check | Evidence | Result |
|---|---|---|
| `/admin/bi/dashboard` | Navigation 200، `a6635b3f9e954c70-MXP` | **PASS** |
| Page content | Heading **Business Intelligence** + أقسام **Revenue Trend (12 months)**، **Booking Trend (30 days)**، **Top Organisations by Revenue**، **User Growth (12 months)**، **Export Report**؛ 25 cards؛ جدول Top Orgs بـ10 صفوف | **PASS** |
| Dashboard API | `GET /bi/dashboard` 200، `a6635b47ee2c5837-MXP` | **PASS** |
| Supporting call | `GET /organisations?limit=200` 200، `a6635b47ee2a5837-MXP` | **PASS** |
| Errors | لا 5xx، لا `SYSTEM_INTERNAL_ERROR`، لا `Failed to load dashboard`، لا console errors | **PASS** |

- تظهر أسماء مؤسسات تجريبية (Club 1..9, CZ QA ...) من بيانات Live، ولم تُسجّل تفاصيل مالية لكل مؤسسة.
- `/bi/dashboard/org/:orgId` و`/bi/export/:reportType` لم يُختبرا لأنها خارج معيار CZ-009 (والـexport عملية كتابة/تنزيل).

### 60.7 Cleanup

| User | Role | Sessions | user_roles | Users | Residual (all tables) |
|---|---|---:|---:|---:|---|
| 206 | `read-only-admin` (API proof) | 1 | 1 | 1 | **0** |
| 207 | `super_admin` (admin UI shell) | 2 | 1 | 1 | **0** |

حُذفت ملفات الجلسات المؤقتة من الحاوية والمضيف. لم تُمس أي هوية QA سابقة.

### 60.8 Classification

- **CZ-009: CLOSED - VERIFIED (BI Live).**
- لا 500؛ الـAPI يعيد 200 مع كل مفاتيح لوحة التحكم وبيانات غير فارغة.
- الصفحة تعرض العناوين والمؤشرات والرسوم والجدول دون أخطاء أو حالة فشل.
- الإصلاحات `fd5cf969` / `3d09e54b` / `adaf2e2d` منشورة داخل صورة Live `69907539...` بدليل `dist`، وتوجد اختبارات انحدار عقدية.
- الـfull backend suite السابق **578 files / 7,745 tests PASS** لم يُعَد تشغيله هنا، ولم يُستخدم بديلاً عن دليل Live.

### 60.9 Next action

لا حاجة لمزيد من تحقق CZ-009. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-010 — `GET /metrics` reachable unauthenticated**؛ خارج نطاق هذه المهمة.

---

## 61. CZ-010 - Metrics endpoint Live security verification (2026-12-07)

**Scope:** read-only Live security verification of `GET /metrics`. No writes, no load generation, no enumeration of unrelated endpoints, no config or code changes. One temporary synthetic QA identity (platform admin, required by the sanctioned admin metrics endpoint) was used and removed.

### 61.1 Baseline

| Field | Value |
|---|---|
| Timestamp | 2026-12-07 15:52 +02:00 (2026-12-07T13:52Z) |
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `1a10203f81545879079935e4918f9154d95674f8` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T134559` |
| Image commit | `/app/git-commit.txt` = `1a10203f...` |
| Image build time | `/app/build-time.txt` = `2026-12-07T13:47:56Z` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 61.2 Canonical issue and acceptance

- CZ-010 / W1-F-001, **S3**, status **OPEN**.
- Original finding: `GET /metrics` reachable unauthenticated (route templates only; no PII observed); admin System-Health itself called `/metrics` → 200.
- Acceptance criteria: **401/403 unauthenticated; test PASS; commit**.

### 61.3 Application protection analysis

- `backend/src/infrastructure/metrics/metrics.ts`:
  - `SEC-001`: `/metrics` accepts ONLY `Authorization: Bearer <METRICS_TOKEN>`.
  - Query-string tokens are rejected (401).
  - Production startup requires `METRICS_TOKEN` (env validation fails closed).
  - Non-production keeps the tokenless local scrape only when the token is intentionally unset.
- `backend/src/modules/security/presentation/admin-metrics.routes.ts`:
  - `GET /admin/security/metrics` requires `requirePermission(['platform.admin'])`.
  - Returns a numeric JSON summary (4 `courtzon_*` keys), never the token, headers or raw registry.
- Frontend `SystemHealthPage.tsx` now calls `/admin/security/metrics` and never `/metrics` (locked by `SystemHealthPage.test.tsx`).
- `PUBLIC_PREFIXES` still lists `/metrics`, but that only bypasses session auth; the route’s own token gate is the enforcing control.
- Cloudflare is the edge (`server: cloudflare`); the 401 responses originate from the application, so there is no proxy-level allow-list masking the result.

### 61.4 Deployment provenance

- `git log -S 'safeTokenEquals'` → `bab63a28` (reviewed 2026-11-28 candidate, ancestor of HEAD).
- Deployed `/app/dist/infrastructure/metrics/metrics.js` contains:
  - `const expected = process.env.METRICS_TOKEN?.trim() ?? '';` (line 63)
  - three `Invalid metrics token` 401 paths (lines 66/74/79)
  - the `SEC-001` comment block.
- Regression suites: `metrics.security.spec.ts`, `metrics-docs-env.spec.ts`, `admin-metrics.fastify.spec.ts`.

### 61.5 Unauthenticated Live responses

| # | Request | UTC | Status | CF-RAY | Body | Metrics leaked? |
|---|---|---|---:|---|---|---|
| 1 | `GET https://www.courtzon.cloud/metrics` | 13:54:43 | **401** | `a66406143fbded1f-MXP` | `AUTHENTICATION_ERROR` / `Invalid metrics token` | **No** |
| 2 | `GET https://api.courtzon.cloud/metrics` | 13:54:44 | **401** | `a664061638319616-FCO` | نفس الخطأ | **No** |
| 3 | `GET /metrics` + `Authorization: Bearer invalid-token-value` | 13:54:44 | **401** | `a66406175a39ed1f-MXP` | نفس الخطأ | **No** |
| 4 | `GET /metrics?token=invalid` | 13:54:44 | **401** | `a66406188cd3eddb-MXP` | نفس الخطأ | **No** |
| 5 | `GET /admin/security/metrics` (بدون جلسة) | 13:54:44 | **401** | `a66406192807ed1f-MXP` | `Missing or invalid token` | **No** |

- كل الاستجابات `application/json; charset=utf-8` بطول 66–69 بايت، ولا تحتوي أي اسم متري (`courtzon_`, `process_cpu`, `nodejs_`).
- لا challenge من Cloudflare ولا 5xx.

### 61.6 Authenticated comparison (super_admin, user 208)

| Request | UTC | Status | CF-RAY | Result |
|---|---|---|---:|---|---|
| `GET /admin/security/metrics` + session cookie | 13:55:12 | **200** | `a66406c748e3995b-MXP` | 4 مفاتيح `courtzon_*` رقمية فقط؛ لا token ولا headers |
| `GET /metrics` + session cookie (بدون Bearer) | 13:55:12 | **401** | `a66406c83a4c995b-MXP` | الجلسة المصادَقة لا تفتح نقطة الـscrape |

- لم تُطبع قيم المقاييس؛ فقط العدد والنوع (numeric) والبادئة.
- الحد الأدنى للدور: `platform.admin` يملكه `super_admin` فقط، وهو مطلوب من `/admin/security/metrics`؛ أما `/metrics` فلا يقبل أي جلسة إطلاقاً.

### 61.7 UI evidence

| Check | Evidence | Result |
|---|---|---|
| `/admin/security/system-health` | Navigation 200 | **PASS** |
| Page headings | **Platform Health**، **Redis**، **Metrics Summary** | **PASS** |
| Network | `GET /admin/security/metrics` 200 (`a664079d0b0fed92-MXP`)؛ `GET /metrics` **لم يُستدعَ** | **PASS** |
| Errors | لا `metrics unavailable`، ولا console errors | **PASS** |

### 61.8 Cleanup

| User | Role | Sessions | user_roles | Users | Residual |
|---|---|---:|---:|---:|---|
| 208 | `super_admin` | 2 | 1 | 1 | **0** |

حُذف ملف الجلسة المؤقت من الحاوية والمضيف. لم تُمس أي هوية QA سابقة.

### 61.9 Classification

- **CZ-010: CLOSED - VERIFIED (Metrics Gated).**
- معيار «401/403 unauthenticated» محقّق على المضيفين وعلى المستأجر المصادَق، ومعيار «test PASS» مؤكَّد باختبارات `metrics.security.spec.ts` / `admin-metrics.fastify.spec.ts` / `metrics-docs-env.spec.ts`، ومعيار «commit» مؤكَّد بـ`bab63a28` المنشور داخل الصورة.
- الشدة تبقى **S3** كما هي؛ لا تصعيد.
- الـfull backend suite السابق **578 files / 7,745 tests PASS** لم يُعَد تشغيله هنا.

### 61.10 Remediation recommendation / next action

لا حاجة لإصلاح إضافي لهذا البند: البوابة قائمة وتعمل. التوصية الوقائية الوحيدة (اختيارية، خارج هذه المهمة): إضافة allow-list على مستوى Cloudflare/WAF لمضيف الـAPI بحيث لا يصل `/metrics` إلا من عناوين Prometheus، كدفاع في العمق — دون تغيير في هذه المهمة.

المرشح التالي، بانتظار تفويض منفصل، هو **CZ-011 — `GET /bi/client-errors?limit=60` 500**؛ خارج نطاق هذه المهمة.

---

## 62. CZ-011 - Client-errors endpoint verification (2026-12-07)

**Scope:** read-only Live verification plus one targeted regression test for `GET /bi/client-errors?limit=60`. No source/test/config/DB/Docker/Git changes during verification; one temporary synthetic QA identity was used for the Live GET and removed.

### 62.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD at verification | `0138e663f4d782d6406d3970dabe550a5a80a517` |
| origin | synchronized, 0/0; no staged changes |
| Working tree at verification | 36 entries: 3 modified tracked, 33 untracked |
| Live container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T140558` |
| Image commit | `/app/git-commit.txt` = `0138e663...` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 62.2 Canonical issue and fixes

- CZ-011 / W1-F-012, S3, status was **OPEN**.
- Original finding: `GET /bi/client-errors?limit=60` → 500; documented requestId `d744ecb3.` (truncated in the source record, preserved as-is).
- Acceptance criteria: **No 500; test PASS; commit**.
- Root cause: the query referenced `recorded_at` and `error_stack`, which do not exist in `client_error_reports` (ER_BAD_FIELD_ERROR 1054); the real columns are `created_at` and `stack_trace`.
- Fix `2c970c3e` (`fix(bi): use real client_error_reports columns and show explicit client-errors failure`), ancestor of HEAD:
  - SQL: `recorded_at` → `created_at`, `error_stack` → `stack_trace`;
  - controller: `errorStack: r.stack_trace`;
  - regression suite `client-errors-schema.spec.ts` plus `ObservabilityPage.test.tsx`.

### 62.3 Deployed provenance

- Live image commit `0138e663...`.
- `/app/dist/modules/bi/infrastructure/repositories/bi-presentation.repository.js` contains:
  - `SELECT error_message, stack_trace, error_type, COUNT(*) AS frequency, MIN(created_at) AS first_seen, MAX(created_at) AS last_seen`
  - `GROUP BY error_message, stack_trace, error_type`
- No `error_stack`/`recorded_at` in the client-errors query.

### 62.4 Live verification (read-only-admin, user 209)

| # | Request | UTC | Status | CF-RAY | Result |
|---|---|---|---:|---|---|
| 1 | `GET https://api.courtzon.cloud/bi/client-errors?limit=60` | 2026-12-07T14:16:06Z | **200** | `a66425665d4ded2b-MXP` | JSON `{data: []}` |
| 2 | same request (repeat) | 2026-12-07T14:16:07Z | **200** | `a66425683c1b4c49-MXP` | JSON `{data: []}` |
| 3 | same request, no auth | 2026-12-07T14:16:07Z | **401** | `a66425693a23ed2b-MXP` | `AUTHENTICATION_ERROR / Missing or invalid token` |

- `client_error_reports` contained **0 rows**, so the empty array is a legitimate result, not a failure.
- No 5xx; no client-error payload, token or PII was recorded.

### 62.5 Targeted regression test

Exact command (run from `backend/`):

```text
npx vitest run src/modules/bi/__tests__/client-errors-schema.spec.ts
```

| Item | Value |
|---|---|
| Test files | 1 passed (1) |
| Tests | **4 passed (4)** |
| Duration | 670ms (transform 104ms, import 174ms, tests 15ms) |
| Start | 16:21:49 local |
| Exit code | **0** |

- The suite mocks `getPool` and reads `database/baseline/001_courtzon_v3.sql`; it performs no DB writes, no migrations, no seeds and no external service calls.
- Coverage: baseline table columns, absence of drifted columns in the repository source, `limit=60` SQL + `errorStack` mapping, and date filters binding `created_at`.

### 62.6 Cleanup

| User | Role | Sessions | user_roles | Users | Residual |
|---|---|---:|---:|---:|---|
| 209 | `read-only-admin` | 1 | 1 | 1 | **0** |

حُذف ملف الجلسة المؤقت من الحاوية والمضيف. لم تُمس أي هوية QA سابقة.

### 62.7 Classification

- **CZ-011: CLOSED - VERIFIED - DOCUMENTED.**
- Live: لا 500، طلبان 200 و401 للمجهول.
- Test: الاختبار المستهدف PASS (4/4، exit 0).
- Commit: `2c970c3e` منشور داخل `0138e663`.
- الـfull backend suite السابق **578 files / 7,745 tests PASS** لم يُعَد تشغيله هنا، ولم يُستخدم بديلاً عن الاختبار المستهدف أو دليل Live.

### 62.8 Next action

لا حاجة لمزيد من تحقق CZ-011. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-012 — Academy dropdowns `limit=200/500` مقابل سقف 100**؛ خارج نطاق هذه المهمة.

---

## 63. CZ-012 - Academy dropdown pagination verification (2026-12-07)

**Scope:** targeted frontend/backend regression tests plus read-only Live verification of the five Academy dropdown flows. No source/test/config/DB/Docker changes during verification; one temporary synthetic QA identity was used for the authenticated Live pages and removed.

### 63.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `949da0a80c21753a7bf03a827e9f8b5d4eafcdf1` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live containers | `...-20261207T142355` (backend + frontend), image `949da0a8...` |
| Image build time | `2026-12-07T14:25:11Z` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 63.2 Canonical issue and fix

- CZ-012 / W1-F-013, S3, status was **OPEN**.
- Finding: Academy dropdowns sent `limit=200/500` while the backend Zod schemas cap `limit` at 100, producing HTTP 400 `VALIDATION_ERROR`.
- Acceptance criteria: **No 400 in dropdowns; frontend request validation + integration test PASS; commit**.
- Fix `3c54a045` (`fix(academy): cap filter selector pagination`, 2026-11-29) — ancestor of HEAD and included in the deployed image:
  - replaces direct `limit=200/500` selector queries with `fetchAllPaginated`;
  - `frontend/src/utils/paginatedList.ts` sets `API_MAX_PAGE_LIMIT = 100` and requests `{ page, limit: 100 }` per iteration, continuing until the reported `total` is reached;
  - affected pages: `AcademyGroupsPage.tsx:34`, `AcademyEnrollmentsPage.tsx:46,51`, `AcademyAttendancePage.tsx:38`, `AcademySchedulesPage.tsx:63`.
- Backend unchanged: `backend/src/modules/academy/presentation/academy.dto.ts` keeps `.max(100)` on the seven list query schemas (`L44`, `L142`, `L162`, `L197`, `L226`, `L253`, `L260`).

### 63.3 Frontend regression test

Exact command (from `frontend/`):

```text
npx vitest run src/utils/paginatedList.test.ts src/pages/admin/academy/AcademyFilterPagination.test.tsx
```

| Item | Value |
|---|---|
| Test files | **2 passed (2)** |
| Tests | **11 passed (11)** |
| Duration | **7.47s** (transform 571ms, setup 1.40s, import 1.92s, tests 187ms) |
| Start | 16:45:57 local |
| Exit code | **0** |

- يثبت أن كل طلب صفحة يستخدم `limit=100`، ولا يستخدم `200` أو `500`.
- يثبت تجميع 202 صفاً على ثلاث صفحات (100 + 100 + 2) مع الحفاظ على الفلاتر.
- يثبت إيقاف التحميل عند اكتمال `total`، وحالة القائمة الفارغة، ونشر الأخطاء.

### 63.4 Backend regression test

Exact command (from `backend/`):

```text
npx vitest run src/shared/utils/pagination.spec.ts
```

| Item | Value |
|---|---|
| Test files | **1 passed (1)** |
| Tests | **55 passed (55)** |
| Duration | **427ms** (transform 71ms, import 106ms, tests 22ms) |
| Start | 16:45:57 local |
| Exit code | **0** |

- يؤكد أن `MAX_LIMIT = 100`، وأن القيم العليا (مثل 5000) تُقيَّد إلى 100، وأن القيم غير الصالحة تُعالج كما هو منفَّذ.

### 63.5 Live read-only verification (super_admin, user 210)

| Flow | Route | UTC | Nav | Dropdown request | Status | CF-RAY | Total المعاد |
|---|---|---|---:|---|---|---:|---|---:|
| Groups — program filter | `/admin/academy/groups` | 14:46:42 | 200 | `/admin/academy/programs?page=1&limit=100` | 200 | `a66452589c09e192-MXP` | 0 |
| Enrollments — program filter | `/admin/academy/enrollments` | 14:46:50 | 200 | `/admin/academy/programs?page=1&limit=100` | 200 | `a664526ca985e192-MXP` | 0 |
| Enrollments — group filter | `/admin/academy/enrollments` | 14:46:50 | 200 | `/admin/academy/groups?page=1&limit=100` | 200 | `a664526ca983e192-MXP` | 0 |
| Attendance — session filter | `/admin/academy/attendance` | 14:46:53 | 200 | `/admin/academy/sessions?page=1&limit=100` | 200 | `a664527e9c06e192-MXP` | 0 |
| Schedules — group selector | `/admin/academy/schedules` | 14:46:56 | 200 | `/admin/academy/groups?page=1&limit=100` | 200 | `a6645290789ee192-MXP` | 0 |

- لا أي طلب `limit=200` أو `limit=500`؛ كل طلبات القوائم المنسدلة `page=1&limit=100`.
- لا 400 ولا 5xx ولا console errors في أي من الصفحات الأربع.
- طلبات القوائم العادية للصفحات نفسها بقيت `page=1&limit=20` (خارج نطاق العيب).

### 63.6 Data-volume limitation

- `programs`, `groups`, `sessions` على Live أعادت **total = 0**، أي لا توجد بيانات أكاديمية حالياً.
- لذلك **لم تُثبَت** على Live إعادة تحميل الصفحات المتعددة عند تجاوز 100 سجل؛ هذا السلوك مثبَت فقط باختبار الوحدة `paginatedList.test.ts` (202 صفاً / 3 صفحات).
- حالة empty state مشروعة (0 خيارات بيانات + خيار افتراضي)، وليست فشلاً.

### 63.7 Cleanup

| User | Role | Sessions | user_roles | Users | Residual |
|---|---|---:|---:|---:|---|
| 210 | `super_admin` | 5 | 1 | 1 | **0** |

حُذف ملف الجلسة المؤقت من الحاوية والمضيف. لم تُمس أي هوية QA سابقة. لا كتابة على بيانات أعمال أو DB.

### 63.8 Classification

- **CZ-012: CLOSED - VERIFIED - DOCUMENTED.**
- لا 400 من طلبات Academy؛ الطلبات كلها `limit=100`.
- الاختباران المستهدفان PASS (11/11 و55/55، exit 0).
- الإصلاح `3c54a045` سلف لـHEAD ومنشور داخل `949da0a8`.
- قيد موثَّق: Live dataset فارغ (total=0)، واكتمال الترقيم عبر الصفحات مثبَت باختبار الوحدة لا ببيانات Live.
- الـfull suite السابق **578 backend files / 7,745 tests** (وfrontend suite) لم يُعَد تشغيله هنا.

### 63.9 Next action

لا حاجة لمزيد من تحقق CZ-012. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-013 — League divisions page calls `/admin/leagues/NaN/divisions`**؛ خارج نطاق هذه المهمة.

---

## 64. CZ-013 - League divisions NaN guard verification (2026-12-07)

**Scope:** targeted frontend/backend regression tests plus read-only Live verification of the no-selection scenario. No source/test/config/DB/schema changes; one temporary synthetic QA identity was created, used only for this read-only check, and removed.

### 64.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `392f352cb4fdd07b3c6db5299bea725e6d30f8b7` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live containers | `...-20261207T144821`, image `392f352c...` |
| Image build time | `2026-12-07T14:49:35Z` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 64.2 Canonical issue, root cause and fix

- CZ-013 / W1-F-014, S3.
- Finding: `GET /admin/leagues/NaN/divisions` returned 500 when no league was selected.
- Acceptance criteria: **No NaN request; test PASS; commit**.
- Historical root cause: the page read `useParams().id` while the route parameter is `leagueId`, so `Number(undefined)` produced `NaN` and the divisions query still ran.
- Fix `93b04d86` (`fix(admin-league): restore Super Admin league pages (CZ-LIVE-01)`, 2026-11-29) — ancestor of HEAD:
  - `parseLeagueId()` accepts only positive integers;
  - divisions query uses `enabled: leagueId !== null` and throws `Invalid league id` otherwise;
  - selector-only route loads `/admin/leagues` and shows the select-a-league state;
  - adds `LeaguePages.access.test.tsx` and `LeaguePages.permissions.test.ts`.

### 64.3 Frontend regression test

```text
cd frontend
npx vitest run src/pages/admin/league/LeaguePages.access.test.tsx
```

| Item | Value |
|---|---|
| Test files | **1 passed (1)** |
| Tests | **8 passed (8)** |
| Duration | **4.22s** (transform 291ms, setup 302ms, import 870ms, tests 421ms) |
| Exit code | **0** |

تغطي: عدم استدعاء الأقسام قبل اختيار دوري، عدم إرسال `NaN`، عدم الاستدعاء عند معرّف مسار غير صالح، التحميل عند اختيار 42، التحميل المباشر لـ`/42`، وإظهار الخطأ بدل empty state كاذب، وصلاحيات الصفحات.

### 64.4 Backend regression test (supplementary)

```text
cd backend
npx vitest run src/modules/leagues/presentation/league.controller.spec.ts
```

| Item | Value |
|---|---|
| Test files | **1 passed (1)** |
| Tests | **15 passed (15)** |
| Duration | **767ms** (transform 169ms, import 393ms, tests 36ms) |
| Exit code | **0** |

- يؤكد تمرير المعرّف الرقمي، وإرجاع `{data: rows}` / `{data: []}`، ونشر أخطاء المستودع.
- **لا** يثبت رفض `NaN` في الخلفية، لأن المعالج لا يملك تحققاً من `params` — وهذا خارج معيار CZ-013 (الحارس أمامي).

### 64.5 Deployed bundle evidence

- الصورة المنشورة `392f352c...` مبنية من HEAD (بناء `2026-12-07T14:49:35Z`).
- داخل حاوية الواجهة، الملف `assets/DivisionManagePage-9a_HyG3a.js` يحتوي:
  - `Invalid league id` (مرة واحدة)؛
  - `league-division-options` (مرة واحدة).
- أي أن الحارس موجود في الحزمة الفعلية، وليس في Git فقط.

### 64.6 Live no-selection verification

Temporary QA identity (super_admin، الحد الأدنى لمسارات `/admin/*`):

| Field | Value |
|---|---|
| User ID | `211` |
| Role | existing `super_admin` |
| Login | `/auth/login` 200 |
| Scope | platform |

| Check | Evidence | Result |
|---|---|---|
| Page load | `GET /admin/league/divisions` → Nav 200 | **PASS** |
| Heading | **Divisions** | **PASS** |
| Select state | `#division-league-select` موجود، قيمة `""`، خيار واحد نصّه **Select...**، `disabled=false` | **PASS** |
| Divisions table | غير موجودة (0 صفوف) قبل الاختيار | **PASS** |
| Only request | `GET /admin/leagues?limit=100` 200، CF-RAY `a6646ba86f394c75-MXP` | **PASS** |
| `/admin/leagues/NaN/divisions` | **لم يُرسَل** | **PASS** |
| `/admin/leagues/undefined/divisions` | **لم يُرسَل** | **PASS** |
| أي طلب divisions | **لا يوجد** قبل الاختيار | **PASS** |
| 400/5xx | لا يوجد | **PASS** |
| Console errors | لا يوجد | **PASS** |

- طلبان مؤكدان بنفس النتيجة: `15:03:10Z` و`15:04:03Z` (الأول بجلسة أولى، والثاني بعد إعادة مصادقة قياسية بسبب انتهاء الجلسة).
- لا يوجد `NaN` في أي URL أو نص الصفحة.

### 64.7 Valid-selection verification

- القائمة المنسدلة أعادت **0 دوري** (`/admin/leagues` بلا خيارات رقمية؛ الخيار الوحيد هو placeholder).
- لذلك **لم يُختبر** تدفق الاختيار الصالح على Live بسبب غياب البيانات، ولم يُنشأ أي دوري.
- التدفق الصالح مغطى باختبار الوحدة (اختيار 42 ثم `/admin/leagues/42/divisions`).

### 64.8 Cleanup

| Item | Deleted | Residual |
|---|---:|---:|
| Users | 1 | **0** |
| Sessions | 4 | **0** |
| `user_roles` | 1 | **0** |
| Devices / push tokens / notifications | 0 / 0 / 0 | **0 / 0 / 0** |

- حُذفت ملفات الجلسة المؤقتة من الحاوية والمضيف، ولا توجد آثار `cz0*` في `/tmp`.
- لم تُمس أي هوية أو بيانات سابقة. لا كتابة على بيانات League/Division أو DB.

### 64.9 Classification

- **CZ-013: CLOSED - VERIFIED - DOCUMENTED.**
- لا طلب `NaN`/`undefined`، ولا 400/500، والصفحة تعرض حالة اختيار الدوري المتوقعة.
- الاختباران PASS (8/8 و15/15، exit 0)، والإصلاح `93b04d86` منشور داخل `392f352c`.
- قيد موثَّق: لا توجد دوريات على Live، لذا تدفق الاختيار الصالح لم يُختبر حياً.
- الـfull suite السابق لم يُعَد تشغيله هنا.

### 64.10 Next action

لا حاجة لمزيد من تحقق CZ-013. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-014 — Invoices calls `/users?limit=200` → 404**؛ خارج نطاق هذه المهمة.

---

## 65. CZ-014 - Invoices customer picker endpoint verification (2026-12-07)

**Scope:** authenticated read-only Live verification of the Invoices page and its customer picker, reusing the previously executed focused tests. No invoice/user/org records were created or modified; one temporary synthetic QA identity was created, used only for this check, and removed.

### 65.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `694b6b8862c7397b0f086bb5e38041f281eb518e` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live containers | `...-20261207T150528`, image `694b6b88...` |
| Image build time | `2026-12-07T15:06:42Z` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 65.2 Canonical issue, root cause and fix

- CZ-014 / W1-F-015, S3.
- Historical failure: Invoices page called `GET /users?limit=200` → 404; the intended endpoint is `/admin/users`.
- Acceptance criteria: **404 resolved; test PASS; commit**.
- Root cause: obsolete API path. No `GET /users` list route exists; only `/admin/users` (rbac routes, `adminGuard`) and `/users/:userId/roles`.
- Fix `3481778a` (`fix(accounting): use admin users for invoice customers`, 2026-11-29) — ancestor of HEAD:
  - `InvoicesPage.tsx` now calls `api.get('/admin/users', { params: { limit: 200 } })`;
  - `adminGuard` accepts `super_admin` or the `platform.admin` permission;
  - `listUsersHandler` passes numeric `limit` through (no 100 cap on this route; repository binds `LIMIT ? OFFSET ?`).

### 65.3 Deployed evidence

- Frontend bundle `assets/InvoicesPage-Dhz6aMKr.js` contains `/admin/users` (1 occurrence).
- Backend `dist/modules/rbac/presentation/rbac.routes.js` contains `admin/users` (17 occurrences across user routes).
- Deployed image commit `694b6b88...`, build `2026-12-07T15:06:42Z`; both containers healthy.

### 65.4 Focused tests (reused)

| Suite | Command | Result |
|---|---|---|
| Frontend | `cd frontend && npx vitest run src/pages/admin/accounting/InvoicesPage.customerPicker.test.tsx` | **1 file / 5 tests PASS**, 4.43s، exit 0 |
| Backend | `cd backend && npx vitest run src/modules/rbac/__tests__/invoice-customer-picker-endpoint.spec.ts` | **1 file / 3 tests PASS**, 603ms، exit 0 |

- الواجهة تؤكد `/admin/users` مع `{limit:200}` و**عدم** استخدام `/users`.
- الخلفية تؤكد تسجيل `/admin/users` عبر `adminGuard`، وعدم وجود مسار `/users`، وتمرير `limit=200` كما هو.

### 65.5 Live verification (super_admin, user 212)

| Field | Value |
|---|---|
| Timestamp | 2026-12-07T15:16:23Z |
| Page | `https://www.courtzon.cloud/admin/accounting/invoices` |
| Navigation | **200**، العنوان **Invoices**، زر **+ New Invoice** موجود |
| Invoice list request | `GET /admin/accounting/invoices?page=1&pageSize=25` 200، CF-RAY `a6647dd1e85aea63-FCO` |
| Organisations | `GET /organisations?limit=200` 200، `a6647dd1e85bea63-FCO` |
| **Customer picker request** | `GET /admin/users?limit=200` → **200**، CF-RAY `a6647dd1f85cea63-FCO` |
| Response shape | `{ data: [...], total: 86 }` — `data` مصفوفة، **86** سجلاً (بدون عرض أي اسم أو هاتف) |
| Obsolete request | `GET /users?limit=200` — **0 مرة** |
| Picker UI | 6 selects؛ قائمة المستخدمين أعادت **86 خياراً + None** (87 option) |
| 404 / 400 / 5xx | **لا يوجد** في أي طلب |
| Console errors | **لا يوجد** |

- فُتح نموذج **New Invoice** لعدّ خيارات القائمة فقط؛ **لم** يُحفظ أو يُرسل أي فاتورة، ولم تتغير أي بيانات.

### 65.6 Cleanup

| Item | Deleted | Residual |
|---|---:|---:|
| Users | 1 | **0** |
| Sessions | 2 | **0** |
| `user_roles` | 1 | **0** |
| Devices / push tokens / notifications | 0 / 0 / 0 | **0 / 0 / 0** |

- حُذف ملف الجلسة المؤقت من الحاوية والمضيف، ولا آثار `cz0*` في `/tmp`.
- لم تُمس أي هوية أو بيانات سابقة. لا كتابة على بيانات الفواتير أو المستخدمين أو DB.

### 65.7 Classification

- **CZ-014: CLOSED - VERIFIED - DOCUMENTED.**
- الصفحة المصادَقة تعمل، و`/admin/users?limit=200` أعاد 200 ببنية `{data,total}`، وقائمة العملاء تعرض 86 خياراً، ولا يوجد أي `/users` ولا 404/5xx.
- الإصلاح `3481778a` منشور داخل `694b6b88`، والاختباران PASS.
- الـfull suite السابق لم يُعَد تشغيله هنا.

### 65.8 Next action

لا حاجة لمزيد من تحقق CZ-014. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-015 — `/health/version` over-discloses build metadata**؛ خارج نطاق هذه المهمة.

---

## 66. CZ-015 - Public health version metadata verification (2026-12-07)

**Scope:** read-only Live security verification of `GET /health/version`. No source, test, config, environment, database or business-data changes were required or made.

### 66.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `19cc410ac8e45c6c8d0a6a1e3bd09da9e32e1bfe` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live image | `19cc410ac8e45c6c8d0a6a1e3bd09da9e32e1bfe` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 66.2 Canonical issue and fix

- CZ-015 / W1-F-003, **S4**, Platform / Security.
- Original concern: `/health/version` over-disclosed `gitCommit`, `buildTime`, `expectedMigration` (and runtime/process/storage details) to anonymous callers.
- Acceptance criteria: **Minimal payload; test PASS; commit**.
- Fix: `versionHealthHandler` in `backend/src/infrastructure/health/version-health.ts` returns ONLY `{ status: 'ok' }` to anonymous callers. Detailed diagnostics are returned only for `Authorization: Bearer <API_DOCS_TOKEN>` with the production token-strength policy; query-string tokens are rejected; missing/invalid/weak/alternate tokens fail closed with 401.
- Implementation commit `bab63a28` (`release(courtzon): synchronize reviewed 2026-11-28 candidate`) — ancestor of HEAD.
- Deployed `dist/infrastructure/health/version-health.js` contains the `exposes ONLY liveness-style status` contract and the `Invalid or missing diagnostics token` rejection path.

### 66.3 Live responses (2026-12-07)

| Target | UTC | Status | Content-Type | Fields | CF-RAY |
|---|---|---|---:|---|---|
| `api.courtzon.cloud/health/version` | 15:26:19 | **200** | `application/json` | **`status` فقط** — 15 بايت (`{"status":"ok"}`) | `a6648c3f4f9ced47-MXP` |
| `www.courtzon.cloud/health/version` | 15:26:19 | 200 | `text/html` | SPA index fallback (7923 بايت) — ليست استجابة نسخة | `a6648c41087fbaa9-MXP` |
| `api.courtzon.cloud/health/version?token=invalid` | 15:26:20 | **401** | JSON | `error`, `message` فقط | `a6648c41f8eced47-MXP` |
| `api.courtzon.cloud/health` | 15:26:20 | 200 | JSON | `status`, `service`, `uptime`, `timestamp`, `checks` | `a6648c432fd8edb7-MXP` |
| `api.courtzon.cloud/health/ready` | 15:26:20 | 200 | JSON | `status`, `checks` | `a6648c43ae01ed47-MXP` |

- **لا** `gitCommit`، **لا** `buildTime`، **لا** `expectedMigration`، **لا** `nodeVersion`، **لا** PID/PPID/user/storageProvider في الاستجابة العامة.
- المضيف `www` يُرجع SPA (nginx fallback) لا JSON؛ لا تسريب بيانات بناء.
- لم يُستخدم أي توكن صالح ولم تُطبع أي قيمة تشخيصية.

### 66.4 Security assessment

| Field group | Publicly present | Attacker value | Needed for public probe |
|---|---|---|---|
| `status` | **نعم** | لا شيء | نعم |
| build/commit/migration/runtime/process/storage | **لا** | مرتفعة لو ظهرت | لا (متاحة بتوكن قوي فقط) |
| `service`, `uptime`, `timestamp`, check statuses (في `/health`) | نعم | منخفضة | نعم تقريباً |
| secrets/credentials | **لا** | — | — |

- لا أسرار ولا بيانات اعتماد مكشوفة.
- التقييم النهائي: **VERIFIED FIXED** (S4 بلا تصعيد).

### 66.5 Focused test

```text
cd backend
npx vitest run src/infrastructure/health/__tests__/health-endpoints.security.spec.ts
```

| Item | Value |
|---|---|
| Test files | **1 passed (1)** |
| Tests | **21 passed (21)** |
| Duration | **2.50s** |
| Exit code | **0** |

- تغطي: الحالة الدنيا حصراً، غياب الحقول الحساسة، قبول Bearer الصالح فقط، رفض التوكن الخاطئ/الفارغ/الضعيف/البديل، رفض query token، fail-closed، وسلامة `/health`, `/health/live`, `/health/ready`.
- الاختبارات mocked بالكامل (بلا MySQL/Redis/شبكة).

### 66.6 Consumer compatibility

| Consumer | Dependency | Status |
|---|---|---|
| `backend/scripts/e2e-validation.mjs:178` | `status === 'ok'` | متوافق |
| `scripts/ci-arch-check.sh:28-47` | يشترط `status` وغياب `gitCommit`/`buildTime`/`expectedMigration`/... | متوافق (يفرض الإصلاح) |
| Docker/Coolify probes | `/health`, `/health/ready` | بدون تغيير |
| Prometheus/monitoring | لا اعتماد على `/health/version` | — |

### 66.7 Classification

- **CZ-015: CLOSED - VERIFIED - DOCUMENTED.**
- الاستجابة العامة على Live: `{"status":"ok"}` فقط، والاختبار 21/21 PASS، والإصلاح منشور في الصورة الحالية.
- قرار «public vs private metadata» حُسم: عام أدنى + تشخيصات بتوكن.
- لا تغييرات مطلوبة في source/tests/config/DB/بيانات أعمال.

### 66.8 Next action

لا حاجة لمزيد من تحقق CZ-015. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-016 — raw i18n key `landing.nav.faq` in the login footer**؛ خارج نطاق هذه المهمة.

---

## 67. CZ-016 - Landing FAQ translation key verification (2026-12-07)

**Scope:** read-only Live verification of the `/login` footer FAQ label in EN/AR at desktop and mobile widths. No source, test, config, database or business-data changes were required or made; no QA identity was needed (public page).

### 67.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD | `430b91b7176667284bedcad854d57a52e35e2168` |
| origin | synchronized, 0/0; no staged changes |
| Working tree | 36 entries: 3 modified tracked, 33 untracked |
| Live frontend image | `430b91b7...` |

Preserved: charter CZ-041/CZ-053 hunks, `e2e/pages/PaymentPage.ts`, `e2e/scenarios/wallet/wallet-topup.spec.ts`, all 33 untracked entries.

### 67.2 Canonical issue and fix

- CZ-016 / W1-F-004, **S4**, Public / i18n, W1 S-12 §130.
- Concern: the raw key `landing.nav.faq` rendered literally in the login footer instead of a localised label.
- Acceptance criteria: **Localised label rendered EN/AR; test PASS; commit**.
- Root cause: `LandingLayout.tsx:28` already used `labelKey: 'landing.nav.faq'`, but the key was missing from the registry/offline defaults, so the fallback surfaced the raw key.
- Fix `0fc404ca` (`fix(i18n): register landing.nav.faq with EN/AR offline defaults`, 2026-11-30) — ancestor of HEAD:
  - `frontend/src/i18n/translation-keys.registry.ts:155` registers `landing.nav.faq` with `defaultValue: 'FAQ'`, module `landing`, `componentPath: pages/landing/LandingLayout.tsx`;
  - `translation-keys.registry.ts:3203` adds the Arabic label `الأسئلة الشائعة`;
  - `frontend/src/i18n/index.ts` exposes the registry defaults through the local defaults map (DB bundles still take precedence).

### 67.3 Live verification

`/login` is rendered inside `LandingLayout` (`frontend/src/App.tsx:589-596`), so the landing footer appears on the login page.

| State | UTC | Nav | CF-RAY | lang/dir | FAQ link text | href | Raw key visible؟ |
|---|---|---:|---|---|---|---|---|
| Desktop 1440 - EN | 15:40:50 | **200** | `a664a1989bacf7c6-MXP` | `en` / `ltr` | **FAQ** | `/faq` | **لا** |
| Desktop 1440 - AR | 15:40:58 | **200** | `a664a1b0ae07edd3-MXP` | `ar` / `rtl` | **الأسئلة الشائعة** | `/faq` | **لا** |
| Mobile 390 - EN | 15:41:01 | **200** | `a664a1c76ee3ed5c-MXP` | `en` / `ltr` | **FAQ** | `/faq` | **لا** |
| Mobile 390 - AR | 15:41:05 | **200** | `a664a1dd98e4ee95-MXP` | `ar` / `rtl` | **الأسئلة الشائعة** | `/faq` | **لا** |

- الرابط ظاهر في كل الحالات، و`landing.nav.faq` غير موجود في نص الصفحة ولا في HTML.
- الخطأ الوحيد في console هو **401 على `/auth/refresh`** (session probe لزائر غير مسجّل) — غير مرتبط بـCZ-016.
- لم تُسجّل اعتمادات أو كوكيز أو PII.

**وجهة الرابط:** `https://www.courtzon.cloud/faq` → **200**، `h1 = Frequently Asked Questions`، لا 404 ولا مفتاح خام.

### 67.4 Regression tests

```text
cd frontend
npx vitest run src/i18n/__tests__/landing-faq-translation.spec.ts src/pages/landing/LandingLayout.faqFooter.test.tsx
```

| Item | Value |
|---|---|
| Test files | **2 passed (2)** |
| Tests | **8 passed (8)** |
| Duration | **4.03s** |
| Exit code | **0** |

- تغطي: تسجيل المفتاح في الـregistry، افتراضي EN/AR، عمل الترجمة بدون قيمة DB، أولوية ترجمة DB على الافتراضي، عرض FAQ بالعربية/الإنجليزية مع `/faq`، غياب المفتاح الخام، وإخفاء الرابط عند عدم نشر صفحة FAQ في CMS.
- كل الاختبارات mocked وبلا DB أو خدمات خارجية.

### 67.5 Classification

- **CZ-016: CLOSED - VERIFIED - DOCUMENTED.**
- العرض صحيح EN/AR على الحجمين، والرابط يعمل، والمفتاح الخام غير موجود، والاختبارات 8/8 PASS، والإصلاح منشور في الصورة الحالية.
- لا تغييرات مطلوبة في source/tests/config/DB/بيانات أعمال.

### 67.6 Next action

لا حاجة لمزيد من تحقق CZ-016. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-017 — Brands page loads logos from third-party `placehold.co`**؛ خارج نطاق هذه المهمة.

---

## 68. CZ-017 - Self-hosted brand logo remediation (2026-12-07)

**Scope:** implementation of the owner-approved Option A (self-hosted brand assets), with future seed definitions updated only. No database writes, seed execution, migrations or business-data changes were performed.

### 68.1 Baseline

| Field | Value |
|---|---|
| Repository / branch | `C:\Users\mniaz\Desktop\CourtZon-V2` / `fix/courtzon-live-phase1` |
| HEAD before change | `ca536a372e61cf074f0b7350d55250cfc873c96d` |
| origin | synchronized, 0/0; no staged changes |
| Working tree before change | 36 entries: 3 modified tracked, 33 untracked |

### 68.2 Root cause

- Brand logos are stored as `brands.logo_url` and rendered directly: `frontend/src/pages/admin/brands/BrandsPage.tsx` passes `logo_url` to `EntityImage`, whose `resolveUploadUrl()` returns any absolute URL unchanged.
- Production seed `database/seeds/001_baseline.sql` created 74 brands with `https://placehold.co/200x80/eee/333?text=...` logos (also present in `database/seed/003_baseline_snapshot.sql`).
- CSP `img-src` in `frontend/security-headers.conf` allowed **any** `https:` origin, so the third-party placeholder request was permitted.
- No code-level fix existed; the blocker was the asset-hosting decision (now resolved to self-hosting).

### 68.3 Implementation

| File | Change |
|---|---|
| `frontend/src/utils/brandLogo.ts` (new) | `resolveBrandLogoSrc()` accepts only `/uploads/...` assets (relative, or absolute on the current origin / configured `VITE_API_URL` host) and returns `''` for prohibited or third-party URLs → deterministic letter fallback, no request. `isProhibitedBrandLogoHost()` uses **exact hostname matching** (`placehold.co`, `www.placehold.co`), so `placehold.co.attacker.example` is not mistaken for the prohibited host (and is rejected separately as non-uploaded). |
| `frontend/src/pages/admin/brands/BrandsPage.tsx` | List logo and form logo preview now use `resolveBrandLogoSrc(...)`. CRUD/API contract unchanged; only the two image sources changed. |
| `frontend/security-headers.conf` | `img-src 'self' data: https: blob:` → `img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org`; no other directive touched. |
| `database/seeds/001_baseline.sql` | 74 brand `logo_url` values: `placehold.co` → `NULL` (future definitions only). |
| `database/seed/003_baseline_snapshot.sql` | Same 74 brand values → `NULL` (future definitions only). |
| `frontend/src/utils/brandLogo.test.ts`, `frontend/src/pages/admin/brands/BrandsPage.placehold.test.tsx`, `frontend/src/security/securityHeaders.test.ts` (new) | Focused regressions. |

- Existing production rows are untouched (no DB writes); the frontend resolver neutralises any stored `placehold.co` URL at render time.
- Product-category and product-image placeholders in other seeds are **out of CZ-017 scope** and were not modified.

### 68.4 CSP image-origin inventory (before → after)

| Origin | Legitimate? | Evidence | Kept in `img-src`? |
|---|---|---|---|
| `'self'` (SPA + `/uploads` proxied by nginx) | نعم | `api-proxy.conf` proxies `/uploads` to backend; uploaded logos/avatars | نعم |
| `data:` | نعم | inline images used by the app | نعم |
| `blob:` | نعم | client-side upload previews | نعم |
| `https://tile.openstreetmap.org` | نعم | `MapLocationPicker.tsx:72` Leaflet tiles | نعم |
| `https://*.tile.openstreetmap.org` | نعم | `OrganisationForm.tsx:1465`, `BranchListPage.tsx:828` (a/b/c subdomains) | نعم |
| `https:` (wildcard) | لا | سمح بأي مضيف خارجي، بما فيه placehold.co | **أُزيل** |
| Paymob / Google Maps | نعم | إطارات وليست صوراً (frame-src/connect-src) | غير متأثر |

- لا توجد صور خارجية مشروعة أخرى في كود الواجهة (لا `<img src="https://...">` ثابت).
- CSP الخلفية في `backend/src/app.ts` تخص استجابات API/docs ولا تحكم صفحة Brands؛ لم تُغيَّر.

### 68.5 Focused tests

```text
cd frontend
npx vitest run src/utils/brandLogo.test.ts src/pages/admin/brands/BrandsPage.placehold.test.tsx src/security/securityHeaders.test.ts
```

| Item | Value |
|---|---|
| Test files | **3 passed (3)** |
| Tests | **14 passed (14)** |
| Duration | **3.98s** |
| Exit code | **0** |

التغطية: حفظ `/uploads` المحلي، رفض `placehold.co` و`www.placehold.co`، عدم الخلط مع `placehold.co.attacker.example`، رفض المضيفات الخارجية و`/uploads` على مضيف أجنبي، الروابط المشوّهة، ظهور fallback محلي (حرف) بدل طلب الشبكة، بقاء صفوف CRUD، وCSP: لا `https:` عام، لا placehold، الاحتفاظ بـ`'self' data: blob:` وبلاطات OSM، وعدم إضعاف أي توجيه آخر.

### 68.6 Build

```text
cd frontend
npm run build
```

- **Exit code 0**، `built in 7.73s`، PWA precache 669 entries، بلا أخطاء TypeScript.
- الحزمة `BrandsPage-CBw_Z-u7.js` تحتوي سلسلة `placehold.co` مرتين **كمقارنة حظر فقط** (deny-list)، ولا يوجد مسار عرض يُصدرها كمصدر صورة (مثبت بالاختبارات + CSP يمنعها).

### 68.7 Future seeds (NOT executed)

- عُدِّلت تعريفات البذور المستقبلية فقط (74 صفاً في كل ملف) إلى `logo_url = NULL`؛ قاعدة البيانات لم تُلمس.
- **لم** يُشغَّل أي seed أو migration أو backfill، ولم تُحدَّث أي سجلات قائمة.

### 68.8 Classification

- **PARTIALLY VERIFIED - FIX DEPLOYED; LIVE QA PENDING.**
- التنفيذ والاختبارات والبناء مكتملة، لكن معيار «No uncontrolled third-party request» على Live يحتاج فتح `/admin/brands` بجلسة `platform.admin` والتحقق من الشبكة (لا توجد جلسة مصرَّح بها في هذه المهمة، وإنشاء هوية QA غير مصرَّح).
- CZ-017 **لم يُغلق**.

### 68.9 Next action

تفويض منفصل لإنشاء هوية QA مؤقتة بدور `platform.admin`، ثم فتح `/admin/brands` والتقاط الشبكة للتأكد من عدم وجود طلب إلى `placehold.co` وأن الشعارات/الـfallback تُعرض، والتحقق من ترويسة CSP الفعلية، ثم إغلاق CZ-017 وتوثيقه.

---

## 69. CZ-034 - Security negative-path test coverage (2026-12-07)

**Scope:** execution of the targeted negative-path suites and addition of one focused login-lockout HTTP test. No production code was changed; no database, Redis, external network, Docker, deployment or Live operation was involved.

### 69.1 Canonical issue

- CZ-034 · Plan §13 · B5 (residual), S2, Security / Testing.
- Finding: webhook HMAC negative path, upload magic-byte, headers/CORS, brute-force and rate-limit behaviour lacked dedicated negative coverage.
- Acceptance criteria: **All listed tests PASS; commit**.

### 69.2 Phase A — targeted suites (8 files)

```text
cd backend
npx vitest run src/shared/services/gateway/__tests__/paymob-webhook-hmac.spec.ts \
  src/modules/payment/__tests__/payment-webhook-controller.spec.ts \
  src/modules/payment/__tests__/webhook-signature-handling.spec.ts \
  src/modules/upload/__tests__/upload-magic-bytes.spec.ts \
  src/tests/security-headers-cors.spec.ts \
  src/modules/brute-force/__tests__/brute-force.service.spec.ts \
  src/config/__tests__/rate-limit-policy.spec.ts \
  src/modules/auth/__tests__/auth-route-rate-limit.spec.ts
```

| File | Passed | Failed | Skipped |
|---|---:|---:|---:|
| `paymob-webhook-hmac.spec.ts` | 55 | 0 | 0 |
| `payment-webhook-controller.spec.ts` | 11 | 0 | 0 |
| `webhook-signature-handling.spec.ts` | 3 | 0 | 0 |
| `upload-magic-bytes.spec.ts` | 26 | 0 | 0 |
| `security-headers-cors.spec.ts` | 6 | 0 | 0 |
| `brute-force.service.spec.ts` | 12 | 0 | 0 |
| `rate-limit-policy.spec.ts` | 13 | 0 | 0 |
| `auth-route-rate-limit.spec.ts` | 8 | 0 | 0 |
| **Total** | **134** | **0** | **0** |

- Test Files: **8 passed (8)**، Duration **3.92s**، Exit code **0**، بدأت 21:50:42.
- كل الأجنحة unit/mocked: لا MySQL، لا Redis حقيقي، لا شبكة خارجية، لا Docker.

### 69.3 Phase B — login lockout HTTP 429 (G5)

**ملف جديد (اختبار فقط):** `backend/src/modules/auth/__tests__/login-lockout.http.spec.ts`

- يشغّل `authRoutes` الحقيقي و`loginHandler` الحقيقي عبر Fastify `inject` على `POST /auth/login`.
- يثبت: **429**، العقد `{ error: 'TOO_MANY_ATTEMPTS', message: 'Account temporarily locked. Try again in 30 minutes.' }`، فحص القفل قبل المصادقة، **عدم استدعاء** `authService.login`، وحدث تدقيق `USER.LOGIN_FAILED` بسبب `account_locked`.
- كل التبعيات mocked (auth service، brute-force، audit)؛ لا DB/Redis/شبكة.

| Run | Command | Result |
|---|---|---|
| standalone | `npx vitest run src/modules/auth/__tests__/login-lockout.http.spec.ts` | 1 file / **1 test PASS**، 1.41s، exit 0 |
| regression group | `npx vitest run src/modules/brute-force/__tests__/brute-force.service.spec.ts src/modules/auth/__tests__/auth-route-rate-limit.spec.ts src/modules/auth/__tests__/login-lockout.http.spec.ts` | 3 files / **21 tests PASS**، 2.24s، exit 0 |

- **التشغيلان منفصلان ولم يُدمجا في تشغيل واحد.**
- مجموع الأدلة: **9 ملفات اختبار** و**155 تنفيذ اختبار ناجح** موزعة على تشغيلات Phase A وPhase B.
- لم يُشغَّل full suite أو integration أو E2E.

### 69.4 Classification

- **CZ-034: CLOSED - VERIFIED (negative-path tests PASS).**
- HMAC negative (gateway/controller/service)، upload magic-byte، headers/CORS، brute-force service، login lockout 429، وrate-limit: كلها PASS.
- لا تغيير في كود الإنتاج؛ الإضافة الوحيدة هي ملف الاختبار.
- الـcommit المرتبط: `test(security): close CZ-034 negative-path coverage` (محلي؛ لم يُدفع).

### 69.5 Next action

بانتظار اعتماد المالك لدفع الـcommit إلى `origin/fix/courtzon-live-phase1` (غير مصرَّح به بعد).

---

## 70. CZ-031 - Dependency audit acceptance (2026-12-07)

**Scope:** acceptance audit of the dependency vulnerability state and closure of CZ-031. No dependency upgrades, manifest/lockfile changes, production code changes, Docker rebuilds or deployments were performed.

### 70.1 Canonical issue

- CZ-031 · Plan §13, S2, Dependencies / Security.
- Historical finding: 35 high-severity vulnerable package entries (19 backend + 16 frontend) at the initial audit.
- Acceptance criteria: **Zero high entries; test PASS; commit**.

### 70.2 Acceptance audit (2026-12-07)

| Scope | Command | Exit | Result |
|---|---|---:|---|
| Backend production | `npm audit --audit-level=high --omit=dev` | **0** | **0 vulnerabilities** |
| Backend full | `npm audit --audit-level=high` | **0** | **8 moderate، 0 high، 0 critical** |
| Frontend production | `npm audit --audit-level=high --omit=dev` | **0** | **0 vulnerabilities** |
| Frontend full | `npm audit --audit-level=high` | **0** | **18 vulnerabilities: 16 moderate + 2 low، 0 high، 0 critical** |

- لا أخطاء شبكة/registry؛ الأوامر الأربعة أكملت بنجاح.
- `--audit-level=high` يعتبر الفحص ناجحاً رغم وجود moderate/low، وهو ما يطابق معيار CZ-031.
- **لا توجد أي ثغرة high أو critical في أي نطاق.**

### 70.3 تفصيل النتائج

- **Backend full (8 حزم، كلها moderate):** `testcontainers` (مباشرة، dev)، `archiver`, `archiver-utils`, `dockerode`, `glob`, `minimatch`, `uuid`, `zip-stream` — جميعها ضمن سلسلة Testcontainers (dev/test) وليست في الإنتاج. 5 Advisories فريدة.
- **Frontend full (18 حزمة: 16 moderate + 2 low):** `vitest`/`@vitest/mocker`، سلسلة `eslint`/`typescript-eslint`، `terser`، `postcss-selector-parser`، `serialize-javascript` (low)، `@babel/core` (low)، و`glob`/`minimatch`/`workbox-build` عبر `vite-plugin-pwa` — كلها dev/build-time. 12 Advisories فريدة.
- **الإنتاج (backend + frontend): 0 ثغرات.**

**طريقة العدّ:** `npm audit` يعدّ الحزم المصابة؛ Advisories تُعدّ من `via` بشكل منفصل. الإجمالي الفريد عبر المشروعين = **24 حزمة** (8 backend + 18 frontend − 2 مشتركة: `glob`, `minimatch`).

### 70.4 Regression evidence

```text
cd backend
npx vitest run src/config/__tests__/rate-limit-policy.spec.ts
```

| Item | Value |
|---|---|
| Test files | 1 passed (1) |
| Tests | **13 passed (13)** |
| Duration | 1.21s |
| Exit code | **0** |

- الاختبار يستورد `fastify` و`@fastify/rate-limit` فعلياً، لذا يثبت أن شجرة التبعيات المثبتة سليمة للتحميل والتشغيل، وهو أصغر فحص انحدار ذي صلة.
- **لم تُعدَّل** أي تبعية أو ملف قفل في هذه المهمة، لذا لا يوجد انحدار محتمل من التغيير نفسه.
- الأدلة السابقة تبقى صالحة ومرجعية: Phase 2 (frontend 1356/1356، backend build PASS + focused 20/20).

### 70.5 Classification

- **CZ-031: CLOSED - VERIFIED (zero high entries).**
- المعيار «Zero high entries» متحقق في الإنتاج والشجرة الكاملة لكلا المشروعين.
- الثغرات المتبقية moderate/low كلها **تطوير/بناء** وليست إنتاجية.
- لم تُنفَّذ أي ترقية حزم؛ لا تغيير في `package.json` أو ملفات القفل.

### 70.6 Next action

لا حاجة لمزيد من تحقق CZ-031. المرشح التالي، بانتظار تفويض منفصل، هو **CZ-035 — DB root user / `trustProxy` misconfiguration**؛ خارج نطاق هذه المهمة.

---

## 71. CZ-042 - Frontend TypeScript CI gate no-op (2026-12-11, LOCAL ONLY)

**Scope:** CZ-042 remediation only (authorized A1-A4). CI/type-gate configuration, one new static regression test, one documentation record. No application/runtime code change, no dependency change, no commit, no push, no Docker, no database, no Live/Hostinger/Coolify/Paymob, no CZ-035-B work.

### 71.1 Root cause (confirmed in the current tree)

`frontend/tsconfig.json` is solution-style: `"files": []` plus `references` to `./tsconfig.app.json` and `./tsconfig.node.json`. `tsc --noEmit` against that file compiles **zero** source files and still exits 0, so two CI steps reported a green TypeScript check while typechecking nothing:

| File | Previously | Correct command |
|---|---|---|
| `.github/workflows/lint.yml` (`lint-frontend`) | `npx tsc --noEmit` | `npm run typecheck` |
| `.github/workflows/security-scan.yml` (`lint`, matrix leg) | `npx tsc --noEmit` (shared by both legs) | guarded `npm run typecheck` (frontend) / `npx tsc --noEmit` (backend) |

`ci.yml` was already effective: its lint job runs `npm run build --if-present`, and the frontend build script starts with `tsc -b`.

### 71.2 Changes (exact)

| File | Change |
|---|---|
| `frontend/package.json` | Added `"typecheck": "tsc -b --pretty false"` (existing scripts and dependencies untouched) |
| `.github/workflows/lint.yml` | Frontend job step `npx tsc --noEmit` -> `npm run typecheck`; backend job unchanged |
| `.github/workflows/security-scan.yml` | Matrix leg split into two guarded steps: `npx tsc --noEmit` for `matrix.dir == 'backend'`, `npm run typecheck` for `matrix.dir == 'frontend'`; no fallback logic |
| `scripts/tests/ci-typecheck-contract.test.mjs` | NEW static regression test (5 tests) |
| `docs/release/COURTZON_RELEASE_PROGRESS.md`; charter CZ-042 row | This record |

### 71.3 Executed evidence (exact commands and exit codes)

| # | Command | Exit | Result |
|---|---|---:|---|
| 1 | `cd frontend && npm run typecheck` (= `tsc -b --pretty false`) | **0** | PASS - real project-reference check on the current tree |
| 2 | `node --test scripts/tests/ci-typecheck-contract.test.mjs` | **0** | PASS - 5 tests / 5 passed / 0 failed |
| 3 | `node scripts/ci-validate.js` | **0** | PASS - 0 errors, 1 warning (`AppLayout may need cz-pb-safe on main`, unchanged) |
| 4 | `git diff --check` | **0** | PASS |
| 5 | `cd frontend && npm run build` | **NOT RUN** | Emits `dist/` and build artifacts; outside the authorized A1-A4 scope. The type-check half (`tsc -b`) is covered by row 1. |

### 71.4 Negative verification (fixture outside the repository, removed afterwards)

A temporary solution-style project containing a deliberate type error (`export const bad: number = "not-a-number";`) was created under `%TEMP%` and deleted after the runs:

| # | Command | Exit | Result |
|---|---|---:|---|
| 1 | `tsc -p <tmp>/solution/tsconfig.json --noEmit` (the OLD shape) | **0** | **Proves the no-op**: a real type error is not detected |
| 2 | `tsc -b <tmp>/solution --pretty false` (the FIXED shape) | **1** | `error TS2322: Type 'string' is not assignable to type 'number'` |
| 3 | `tsc -b <tmp>/solution` after correcting the fixture source | **0** | Control: a valid project builds cleanly |

The fixture was deleted and its removal verified. No tracked source file was edited for the negative test.

### 71.5 Classification

- **CZ-042: CLOSED - VERIFIED (LOCAL).** Acceptance criteria 1-7, 9 and 10 pass with executed commands and recorded exit codes; criterion 8 (frontend build) is **NOT RUN** because it emits build artifacts outside the authorized scope, while the type-check half was executed and passed.
- Commit/push: **NOT RUN** (not authorized). The charter row's "commit" closure item therefore remains outstanding by policy, and the row is recorded as local-only.
- Phase/percentage effect: **none** - no checklist item changes state; overall remains 56/100 (56 %) and Phase 7 remains 1/10.

### 71.6 Next action

Await owner authorization for commit/push. No other issue was opened, closed or advanced by this operation.

---

## 72. B38 / B39 payment reliability remediation (2026-12-11, LOCAL ONLY)

**Scope:** B38 and B39 only. Code + focused unit tests + this record. No schema/migration/seed change, no database connection or write, no payment-provider request, no Docker, no Git mutation, no Live/Coolify. No other issue was opened, closed or advanced.

### 72.1 B38 - duplicate payment window: NOT CONFIRMED in the current implementation

The 2026-10-27/28 records (Phase 5 §5N/§5P) state that the gateway is called before the local row exists and that `special_reference` uses `Date.now()`. **That code no longer exists.** The defect was remediated later under B38-R2-F1/F2, B38-R3-A/B/C:

| Property | Current implementation | Evidence |
|---|---|---|
| Local row before provider | `chargeByGateway()` refuses a charge without a key and delegates to `initiateReservedGatewayOperation()` -> `reserveGatewayOperation()` (single committed INSERT) -> `executeReservedGatewayOperation()` (provider call) | `payment.service.ts` 278-306, 320-388 |
| Atomic same-key gate | `payment_transactions.uk_idempotency_key` via `reservePayment()`; duplicate INSERT returns the existing row | `payment.repository.ts` 362-384, 241-280 |
| One reference, one initiation | reference-scoped lock + `referenceDuplicateError()` rejects a different key for the same reference | `payment.repository.ts` 372-384 |
| Stable provider reference | `special_reference = `${referenceType}_${idempotencyKey}`` when a key is supplied (legacy timestamped form only for keyless callers, which are now rejected) | `paymob-gateway.ts` 83-98 |
| Unknown outcome not final | gateway throw / unknown / local-persistence failure -> `markGatewayUncertain()` (row stays `processing`, retry returns in-progress) | `payment.service.ts` 418-470, 508-542 |
| No false success | `markGatewayInitiated()` only accepts `created`/`processing`; `paid` is written solely by the outcome path | `payment.repository.ts` 391-409 |

Existing regression coverage (executed in this task, all green): `gateway-failure-idempotency.spec.ts` (19 cases incl. "two concurrent same-key charges reach the gateway exactly once", "unknown outcome kept processing", "a paid idempotency key returns the existing payment"), `reference-duplicate-guard.spec.ts` (14 cases A-M incl. "concurrent different keys for one reference create ONE intention and ONE gateway call"), `keyless-gateway-safety.spec.ts` (key required at the API and service boundary, reserve-before-provider), `paymob-reference-stability.spec.ts` (same key -> same merchant reference), `reference-lock-lifecycle.spec.ts`, `payment-outcome-safety.spec.ts`.

**No B38 code change was made** (the instruction forbids manufacturing a fix for a defect that is no longer present).

Status: **B38 PARTIAL - LOCAL VERIFIED (already remediated in code).** Not provider-verified.

### 72.2 B39 - replay key stored before processing: CONFIRMED and FIXED

Confirmed defect (pre-fix `payment.service.ts` 658-674):

1. `redis.set('webhook:processed:<id>', '1', 'EX', 86400)` ran **before** any payment lookup or status update. Any processing failure, crash, or even a `pending`/`ignored` delivery therefore left a 24h marker, and the provider's retry was answered `duplicate (replay protected)` and never processed.
2. On a Redis error the handler logged "Replay protection unavailable - processing webhook anyway", i.e. deduplication was silently skipped rather than relying on a stated durable guarantee.

Fix (`payment.service.ts`):

| Change | Line |
|---|---|
| Marker is only **read** before processing; a present marker still answers duplicate | 664-676 |
| Redis failure logs `code: 'WEBHOOK_REPLAY_DEGRADED'` and states that processing continues on the durable payment-status guard (no silent bypass) | 677-681 |
| `markWebhookProcessed()` writes `done` with the existing 24h TTL / key format, **after** the outcome is applied, best effort (`code: 'WEBHOOK_REPLAY_MARK_FAILED'` on failure) | 898-917 |
| Terminal outcome paths call it: cancelled/expired | 873 |
| Terminal outcome paths call it: paid/failed | 893 |
| `ignored` (still pending) and `ambiguous correlation` returns deliberately do **not** mark, so a later meaningful delivery for the same id is processed | unchanged returns at 727/745/783/808 |

Durable guarantee (authority): `_processPaymentOutcome()` skips final states and applies the transition through a conditional `markOutcome()` UPDATE inside the row-locked transaction, emitting `payment:succeeded` / `payment:failed-event` only when `affectedRows > 0`. Legacy `'1'` markers remain valid, so the key format is backward compatible.

Regression tests:

| Spec | Cases |
|---|---|
| `webhook-replay-ordering.spec.ts` (rewritten; it was a P5-03 characterization of the defect) | 5 |
| `webhook-replay-durability.spec.ts` (new) | 5 |

Covered: no marker before processing; processing failure leaves no marker and the retry is processed; legacy `'1'` and new `'done'` markers both answer duplicate; Redis unavailable still processes without storing a marker; terminal outcome writes the 24h marker; a pending delivery writes nothing so the later success is processed; an already-final payment is not re-applied but is marked; a Redis write failure never fails an applied webhook.

Status: **B39 PARTIAL - LOCAL VERIFIED.** Remaining evidence: real Redis runtime behaviour (outage/timeout), database-level concurrency (two live deliveries racing on the row lock), and actual provider retry delivery. **No payment-provider behaviour is claimed.**

### 72.3 Reconciliation of stale statements

- §5N (2026-10-27) and §5P (2026-10-28) say B38/B39 "remain open / no fix". Those statements are historical: B38 was fixed later in code (B38-R2/R3, evidence above) and B39 is fixed now. They are retained as history and superseded by this section.
- No phase status, completion percentage (56/100), or acceptance gate changed. Phase 5 remains **9/10, acceptance NOT MET**; B38/B39 are reliability defects, not acceptance waivers.

### 72.4 Closure criteria

- **B38:** closed only with (a) provider-side proof that one merchant reference cannot produce two accepted charges (Sandbox, separately authorized), and (b) a DB-backed concurrency run. Local code evidence exists; neither provider nor DB runtime evidence was produced here.
- **B39:** closed only with (a) a real-Redis run proving marker-after-apply and retry acceptance, and (b) an integration run proving a duplicate delivery cannot double-apply under the row lock. Unit evidence only at this time.

## 73. Automated Paymob outbound isolation and local backend release — Rounds 2.10J–2.10R (2026-12-13, LOCAL ONLY)

**Scope.** Automated Paymob outbound isolation (2.10J), independent source audit (2.10K), payment-safe booking expiry (2.10L), saga-compensation payment safety (2.10M), consolidated release audit (2.10N), controlled 17-file staging (2.10O), commit/push (2.10P), and the local backend image/container release with the isolation flag enabled (2.10Q).

**Classification.** **LOCAL PASS** for the implementation rounds and for the local backend release. **LIVE ACCEPTANCE IS NOT CLAIMED.** Phase 5 remains **9/10 — acceptance NOT MET**; Phase 6 remains **5/10 (50 %)**; Phases 9–10 remain **TODO (gated)**; overall completion remains **56 %**. No dashboard row, phase state, percentage or acceptance gate is changed by this record.

### 73.1 Release baseline and commit

| Item | Value |
|---|---|
| Branch | `fix/courtzon-live-phase1` |
| Pre-commit HEAD | `9d93aecb0c5752ebbc2271827efcf446b6bebf53` |
| Release commit | `1359e1f579baf6ed67f576db3b7059828000e0ee` |
| Commit message | `fix(payment): isolate automated Paymob outbound operations` |
| Commit scope | exactly **17 files** (7 added, 10 modified); **+1414 / −31** |
| Staged at release | exactly the 17 approved paths; no other path |
| Preserved working tree | **185** pre-existing unrelated entries (106 tracked modifications + 79 untracked) — unchanged |
| Push | `9d93aecb..1359e1f5` → `origin/fix/courtzon-live-phase1`; local HEAD = remote HEAD |

### 73.2 Round record

| Round | Outcome | Verified evidence |
|---|---|---|
| 2.10J | Automated Paymob outbound isolation implemented | Single flag helper (`COURTZON_DISABLE_AUTOMATED_PAYMOB_OUTBOUND`, literal `'1'` only); execution-time guards in sync/expire workers and per-row callbacks before every `getTransactionStatus`; scheduler does not register new sync/expire repeat jobs; saga suppression and pre-cancel compensation guard. 6 focused spec files / 62 tests PASS; payment module 39 files / 506 tests PASS; `tsc` 0. |
| 2.10K | Independent read-only audit | Verdict **CONDITIONALLY READY**; identified H1 (paid `pending_payment` booking could be expired while provider polling is suppressed). |
| 2.10L | Payment-safe booking expiry | `pending_payment` expiry deferred at the worker boundary (count-only read; no state, slot, event or financial mutation). 2 files; 93 tests across 8 focused files PASS (incl. 16 new); `tsc` 0. |
| 2.10M | Saga compensation payment safety | Card/gateway and ambiguous methods deferred **before** `CancelBooking`; local wallet/COD only when positively identified and no captured gateway payment; in-request saga compensation propagates the guard. 6 affected files (3 new, 3 shared); 121 tests across 11 files + 31 scheduling regression tests PASS; `tsc` 0. |
| 2.10N | Consolidated readiness audit | 17 unique round files confirmed pure (no mixed unrelated work); 185 entries preserved; verdict **CONDITIONALLY READY** with code-release vs activation separation. |
| 2.10O | Controlled staging | Exactly 17 approved paths staged; 185 entries unstaged/untouched; `git diff --cached --check` clean. |
| 2.10P | Commit + push | Commit `1359e1f5` (parent `9d93aecb`), 17 files; push to `origin/fix/courtzon-live-phase1` succeeded; remote verified via `ls-remote`. |
| 2.10Q | Local backend release | Flag enabled in root `.env` (one appended assignment = `1`; file otherwise byte-identical; `.env` is git-ignored). Backend image built **only** from a `git archive` of `1359e1f5`; image `sha256:c81e765ce04cb4efbb219ec6055694207700fc0c95de356f579bb4e1d8d52eef`; container `d219b519b32f034b269dc07fd9086f3c669fbdc4c5bfb497df51354c68fb7198`; `healthy`; `/health` 200 and `/health/ready` 200. |

### 73.3 Verified implementation invariants (source, at `1359e1f5`)

- **Flag:** the literal `'1'` is the only disabling value; missing/`0`/`true`/`01` preserve normal behaviour; the helper is the only reader of the variable. Manual endpoints (`/payments/sync`, `/payments/expire`, `/payments/recover`, `/payments/confirm`, refund/charge) and inbound webhooks are unchanged.
- **Scheduler:** while disabled, `sync_pending_payments` and `expire_stale_payments` repeat schedules are not registered; pre-existing BullMQ repeat jobs are stopped **inside** the handler before any provider request.
- **Booking expiry:** while disabled, expired `pending_payment` rows are counted only and **not** transitioned; no `ExpireBooking`, no `booking:expired`, no slot release, no financial mutation. Normal expiry resumes when the flag is removed, with no data change required.
- **Saga compensation:** R1 local session cleanup is independent of the flag; R2/R3 and the in-request saga compensation pass the suppression option; card/gateway and missing/unknown/inconsistent payment methods are deferred **before** `CancelBooking` and before any refund/accounting effect; deferred results are never counted as compensated/reconciled and remain recoverable after disabling.
- **No bypass:** `scheduling-booking.service` (the automated in-request compensation path that bypasses `saga_repair`) was included in the guard.

### 73.4 Test evidence (executed; totals are execution counts and not additive)

| Round | Executed | Result |
|---|---|---|
| 2.10J | 6 focused spec files / 62 tests; full payment test directory 39 files / 506 tests | PASS; `tsc` 0 |
| 2.10L | 8 focused spec files / 93 tests | PASS; `tsc` 0 |
| 2.10M | 11 focused spec files / 121 tests; 3 scheduling regression specs / 31 tests | PASS; `tsc` 0 |

Limitations: behavioural unit tests with mocked dependencies; two specs are source-level contracts (scheduler registration, saga option propagation) and are **not** BullMQ/Redis integration tests. MySQL/Redis integration suites (`saga-repair.integration`, `coach-booking-financial.integration`, `scheduling.integration`, `booking-card-payment.integration`, `paymob-intention-correlation.integration`) and all live Paymob tests are **NOT RUN**.

### 73.5 Local release evidence (2.10Q, LOCAL ONLY)

| Check | Result |
|---|---|
| Build context | `git archive` of commit `1359e1f5` only (isolated, outside the working tree); no `.env`/secrets in context; all tracked build inputs present |
| Image provenance | build history records `SOURCE_COMMIT=1359e1f5…`; image-baked `/app/git-commit.txt` = `1359e1f579baf6ed67f576db3b7059828000e0ee`; build-time `2026-12-13T10:55:39Z` |
| Compose resolution | `COURTZON_DISABLE_AUTOMATED_PAYMOB_OUTBOUND=1`, `COURTZON_SKIP_STARTUP_DB_SYNC=1`, `CZ_REQUIRE_FILE_SECRETS=0`; no Compose change required |
| Container | `d219b519b32f…` running `healthy`; port `127.0.0.1:3000→3000` |
| Startup DB writes | entrypoint logged `COURTZON_SKIP_STARTUP_DB_SYNC=1 - skipping all startup database synchronization`; no migration/seed/sync lines |
| Outbound isolation | startup: `Automated Paymob outbound disabled — sync/expire repeat schedules not registered`; a pre-existing repeat expiry job logged `code: AUTOMATED_PAYMOB_OUTBOUND_DISABLED` and skipped; booking-expiry logged `PENDING_PAYMENT_EXPIRY_DEFERRED`; no payment-batch start, no `PAYMENT PATH`, no Paymob URL/error lines |
| Preserved services | MySQL `e941b1ba8fa8` and Redis `05668ba10d91` container IDs unchanged; only backend recreated (`--no-deps`) |
| Evidence limitation | no network-level capture: absence of outbound HTTP is inferred from the guards and logs, not proven by packet/proxy evidence |

### 73.6 Open risks — RETAINED, NOT RESOLVED

The following remain open with their existing severity, owner and closure criteria; this record does not downgrade or close them.

| # | Risk | Severity / status | Evidence | Closure criteria |
|---|---|---|---|---|
| 1 | Paymob Hosted Checkout historical **403** / public-key account-integration compatibility | **BLOCKER — BLOCKED** | §47–§49; Phase 5 P5-05 and Phase 6 P6-06 (C1/C2 `BLOCKED / NOT RUN`) | Authorized Sandbox checkout accepted by the configured public key; C1/C2 PASS |
| 2 | Live Paymob verification and normal payment UAT | **HIGH — NOT RUN** | No live provider evidence in 2.10J–2.10Q | Authorized live/Sandbox end-to-end payment with receipt + reconciliation evidence |
| 3 | Deferred `pending_payment` operational impact (court-slot retention) | **MEDIUM — OPEN** | §73.3 expiry rule; local log `PENDING_PAYMENT_EXPIRY_DEFERRED` | Monitoring of deferred count; bounded disable window; documented drain after disabling |
| 4 | Deferred saga compensation + R2/R3 `LIMIT 100` backlog | **MEDIUM — OPEN** | `saga-repair.worker.ts` batch limit; §73.3 | Monitor `deferredCompensations`; pagination/backoff only with separate authorization; drain after disabling |
| 5 | No direct network-level proof of zero outbound Paymob requests | **MEDIUM — evidence limitation** | §73.5 limitation | Egress capture (proxy/packet) or provider-side request log covering the full disabled window |
| 6 | Previously documented Live blockers / acceptance criteria not satisfied by 2.10Q | **UNCHANGED** | Phase dashboard; §47–§49 | As recorded per item |

### 73.7 Non-claims and boundaries

- This is a **local** release: root `.env` (git-ignored) has the isolation flag enabled; the backend image/container were rebuilt/recreated locally only.
- No Live deployment, no Coolify action, no production configuration change.
- No database/migration/seeder change; no direct MySQL/Redis operation; no Paymob API call; no payment/refund/webhook test.
- `docker-compose.yml` was not modified; the image was produced from an isolated archive of `1359e1f5`, not from the 185-entry working tree.
- Deferred results from 2.10L/2.10M are fail-safe deferrals, **not** completed or reconciled outcomes.

### 73.8 Next action

Next plan-aligned work remains: Phase 5 P5-05 external Sandbox closure (C1/C2) and Phase 6 P6-06 C1/C2, both still **BLOCKED / NOT RUN**; the local isolation flag is an operational safety measure, not acceptance evidence. Run the DB/Redis integration suites and an authorized live payment verification before any Live release decision.

---

## 74. CZ-035 - least-privilege DB identities and trustProxy hardening (2026-12-14, PRODUCTION ONLY)

**Scope:** closure of CZ-035 (Plan section 13, S2: DB root user; `setup-db-users.sql` unused; `trustProxy: true` with IP rate limiting), executed against the Production Coolify stack only. No schema/migration/seed change, no destructive database operation, no Paymob/live payment call and no secret value is recorded here.

### 74.1 Root cause and implementation

- Production ran the backend as `DB_USER=root` and `backend/src/app.ts` hardcoded `trustProxy: true`, so any peer able to reach port 3000 could spoof `X-Forwarded-For` and rotate the IP rate-limit bucket.
- Provisioned four least-privilege MySQL accounts in Production with unique random passwords stored root-only: `courtzon_app` (`SELECT, INSERT, UPDATE, DELETE` on `courtzon_v3.*`), `courtzon_migration` (DML + DDL/routines/triggers/events/views on `courtzon_v3.*`), `courtzon_readonly` (`SELECT, SHOW VIEW` on `courtzon_v3.*`; password stored only under `/etc/courtzon/secrets/readonly`, not mounted into any container) and the existing `courtzon_backup` grants preserved unchanged. All three new accounts use `REQUIRE SSL`.
- Added file-secret support for `DB_MIGRATION_PASSWORD` (`db_migration_password`): loader key map, direct-secret rejection, descriptor handoff/close lists, `mysql-credentials.sh` managed list, preflight, Compose optional env contract and docs. `DB_MIGRATION_USER=courtzon_migration` and `DB_MIGRATION_PASSWORD_FILE=/run/secrets/db_migration_password` are set only for the migration path; `backend/scripts/migrate.js` and `scripts/migrate.sh` select that identity when configured while keeping the local fallback. The entrypoint unsets `DB_MIGRATION_USER`, `DB_MIGRATION_PASSWORD`, `DB_MIGRATION_PASSWORD_FILE` and any migration descriptor before starting the application server; schema bootstrap/provenance stamping in the entrypoint use the migration account.
- Replaced the hardcoded `trustProxy: true` with `backend/src/config/trust-proxy.ts`: default/`false`/`0` trust nothing; `true` throws; invalid IP/CIDR/named-range tokens throw; numeric hop-only trust maps to Fastify 5's fail-closed `false`; Production sets `TRUST_PROXY=172.16.2.0/24` (the internal Coolify Docker network containing Traefik `172.16.2.2` and frontend `172.16.2.6`), never `true`.
- Reconciled `backend/scripts/setup-db-users.sql` and `database/scripts/setup-db-users.sql` as identical copies, and updated `.env.example`, `backend/.env.example`, `deployment/env/.env.example`, `docker-compose.yml`, `docs/deployment/coolify-deployment-runbook.md`, `docs/database/database_guide.md` and `docs/database/backup_recovery.md`.
- Implementation commit: `65bdfc1a5a3efdb13a6ad03cc455c408b75c8ba7` (29 files). Follow-up test-mock commit: `297024b924f65ffbfed4c30878e2c299b6e5bdee` (2 test files; no runtime change).

### 74.2 Production deployment and live evidence

| Item | Result |
|---|---|
| Coolify deployment | **PASS** - deployment `1528`, UUID `7cdee7b01478de15aae124fa`, commit `65bdfc1a5a3efdb13a6ad03cc455c408b75c8ba7`, finished 2026-12-14T21:01:21Z |
| Images/containers | **PASS** - backend/frontend/mysql tags `k10fyzmeoemrg9agnrr90zfk_*:65bdfc1a5a3efdb13a6ad03cc455c408b75c8ba7`; all four containers `healthy` |
| Live health | **PASS** - `http://127.0.0.1:3000/health` 200, `/health/ready` 200, `/health/database` 200 (`tables:333`), `/health/live` 200; `https://api.courtzon.cloud/health` 200, `/health/version` 200 (`{"status":"ok"}`), `https://www.courtzon.cloud/` 200 |
| App DB identity | **PASS** - Production processlist shows all pooled connections as `courtzon_app@172.16.2.5`; `SHOW GRANTS` is USAGE + `SELECT, INSERT, UPDATE, DELETE` on `courtzon_v3.*`; `CREATE TABLE` denied (`ERROR 1142`); plaintext connection denied (`REQUIRE SSL`) |
| Migration DB identity | **PASS** - `with-file-secrets.sh node /app/scripts/migrate.js --status` exit 0, 218 migration files, 0 pending entries, no failed entries; `--check-secrets-only` prints `SECRET_MODE_OK`; temporary-table DDL succeeded; connection is not persistent in the app pool |
| Read-only DB identity | **PASS** - login with `--ssl-mode=REQUIRED` succeeds and returns `courtzon_readonly@%`; grants are USAGE + `SELECT, SHOW VIEW`; `DELETE ... WHERE 1=0` denied (`command denied ... for table 'countries'`) |
| Backup regression | **PASS** - `courtzon_backup` grants unchanged (`PROCESS, SHOW_ROUTINE` global; `SELECT, LOCK TABLES, SHOW VIEW, EVENT, TRIGGER` on `courtzon_v3.*`); backup artifacts and lock directory retained; `migration.log` SHA-256 unchanged `ce435acf747810584d63c9cb8606937c66b36d5de579201ec58d6560c60578e6` |
| Schema/data preservation | **PASS** - 333 base tables, 19 triggers, 2 routines (unchanged); no schema/migration/seed change |
| App process isolation | **PASS** - actual `node dist/server.js` process (PID 6, appuser): `DB_MIGRATION_*` env count 0, `CZ_SECRET_FD_*` env count 0, no open fd pointing at `/run/secrets`, runtime `DB_USER=courtzon_app`, `TRUST_PROXY=172.16.2.0/24` |
| Direct spoof rejection | **PASS** - request to backend loopback with `X-Forwarded-For: 203.0.113.77` logged `remoteAddress: "127.0.0.1"` (socket address, not spoof) |
| Rate-limit keying | **PASS** - three loopback requests to `/public/countries` with rotated spoofed XFF values all keyed to the same bucket: `remaining=599, 598, 597` (`limit=600`) |
| Public proxy chain | **PASS** - public request with injected `X-Forwarded-For: 203.0.113.88` was not reflected; backend saw the trusted Traefik hop then the Cloudflare edge address (`104.23.122.57`), and `api.courtzon.cloud/health/live` returned 200 |
| Logs | **PASS** - zero DB permission-denied errors in backend logs after deployment; no secret values found or printed |

### 74.3 Executed Production-only verification matrix

All executions used the deployed Production backend image `k10fyzmeoemrg9agnrr90zfk_backend:65bdfc1a5a3efdb13a6ad03cc455c408b75c8ba7` on the Production host, with the commit source extracted from GitHub and the Production builder dependency tree mounted. No test was executed locally.

| Check | Result |
|---|---|
| Focused Vitest: `trust-proxy.spec.ts`, `rate-limit-policy.spec.ts`, `security-headers-cors.spec.ts` | **PASS** - 3 files / 24 tests passed, exit 0 |
| Entrypoint/migration Vitest: `docker-entrypoint-stamping.spec.ts`, `startup-db-sync-skip.spec.ts`, `migration-checksum.spec.ts`, `migration-guard.spec.ts`, `no-db-mode-startup-contract.spec.ts` plus the 3 files above, on test commit `297024b9` with `COURTZON_TEST_SHELL=/bin/bash` | **PASS** - 8 files / 83 tests passed, exit 0 |
| Full Node script suite (`node --test scripts/tests/*.test.mjs`) | **PASS** - 304 tests: 302 passed, 0 failed, 2 skipped (root-context only), exit 0 |
| All shell suites (`scripts/tests/*.test.sh`) | **PASS** - 9/9: launcher, db-tls (62), independent-secrets, migration-checksum, mysql-entrypoint, preflight, redis-required (run as appuser), secret-file-containment, seed-tls (33) |
| TypeScript (`tsc --noEmit --pretty false`) | **PASS** - exit 0 (implementation commit and test follow-up) |
| `node scripts/ci-validate.js` | **PASS** - 0 errors, 1 warning (`AppLayout may need cz-pb-safe on main`, unchanged) |
| Shell syntax (`bash -n scripts/migrate.sh`, `sh -n backend/docker-entrypoint.sh`, `bash -n` loader/preflight) | **PASS** |

### 74.4 Classification and boundaries

- **CZ-035: CLOSED - VERIFIED (Production).**
- Phase dashboard and percentages are unchanged: Phase 5 remains 9/10 (P5-05 IN_PROGRESS; external Sandbox still BLOCKED), Phase 6 remains IN_PROGRESS (5/10), overall remains 56%; no payment, UAT or phase-acceptance claim is made.
- Residual boundary: `request.ip` through the public Cloudflare/Traefik path remains the Cloudflare edge address (pre-existing proxy chain; audit uses `CF-Connecting-IP` via `getClientIp`). Direct client spoof headers are no longer trusted; only the internal Docker network `172.16.2.0/24` is trusted as a proxy hop. The host-published backend port remains bound to `127.0.0.1`.
- No secret values were persisted in this document or committed; only root-only secret files and encrypted Coolify environment rows hold credentials.

### 74.5 Next action

No follow-up action is required for CZ-035. Remaining release gates are unchanged: Phase 5 P5-05 external Sandbox closure and Phase 6 P6-06 C1/C2 remain **BLOCKED / NOT RUN**.
---

## 75. P5-05 Paymob Sandbox external lifecycle closure + P6-06 C1/C2 (2026-12-14/15, PRODUCTION ONLY)

**Supersedes historical external-status statements:** this section closes the P5-05 external lifecycle previously recorded as DEFERRED/IN_PROGRESS in §§5Q, 25, 47–49 and 74; historical text is retained as dated evidence.

**Scope:** Authorized Live P5-05 closure and dependent P6-06 C1/C2 on the Production Coolify deployment only. No Windows/local/WSL/CI/alternative-DB execution, no schema/migration/seed change, no manual financial-record edit, no live-mode credential or real charge. Implementation/fix commit `e13f4ca4133dd26b062e1386ad8c9652bdd0e8c5`; Coolify deployment `1530`, UUID `8qotdh4nqfgi4kvvo9dolkxk`, finished `2026-12-14T22:04:50Z`; backend/frontend/mysql images tagged `k10fyzmeoemrg9agnrr90zfk_*:e13f4ca4133dd26b062e1386ad8c9652bdd0e8c5`; backend/frontend/mysql/redis healthy; `/health`, `/health/ready`, `/health/database` (`tables:333`), `/health/live` all HTTP 200.

### 75.1 Preconditions and credential-scope confirmation (P5-05 closure conditions 1, 2, 4)

| Item | Evidence |
|---|---|
| Owner authorization | Explicit owner authorization in this task for Production Paymob Sandbox P5-05 closure and dependent C1/C2, using official Sandbox test cards only; no live mode. |
| Runtime configuration | `PAYMENT_GATEWAY_PROVIDER=paymob`, `PAYMOB_SANDBOX=true`, `APP_URL=https://courtzon.cloud`, `WEBHOOK_BASE_URL=https://courtzon.cloud`; no `PAYMOB_BASE_URL` override; provider host fixed to allowlisted `https://accept.paymob.com` / `https://eg.checkout.paymob.com`. |
| Test-labelled keys / scope | `paymob_public_key` prefix `egy_pk_test_` (length 44); `paymob_secret` prefix `egy_sk_test_` (length 76); `paymob_merchant_id=5663993`; HMAC secret present (length 32); API key opaque (length 272) but provider auth 201 and every provider response used is Test scope (`live:false` on payment method; `is_live:false` on every transaction; intention `pi_test_...`; client secret `egy_csk_test_...`). |
| Live-mode gateway reachability | **Separately confirmed not reachable with configured credentials:** live-label env hits `0`; no `PAYMOB_*LIVE*` env variables; deployed frontend bundle has `0` files containing live key markers and only `egy_pk_test_` (2 files); runtime Public Key prefix `egy_pk_test_` and `vite_public_key_live:false`; all provider evidence `is_live:false`. No live-mode request was made. |
| Webhook reachability / HMAC | `POST https://courtzon.cloud/payments/webhook` reachable and accepted real HMAC-verified Paymob intention callbacks; no-signature and `?hmac=deadbeef` probes both returned HTTP 401 `{"error":"Invalid signature"}` with no payment state change. |
| Browser/provider diagnosis | Earlier headless-Chrome UA was rejected by provider WAF with HTTP 403 without CORS headers; normal Chrome UA loaded the Pixel card iframe (`eg.checkout.paymob.com/iframe-card-v2/`) and card fields. The legacy test card in older repo docs (`4987654321098769`) returned `AUTHENTICATION_NOT_SUPPORTED`; current official Paymob Test Credentials (updated 2026-06-01) list `5123456789012346` / `01/39` / `123`. Docs updated in `e13f4ca4`. |

### 75.2 Critical booking-reference defect found and fixed during C1

- **Pre-fix C1 attempt (2026-12-14T21:54Z):** booking `44` / payment `97` (provider order `677790296`, txn `595161903`, Approved) — webhook marked payment `97` `paid`, but `booking-payment-listener` logged `Booking not found` for `bookingId=3886113678981073` (the transient `booking_prepare` operationRef left in `payment_transactions.reference_id` after linking to booking `44`). Booking remained `pending_payment`; accounting logged `Booking economics not found`; the booking later expired (`booking_status=expired`, `payment_status=pending`) while payment `97` remains `paid`. This test record is preserved as pre-fix evidence and was not manually edited.
- **Root cause:** `BookingDataRepository.linkPreparePaymentByCachedId` / `linkPreparePaymentByUser` set `booking_id` and `reference_type='booking'` but left `reference_id` as the prepare operationRef. `PaymentService._processPaymentOutcome`, the webhook cancel/expire path, the expiry job, and `process-payment.command` then preferred `reference_id` over `booking_id` when emitting business events, so booking listeners received the wrong id.
- **Fix (`e13f4ca4`, 6 files):** linking now sets `reference_id = bookingId`; booking-type outcome/cancel/expire events prefer `booking_id` when `reference_type='booking'` as a fallback for already-linked rows; repository-unit and Paymob-correlation integration fixtures updated (`reference_id` non-NULL in the correlation fixture); `docs/payment/paymob.md` test cards refreshed.
- **Post-fix Production verification:** new booking `45` / payment `98` confirmed and paid; log shows `bookingId:45`, `booking.confirmed`, accounting `booking_card_payment` posted once (4 balanced ledger lines; duplicate deliveries logged idempotent skips); UI `/bookings/45/confirmation` rendered `Booking Confirmed!`. Payment `98` row has `reference_id=45`, `booking_id=45`.
- **Test limitation:** focused Vitest regression files updated with the fix were **NOT RUN** locally/CI because this task permits executable testing only on Production Linux/Coolify; the Production backend image built successfully in Coolify deployment `1530` and the C1/C2/refund Production flows verify the fix. A duplicate asynchronous delivery of `payment:succeeded` can still log a harmless version-conflict error on the second handler; observed booking confirmation and accounting remained single/idempotent.

### 75.3 Production Sandbox lifecycle evidence (P5-05 closure condition 3)

| # | Scenario | Result | Provider evidence (retained) | Application / DB evidence |
|---|---|---|---|---|
| 1 | Intention creation + Pixel checkout | **PASS** | Server-side intention POST 201 (`pi_test_...`, order `677788833`, `live:false`); direct element 200; Pixel iframe `eg.checkout.paymob.com/iframe-card-v2/` rendered Card Number / Expiry / CVV; official Mastercard `5123456789012346` / `01/39` / `123` accepted. | C2 modal opened via `POST /wallets/deposit` 200 (payment 96); no card data stored by app. |
| 2 | Card success + 3DS + webhook `paid` (C2) | **PASS** | Order `677788833` `payment_status=PAID`; txn `595160577` `success:true`, `error_occured:false`, `message:"Approved"`, `is_3d_secure:true`, `is_live:false`, pan `2346`, 10000 EGP cents. | Webhook HMAC accepted (`webhookSource:intention`, `txnId:96` `paid`); payment `96` `paid`; wallet `131` balance `0.00 → 100.00`; `wallet_transactions` id 13 deposit credit 100 (payment 96); ledger entries 342/344 Dr 33 100 / Cr 37 100 EGP; UI balance 0 → 100; no duplicate credit. |
| 3 | Card success booking + 3DS + webhook `paid` (C1, post-fix) | **PASS** | Order `677796309` `payment_status=PAID`; txn `595167447` `success:true`, `message:"Approved"`, `is_3d_secure:true`, `is_live:false`, pan `2346`, 10000 EGP cents. | `POST /bookings/prepare` 200 (payment `98`), `POST /bookings` 201 (booking `45`, 2026-12-16 09:00–10:00, resource 8/branch 25); webhook accepted; payment `98` `paid`; booking `45` `confirmed`/`paid`; ledger entries 309–312 Dr 33 100 / Cr 51 100 and Dr 137 100 / Cr 131 100 EGP; UI confirmation page PASS. |
| 4 | Card decline/failure path + no credit | **PASS** | Order `677786049` `UNPAID`; txn `595158115` `success:false`, `error_occured:true`, `message:"AUTHENTICATION_NOT_SUPPORTED"`, pan `8769`, `is_live:false`; one transaction only. | Provider webhook accepted as failure; payment `95` `failed`; wallet `131` stayed `0.00`; no wallet transaction/credit; no duplicate charge. |
| 5 | Pending provider outcome safety | **PASS** | Order `677784016` `UNPAID`; `/api/acceptance/transactions?order_id=677784016` count `0`. | Payment `94` remained `pending`; periodic sync/expiry logs `Paymob order is not in a final state` / skipped expiry; no false expiry or state mutation. |
| 6 | Refund lifecycle via app booking cancellation | **PASS** | Order `677797421` original txn `595168485` `success:true` / `is_refunded:true` / `refunded_amount_cents:10000`; refund child `595168762` `is_refund:true`, `parent_transaction:595168485`, 10000 cents, `is_live:false`; provider order `payment_status=UNPAID`; provider returns 2 txns. | Booking `46` fixture paid via payment `99` (`paid` at 22:08:30Z) then cancelled via `POST /bookings/46/cancel` 200; payment `99` `refunded`; booking `46` `cancelled`, `refunded_amount=100.00`; ledger payment entries 349–352 and refund/reversal entries 353–356 balanced; `payment:refunded` notification dispatched; signed provider refund callback (`isRefunded:true`) quarantined by documented contract (no duplicate mutation). |
| 7 | Webhook authenticity (negative) | **PASS** | — | No-signature and tampered `?hmac=deadbeef` POSTs returned 401 `Invalid signature`; no state change. Valid provider callbacks for successful/failed/refund events were accepted through the same endpoint (HMAC verification). |
| 8 | Offline/mocked lifecycle separation | **PASS (offline only)** | Stubbed transport, no network by design | Existing §5Q.2 `paymob-sandbox-lifecycle.spec.ts` offline suite remains recorded separately (intention/checkout-URL fail-closed/tampered amount/missing HMAC/status paid-failed-pending/refund success-fail-closed/recovery bound over allowlisted origin); it was not promoted to Sandbox evidence. |

**Test records created/affected (no schema/migration/seed; no manual financial edits):** synthetic test players `214`, `215`, `216` created through public `/auth/register-player`; `payment_transactions` `89–94` (user 214 probe pending top-ups), `95` failed, `96` paid, `97` pre-fix paid residue, `98` paid, `99` refunded; `bookings` `44` expired pre-fix residue, `45` confirmed/paid, `46` cancelled/refunded; `user_wallets` `129/130/131`; `wallet_transactions` `13`; `ledger_entries` `307/308` (wallet top-up 96), `309–312` (booking 45), `313–320` (booking 46 payment and refund reversal). Existing pending payments `83`, `89–94` were observed unchanged where pre-existing; rows were left in place (no destructive cleanup).

### 75.4 C1/C2 scenario outcomes (P6-06)

| ID | Role / setup / action | Expected | Result | Evidence |
|---|---|---|---|---|
| C1 | Player 215; `POST /bookings/prepare` for resource 8 date 2026-12-16 09:00–10:00 card; open Pixel payment page; enter official card; submit. | `success` result; payment row paid. | **PASS** | Booking `45`; payment `98` `paid` (`gateway_reference 677796309`, reference_id 45); provider txn `595167447` Approved; UI/Paymob return and `/bookings/45/confirmation` confirmed; ledger balanced; see §75.2/§75.3. Pre-fix attempt booking 44/payment 97 documented as defect evidence and fixed in `e13f4ca4`. |
| C2 | Player 216; Wallet page; top up 100 EGP using card; submit. | Balance increases on success. | **PASS** | Payment `96` `paid` (order `677788833`, txn `595160577`); wallet `131` `100.00` EGP; `wallet_transactions` 13; ledger 307/308 balanced; UI balance 0 → 100. |

### 75.5 RBAC / realtime / notification / audit / API / UI / i18n impact

- **RBAC / API:** no new endpoint, permission key, menu or UI control; the existing `bookings.create`, `bookings.cancel`, wallet and payment permissions were exercised as the seeded player roles. No schema or seed change and no new translation keys.
- **Realtime / notifications:** corrected booking id now reaches existing `payment:succeeded`/`booking:confirmed`/`payment:refunded` listeners; observed booking confirmation UI state, refund notification dispatch (`notificationId 86158/86157`), booking reminder scheduling, and existing socket/event handlers with no new channel code.
- **Accounting / reporting:** booking card payment posting now occurs for linked card bookings (booking 45, 4 balanced lines) and refund reversal posts idempotently (booking 46, 4 reversal lines plus 4 payment lines); wallet top-up posts Dr custody / Cr wallet liability (payment 96, 2 lines). No duplicate ledger entries were created.
- **Audit:** existing `PAYMENT.WEBHOOK`/payment confirm/booking audit paths remain; no manual financial write or audit edit was performed.

### 75.6 Residual notes and boundaries

- Booking `44` / payment `97` pre-fix residue remains (`booking_status=expired`, payment `paid`) because it was created before the fix; it is explained by §75.2 and was not manually repaired or deleted.
- On the failed-payment attempt, `/payments/confirm` polled ~60 s (backend logged `Paymob outcome unknown after retries — payment left recoverable`) and the public edge returned 504 to the browser; the provider webhook had already marked payment `95` failed, booking/wallet state stayed safe. This matches the existing §5N row 43 `EXTEND` coverage gap and is recorded as an observation, not a P5-05 failure.
- Internal duplicate async delivery of `payment:succeeded` can log a version-conflict error on the second handler; no duplicate booking confirmation or posting occurred. Full-refund callback was quarantined per the documented refund-callback correlation contract; no partial-refund (B40) or fresh-DB/DR conclusion is claimed.
- **P5-05 closure conditions 1–5 are satisfied on Production evidence** (authorization; Test-labelled credential scope; lifecycle executed with provider evidence; live-mode path absent; Sandbox vs offline separation recorded). P5-05 is **DONE**, Phase 5 is **10/10 (100 %) DONE with acceptance MET**, P6-06 is **DONE**, Phase 6 is **6/10 (60 %)**, overall is **58/100 (58 %)**, and D-01 is satisfied/closed.

---

## 76. P6-07 / P6-08 / P6-09 / P6-10 — Phase 6 Production-only closure (2026-12-15, PRODUCTION ONLY)

**Scope:** Closure of the remaining Phase 6 items **P6-07** (notifications/reports/settlements/admin), **P6-08** (responsive/accessibility), **P6-09** (realtime/simultaneous booking) and **P6-10** (fixes + successful regression reruns) on the Production Linux/Coolify deployment only. No local tests, WSL, local Docker, CI, staging, alternative database, schema/migration/seed change, manual financial-record edit, destructive SQL, live Paymob call, or secret/PII disclosure was performed. All synthetic actors/records were created through the actual public/admin application workflows; the only direct test-record update was the D5 invitation `expires_at` backdate documented below (non-financial, run-created row, required by the expiry scenario and covered by owner UAT authorization). Production database remains **333 tables**.

### 76.1 Deployment chain and Production health

| Coolify deployment | Commit | Result / finished UTC | Notes |
|---|---|---|---|
| `1531` | `75ce4a32d654084529febcf024e60adff616971a` | finished `2026-12-14T22:34:36Z` | Subscription expiry fix; fresh org subscriptions active. |
| `1532` | `6a0f5c476391d5adb4c5653ab7587e98445a0b39` | finished `2026-12-14T22:57:52Z` | Accessibility remediation batch 1. |
| `1533` | `15c12d895e5977cf212762449441e91cc10ccb6d` | finished `2026-12-14T23:14:22Z` | Accessibility batch 2 + ISO-8601 tournament datetime normalization. |
| `1534` | `4f96679157b75a84260d13f454cbc6a89f1c6d08` | failed `2026-12-14T23:18:01Z` | Build type-check failure in the new Date check; Production stayed on `1533`; fixed by `c74eb02a`. |
| `1535` | `c74eb02ab4101755aa2cd0059c6d83587c10cef9` | finished `2026-12-14T23:22:06Z` | Schedule update validation Date-safe; D1–D5/F1–F3 evidence executed here; healthy. |
| `1536` | `9d3b052520f6810191ece64e162d5296c749f4b6` | finished `2026-12-14T23:36:11Z` | More button SVG icon + admin activity badge contrast; theme info-text publish v5; healthy. |
| `1537` | `93823cbf9d8c908ba9c57a9fa2d794784b6fe5cd` | finished `2026-12-14T23:48:40Z` | BottomNav whitespace separator so visible text tokens match accessible name; healthy. |
| `1538` | `d43929fede8408644f0218995bed256e88437958` | finished `2026-12-14T23:54:28Z` | `html.dark` specificity fix for dark palette; healthy. Intermediate true light+dark scan found 4 dark contrast hits on Forgot Password primary button. |
| `1539` | `9221326b31c5e75de7719edf46b0f2d29f09ea2f` | failed/aborted `2026-12-15T00:18:04Z` | Build stalled in `chown -R appuser:appgroup /app`; helper stopped to unblock queue; Production stayed on `1538`. |
| `1540` | `ddff0ca90a860695173ba09c8456d843e0b77884` (tree includes `9221326b`) | finished `2026-12-15T00:30:22Z` | **Final deployment:** dark primary button background `#047857`; empty redeploy trigger `ddff0ca9`; final a11y scan executed here with true light+dark contexts. |

Final images: `k10fyzmeoemrg9agnrr90zfk_{backend,frontend,mysql}:ddff0ca9...`; backend/frontend/mysql/redis all `healthy`. Final Production health: `/health` 200 (DB/Redis/memory ok), `/health/ready` 200, `/health/database` 200 (`tables: 333`), public `https://api.courtzon.cloud/health` 200; containers `backend/frontend/mysql` on deployment `1540` healthy.

### 76.2 Defects found, fixed and regression-verified (P6-10)

| ID | Root cause / production evidence | Fix commit(s) | Regression evidence |
|---|---|---|---|
| P6-DEF-01 | Daily subscription expiry query in `subscription-lifecycle.repository.ts` used `s.end_date > CURDATE()`, expiring all active future subscriptions nightly at 00:15 UTC; all 26 Production subscriptions were `expired`, blocking organisation commission/entitlements. | `75ce4a32` (`< CURDATE()` + regression assertion) | Deployment `1531` healthy; fresh org subscriptions `41/42` active; D3/D4 financial paths then executed against active org subscriptions. |
| P6-DEF-02 | Production accessibility findings: critical `select-name` 24, critical `label` 8, serious light-theme `color-contrast` 52, serious `label-content-name-mismatch` 8, serious `scrollable-region-focusable` 6, moderate `meta-viewport` 152 (A11Y-007), closed mobile admin drawer still focusable/offscreen, missing `h1` on auth/register pages. Published Appearance Studio token payload overrode CSS fallbacks (`color-primary #059669`, `color-info-text #3B82F6`); injected shared `:root` had equal specificity to `.dark`, leaking light primary into dark mode; dark primary buttons used `#059669` with white text (3.76:1). | `6a0f5c47` + `15c12d89` + `9d3b0525` + `93823cbf` + `d43929fe` + `9221326b` source fixes; official Appearance Studio admin API publication versions `4`/`5` (`color-primary #15803D`, `color-error #B91C1C`, `color-warning #B45309`, `color-info-text #1D4ED8`; audit rows `2093/2094` and `2135/2136`, actor 217); empty redeploy trigger `ddff0ca9` (deployment `1540`) | Deployments `1532`/`1533`/`1535`/`1536`/`1537`/`1538`/`1540`; targeted keyboard/zoom/drawer check PASS; full Production scan final result in §76.4 (true light+dark contexts). |
| P6-DEF-03 | `POST /org/:orgId/tournaments` with valid ISO-8601 `registration_opens`/`registration_closes` (`...Z`) returned HTTP 500 `ER_TRUNCATED_WRONG_VALUE`; schedule update then failed 409 `TOURNAMENT_INVALID_SCHEDULE` because existing `start_date` was a JS `Date` and was sliced as a string. | `15c12d89` normalizes ISO datetime inputs; `c74eb02a` adds Date/date-only safe comparison and date-only normalization for start/end dates. | Deployment `1535`; D5 ISO regression: create `201` (tournament 25) persisted `2026-12-01 00:00:00` / `2026-12-31 23:59:59`; update tournament 23 `200` persisted `2026-12-30 23:59:59`; `pass: true` (`/tmp/cz-p6-pw/iso-regression-result.json`). |

**Test/build limitation:** because executable testing was restricted to Production Linux/Coolify, the focused unit tests for these fixes were **NOT RUN** locally/CI; the Coolify backend/frontend builds, the Production deployment health, and the Production scenario reruns above provide the executed evidence. The first build of the Date-safe fix (`1534`) was rejected during build/type-check and remained non-deployed; `1535` built and deployed cleanly.

### 76.3 P6-07 — D1–D5 Production execution

| Scenario | Result | Production evidence |
|---|---|---|
| D1 notification deep link | **PASS** | `player_a` Playwright login; booking `51`; bell panel 5 items; click `New Booking Created — #51` -> `https://courtzon.cloud/bookings/51`; root visible. DB notifications `86215` read=1, `86216` unread. `/tmp/cz-p6-pw/d1-result.json`. |
| D2 admin dashboard | **PASS** | `super_admin` Playwright login; `/admin` `System Dashboard` heading + sidebar nav; `/admin/users` table 20 rows. `/tmp/cz-p6-pw/d2-result.json`. |
| D3 finance settlements | **PASS** | Production actors `finance_a` 222 / `finance_b` 223 / `auditor_a` 224. Settlements `5` detail / `6` pay / `7` cancel / org B control `8` created 201. List isolation: finance A 3 rows org 40, finance B 1 row org 41. Detail figures 80 org earnings + 20 commission = final 20 `ORGANIZATION_TO_COURTZON`; pay completed 200 `paid_amount=20.00`, entitlements SETTLED linked to 6; GL 4 lines / 2 balanced transactions; duplicate pay 200 with GL staying 4 lines. Cancel 200 releases entitlements `87/88` to `AVAILABLE` with `settlement_id=NULL`, GL 0. Org B control cancel 200, pay cancelled 409; cross-org detail/pay/cancel 403. Auditor pay/cancel/export 403, own detail 200, foreign 403. Audit create/pay/pay/cancel and isolation control recorded. `/tmp/cz-p6-pw/d3-result.json`. |
| D4 reports/reconciliation/export | **PASS** | D4-A six unauthenticated GETs -> 401 `AUTHENTICATION_ERROR`, no `data`, 0 redirects. Actor matrix: `super_admin` 200 on 5 JSON reports + 200 CSV; `finance_a`/`finance_b` 200 on 5 reports + 403 export; `auditor_a`/`accountant_a`/`readonly_a`/`master_a` 403 on all 6. (`settlements.export` absent in Production catalogue — documented policy; role bypass only for super_admin.) C1–C4 PASS; C5 payment-methods (`cash 24/32000`, `card 9/1311`) equals independent DB query and summary equals DB wallet aggregate (`deposits 610`, `withdrawals 100`, 4 credit transactions). C6 settlement report equals DB grouped sums (cancelled 2/200/40/-40; completed 2/200/40/60; requested 1/100/20/-20). C7 Super Admin list ids `[4,5,6,7,8]` match DB. C8/C9 CSV exports all 5 rows / org40 3 / org41 1, exact 15-column header, zero canonical mismatches. Scoped lists finance A `[5,6,7]`, finance B `[8]`, auditor `[5,6,7]`; cross-org `orgId` filters 0 rows; foreign detail 403. `/tmp/cz-p6-pw/d4-result.json`. |
| D5 team invitations | **PASS** | Free team tournaments `19–23` via `org_a` API with team format `4`/rule set `4`; competitions DB type `team`. T1 team 54 invitation 1 accepted (3 active members), duplicate 409, non-captain 403. T2 cross-tournament accept 404, wrong invitee 403, correct accept 200. T3 reject 200 `rejected`; expiry invitation 5 (test row) backdated -> accept 409, final status `expired`. T4 direct join 200 (active 3), full team join 409. Zero financial rows per run tournament and zero deltas across settlements, ledger, wallet, payment, entitlements, prize awards. Audit actions 5 invite sent / 2 accepted / 1 rejected / 1 joined. `/tmp/cz-p6-pw/d5-result.json`. |

### 76.4 P6-08 — E1–E4 Production execution

**E1/E4 (historical Live evidence retained):** public tournaments `14` and `10` rendered at desktop 1440x900 and tablet 768x1024 / 1024x768 with no horizontal overflow, 0 off-screen actions, 0 container-clipped elements, 0 page errors (2026-11-02). The final 152-scan Production run also covered public pages at all four viewports with **0 failed navigations** and **0 horizontal overflow**.

**E3 full Production accessibility scan (19 pages × 4 viewports × 2 themes = 152 scans; axe-core 4.14.0):**

| Run / deployment | Result | Findings |
|---|---|---|
| Baseline (`1531`, `a11y-prod-baseline-result.json`) | FAIL | 0 failed nav / 0 overflow; critical `select-name` 24, critical `label` 8, serious `color-contrast` 52, serious `label-content-name-mismatch` 8, serious `scrollable-region-focusable` 6, moderate `meta-viewport` 152; offscreen admin mobile drawer; h1 issues on login/forgot/register; offscreen admin-users table controls inside horizontal scroll. |
| After `1532` (`a11y-prod-6a0f5c47-result.json`) | FAIL | 0 failed nav / 0 overflow; `select-name` 2 (Marketplace filter), `color-contrast` 52 (published token override), `label-content-name-mismatch` 7 (More badge visible text), `label` 0, `scrollable-region-focusable` 0, `meta-viewport` 0, h1 issues 0. |
| Intermediate (`1535`, `a11y-final-c74eb02a-result.json`) | FAIL | 0 failed nav / 0 overflow; remaining serious `label-content-name-mismatch` 7 (More visible `⋯` glyph vs accessible name), `color-contrast` 12 (info-text #3B82F6 on info-bg; admin activity badges #64748B on border bg); no critical. Fixed by `9d3b0525` + theme publish v5 (`color-info-text #1D4ED8`, audit `2135/2136`). |
| Intermediate (`1536`, `a11y-final-9d3b0525-result.json`) | FAIL | Only `label-content-name-mismatch` 7 remained (visible text nodes `9`+`More` concatenated without space); fixed by `93823cbf` + targeted dark check exposed shared `:root` overriding `.dark` primary; fixed by `d43929fe` (`html.dark` specificity). Harness corrected to create each context with explicit `colorScheme` and wait after emulation so both themes are genuinely exercised. |
| Intermediate (`1538`, `a11y-final-d43929fe-result.json`, corrected light+dark harness) | FAIL | Only 4 serious `color-contrast` hits: `/forgot-password` dark submit button white on `#059669` (3.76:1); all other violations 0. Fixed by `9221326b` (`html.dark --color-primary-dark: #047857`), deployed in `1540` after aborted stalled build `1539`. |
| Final (`1540`, `a11y-final-result.json`, corrected light+dark harness) | **PASS** | 152 scans; 0 failed navigations; 0 horizontal overflow; 0 critical / 0 serious / 0 moderate violations; 0 h1 issues; offscreenHits=3 (admin-users table controls inside keyboard-focusable horizontal scroll container) |

**Targeted Production keyboard/zoom/config check (`a11y-extra-result.json`):** **PASS** — viewport meta on `/`, `/login`, `/register`, `/forgot-password` is `width=device-width, initial-scale=1.0, viewport-fit=cover` (zoom enabled); player mobile More button accessible name equals visible count + `More` (`8 More`); computed tokens `--color-primary #15803D`, `--color-error #B91C1C`, `--color-warning #B45309`; admin mobile drawer closed `visibility:hidden`/translated, opens visible, closes on `Escape` and on overlay close button.

**E2 mobile public tournament surface (`e2-result.json`):** **PASS per written criteria** — synthetic public tournament `26` (Padel Cup) created via org API with pair participants `59/60`, draw approved/locked, match `5` scheduled; at 390x844 `scrollWidth=clientWidth=390`, body text 481 chars, `.cz-match-card` count 1, bracket visible, 0 page errors. Clicking the match card on this non-GSK tournament opens no dialog because `MatchDetailsDrawer` is rendered only on the GSK public surface (`PublicTournamentDetailPage.tsx:363`); the GSK drawer control remains **NOT EXERCISED** on Production (GSK tournament 10 has 0 matches; its draw `1` was generated/approved/locked during the investigation without creating matches). No overflow/body-empty failure was found.

### 76.5 P6-09 — F1–F3 Production execution

| Scenario | Result | Production evidence |
|---|---|---|
| F1 cross-session slot update | **PASS** | Session A on `/book/9?date=2026-12-17`; initial `08:00-09:00` available; independent API session created booking `52` (201); captured `booking.created` `{bookingId:52, resourceId:9, bookingDate:'2026-12-17'}`; slot button disappeared; cancel 200; captured `booking.cancelled` same slot; button reappeared; `mainFrameNavigations=0`; 12 socket events. `/tmp/cz-p6-pw/f1-result.json`. |
| F2 simultaneous booking | **PASS** | Two distinct API sessions (`player_a` 220 / `player_b` 221) concurrent `POST /bookings` resource 9 / 2026-12-17 / `10:00-11:00`: **`[201,409]`**, no 429, one active DB row (`booking 54`, confirmed). First harness attempt on `09:00` also got `[201,409]` (booking 53) but its cookie reader skipped `#HttpOnly_`; harness fixed and rerun on fresh slot `10:00`. `/tmp/cz-p6-pw/f2-result.json`. |
| F3 reconnect / duplicate-event control | **PASS** | Observer `player_a` on `/matches`; real `routeWebSocket` drop/restore. Offline writer booking `55` (`public_match`, resource 9) during outage -> `Reconnecting...` visible -> restore -> `/matches` refetch and exactly 1 row. Online booking `56` (`public_match`, resource 10) -> `match.available` frame with `bookingId:56` (`matchId` absent) after start -> refetch -> online row 1, offline row 1, `mainFrameNavigations=0`. Natural duplicate frames observed (`framesForOnline=4`, plus matchId frames) but rendered list kept exactly one row per match. DB bookings 55/56 confirmed `public_match`, one active row each. `/tmp/cz-p6-pw/f3-result.json`. |

### 76.6 Test records / database / RBAC / realtime / notification / audit / API / UI / i18n impact

- **Database:** no schema/migration/seed; `333` tables before and after. Test rows retained: settlements `5–8`, entitlements `83–92` (settled/released), synthetic actors `217–227`, D5 public-registered players `234–236` (failed setup attempts `228–233` retained), format `4`/rule set `4`, tournaments `19–23`, invitations `1–5`, bookings `52–56`, E2 tournament `26`/pairs `59/60`/match `5`, ISO regression tournaments `24/25`. Only D5 expiry required a direct test-record update (`tournament_team_invitations.id=5` `expires_at` backdated; non-financial). Appearance Studio tokens were updated via the official admin API (`PUT /design-tokens/theme` + `POST /design-tokens/publish`, version `4`; audit `2093/2094`), not via direct SQL.
- **RBAC:** Production actors exercised: `super_admin` 217; `org_a` 218; `org_b` 219; players 220/221; finance managers 222/223; auditor 224; accountant 225; read-only admin 226; master admin 227. D3/D4 confirm server-side org scoping, permission denials (403), auditor read-only limits, export gating, and no permission changes/seed drift. No new endpoint/permission key/menu was introduced.
- **Realtime / UI:** F1/F3 verified Socket.IO `booking.created`, `booking.cancelled`, `match.available` with cache refresh/slot and match-list reconciliation without reload; responsive/a11y scan verified public/consumer/admin views across mobile/tablet/desktop and light/dark; admin off-canvas drawer keyboard/overlay behavior verified.
- **Notifications:** D1 verified in-app notification bell/deep link and read state; D3/D5 existing application events/notifications created through normal APIs; no external provider call and no direct notification insertion.
- **Audit:** app-generated audit rows observed for settlement create/pay/cancel, team invite sent/accepted/rejected/join, design token draft/publish; no manual financial edit or audit tampering.
- **API / i18n:** tournament schedule API now accepts valid ISO-8601 timestamps and normalizes to UTC MySQL DATETIME; invalid values fail closed with `TOURNAMENT_INVALID_SCHEDULE`. No translation keys changed.
- **Evidence files:** root-only on Production host under `/tmp/cz-p6-pw/`: `d1-result.json`, `d2-result.json`, `d3-result.json`, `d4-result.json`, `d5-result.json`, `iso-regression-result.json`, `f1-result.json`, `f2-result.json`, `f3-result.json`, `a11y-prod-baseline-result.json`, `a11y-prod-6a0f5c47-result.json`, `a11y-final-result.json`, `a11y-extra-result.json`, `e2-result.json`, `e2-setup-result.json`, `theme-token-update.json`. Actor credentials remain only in root-only `/root/cz-p6-actors.json`.

### 76.7 Status summary

- **P6-07: DONE** — D1, D2, D3, D4, D5 executed **PASS** on Production (`1531`/`1535`) with fresh evidence; D4 C1–C9 fresh Production PASS; no remaining D3 setup deviation on Production (fresh orgA/orgB fixtures created via app workflows).
- **P6-08: DONE** — E3 final Production scan on deployment `1540` **PASS** (152 scans; 0 failed navigations; 0 horizontal overflow; 0 critical / 0 serious / 0 moderate violations; 0 h1 issues; offscreenHits=3 (admin-users table controls inside keyboard-focusable horizontal scroll container)); targeted keyboard/zoom/drawer PASS; E2 written criteria PASS (GSK drawer conditional not exercised; documented); E1/E4 historical Live retained + final scan no overflow/failed nav.
- **P6-09: DONE** — F1, F2, F3 executed **PASS** on Production (`1535`).
- **P6-10: DONE** - P6-DEF-01/02/03 fixed, deployed and regression-verified on Production; failed deployments `1534` (type-check) and `1539` (stalled build aborted) did not reach Production; final deployment `1540` (`ddff0ca9`, tree includes `9221326b`) healthy.
- **Phase 6: DONE (10/10, 100 %) - acceptance MET on Production evidence.** Overall completion: **62/100 (62 %)**, consistent with Phase 1-6 DONE. P6-07/P6-08/P6-09/P6-10 moved from open to DONE; no completed prior item was reopened without evidence. No commit/push/deploy is claimed for these documentation-only edits; code commits above were pushed to `fix/courtzon-live-phase1` and final deployment `1540` (`ddff0ca9`, tree includes `9221326b`) was verified healthy (backend/frontend/mysql/redis healthy; `/health` 200).


---

## 77. P7-01 — P7-10 — Phase 7 Production-host closure (2026-12-15, PRODUCTION HOST ONLY)

**Scope:** Closure of Phase 7 (tests, architecture tools, CI security gates) with executable verification run only on the Production Linux host (`187.127.72.93`) inside disposable Docker containers isolated from the host network. No local/WSL/local-Docker execution, no GitHub Actions (CI) execution, no staging, no alternative database, no schema/migration/seed change, no manual financial edit, no destructive SQL, no live Paymob call, and no secret/PII exposure. Full evidence: [`P7_VERIFICATION_EVIDENCE_2026-12-15.md`](./P7_VERIFICATION_EVIDENCE_2026-12-15.md).

### 77.1 Commits and Production deployments

| Commit | Summary | Coolify deployment |
|---|---|---|
| `9cc990b6` | Repair CI gates, architecture validators and test safety (P7-01…P7-09) | `1541` finished 01:49:28Z |
| `59727eb0` | Isolate DB-backed unit spec, fix coverage parse and flaky test timing | `1542` finished 02:05:09Z |
| `5d129fa0` | CI workflow contract parser indentation fix | `1543` finished 02:10:02Z |
| `8b3e1ed9` | Correct eligibility API mocks; ratchet backend coverage thresholds | `1544` |
| `0dde1d14` | Ratchet frontend coverage thresholds from all-files baseline | `1545` |

All deployments were triggered automatically by the push to `fix/courtzon-live-phase1`. Production health after the verified deployment is recorded in evidence §12.

### 77.2 Executed evidence summary

| Area | Command / method | Result |
|---|---|---|
| Architecture validators | `node scripts/architecture/validate-all.js` (Production host, `node:22-alpine`) | **PASS** — 5 validator groups, 0 errors, 0 warnings |
| Validator regression tests | `node --test scripts/architecture/__tests__/*.test.mjs` | **PASS** — 18/18 |
| CI execution contract | `node --test scripts/tests/ci-typecheck-contract.test.mjs scripts/tests/ci-workflow-execution-contract.test.mjs` | **PASS** — 5/5 + 15/15 |
| Security/policy suites | `npx vitest run` on 18 focused spec files (`node:22-bookworm-slim`, isolated bridge) | **PASS** — 18 files / 271 tests |
| Backend unit coverage | `npm run test:coverage` (598 files, isolated) | **PASS** — 8047 tests; 51.38 % statements / 48.30 % branches / 46.87 % functions / 52.89 % lines; thresholds 49/46/44/50 enforced |
| Frontend unit coverage | `npm run test:coverage` (196 files, isolated, `CI=true`) | **PASS** — 1783 tests; 33.33 % statements / 31.56 % branches / 22.91 % functions / 36.81 % lines; thresholds 31/29/20/34 enforced |
| E2E smoke | Playwright v1.60.0 isolated container at `0dde1d14`: selection listing + negative gate + no-DB diagnostic backend + frontend build/preview + `npm run test:e2e:ci` | **PASS** — selection count=3; negative gate exit 1; **3/3 smoke tests PASS (24.8s)** |
| Integration suite | `npm run test:int` | **NOT RUN** — approved target is the local test DB on port 3307, which on the Production host is the Live database; target guard verified by unit suites and CI contract |

### 77.3 Defects found and fixed during Phase 7 verification

| Defect | Fix |
|---|---|
| `player.service.spec.ts` (DB-backed, hardcoded 127.0.0.1:3307 credentials) ran inside the unit project and failed without a database | Reclassified as `player.service.integration.spec.ts` (`59727eb0`) |
| `EligibilityForm` tests mocked `../services/api` (non-existent module); the real axios client ran and assertions depended on a live backend | Mock path corrected to `../../services/api`; async assertions given 5 s timeout (`59727eb0`, `8b3e1ed9`) |
| `migration-validation.yml` and `restore-validation.yml` invoked `node scripts/migrate.js`/`seed.js` from the repo root (always failing) | Added `working-directory: backend` (`9cc990b6`) |
| `migration-validation.yml` required tables `organizations`/`courts`/`payments` that do not exist in the baseline | Corrected to `organisations`/`resources`/`payment_transactions` (`9cc990b6`) |
| `e2e-write-policy.spec.ts` imported the P6 Playwright helper at runtime, breaking a clean backend-only install | Extracted `e2e/helpers/write-gated-api.ts` with a type-only Playwright import (`9cc990b6`) |
| `moduleFileUrl` produced an invalid URL for Windows absolute paths on Linux (CI unit failure) | Platform-independent drive-path normalization (`9cc990b6`) |
| Stale test expectations: `booking-data-flow.spec.ts` payment-link params; `paymob-sandbox-lifecycle.spec.ts` unknown/pending refund outcome; `marketplace-settled-refund.integration.spec.ts` provider transaction id | Aligned with the implemented contracts (`9cc990b6`) |
| `PWAUpdatePrompt.tsx` triggered a rolldown parse error during coverage remap | Simplified the ref type annotation (`59727eb0`) |
| Core gates did not trigger on the release branch | Added `fix/courtzon-live-phase1` to `ci.yml`/`lint.yml`/`test.yml`/`build.yml`/`security-scan.yml` push triggers (`9cc990b6`) |
| Architecture validators not executed in CI | New `static-contracts` job in `lint.yml` (`9cc990b6`) |
| Container scan covered only the backend image | `docker-scan` matrix covers both backend and frontend (`9cc990b6`) |
| `e2e-validation.mjs` cleanup deleted by email inside a swallowed `try/catch` | Scoped transactional cleanup of exact run user/session, failures reported (`9cc990b6`) |
| EventBus (27) and Notification (5) validator false positives | Scanner rewrites + regression tests; 0 warnings (`9cc990b6`) |

### 77.4 Disclosure (transparency)

The first coverage probe (clone of `007d9658`, ~01:24 UTC) ran its container with `--network host`, giving it access to the Production host's published loopback ports. In that probe the misclassified `player.service.spec.ts` executed read-only `SELECT` queries against the host MySQL `courtzon_v3`, background listeners opened Redis connections, and the frontend probe's broken `api` mock reached the host's loopback backend on port 3000. No schema, migration, seed, financial or application writes were issued by test code. The probe is **discarded**, was never repeated, and both root-cause defects were fixed. All accepted verification runs used isolated container networks where host ports are unreachable.

### 77.5 Impact analysis (Phase 7 change set)

- **Business analysis / architecture:** test-only and CI-configuration changes plus two small type/comment-level source annotations (`PWAUpdatePrompt` ref type); no runtime business behavior changed.
- **Database:** no schema, migration, seed or data change; no destructive SQL.
- **RBAC / realtime / notification / audit / API / UI / i18n:** no permission key, endpoint, socket event, notification template, audit schema, API contract, UI behavior or translation key changed.
- **Dependencies:** `@vitest/coverage-v8` added as a devDependency in `backend/package.json` and `frontend/package.json` with lockfile updates; production dependency set unchanged.
- **Tests added/updated:** architecture validator regression tests (new), CI execution contract tests (new), write-gated API helper extraction, corrected mocks/timeouts, reclassified DB-backed integration spec, aligned stale expectations, scoped E2E cleanup.
- **Git:** only reviewed files were staged; pre-existing unrelated working-tree changes (documentation redaction, payment/e2e test notes, untracked CZ-033 docs) were preserved untouched; no reset/clean/force-push/history rewrite.

### 77.6 Status summary

- **P7-01…P7-09: DONE** with Production-host executed evidence (static validators/tests, focused security suites, full backend and frontend unit/coverage suites, E2E smoke execution).
- **P7-10: DONE** — evidence package produced.
- **Phase 7: DONE (10/10, 100 %) — acceptance MET.** Overall completion: **71/100 (71 %)**, consistent with Phases 1-6 DONE (60/60). Next phase: **Phase 8**.
- **Limitations (documented, not hidden):** GitHub Actions execution is **NOT RUN** under the owner CI prohibition; secret/dependency/container scan actions were verified by static contract tests, not executed in GitHub Actions; the backend integration suite was not executed because its approved target port resolves to the Live database on the Production host.
