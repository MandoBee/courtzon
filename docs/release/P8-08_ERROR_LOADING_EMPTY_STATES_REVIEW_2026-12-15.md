# P8-08 — Error, Loading, and Empty States Review (2026-12-15, PRODUCTION HOST ONLY, REVIEW-ONLY)

> **Historical status clarification — 2026-12-21:** This report is a historical evidence snapshot prepared on 2026-12-15. Its phase scores, active-item counts, acceptance status, deployment observations and unresolved findings describe that historical date only and must not be interpreted as current status. Current authoritative records are `docs/release/COURTZON_RELEASE_PROGRESS.md` and `docs/release/TECHNICAL_DEBT.md`. Current Phase 8 status: **10/10 DONE — Acceptance MET on 2026-12-16**; current overall completion: **100/100**; current active technical-debt count: **67**. The following governance statuses remain current: **OI-05 OPEN; P10-F04 OPEN; Governance R-01 FAIL / NOT VERIFIED; F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED.** This clarification does not rewrite, invalidate or reclassify the historical findings recorded in this document.

| Field | Value |
|---|---|
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — Phase 8 Task **P8-08: "Review error, loading, and empty states."** |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Deployment | Coolify `[BASELINE_DEPLOYMENT_REDACTED]`, commit `1f00e542ff33d880eae535a3050388f18a4b1ead`, frontend `assets/index-BfaG7zsh.js`, CSS `assets/index-BmTi4WST.css` |
| Review date (UTC) | 2026-12-15 |
| Mode | Review-only — no application/CSS/config/schema/secret/Docker/Git/deploy change; docs local uncommitted |
| Evidence host path (not in repo) | `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/` and `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/out/` |

---

## 1. Executive verdict

**P8-08 verdict: DONE (review-only).**

- The error, loading and empty states of the deployed Production frontend were reviewed with **fresh isolated Production-host browser evidence plus source review**. No Critical or High issue was found in this state review, but **8 findings `ELM-01..ELM-08` (all Open; Medium/Low/Medium-Low)** were recorded. **Phase 8 acceptance remains NOT MET** because these findings and the pre-existing critical/serious findings (A11Y6, BRF-01, PLF, QPF, RSP) are unremediated.
- **Runtime coverage (fresh, Production host, isolated Chromium/Playwright 1.60.0):**
  - **64 naturally observed route states**: 8 public routes/scenarios (`/tournaments/public`, `/tournaments/public/10`, `/tournaments/public/26`, `/tournaments/public/999999999` real 404, `/tournaments/public/not-a-number`, `/nonexistent-public-route-xyz` real CMS 404, `/not-found-check/deep/path` wildcard 404, `/about`) × mobile 390×844 DSF3 / desktop 1440×900 × light/dark × en/ar = **64 records**. All returned HTTP 200 SPA shell; **0 page errors**, **0 layout overflow** (`body.scrollWidth == clientWidth` all 64), actual API 404 observed only for missing resources; no blocked external hosts; only `POST /auth/refresh` was aborted (0 sent).
  - **Client-side interception simulations for state UI only (no server errors, no records created):** delayed public GETs to observe loading UI (list, detail, `/about`); synthetic client-side HTTP 500 responses to observe error UI + **Retry recovery** (public list and detail, mobile en light + desktop ar dark); CMS `/about` synthetic 500 to test error presentation. Synthetic responses were fulfilled in the browser before reaching the server and are classified as **Runtime-observed (client-side simulation)** — not Production server errors.
  - **GSK `/tournaments/public/10` all 6 tabs** clicked read-only in **8 combinations** (2 viewports × light/dark × en/ar): runtime empty-state copy and qualification panel captured.
  - **Detail loading spinner capture** (delayed `/public/tournaments/10`) at mobile en light and desktop ar dark; **malformed-ID infinite spinner** captured in 8/8 combinations.
- **Key confirmed findings:**
  - **ELM-01 (Low/Medium, Runtime-observed)** — `/tournaments/public/not-a-number` renders an **infinite loading spinner** in all 8 combinations: root text length **0**, one visible spinner, 0 buttons/links, 0 alert/status/live regions; never reaches the existing unavailable state. Root cause: `PublicTournamentDetailPage.tsx:47-50` returns `<Spinner />` whenever `!Number.isFinite(tid)` before the error/unavailable branch.
  - **ELM-02 (Medium, Runtime-observed)** — CMS `LandingPage` treats **every fetch failure as HTTP 404 `Page not found` with no Retry**: client-side synthetic 500 on `/about` produces exactly `404 Page not found — Go Home` + page header/footer (textLen 289 en mobile; 388 ar desktop) — **identical wording/rendering to a genuine missing CMS slug** (`/nonexistent-public-route-xyz` real API 404, textLen 289 en mobile; PNG screenshots byte-identical) — and provides no retry; source `LandingPage.tsx:47-58,77-85`. Loading spinner has no status semantics.
  - **ELM-03 (Medium, Source-reviewed; protected runtime NOT RUN)** — Many admin/org/public data queries ignore `isError` and render **false empty or zero states with no retry**. Shared `AdminDataErrorState` is used by only **3** surfaces (`AdminDashboard.tsx:44`, `OrdersPage.tsx:45`, `BookingsTable.tsx:181`; FinanceDashboard has a custom error block); confirmed examples: `OrganisationListPage.tsx:56,70,329` → “No organisations found.”; `AuditLogPage.tsx:29,34,61-62` → “No audit logs found.”; `AcademyListPage.tsx:6,8,31` → “No academies yet”; `UserListPage.tsx:68,95,215` → “No users found”; `ProductsPage.tsx:18,43,72` → bare `Loading...` then empty table, no error/empty copy; `AccountingDashboardPage.tsx:31,40-45,51-55` → all-zero dashboard fallback; public `ContactFormBlock.tsx:53,67,229,297` silently defaults countries/options to empty. Heuristic static scan: **90 of 266** files using `useQuery` lacked a recognized error-handling marker (upper-bound indicator; 6 representative files manually confirmed).
  - **ELM-04 (Low/Medium, Runtime-observed + Source-reviewed)** — Error detail exposure: public list error appends raw error message `(... Request failed with status code 500)` (`PublicTournamentsPage.tsx:33-34`, runtime both combos), and `ErrorBoundary.tsx:40` renders raw `this.state.error?.message` in its fallback; “Try again” only clears boundary state without refetch/reload.
  - **ELM-05 (Low/Medium, Runtime-observed + Source-reviewed)** — Loading/error states lack accessible status semantics: runtime public list loading spinner `role=null`, no `aria-label`, 0 status/alert/live/aria-busy; detail loading spinner text `""`, no label/roles; list/detail error cards, 404 screens, CMS loading/error screens all `alertCount=0`, `live=[]`; source `Spinner.tsx`, `PageLoader` (`App.tsx:329-334`), `LandingPage`, `PublicTournamentsPage`, `PublicTournamentDetailPage`, `LegalConsent` have no `role=status`/`aria-live`/`aria-busy`; `AdminDataErrorState` is a positive exception (`role="alert"`). P8-06 explicitly deferred loading/error states to P8-08.
  - **ELM-06 (Low/Medium, Runtime-observed)** — **Unresolved template placeholders in GSK Qualification panel**: all 8 GSK combinations show literal `Top {2} per group{} · ordering: {rank}` (plus “All group matches must be completed before qualification.”). Root cause: `GskCompetitionViews.tsx:272` (and `:149`) default string uses double braces `Top {{top}} per group{{third}} · ordering: {{ordering}}`, while `i18n/index.ts:105` replaces **single-brace** `{k}` → leaves outer braces (`{2}`, `{}`, `{rank}`); generated defaults confirm double-brace key `tournaments.hub.gsk.qualRuleText` (and latent second key `financial_position.open_entitlements`).
  - **ELM-07 (Low, Runtime-observed + Source-reviewed)** — GSK public **Groups** empty state shows organizer-only instruction “Groups have not been generated yet. Generate groups from the competition actions.” to anonymous viewers with no control (`GskCompetitionViews.tsx:24-26` reused by public detail `:249`; present in all 8 combinations); non-GSK `/tournaments/public/26` silently omits the Standings section when empty (`PublicTournamentDetailPage.tsx:326` `standings.length > 0 &&`, no explanation) while rendering details + 1-fixture Bracket. Strong positives coexist: GSK Matches/Knockout/Standings empty messages are explicit; GSK Qualification pending read-only copy exists when no group stage; `NotFoundPage` has clear 404 + Back to Home; public list/detail Retry works.
  - **ELM-08 (Low, Source-reviewed; runtime NOT RUN)** — `LegalConsent` modal (used in player/org/seller registration later steps and subscription modal): loading spinner has no status/label; on document load failure it renders “Unable to load this document right now. Please try again later.” with **no Retry button** (user must close/reopen modal); empty blocks show “No content available.” (`LegalConsent.tsx:24-31,103-130`). Runtime modal test NOT RUN because component is not rendered on step 1 and form progression is prohibited.
- **Positive results (fresh):**
  - Public list error and retry: after client-side synthetic 500 (2 attempts due default retry=1), card shows an explicit error and **Retry button recovers to the 9-tournament list** (textLen 258 → 1152) in both mobile en light and desktop ar dark; error is never presented as empty.
  - Public detail error/retry: synthetic 500 shows “Unable to load this tournament. Please try again.” + Retry, **Retry recovers to the real tournament detail** (textLen 55 → 500) in both combos; natural real HTTP 404 `/999999999` shows “This tournament is unavailable or not public.” + back link with **no retry loop** (API 404 observed, 8/8 combos, textLen 74).
  - Loading indicators appear for delayed public GETs and disappear on success: list spinner during delay while page header visible; detail spinner (text `""` during delay, then detail 504 chars); CMS `/about` spinner with header/footer layout stable (999/1098 chars after load); `0` body overflow all runtime states.
  - `/not-found-check/deep/path` wildcard 404 (`NotFoundPage`): `404 Page Not Found` + explanatory sentence + `Back to Home` link, textLen 92 all 8 combos, no page errors.
  - GSK empty tabs: Overview content, Matches “No matches yet.”, Knockout “Knockout stage not generated yet.”, Standings “No standings available yet.”; public GSK file has 0 matches/bracket rows so no false data; non-GSK `/26` renders 1 real fixture in Bracket (not blank).
  - Shared/defensive components exist in source (not executed in this review): `AdminDataErrorState` (`role=alert`, maps 403/401/5xx/network, explicitly never echoes backend details, unit tests present), `MatchErrorState` (distinguishes 404/403/401/network, 13 tests present), `AdminDashboard` skeleton/loading + error/retry, `FinanceDashboardPage` explicit error block, `PublicTournamentsPage.spec` / `PublicTournamentDetailPage.spec` cover error/retry/404-vs-transient/genuine-empty, `AuthCheckFailed` retry + `aria-busy` avoiding false logout, root/AppContent/layout `ErrorBoundary` wrappers exist (`App.tsx:942-960`, `AppLayout.tsx:505`, `LandingLayout.tsx:201`, `AdminLayout.tsx:65`, `OrgLayout.tsx:33`, `CoachLayout.tsx:78`, `RefereeLayout.tsx:86`), `retryUnlessNotFound` avoids retrying 404.
  - 64/64 natural runtime records: HTTP 200, **0 page errors**, **0 body horizontal overflow**; `POST /auth/refresh` blocked on all 8 PartA contexts (0 sent), no other blocked writes/hosts; all 8 GSK tab combos no page errors; no overflow.

---

## 2. Official task scope and acceptance criteria

- **Plan task:** Phase 8 — Performance, Quality, and UX, **P8-08 — "Review error, loading, and empty states."** (`COURTZON_RELEASE_READINESS_PLAN.md`).
- **Phase 8 acceptance criterion (verbatim):** *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*
- **P8-08 scope executed:** review loading states (initial loading, API/query loading, spinners/skeletons, delayed responses, blank-screen prevention, layout shift, accessibility/understandability), error states (network/server errors, validation/auth where safely observable, failed data loading, timeout/retry, error boundaries, user-facing messages/internal detail exposure, retry semantics), empty states (empty lists/tables, no search results, empty tournament/match sections, empty CMS sections, recovery guidance), and consistency/localization/theme/mobile-desktop behavior; record findings with severity/owner/evidence/closure and NOT RUN/BLOCKED items.
- **Review-only decision:** no remediation authorized under P8-08. No application/CSS/config/database/Redis/Docker/Git/deploy change made; findings routed to TD-20/OI-16 for an authorized follow-up.
- **Safety constraints honored:** no login/session creation, no form submission or step progression, no business operation, no record create/update/delete, no payment call, no deliberate Production server error; client-side interception simulations were performed only in isolated browser contexts and are labeled as such.

---

## 3. Verified Production deployment identity

| Item | Evidence (verified fresh on Production host) |
|---|---|
| Coolify deployment | `[BASELINE_DEPLOYMENT_REDACTED]` |
| Deployed commit | `1f00e542ff33d880eae535a3050388f18a4b1ead` |
| Local HEAD / branch | `1f00e542ff33d880eae535a3050388f18a4b1ead` / `fix/courtzon-live-phase1` (unchanged; no commit/push) |
| Production host | `[PRODUCTION_HOST_REDACTED]` |
| Frontend entry asset | `assets/index-BfaG7zsh.js` (baseline; P8-02 local optimization **not deployed**) |
| Production containers (at `2026-12-15T18:09:23Z`) | `[FRONTEND_CONTAINER_REDACTED]` **healthy**; `backend-...` **healthy**; `mysql-...` **healthy**; `redis-...` **healthy**; frontend/backend/mysql images `1f00e542...`; all `Up 15 hours` |
| Backend internal health | `internal_backend_health_http=200`, `{"status":"ok","service":"courtzon-v2-backend",... "database":{"status":"ok"},"redis":{"status":"ok"},...}` at `2026-12-15T18:09:22.806Z` (checked inside backend container; no secrets) |
| Public shell | `https://courtzon.cloud/` HTTP **200**, frontend asset `assets/index-BfaG7zsh.js` at `18:09:23Z`; note public `/health` path returns SPA shell HTML (not used as health proof; internal health used instead) |
| Browser tooling | `mcr.microsoft.com/playwright:v1.60.0-noble`; Playwright **1.60.0** (Chromium 148 headless), read-only node_modules `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/node_modules` |
| Identity / isolation artifacts | `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/identity.txt`, `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/isolation.json`, `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/backend-health.json` |

**P8-02 remains unpublished:** its 10 uncommitted local frontend files are untouched and not attributed to Production; Production served baseline `assets/index-BfaG7zsh.js` throughout.

---

## 4. Isolation and safety evidence

| Control | Executed evidence |
|---|---|
| Isolated proof container | Fresh `node:22-alpine` container on Production host, Docker **default bridge** (`--network bridge`; no `--network host`, no compose network), `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/isolation.mjs` → `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/isolation.json` at `2026-12-15T17:53:24.954Z`. |
| Isolation probe | Hostname `9317afadfee7`; interfaces `lo` + `eth0 172.16.0.2`; **48 TCP attempts / 0 connected**; compose names + `mysql/redis/backend/frontend/host.docker.internal` all `ENOTFOUND`; `172.17.0.1` / `127.0.0.1` / `[PRODUCTION_HOST_REDACTED]` on 3306/6379/3000/5173 → timeout/refused; verdict `ISOLATED (0 successful TCP connections)`. |
| Environment | env keys **5** (`HOME`, `HOSTNAME`, `NODE_VERSION`, `PATH`, `YARN_VERSION`), **0 sensitive key names**, **0 sensitive values**. Audit browser containers had no DB/Redis/Paymob/secret env. |
| Browser restriction | Route guard allowed only `courtzon.cloud`, `www.courtzon.cloud`, `fonts.googleapis.com`, `fonts.gstatic.com`; all other hosts aborted; **all non-GET/HEAD/OPTIONS aborted before network**; service workers blocked; fresh context per viewport/theme/locale with only `localStorage` locale/theme. |
| Blocked writes | PartA/B logs: only **`POST /auth/refresh`** aborted across contexts (0 sent); no login/session/form submit/business/payment operation; no DB/Redis/queue/Production record write; no external blocked hosts in PartA/B (`blockedHosts=[]`). |
| Client-side simulations clearly bounded | Delayed/synthetic-500 scenarios used Playwright `route` delay/fulfill **in the browser** on public GET endpoints (`/public/pages/about`, `/public/pages/privacy`, `/public/tournaments`, `/public/tournaments/10`); fulfilled 500 responses never reached the server and caused **no Production error** and **no data mutation**. Natural observations separately used real Production 404s (`/public/tournaments/999999999`, `/public/pages/nonexistent-public-route-xyz`). No records created/modified/deleted. |
| Data minimisation | No raw PII/secrets/tokens/cookies/credentials exported; screenshots are anonymous public UI only and stored host-side `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/out/screenshots/` (13 valid PNGs; not copied to repo). |
| Cleanup | Removed only own `cz-p8-08-partA`, `cz-p8-08-partB`, `cz-p8-08-detail`; **0 `cz-p8-08-*` containers remain**; production containers/images/volumes untouched and healthy (verified `18:09:23Z`). |
| Workspace preservation | No reset/stash/clean/checkout/rebase/cherry-pick/stage/commit/push/rebuild/deploy; P8-02's 10 files and pre-existing unrelated working-tree changes preserved; only release docs touched locally uncommitted. |

---

## 5. Routes and scenarios actually reviewed

### 5.1 Naturally observed runtime matrix (64 records = 8 routes × 2 viewports × 2 themes × 2 locales)

- **Viewports:** mobile `390×844` DSF3 Android/touch; desktop `1440×900` DSF1; themes light/dark; locales `en`/`ar`.
- **Routes/scenarios:** `/tournaments/public`; `/tournaments/public/10` (GSK detail; 0 matches); `/tournaments/public/26` (non-GSK detail; 1 bracket fixture); `/tournaments/public/999999999` (**real API 404**, terminal unavailable state); `/tournaments/public/not-a-number` (malformed ID); `/nonexistent-public-route-xyz` (**real `/public/pages/...` 404** CMS 404 page); `/not-found-check/deep/path` (wildcard `NotFoundPage`); `/about` (CMS success via `/public/pages/about` + public layout).
- **Additional runtime scenarios:** public list delayed loading + synthetic 500/Retry at mobile en light and desktop ar dark (4 records in PartB); detail delayed loading/synthetic 500/Retry (2+2 records; loading re-captured separately at both combos); CMS `/about` delayed loading + synthetic 500 at both combos; GSK tabs (Matches/Groups/Qualification/Knockout/Standings/Overview) at all 8 combos; natural 404 detail/NotFound/non-GSK/CMS-404 screenshots.
- **Not runtime-tested routes:** all authenticated/admin/org/seller/player pages, `/forgot-password` etc. loading/error runtime beyond source review, `/payments/return` (avoid payment flow), registration steps beyond initial form (LegalConsent), form submissions/validation errors.

### 5.2 Source-reviewed scope

- Shared components: `ErrorBoundary.tsx`, `AdminDataErrorState.tsx`, `MatchErrorState.tsx`, `EmptyStateCard.tsx`, `Skeleton.tsx`, `Spinner.tsx`, `Toast.tsx` (existing A11Y6-09 preserved), `LegalConsent.tsx`, `RouteGuards.tsx`.
- Public: `App.tsx` route/loading/boundary structure; `LandingPage.tsx`; `PublicTournamentsPage.tsx`; `PublicTournamentDetailPage.tsx`; `GskCompetitionViews.tsx`; `ContactFormBlock.tsx`; `ContactInfoBlock.tsx`; `LocationMapBlock.tsx`; `NotFoundPage.tsx`; `services/api.ts`; `lib/queryClient.ts`; `utils/errors.ts`; `i18n/index.ts` + `translation-defaults.generated.ts`.
- Protected data pages sampled after static scan: `AdminDashboard.tsx`, `OrdersPage.tsx`, `BookingsTable.tsx`, `FinanceDashboardPage.tsx`, `OrganisationListPage.tsx`, `AuditLogPage.tsx`, `AcademyListPage.tsx`, `UserListPage.tsx`, `ProductsPage.tsx`, `AccountingDashboardPage.tsx`, `LegalConsent` usages (`PlayerRegisterPage.tsx:326`, `OrganizationRegisterPage.tsx:412`, `SellerRegisterPage.tsx:404`, `SubscriptionRequestModal.tsx:298`).
- Existing tests inspected read-only (not executed): `AdminDataErrorState.test.tsx`, `MatchErrorState.spec.tsx`, `PublicTournamentsPage.spec.tsx`, `PublicTournamentDetailPage.spec.tsx`, `LandingPage.contact.test.tsx` sections.

---

## 6. Loading-state findings

**Observed loading behavior (runtime):**

| Scenario | Loading UI observed | Accessible semantics observed | Transition |
|---|---|---|---|
| `/tournaments/public` delayed `/public/tournaments` (mobile en light; desktop ar dark) | Header/shell + centered `.animate-spin` (`DIV.animate-spin round ...`, `parentText=""`) | spinner `role=null`, `aria-label=null`, parent role null; `live=[]`, `alert=0`, `status=0`, `ariaLive=0`, `aria-busy=0` | Spinner disappears; list renders 9 tournaments, textLen 155 → 1152; no overflow |
| `/tournaments/public/10` delayed `/public/tournaments/10` (both combos; dedicated capture) | **Only** centered spinner in `#root`; `root.innerText=""` (textLen 0); no back link/header | spinner no role/aria-label; 0 alert/status/live/aria-busy | Detail renders 500–504 chars; no overflow |
| `/about` delayed `/public/pages/about` (mobile en light; desktop ar dark) | Landing header/footer remain + spinner `DIV.animate-spin.h-10.w-10` | spinner no role/aria-label; 0 alert/status/live; footer text visible | Content renders 999/1098 chars; no overflow |
| `/tournaments/public/not-a-number` | **Permanent spinner** — textLen **0**, 1 spinner, **0 buttons/links**, no error branch, 8/8 combinations | no role/aria-label/alert/status/live/aria-busy; no recovery control | Never completes; **ELM-01** |
| Source: global `PageLoader`, `BrandedSplash`, `Spinner`, `LegalConsent`, admin pages | `Spinner.tsx` bare spinner; `PageLoader` (`App.tsx:329-334`) fullscreen spinner no text/role; startup splash overlay; `LegalConsent` modal spinner; many admin pages use bare `Loading...`/spinner; `AdminDashboard` skeleton | no `role=status`/`aria-live`/`aria-busy` on public loading containers; `AdminDataErrorState` is `role=alert` only for errors; no loading announcement found | Source-reviewed; protected loading runtime NOT RUN |

**Positive loading findings:** all public async screens (list, detail, CMS, LegalConsent source) render a visible loading indicator rather than a blank screen (except the malformed-ID path in ELM-01); delayed responses resolve cleanly with no layout overflow; `AdminDashboard` and `MatchesManager` show skeletons in source; shared `Spinner`/`Skeleton` components exist.

**Loading findings:** ELM-01 (permanent spinner for non-finite tournament ID), ELM-05 (loading indicators lack accessible status/labels/`aria-busy`; includes `PageLoader`, `Spinner`, splash, `LegalConsent`), ELM-01 also missing any recovery action. Initial-load CLS was not re-measured in P8-08 (P8-01 historical lab CLS 0.0012 desktop / 0 mobile remains historical evidence only).

---

## 7. Error-state findings

**Runtime-observed error states:**

| Scenario | Actual UI observed | Recovery / semantics |
|---|---|---|
| Natural 404 `/tournaments/public/999999999` (real API `/public/tournaments/999999999` = 404) — 8/8 combos | Text: `This tournament is unavailable or not public.` + link `← Back to public tournaments`; textLen 74; no h1/header/footer (top-level route) | Back link works; no Retry (correct for 404; `retryUnlessNotFound` source); `alert=0`, `live=[]`; API 404 observed, SPA shell HTTP 200 |
| Synthetic 500 on `/public/tournaments/10` (client-side fulfill; 2 combos) | Text: `Unable to load this tournament. Please try again.` + `Retry`; textLen 55; distinct from 404/not-found; no raw server details | **Retry succeeds** → real detail textLen 500; `alert=0`, `live=[]`; retries observed 2 client-side 500 fulfillments then success |
| Synthetic 500 on `/public/tournaments` (client-side fulfill; 2 combos) | Text: `Failed to load public tournaments. Please try again later. (Request failed with status code 500)` + `Retry`; textLen 258; not shown as empty | **Retry succeeds** → list textLen 1152; **raw error message exposed [ELM-04]**; `alert=0`, `live=[]` |
| Synthetic 500 on `/public/pages/about` (client-side fulfill; 2 combos) | Text: `404 Page not found` + `Go Home` + full landing header/footer; textLen 289 (en mobile) / 388 (ar desktop); **identical English wording to genuine missing CMS slug** (`/nonexistent-public-route-xyz` real 404, textLen 289); screenshot bytes identical (`cms-error` vs `cms-natural-404` both 52,394 B) | **No Retry**, only hard `<a href="/">Go Home</a>`; `alert=0`, `live=[]`; **ELM-02** |
| Natural CMS missing slug `/nonexistent-public-route-xyz` (real `/public/pages/...` 404) — 8/8 combos | `404 Page not found` + `Go Home` + landing header/footer; textLen 289–388 depending theme/locale; API 404 observed; h1 `['404']`; in ar still English “404 Page not found / Go Home” (existing A11Y6-12) | Go Home link; no Retry; no alert/live |
| Natural wildcard `/not-found-check/deep/path` — 8/8 combos | `404 Page Not Found` + `The page you're looking for doesn't exist or has been moved.` + `Back to Home`; h1 `Page Not Found`; textLen 92; top-level no header/footer | Back to Home link; no page errors; ar still English (A11Y6-12); no alert/live |
| Malformed `/tournaments/public/not-a-number` — 8/8 combos | Permanent spinner only (see ELM-01); no error message, no back/home link | **ELM-01** |
| Error detail exposure / boundaries (source-reviewed) | `PublicTournamentsPage.tsx:33-34` appends `error.message`; `ErrorBoundary.tsx:40` renders `this.state.error?.message` in fallback; root `<ErrorBoundary>` wraps app (`App.tsx:942`) and inner wraps `AppContent` (`App.tsx:948-960`); layout boundaries exist (`AppLayout.tsx:505`, `LandingLayout.tsx:201`, `AdminLayout.tsx:65`, `OrgLayout.tsx:33`, `CoachLayout.tsx:78`, `RefereeLayout.tsx:86`); no direct ErrorBoundary unit test found (layout tests mock it) | ErrorBoundary fallback has a button “Try Again” that resets local state only (`ErrorBoundary.tsx:42-47`); no refetch/reload; no role alert; `componentDidCatch` console.error line 23 (related PLF-03 console context) |
| Protected/auth error states (source-reviewed only) | `AdminDataErrorState` role=alert maps 403/401/5xx/network, never echoes backend details, retry for transient; `MatchErrorState` maps 404/403/401/network; `AuthCheckFailed` shows retry + `aria-busy`, avoids false logout; `AccessDenied` has dashboard link; both AuthCheckFailed/AccessDenied hardcoded English | Protected runtime NOT RUN (no login/session) |

**Systemic source-reviewed error-state gap (ELM-03):** shared error handling exists but adoption is narrow; `AdminDataErrorState` imported/used in only 3 admin surfaces (`AdminDashboard.tsx:44`, `OrdersPage.tsx:45`, `BookingsTable.tsx:181`); FinanceDashboard has a custom error block (`FinanceDashboardPage.tsx:64-73`); examples of ignored query errors (false empty/zero):
- `OrganisationListPage.tsx:56` `const { data, isLoading } = useQuery`; `:70` `data?.data || []`; `:329` `No organisations found.`
- `AuditLogPage.tsx:29`, `:34`, `:61-62` → `No audit logs found.`
- `AcademyListPage.tsx:6,8,11,31` → `No academies yet`
- `UserListPage.tsx:68,95,215` → `No users found`
- `ProductsPage.tsx:18,43,72` → `Loading...` then empty table (no empty/error copy)
- `AccountingDashboardPage.tsx:31,40-45,51-55` → `const s = stats || {all zeros}` (zero KPI fallback on error)
- Public `ContactFormBlock.tsx:53,67,229,297` → countries/options query failures fall back to empty selects with no message/retry
- Heuristic static scan: **90 of 266** `.tsx` files using `useQuery` lacked any recognized error-handling marker (`isError`/`error`/shared error component/error copy); not all 90 were manually verified — six representative files above were manually confirmed. Protected runtime states NOT RUN; source-reviewed only.

**Error-state positives:** `PublicTournamentsPage`/`PublicTournamentDetailPage` distinguish error from empty/404, Retry recovers in runtime; `retryUnlessNotFound` avoids retrying 404; `AdminDataErrorState` tests cover 403/no echo/5xx/network/401; `MatchErrorState` tests cover 13 cases; `NotFoundPage` clear 404; `services/api.ts` single-flight refresh/401 handling (source); root/layout ErrorBoundary wrappers present (source).

---

## 8. Empty-state findings

**Runtime-observed empty states (GSK `/tournaments/public/10`, all 6 tabs × 8 combinations = 48 tab captures; data has 0 matches/bracket rows):**

| Tab | Runtime copy / data-testid | Assessment |
|---|---|---|
| Overview | Tournament description + Details/Venue (`data-testid="public-gsk-overview"`) | Normal content; no empty issue |
| Matches | `No matches yet.` (`data-testid="public-gsk-matches-empty"`) | Clear empty state; localized? English in ar (existing A11Y6-12) |
| Groups | `Groups have not been generated yet. Generate groups from the competition actions.` (`data-testid="gsk-groups-empty"`) | **ELM-07**: organizer-only instruction shown to anonymous public viewer; no action control exists; public page should say published-pending without organizer action |
| Qualification | `Qualification rules Top {2} per group{} · ordering: {rank} All group matches must be completed before qualification.` (`data-testid="gsk-qualification"`, `gsk-qual-incomplete`) | **ELM-06**: unresolved placeholder syntax (values present but wrapped in literal braces); incomplete guidance is clear; no qualified list (honest, since matches incomplete) |
| Knockout | `Knockout stage not generated yet.` (`data-testid="gsk-knockout-pending"`) | Clear read-only pending state |
| Standings | `No standings available yet.` (`data-testid="public-standings-heading"` remains) | Clear empty state |

**Non-GSK `/tournaments/public/26`:** renders description + Details + Venue + Bracket (`1 match(es) awaiting players.`, data-testid `public-bracket-heading`, `public-bracket`) but **Standings is omitted entirely** (`standingsHeading=false`; `h2s = Details, Venue, Bracket`) — no indication whether standings are unpublished/not applicable; source `PublicTournamentDetailPage.tsx:326` guards with `standings.length > 0 &&` without an else empty state. **ELM-07** (low).

**Other empty-state observations (source-reviewed / not runtime-forced):**
- `/tournaments/public` genuine empty list: source `PublicTournamentsPage.tsx:41-43` shows plain `No public tournaments right now.` inside a Card; no retry/refresh action; existing test `PublicTournamentsPage.spec.tsx:68` asserts genuine empty state preserved (test not executed). Runtime empty list NOT RUN (Production has 9 public tournaments; no records were created/deleted).
- `LandingPage` no blocks: `No content yet.` (`LandingPage.tsx:170-174`), tested in `LandingPage.contact.test.tsx:118-120` (not executed); ContactInfoBlock empty configured → “No contact information configured yet.”; LocationMapBlock no map → “Map not configured yet.” + CMS guidance (source/tests). Runtime empty CMS blocks NOT RUN.
- `LegalConsent` document blocks empty → “No content available.” (`LegalConsent.tsx:130`); runtime NOT RUN (step-gated).
- `NotFoundPage` 404 has explanation + Back to Home (runtime observed 8/8; positive).
- Auth-protected empty lists/tables/notifications/search-empty states: source-reviewed only; e.g., `NotificationBell` empty text, many tables `No X found.`; protected runtime NOT RUN. Existing A11Y6-11 inert match card and A11Y6-12 Arabic content remain open and unchanged.

---

## 9. Accessibility, localization, and responsive observations relevant to these states

- **Accessible announcements (runtime + source):** no loading/error/empty state on public routes exposed `role=status`, `role=alert`, `aria-live`, or `aria-busy` in our DOM captures: all 64 PartA records `alertCount=0`, `live=[]`; all list/detail loading/error snapshots `status=0`, `alert=0`, `live=[]`, `aria-busy=0`; all 8 GSK tab combos `alert=0/status=0/live=[]`; spinner elements have `role=null` and `aria-label=null`. This directly extends the P8-06 note that loading/error states were deferred to P8-08; **ELM-05** records it without duplicating A11Y6-08 (form errors) or A11Y6-09 (Toast). Positive exception: `AdminDataErrorState` uses `role="alert"` and hides backend details; `AuthCheckFailed` has `aria-busy` (source).
- **Localization:** Arabic `lang=ar dir=rtl` applied correctly on every ar runtime record; however all public tournament/error/empty copy (`Public Tournaments`, `Failed to load...`, `No matches yet.`, `Groups have not been generated...`, `404 Page not found`, `NotFoundPage` text) remains English in ar — existing **A11Y6-12** (preserved, not duplicated); GSK Qualification template placeholder bug occurs in both en and ar (**ELM-06**); `PublicTournamentsPage` raw error message / fixed English messages have no i18n keys. Protected `AuthCheckFailed`/`AccessDenied` also hardcoded English (source).
- **Themes/viewports:** light and dark rendered all error/loading/empty states with no visual break reported by DOM checks; all 64 PartA records `body.scrollWidth == document.documentElement.clientWidth` (0 overflow); PartB/pixel-delay states no overflow; screenshots captured both mobile en light and mobile ar dark for GSK Groups empty. P8-07 responsive findings (`RSP-01..05`) remain unchanged; none of the P8-08 states re-verified at 320/768 fixes (not in scope).
- **Actionability:** GSK Groups empty copy tells anonymous user to “Generate groups from the competition actions” with no such control (ELM-07); LegalConsent error says “Please try again later” but offers no Retry (ELM-08); CMS error offers only hard `Go Home` reload (ELM-02); public list/detail Retry buttons are real, enabled, and worked in runtime.
- **Consistency:** `PublicTournamentsPage` and `PublicTournamentDetailPage` error styling is bare Card paragraphs with no shared component/role; admin pages mix `AdminDataErrorState`, custom error blocks, `EmptyStateCard`, bare text/spinner/skeleton (`ProductsPage` bare `Loading...`, `AccountingDashboard` zeros); shared `EmptyStateCard`/`Spinner`/`Skeleton` exist in source but adoption is inconsistent (ELM-03/ELM-05). `EmptyStateCard` icons are raw emoji without `aria-hidden` (source observation; not separately graded in P8-08).
- **Initial loading:** startup splash overlay is visual (dots/logo/tagline) without `role=status`/`aria-busy`; `PageLoader` fallback bare spinner; P8-01 measured splash/load performance and P8-06 measured reduced-motion splash; P8-08 records missing accessible loading announcement under ELM-05.

---

## 10. Findings with severity, owner, evidence, and closure criteria

All findings are **Open** — remediation not authorized under review-only P8-08; no code/CSS/config changed. Owner: **Frontend (release engineering)**, prioritisation by owner.

| ID | Severity | Category | Route / component | Evidence (classification) | User impact | Closure criteria |
|---|---|---|---|---|---|---|
| **ELM-01** | **Low/Medium** | Loading / error | `/tournaments/public/not-a-number`; `PublicTournamentDetailPage.tsx:47-50` | **Runtime-observed**: 8/8 combos textLen 0, spinner only, 0 buttons/links, 0 error/alert/status/live; source `if (isLoading \|\| !Number.isFinite(tid)) return Spinner`; screenshot `detail-not-a-number-infinite-spinner-mobile-en-light.png` | Blank spinner page forever for malformed/bookmarked ID; no explanation/back navigation; screen readers receive no status | Render explicit unavailable error + back link for non-finite IDs (no spinner), add `role=alert`; add regression test for `not-a-number`/`NaN`; verify 8 combos runtime after deploy |
| **ELM-02** | **Medium** | Error | All CMS LandingPage slugs (`/about`, `/mission`, `/contact`, etc.); `LandingPage.tsx:47-58,69-85` | **Runtime-observed (client-side synthetic 500 at 2 combos)**: `/about` 500 → `404 Page not found Go Home` textLen 289/388, identical wording + byte-identical screenshot to natural missing slug real 404; no Retry; source catch sets `Page not found` for all failures | Transient network/5xx errors misrepresent pages as non-existent; user loses content with only full-page home link; real 404 and server failure indistinguishable | Separate 404 vs network/5xx in LandingPage; retryable error card with Retry + Home, `role=alert`; add unit tests for 404 vs 500/network; verify both paths runtime after deploy |
| **ELM-03** | **Medium** | Error / empty | Admin/org data pages + public `ContactFormBlock`; examples `OrganisationListPage.tsx:56,70,329`, `AuditLogPage.tsx:29,34,61-62`, `AcademyListPage.tsx:6,8,31`, `UserListPage.tsx:68,95,215`, `ProductsPage.tsx:18,43,72`, `AccountingDashboardPage.tsx:31,40-45,51-55`, `ContactFormBlock.tsx:53,67,229,297` | **Source-reviewed** (protected runtime NOT RUN): `AdminDataErrorState` only 3 usages + Finance custom block; six examples ignore `isError` → false empty/zero or unavailable selects; heuristic static scan 90/266 files with `useQuery` lacked recognized error marker | Admin/org users may read failed queries as zero/empty (including finance zeros), make wrong decisions; no retry; public contact form options may be inexplicably empty | Standardize query error handling via shared `AdminDataErrorState`/error component on data views; never map error→empty/zero; add error/retry tests per page; runtime UAT after authorized login |
| **ELM-04** | **Low/Medium** | Error | `PublicTournamentsPage.tsx:33-34`; `ErrorBoundary.tsx:23,38-47`; `LandingPage.tsx:129` JSON.parse risk | **Runtime-observed**: list 500 card shows `(Request failed with status code 500)`; **Source-reviewed**: ErrorBoundary renders raw `this.state.error?.message`, reset only local state, no role alert; unguarded `JSON.parse(block.content)` in LandingPage can surface SyntaxError through boundary; console.error exists (PLF-03 context) | Technical/internal error text leaks into user UI; raw JS errors can confuse users; “Try again” may rethrow persistent error without recovery options | Remove raw `error.message` from user UI (map friendly messages; keep technical details in logs/telemetry); ErrorBoundary fallback localized safe text + reload/home recovery; safe JSON parse in CMS blocks; tests assert no raw message echo |
| **ELM-05** | **Low/Medium** | Loading / error accessibility | `Spinner.tsx:12-24`; `PageLoader` `App.tsx:329-334`; `PublicTournamentsPage.tsx:28-40`; `PublicTournamentDetailPage.tsx:47-76,235,281`; `LandingPage.tsx:69-85`; `LegalConsent.tsx:103-110`; splash | **Runtime-observed**: all public spinners/error/404/empty states 0 `role=status/alert`, 0 `aria-live`, 0 `aria-busy`, spinner no label; **Source-reviewed** shared components lack status semantics; P8-06 deferred loading states to P8-08 | Screen-reader users get no announcement that data is loading, failed, or empty; spinner-only screen (textLen 0) is silent | Add `role=status`/visually hidden loading text or surrounding `aria-busy` to Spinner/PageLoader/splash/async containers; `role=alert`/`aria-live` to async error/empty surfaces; add a11y tests/runtime DOM verification; preserve A11Y6-08/09 findings unchanged |
| **ELM-06** | **Low/Medium** | Empty / localization | GSK public Qualification tab `/tournaments/public/10`; `GskCompetitionViews.tsx:149,272`; `i18n/index.ts:105`; `translation-defaults.generated.ts` | **Runtime-observed**: 8/8 combos render `Top {2} per group{} · ordering: {rank}` + incomplete message; **Source-reviewed** double-brace default vs single-brace interpolation leaves outer braces; second double-brace key `financial_position.open_entitlements` latent | Broken rule text visible on public GSK tournament page; users see technical `{2}`/`{}`/`{rank}` placeholders | Change default/translation strings to single-brace placeholders (or make interpolation handle both), add interpolation tests for `tournaments.hub.gsk.qualRuleText` + `financial_position.open_entitlements`; verify en/ar runtime |
| **ELM-07** | **Low** | Empty / copy consistency | `/tournaments/public/10` Groups tab; `/tournaments/public/26` Standings; `GskCompetitionViews.tsx:24-26`; `PublicTournamentDetailPage.tsx:249,326` | **Runtime-observed**: Groups empty copy “Generate groups from the competition actions.” shown to anonymous viewers 8/8 combos; non-GSK `/26` has `standingsHeading=false`, no empty message; positives Matches/Knockout/Standings copy verified | Public viewers told to perform an organizer action they cannot access; omitted standings section looks like missing feature and gives no guidance | Add public-specific Groups pending copy without action instruction; add explicit empty state (or documented intentional omission) for non-GSK standings/bracket; preserve existing good empty copy; localize/public i18n cross-ref A11Y6-12 |
| **ELM-08** | **Low** | Error / loading | `LegalConsent.tsx:24-31,51-65,103-130` (player/org/seller registration later steps + subscription modal) | **Source-reviewed**; runtime NOT RUN (not visible on `/register/player` step 1; form progression prohibited): loading spinner no role/status; failed fetch returns null → “Unable to load this document right now. Please try again later.” with no Retry button; close/reopen is only recovery; empty blocks “No content available.” | User cannot retry document load in place; error guidance asks to “try again” without control; spinner silent to AT | Add Retry button (re-fetch document) to modal error and `role=alert`/`status` semantics; add component test for error→retry→success; verify runtime when registration step accessible |

**Source-reviewed secondary observations (not separate findings):**
- `ErrorBoundary` wrappers exist at root/AppContent/layouts (positive); no direct ErrorBoundary unit test found.
- `LegalConsent` source is the only place in public registration where error says “try again later” with no retry (ELM-08).
- `AdminDataErrorState` and `MatchErrorState` are good shared patterns (source, tests present but not executed); `FinanceDashboardPage` has custom error; `ProductsPage`/`AccountingDashboardPage`/`OrganisationListPage` etc. remain inconsistent (ELM-03).
- `RouteGuards` `AuthCheckFailed` and `AccessDenied` hardcoded English; `AuthCheckFailed` has `aria-busy` and retry; protected runtime NOT RUN; cross-ref existing A11Y6-12 for untranslated content (no duplicate).
- `GskQualificationPanel` missing-group-stage read-only pending copy is a good pattern; public Groups copy is the exception (ELM-07).
- `ContactFormBlock` error on submit uses Toast (`A11Y6-09` existing) and backend message; not re-evaluated/duplicated here.

---

## 11. Runtime / source / historical evidence classification

| Classification | What it covers in this report |
|---|---|
| **Runtime-observed (natural Production)** | PartA 64 records (8 routes ×2 viewports ×2 themes ×2 locales): `/tournaments/public` normal list (9 tournaments), `/tournaments/public/10` GSK detail/empty tabs, `/tournaments/public/26` non-GSK detail bracket, real 404 `/tournaments/public/999999999` (API 404), malformed `/tournaments/public/not-a-number`, real 404 `/nonexistent-public-route-xyz` (API 404), wildcard NotFound, `/about` success; GSK 6-tab captures 8 combos; detail/loading spinner capture; all 0 page errors/0 overflow. |
| **Runtime-observed (client-side simulation)** | Delayed public GETs for loading states (list/detail/CMS) and synthetic 500 fulfilled in browser for error UI/Retry (list/detail/CMS) at mobile en light + desktop ar dark; request interception occurred before server; no Production error or record write; results explicitly labeled simulation, not natural Production 5xx. |
| **Source-reviewed** | Admin/org ignored-error false-empty examples and heuristic scan (ELM-03); `AdminDataErrorState`/`MatchErrorState`/tests; `ErrorBoundary` fallback/raw message/reset; `Spinner.tsx`/`PageLoader`/splash/LegalConsent source; `ContactFormBlock`/`LandingPage` empty/error branches; `Gsk` copy/placeholder root cause; `RouteGuards` hardcoded English; existing unit tests content (not executed). |
| **Historical** | P8-01 load lab metrics/CLS (not re-run); P8-06 accessibility baseline (A11Y6-01..16; explicitly deferred loading/error states to P8-08) and P8-06 not re-run; P8-07 responsive findings preserved; E2E matrix historical invalid-id B4 / mobile B7 / Production evidence historical only; P8-02 local uncommitted optimization not attributed to Production. |
| **NOT RUN / BLOCKED** | See §12. |

---

## 12. NOT RUN / BLOCKED items and reasons

| Item | Status | Reason / mitigation |
|---|---|---|
| Authenticated/protected pages loading/error/empty/retry runtime (admin/org/seller/coach/referee/player dashboards, tables, booking/payment/wallet/settlement screens) | **NOT RUN / BLOCKED** | Login/session creation prohibited; source review + existing unit tests inspected read-only only. ELM-03 is source-reviewed, not runtime-verified. |
| Admin/org error exports or forced 500/403 on protected endpoints | **NOT RUN** | Requires session/auth or server error injection; prohibited. |
| LegalConsent modal loading/error runtime | **NOT RUN** | Component rendered only on later registration step (not present on step 1; `openCount=0` on `/register/player`); progressing/submitting form prohibited. Source-reviewed only (ELM-08). |
| Public tournaments empty list runtime | **NOT RUN** | Production has 9 public tournaments; forcing `{data:[]}`/creating/deleting records prohibited; source-reviewed + existing test inspected. No synthetic empty-data response used. |
| CMS `No content yet.` / ContactInfo / LocationMap empty runtime | **NOT RUN** | Would require CMS data modification; source + existing tests only. |
| `/payments/return` error/loading runtime | **NOT RUN** | Payment-return flow avoided to prevent any payment gateway/business operation risk; source boundary/route review only (root ErrorBoundary exists). |
| Deliberate Production error/boundary exception | **NOT RUN** | No production error injection; client-side intercept only; `ErrorBoundary` source-reviewed. |
| Form submission/validation error UI, contact submit error, registration steps | **NOT RUN** | Form submission/business operations prohibited; existing A11Y6-08 form error findings preserved. |
| Physical devices/screen readers/voiceover; WebKit/Firefox engines | **NOT RUN** | Chromium 148 Playwright emulation only; no physical device testing. |
| 320/768 reflow of error/loading states beyond P8-07 matrix; full axe/contrast re-run | **NOT RUN** | P8-07/P8-06 baseline preserved; P8-08 focused 390/1440 × light/dark × en/ar + GSK 8 combos. |
| Existing test suites/build/lint/CI execution; Cloudflare/Coolify logs | **NOT RUN** | Local/CI execution prohibited; tests inspected statically only; logs not accessed. |
| External Google Maps iframe content on `/contact` | **NOT RUN / BLOCKED** | Not part of error/loading review; maps.google.com already blocked in prior audits. |

---

## 13. Confirmation of application/infrastructure changes

- **Application source/CSS/config/schema/migrations/seeds/permissions/secrets/queue/session/DB/Redis/Docker/Git/deployment changes: NONE.**
  - No production records created/updated/deleted; no login/session/form submit/business operation/payment call; no Production error induced; client-side interception fulfilled/delayed only in isolated container browser memory.
  - No commit/push/rebuild/recreate/deploy; working tree preserves P8-02's 10 uncommitted frontend files and all pre-existing unrelated changes; only docs updated locally uncommitted.
- **Docs created/updated (local, uncommitted, docs-only):**
  - Created: `docs/release/P8-08_ERROR_LOADING_EMPTY_STATES_REVIEW_2026-12-15.md`
  - Updated: `docs/release/COURTZON_RELEASE_PROGRESS.md` (P8-08 row/header/dashboard/§85)
  - Updated: `docs/release/TECHNICAL_DEBT.md` (TD-20)
  - Updated: `docs/release/OUTSTANDING_ISSUES.md` (OI-16)
- **Production final check `2026-12-15T18:09:23Z`:** backend internal `/health` HTTP 200 JSON (database/redis ok; uptime 55,023 s); all four production containers healthy; public shell HTTP 200 serving baseline `assets/index-BfaG7zsh.js`; deployment unchanged `[BASELINE_DEPLOYMENT_REDACTED]` / `1f00e542`; own `cz-p8-08-*` containers removed (0 remaining); production containers/images/volumes untouched.
- **Host evidence (not committed):** `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/` (`identity.txt`, `isolation.json`, `backend-health.json`, scripts) and `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/out/` (`partA-result.json` 64 records, `partB-result.json`, `detail-loading-result.json`, progress logs, 13 valid screenshots under `screenshots/`).

---

## 14. P8-08 completion decision

**DONE (review-only).** The official task "Review error, loading, and empty states" is completed with fresh Production-host runtime evidence, source review, clear evidence classification, eight recorded findings (ELM-01..ELM-08) with severity/owner/evidence/closure, positives, and explicit NOT RUN/BLOCKED limitations. No remediation was authorized or performed; all findings remain **Open** and route to **TD-20 / OI-16**. No Critical/High finding was confirmed in this review, but Phase 8 acceptance remains NOT MET globally.

---

## 15. Phase 8 acceptance status

**Phase 8 acceptance: NOT MET.**

- Criterion: *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*
- Measured: P8-01..P8-08 now have fresh Production-host evidence (bundle/load, local uncommitted bundle optimization, query performance, background/realtime, logging/PII, accessibility, responsive, error/loading/empty states).
- Unresolved critical/serious findings remain across existing registers: **A11Y6-03 (Critical `/contact` labels), A11Y6-01/A11Y6-16 (Serious contrast), A11Y6-02 (Serious pinch-zoom block), BRF-01 (High digest loop), PLF-01/PLF-02 (Medium), QPF Medium items, RSP-01..05 (Low/Medium)**, plus new **ELM-01..ELM-08** (Medium/Low/Medium-Low, Open). Therefore "critical problems resolved" cannot be claimed.
- Remaining debt recorded in `TECHNICAL_DEBT.md` (TD-14..TD-20) and `OUTSTANDING_ISSUES.md` (OI-10..OI-16).
- Progress after P8-08: **Phase 8 8/10 (80 %)**; **overall 78/100 (78 %)**.

---

## 16. Next official task

**P8-09 — Record remaining technical debt with severity and rationale** (official Phase 8 plan task; order preserved). Review/documentation-only unless separately authorized; keep Production-host isolated read-only constraints, no code/DB/Redis/Docker/Git/deploy changes, and preserve P8-02/uncommitted work.
