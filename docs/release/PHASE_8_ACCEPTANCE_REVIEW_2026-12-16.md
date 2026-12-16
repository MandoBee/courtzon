# Phase 8 Acceptance Review and Remaining Debt Classification (2026-12-16)

| Field | Value |
|---|---|
| Scope | Formal Phase 8 acceptance review against the official plan criteria, evidence reconciliation, classification of all remaining active debt, and formal acceptance decision |
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — Phase 8 acceptance (verbatim): **"performance/UX issues measured, critical problems resolved, remaining debt recorded."** |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Scenario authority | `docs/release/E2E_SCENARIO_MATRIX.md` |
| Repository state | Branch `fix/courtzon-live-phase1`; implementation HEAD `089c14fad125ec2d8c6403d4cc77f2325c2341b7` (parent `f943a43c344a113ebfca00343f3db51a9cdbbf1a`); remote `origin/fix/courtzon-live-phase1` at `089c14fa...` before this docs commit |
| Deployment reviewed | Coolify `1560` (UUID `ghzm4iw4c3edzbunc9ejly8e`), commit `089c14fa...`, finished `2026-12-16T21:12:41Z`; previous `1559`/`f943a43c` and `1558`/`57363664` retained |
| Mode | Evidence review + classification + acceptance/governance documentation; no schema/migration/seed/DB/Redis/payment/secret changes, no force-push, unrelated working-tree changes preserved |

---

## 1. Executive decision

**Phase 8 acceptance: MET — 2026-12-16.** Phase 8 state: **DONE** (all 10 tasks already DONE = 10/10 = 100% task completion; overall completion remains **80/100 (80%)** because the task denominator is unchanged). Phase 9 remains **TODO, 0/10 (0%)**, not started; its prior-phase gate condition is now satisfied by this acceptance, but starting Phase 9 requires separate owner authorization. No Phase 9 task or Docker/operational verification is claimed here.

The official Phase 8 acceptance wording has three independent requirements, all satisfied with recorded evidence:

| # | Official criterion | Verdict | Evidence summary |
|---|---|---|---|
| 1 | **performance/UX issues measured** | **MET** | P8-01..P8-08 measured/reviewed on Production host; P8-02 optimizations deployed in Coolify `1547` and Production-verified by P8-10 re-measurement (initial JS -44.16%, combined -41.11%, entry -42.19%, i18n -66.31%, initial HTTP transfer -34.30%, browser JS transfer -29.17%); deployment `1560` adds post-deploy targeted regression/browser verification; evidence reports `P8-01`..`P8-10`, progress sections 78–88, 98 |
| 2 | **critical problems resolved** | **MET** | Active canonical findings: **Critical 0 / High 0**. All former Critical/High blockers are RESOLVED/CLOSED with executed evidence: `A11Y6-03` (Critical, commit `bebd4c4c`/Coolify `1548`), `BRF-01` (High, owner-authorized closure with TD-16 criteria MET), `A11Y6-01`/`A11Y6-16` (High, commit `eefb498a`/Coolify `1553`; axe/contrast PASS), `A11Y6-02` (High, same deployment + owner-confirmed physical mobile pinch-zoom UAT), `OI-05` (High, commit `4c245d87`/Coolify `1556`; rollback retention/runbook/drill), `OI-09` (High, owner Amendment A1-R1, commit `57363664`/Coolify `1558`; guards + isolated disposable run PASS), `TD-13` (High, P8-02 release/Coolify `1547`); additional Medium security/UX debt `PLF-01`, `PLF-03`, `ELM-01`, `ELM-06` resolved in commit `089c14fa`/Coolify `1560`. The remaining 67 active items contain no Critical/High and no release-blocking defect under Plan Rule 2; classification in §4. |
| 3 | **remaining debt recorded** | **MET** | All 71 active items at OI-09 closure were recorded with 14 fields (ID/title/severity/category/component/evidence/evidence class/explanation/impact/rationale/owner/dependencies/closure criteria/remediation authorization) in `TECHNICAL_DEBT.md` P8-09 inventory + traceability in `OUTSTANDING_ISSUES.md` P8-09. After closing four items in commit `089c14fa`, all **67 active canonical items** are preserved with closure notes and counts updated: **Critical 0 / High 0 / Medium 36 / Low 30 / Informational 1** (historical snapshots 79/78/77/76/74/73/72/71 preserved). Full classification: §4. |

---

## 2. Acceptance matrix — criteria to evidence

| Criterion | Requirement (plan) | Current status | Evidence / date / deployment / commit | Open active issues relevant | Remaining work / closure criteria | Minimum verification required for transition |
|---|---|---|---|---|---|---|
| Performance measurement | P8-01: measure bundle sizes and loading performance | **MET** | P8-01 Production-host baseline at Coolify `1546` / `1f00e542`: initial JS 1,365,712 B / 23 files, entry 720,310 B, i18n 440,568 B, initial HTTP transfer 416,545 B, LCP 1,448 ms desktop / 1,440 ms mobile; `P8-01_BUNDLE_LOAD_EVIDENCE_2026-12-15.md`, progress §78 | TD-14 residual components (`P8-01-F1/F3/F5/F2-residual`, `P8-02-T1/T2`, `OI-10`) recorded | Residual owner-dependent optimizations tracked as debt; no acceptance blocker | Production-host isolated measurement with recorded method/limits (done) |
| Bundle optimization + re-measurement | P8-02: reduce bundle/code split; P8-10: re-measure verified improvements | **MET** | Commit `6bae34e8` / Coolify `1547` (finished 2026-12-15T19:26:54Z); Production-verified P8-10: initial JS 762,651 B / 18 files (-44.16%), combined 864,012 B (-41.11%), entry 416,447 B (-42.19%), i18n 148,437 B (-66.31%), initial HTTP transfer 273,671 B (-34.30%), browser JS transfer 328,177 B (-29.17%), lazy chart/withdrawal decoupling verified; `P8-02_BUNDLE_OPTIMIZATION_EVIDENCE_2026-12-15.md`, `P8-10_VERIFIED_IMPROVEMENTS_2026-12-15.md` §17–24, progress §79/§87–88 | `P8-02-T1` accepted trade-off; `P8-02-T2` inconclusive Low (no reproducible regression) | Re-measure after future bundle changes; no current blocker | Post-deploy measurement on actual deployment (done) |
| Query performance review | P8-03: review query performance | **MET** | Production-host read-only review at `1546`/`1f00e542`: MySQL 8.0.46, 333 tables, EXPLAIN/performance_schema review, 0 Critical/High findings, 13 findings recorded; `P8-03_QUERY_PERFORMANCE_REVIEW_2026-12-15.md` §136, progress §80 | `QPF-01`..`QPF-13` recorded; schema/telemetry-dependent items classified dependency | Index/keyset/telemetry items require owner/DBA approval before remediation; no Critical/High | Production-host read-only review executed (done) |
| Background jobs + realtime review | P8-04: review background jobs and realtime behavior | **MET** | Production-host review at `1546`/`1f00e542`; identified `BRF-01` High digest loop + 10 other BRF findings; `BRF-01` fixed commit `1976d80f`/Coolify `1550`, verified by ≥2 hourly Production cycles with zero new `system:digest` rows and flat unread/delivery counts, officially closed 2026-12-16 with Alternative A Retain All backlog plan; `P8-04_BACKGROUND_REALTIME_REVIEW_2026-12-15.md`, `BRF-01_REMEDIATION_2026-12-15.md`, progress §81/§90–93 | `BRF-02`..`BRF-11` active (Medium/Low; classified dependency/non-blocking) | Monitoring/backup/socket/presence/observability items recorded; no Critical/High | Review executed; BRF-01 fix verified live (done) |
| Logging + sensitive-data review | P8-05: review production logging and sensitive-data exposure | **MET** | Production-host read-only review at `1546`/`1f00e542` (bounded log analyzers, metrics, audit/error tables); findings `PLF-01`..`PLF-07` recorded; `PLF-01`/`PLF-03` remediated in `089c14fa`/Coolify `1560` with isolated tests, deployed config/marker checks, sentinel log test and browser console check; `P8-05_PRODUCTION_LOGGING_SECURITY_REVIEW_2026-12-15.md`, `P8_MEDIUM_REMEDIATION_2026-12-16.md` | `PLF-02`, `PLF-04`, `PLF-05`, `PLF-07` active (Medium/Low/Info; recorded/classified) | `PLF-02` owner mail transport/logging config + UAT dependency; `PLF-04/05` non-blocking; `PLF-07` informational | Review executed; PLF-01/03 post-deploy verification (done) |
| Accessibility audit | P8-06: run an accessibility audit | **MET** | Production-host 240 fresh axe scans + manual checks at `1546`/`1f00e542`; `A11Y6-03` Critical fixed commit `bebd4c4c`/Coolify `1548` (8/8 axe 0 violations + labels verified); `A11Y6-01`/`A11Y6-16` High fixed commit `eefb498a`/Coolify `1553` (8/8 axe 0 each, contrast 5.02/5.48 and 5.48/9.48); `A11Y6-02` High source fix/deployment `1553` + owner-confirmed physical mobile pinch-zoom UAT; `P8-06_ACCESSIBILITY_AUDIT_2026-12-15.md`, `A11Y6_HIGH_REMEDIATION_2026-12-16.md` | `A11Y6-04`..`A11Y6-15` active (Medium/Low; classified) | Remaining manual/component accessibility items recorded; no Critical/High; screen-reader UAT remains NOT RUN limitation | Review executed; critical/serious closures verified on Production (done) |
| Responsive behavior review | P8-07: review responsive behavior | **MET** | Production-host 456 route/viewport/theme/locale combinations at `1546`/`1f00e542`; 5 findings `RSP-01`..`RSP-05` recorded (no Critical/High); `P8-07_RESPONSIVE_BEHAVIOR_REVIEW_2026-12-15.md`, progress §84 | `RSP-01`..`RSP-05` active (Low/Low-Medium; recorded/classified; `RSP-04` physical iPhone UAT dependency) | CSS/layout fixes + physical device UAT tracked as non-blocking debt/dependency | Review executed (done) |
| Error/loading/empty states review | P8-08: review error, loading, and empty states | **MET** | Production-host 64 natural records + synthetic interception simulations + GSK tabs at `1546`/`1f00e542`; 8 findings `ELM-01`..`ELM-08` recorded; `ELM-01` and `ELM-06` fixed in `089c14fa`/Coolify `1560` and verified in post-deploy browser en/ar/desktop/mobile; `P8-08_ERROR_LOADING_EMPTY_STATES_REVIEW_2026-12-15.md`, `P8_MEDIUM_REMEDIATION_2026-12-16.md` | `ELM-02`..`ELM-05`, `ELM-07`, `ELM-08` active (Medium/Low; classified) | Remaining error/empty-state refactors and protected UAT tracked as non-blocking/dependency | Review executed; ELM-01/06 post-deploy verification (done) |
| Technical debt recorded | P8-09: record remaining technical debt with severity and rationale | **MET** | P8-09 consolidated inventory in `TECHNICAL_DEBT.md` (14 fields/item) + traceability in `OUTSTANDING_ISSUES.md`; updated through all closures to **67 active** (Critical 0/High 0/Medium 36/Low 30/Info 1); full classification in §4; `P8-09_TECHNICAL_DEBT_CONSOLIDATION_2026-12-15.md`, progress §86 | All 67 active items classified below | None for acceptance; item-level remediation remains tracked debt | Register consistency verified (done) |
| Re-measure and record verified improvements | P8-10: re-measure and record verified improvements | **MET** | P8-10 post-deployment verification at Coolify `1547`/`6bae34e8` with isolated Production-host containers; deterministic bundle/transfer improvements recorded, lab timing caveats recorded, P8-02-T2 inconclusive, smoke 10/10 PASS; `P8-10_VERIFIED_IMPROVEMENTS_2026-12-15.md`, progress §87–88 | `P8-02-T2` Low open/inconclusive; `TD-13` was resolved by this release | Future re-measure only when bundle changes; no blocker | Post-deploy measurement done (done) |

**Acceptance note:** Phase 8 task DONE status never by itself granted acceptance; this matrix reconciles each official criterion against executed evidence. All three acceptance requirements are MET as of 2026-12-16.

---

## 3. Reconciliation of counts and registers

| Metric | Before remediation (`f943a43c`) | After remediation (`089c14fa`) | Historical snapshots preserved |
|---|---:|---:|---|
| Phase 8 tasks DONE | 10 / 10 | 10 / 10 | 100% task completion unchanged |
| Phase 8 acceptance | NOT MET | **MET — 2026-12-16** | Prior NOT MET records preserved in progress history/reports |
| Overall completion | 80 / 100 (80%) | 80 / 100 (80%) | Task denominator unchanged |
| Active canonical debt | 71 | **67** | 79/78/77/76/74/73/72/71 preserved |
| Critical | 0 | **0** | All closures preserved |
| High | 0 | **0** | All closures preserved |
| Medium | 40 | **36** | Composite labels normalized conservatively (higher band) |
| Low | 30 | **30** | Includes Low/Informational composites in Low band |
| Informational | 1 | **1** | PLF-07 |
| Closed in this remediation | — | **4** (`PLF-01`, `PLF-03`, `ELM-01`, `ELM-06`) | PLF-01/03 Medium, ELM-01/06 Low/Medium → counted Medium |
| Family counts (active) | — | Legacy TD/OI 10; P8/TD-14 7; QPF 13; BRF 10; PLF 4; A11Y6 12; RSP 5; ELM 6 | Sum = 67 |

**Closed blockers preserved:** A11Y6-03 (Critical, 2026-12-15), BRF-01 / A11Y6-01 / A11Y6-16 / A11Y6-02 / OI-05 / OI-09 / TD-13 (High, 2026-12-15/16); earlier closures and historical entries untouched.

---

## 4. Classification of all 67 remaining active issues

**Classification rules (plan-based):**
- **Direct acceptance blocker:** open Critical/High finding, release-blocking defect under Plan Rule 2, or missing Phase 8 acceptance evidence. **None (0).**
- **Dependency:** non-blocking Medium/Low whose closure requires an external/policy condition or another workstream (owner decision/approval, schema/index/telemetry authorization, future observation window, physical-device/protected-UAT, or a prerequisite item).
- **Non-blocking debt:** actionable Medium/Low with defined closure criteria and no unmet external/policy dependency; does not block Phase 8 acceptance and remains recorded for future authorized remediation.
- **Informational follow-up:** by-design/informational or accepted trade-off requiring monitoring only.

| ID | Severity | Title | Classification | Plan-based justification |
|---|---|---|---|---|
| `OI-01` | Medium | Orphan booking/user references and deferred booking-user referential policy | **Dependency** | Owner decision pending on booking-user referential policy (RM-BK-01); local residue owner-retained. |
| `TD-01` | Medium | Notification recipient validation and failure classification | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-02` | Low | Startup tournament:* notification template refresh write amplification | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-03` | Medium | Backend unit test failures (12 across six suites) | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-04` | Medium | Migration history integrity (legacy hashes and orphan row) | **Dependency** | Owner duplicate-policy decision + reconciliation annex/partial unique-index approval. |
| `TD-06` | Medium | Migration runner operational safety and image wrapper consistency | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-06` | Low | Build provenance missing (gitCommit unknown) | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-07` | Low | Stale startup-validator required table list (courts, payments) | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-08` | Low | MySQL/MariaDB CLI deprecation warnings on startup | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `TD-12` | Medium | Observability and alert noise reduction for benign startup/worker conditions | **Dependency** | Depends on TD-01/OI-02/OI-07/OI-08 classification fixes and metrics/alert design. |
| `P8-01-F1` | Medium | Branding/splash WebP images dominate landing transfer; no responsive variants | **Dependency** | Owner-approved branding asset optimization pipeline + visual verification. |
| `P8-01-F3` | Low | Origin compression uses default gzip level with no brotli | **Dependency** | Owner-approved nginx compression configuration change + deploy verification. |
| `P8-01-F5` | Low | Third-party Google Fonts dependency | **Dependency** | Owner decision on self-hosting Google Fonts. |
| `P8-01-F2-residual` | Low | Runtime translations fetch remains after local i18n compaction | **Dependency** | Owner decision on i18n/DB translation strategy; runtime fetch intentionally preserved. |
| `P8-02-T1` | Low | Five extra small JS requests from finer UI barrel chunk split | **Informational follow-up** | Accepted trade-off: +5 small JS requests for net -135,123 B JS transfer; no action (Low). |
| `P8-02-T2` | Low | Login navigation harness median +26 ms in small local sample | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `OI-10` | Medium | Frontend lint gate baseline drift on clean branch | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-01` | Low | Outbox poller per-subscriber polling returns 0 rows ~3 polls/s | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-02` | Low | Academy expired-hold scan lacks index leading pending_expires_at | **Dependency** | Owner-approved schema/query rewrite only if the table grows. |
| `QPF-03` | Medium | notification_audit_trail admin list full scan + filesort | **Dependency** | Owner-approved migration/keyset pagination; no schema change authorized. |
| `QPF-04` | Medium/Low | notification_analytics date reports full scan/filesort | **Dependency** | Owner-approved created_at index/filter/query change; no schema change authorized. |
| `QPF-05` | Low/Medium | Redundant/duplicate indexes (9 exact duplicates, 112 prefix pairs) | **Dependency** | Owner-approved migration with constraint/FK/lock review; never drop indexes blindly. |
| `QPF-06` | Low/Medium | checkPermission fetch-all permissions + temporary table per guard | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-07` | Low/Medium | Per-authenticated-request session last_activity UPDATE untrottled | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-08` | Low | Sequential org/route guard queries per request | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-09` | Medium | N+1 read loops in entitlement/settlement/academy/marketplace/template paths | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-10` | Low | Double count+list queries and four separate invoice status counts | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-11` | Low | Leading-wildcard LIKE searches cannot use B-tree indexes | **Dependency** | Owner/UX decision on FULLTEXT or prefix search preserving scope/RBAC filters. |
| `QPF-12` | Low/Informational | Widespread SELECT * / over-fetching in repositories | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `QPF-13` | Medium | Database/query performance observability gap | **Dependency** | Owner approval for DB/server telemetry/instrumentation; no config/restart authorized. |
| `BRF-02` | Medium | Nightly database_backup failures (historical) and residual backup monitoring gap | **Dependency** | Pending observation of two consecutive successful nightly backups + failure/staleness alert validation (BRF-03). |
| `BRF-03` | Medium | Queue/worker/outbox/realtime observability and alerting gap | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `BRF-04` | Low | Historical digest worker failures (Oct 31) not recurring; stale failed records cleanup unverified | **Dependency** | Confirm existing regression test + authorized archive/remove of stale failed jobs. |
| `BRF-05` | Medium | Presence TTL 120 s never refreshed; single-socket disconnect clears presence | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `BRF-06` | Medium | Session revocation/logout does not evict established sockets | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `BRF-07` | Low | Dead/unjoined room targets (finance, marketplace:seller:*, branch:*) | **Dependency** | Authorized room/mapper changes + seller/admin UAT. |
| `BRF-08` | Low/Medium | Single-instance in-memory Socket.IO (no Redis adapter) prevents multi-replica fan-out | **Dependency** | Single-replica constraint/pre-scale gate; Redis adapter required before multi-replica deployment. |
| `BRF-09` | Low | Outbox poller default cursor 0, no overlap guard, misleading processed metric | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `BRF-10` | Low | Worker silently completes unknown jobs; dead job types/unwired handler schedule | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `BRF-11` | Low | Realtime auth/room scoping and reconnect queue/SocketAuth logging gaps | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `PLF-02` | Medium | Mailer logs recipient/subject always and full body under default log transport | **Dependency** | Owner-approved production mail transport/logging config change + authorized mail-flow UAT; production transport currently unset/log. |
| `PLF-04` | Low | Backend URL query redaction covers only token; search query PII and client IP logged | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `PLF-05` | Low | Raw error-object logging potential via pino default err serializer | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `PLF-07` | Informational | Audit persistence stores PII by design; client-error telemetry tables unwired/capable | **Informational follow-up** | Informational by-design audit PII/client-telemetry policy; monitoring/documentation only, no active remediation. |
| `A11Y6-04` | Medium | Missing H1 and skipped heading levels on public pages | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-05` | Medium/Low | Missing landmarks on standalone public pages and no skip link | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-06` | Medium/Low | Identical generic page title on all routes | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-07` | Medium | Password Show/Hide button removed from keyboard tab order | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-08` | Medium | Form errors unassociated/unannounced; required/autocomplete gaps | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-09` | Medium/Low | Toast has no live region role and close button lacks accessible name | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-10` | Medium | Modal/drawer dialog semantics and focus management gaps | **Dependency** | Protected/admin dialog runtime UAT required; GSK public drawer data blocked (0 match rows). |
| `A11Y6-11` | Medium/Low | Public non-GSK match card focusable button with no action | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-12` | Medium | Arabic locale content mostly/entirely English without language tags | **Dependency** | Authorized translation/CMS content authoring + Arabic UAT/manual verification. |
| `A11Y6-13` | Low | prefers-reduced-motion ignored for splash/landing animations | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-14` | Low/Informational | Mobile touch targets <24px on public pages | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `A11Y6-15` | Low | GSK tabs lack ARIA keyboard pattern (arrow keys/aria-controls/roving tabindex) | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `RSP-01` | Low | English LandingLayout header clips CTA at 768-769 px | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `RSP-02` | Low/Medium | Organization/Seller 5-step stepper overflows 16px at 320px | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `RSP-03` | Low/Medium | Landing hero stat 10,000+ clipped 3px at 320px | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `RSP-04` | Low | Public form controls 14px (<16px iOS focus-zoom threshold risk) | **Dependency** | Physical iPhone/Safari UAT required for the <16px focus-zoom risk. |
| `RSP-05` | Low | Arabic RTL steps connectors misdirected/off-grid at md+ widths | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `ELM-02` | Medium | CMS LandingPage maps all fetch failures to 404 Page not found with no Retry | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `ELM-03` | Medium | Many admin/org/public queries ignore error states and show false empty or zero states | **Dependency** | Protected authenticated runtime UAT required after representative UI error-state refactor. |
| `ELM-04` | Low/Medium | Public error surfaces expose raw error details (PublicTournamentsPage and ErrorBoundary) | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `ELM-05` | Low/Medium | Loading and error states lack accessible status/live/alert semantics | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `ELM-07` | Low | GSK public Groups empty copy assumes organizer action; non-GSK Standings omitted silently | **Non-blocking debt** | Actionable debt with defined closure criteria; no open Critical/High severity and no Phase 8 acceptance gate dependency. |
| `ELM-08` | Low | LegalConsent modal offers no in-place Retry and loading spinner has no status semantics | **Dependency** | Registration-step runtime UAT requires authorized authenticated journey. |

**Classification totals:** Direct acceptance blockers **0**; Dependency **23**; Non-blocking debt **42**; Informational follow-up **2**; **total 67**. Severity totals remain **Critical 0 / High 0 / Medium 36 / Low 30 / Informational 1**.

---

## 5. Special follow-up assessments (recorded, not cleaned up)

| Follow-up | Assessment | Phase 8 criterion impact | Action taken / required |
|---|---|---|---|
| Two empty anonymous Docker volumes from earlier failed OI-09 Redis attempts (`2026-12-16T20:03:12Z` / `2026-12-16T20:04:02Z`) | Unused by production; created by Redis `/data` before tmpfs fix; preserved per no-volume-deletion restriction. Operational hygiene only, not an application/performance/UX/debt-record accuracy issue. | **No Phase 8 acceptance blocker** | Left untouched; documented informational operational follow-up for separately authorized cleanup. |
| `004_chart_of_accounts.sql` fresh-baseline self-referential FK limitation | Affects fresh empty baseline seed initialization only; OI-09 disposable run applied baseline + seeds 001–003, 005–009 + idempotent migrations 099/118/155 and succeeded (4 files/36 tests). No Phase 8 performance/UX criterion depends on it; no schema/seed change authorized. | **No Phase 8 acceptance blocker** | Kept documented in OI-09 report/runbook/progress §97; remains operational/seed debt pending separate fix authorization. |
| GitHub Actions execution NOT RUN | Owner CI prohibition in this session/environment; static CI contract checks passed 15/15 in OI-09 remediation; no claim of GitHub Actions execution is made. Phase 7 was accepted under the same recorded limitation; P8 evidence runs on approved Production-host isolated containers. | **No Phase 8 acceptance blocker; recorded limitation** | Report as NOT RUN; no fabricated pass; CI execution remains limitation for future release/pipeline work. |
| Previous OI-09 isolated integration run representative 4 files / 36 tests (not full 171-file suite) | Representative run under owner-approved disposable isolated MySQL/Redis environment with isolation probes and clean teardown; Testcontainers specs not run on Production host (no Docker socket exposed); full integration suite not run. OI-09 closure criteria met per owner decision/Amendment A1-R1. | **No Phase 8 acceptance blocker** | Recorded honestly as representative scope, not full-suite verification. |

---

## 6. Evidence references

- Plan/status/scenario authorities: `COURTZON_RELEASE_READINESS_PLAN.md` (Phase 8 table and acceptance wording, Amendments A1/A1-R1), `COURTZON_RELEASE_PROGRESS.md` (sections 78–99, header/dashboard), `E2E_SCENARIO_MATRIX.md`.
- Phase 8 evidence reports: `P8-01_BUNDLE_LOAD_EVIDENCE_2026-12-15.md`, `P8-02_BUNDLE_OPTIMIZATION_EVIDENCE_2026-12-15.md`, `P8-03_QUERY_PERFORMANCE_REVIEW_2026-12-15.md`, `P8-04_BACKGROUND_REALTIME_REVIEW_2026-12-15.md`, `P8-05_PRODUCTION_LOGGING_SECURITY_REVIEW_2026-12-15.md`, `P8-06_ACCESSIBILITY_AUDIT_2026-12-15.md`, `P8-07_RESPONSIVE_BEHAVIOR_REVIEW_2026-12-15.md`, `P8-08_ERROR_LOADING_EMPTY_STATES_REVIEW_2026-12-15.md`, `P8-09_TECHNICAL_DEBT_CONSOLIDATION_2026-12-15.md`, `P8-10_VERIFIED_IMPROVEMENTS_2026-12-15.md`.
- Remediation/closure reports: `A11Y6-03_REMEDIATION_2026-12-15.md`, `A11Y6_HIGH_REMEDIATION_2026-12-16.md`, `BRF-01_REMEDIATION_2026-12-15.md`, `BRF-01_HISTORICAL_BACKLOG_REMEDIATION_PLAN.md`, `OI-05_REMEDIATION_2026-12-16.md`, `OI-09_REMEDIATION_2026-12-16.md`, `P8_MEDIUM_REMEDIATION_2026-12-16.md`.
- Registers: `TECHNICAL_DEBT.md` — P8-09 Consolidated Active Debt Inventory (all 14 fields per item; updated 67 active), `OUTSTANDING_ISSUES.md` — P8-09 Traceability, Severity and Priority View.
- Production host evidence: `/tmp/cz-p8-accept/evidence/` (`backend-targeted.txt`, `backend-build.txt`, `frontend-targeted.txt`, `frontend-extra.txt`, `frontend-typecheck.txt`, `frontend-build.txt`, `dist-marker-scan.txt`, `nginx-config-test.txt`, `postdeploy-isolation.json`, `postdeploy-browser.json`, `verify-1560.txt`, `verify-1560-rollback.json`); prior evidence under `/tmp/cz-oi09/evidence/`, `/tmp/cz-oi05/`.

---

## 7. Sign-off and limitations

- **Formal decision:** Phase 8 **DONE / acceptance MET — 2026-12-16**; all 10 Phase 8 tasks DONE; overall completion **80/100 (80%)**; remaining debt **67 active** (0 Critical / 0 High / 36 Medium / 30 Low / 1 Informational) recorded and classified; **0 direct acceptance blockers**.
- **Phase 9:** remains **TODO (0/10, 0%)**, not started. The prior-phase acceptance gate is now satisfied, but Phase 9 requires separate explicit owner authorization and was not executed here. No Docker rebuild/rollback rehearsals/DB rollback/Phase 9 claim is made.
- **Honest limitations preserved:** screen-reader/assistive-technology UAT and some physical-device/protected-auth UAT remain NOT RUN for specific non-blocking debt items; full unit/integration suites and GitHub Actions were not run in this review; OI-09 integration evidence is representative 4 files/36 tests; live password-reset email flow not executed (state-changing); no claim of Phase 9 or Phase 10 acceptance.
- **Safety:** no database schema/migration/seed/business-data writes; no Redis/queue/Paymob/payment operations; no secrets exposed; no retained image/volume/backup deletion/prune; no force-push; previous closures/history and unrelated working-tree changes preserved.
