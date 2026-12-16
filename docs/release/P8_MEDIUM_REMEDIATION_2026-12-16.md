# P8 Medium Debt Remediation — PLF-01, PLF-03, ELM-01, ELM-06 (2026-12-16)

| Field | Value |
|---|---|
| Scope | Phase 8 non-blocking medium/low debt remediation under owner authorization: `PLF-01`, `PLF-03`, `ELM-01`, `ELM-06` |
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — Phase 8 (*"performance/UX issues measured, critical problems resolved, remaining debt recorded"*) |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Branch / remote | `fix/courtzon-live-phase1` → `origin` (`https://github.com/MandoBee/courtzon.git`) |
| Implementation commit | `089c14fad125ec2d8c6403d4cc77f2325c2341b7` (parent `f943a43c344a113ebfca00343f3db51a9cdbbf1a`) |
| Push | `f943a43c..089c14fa` fast-forward to `origin/fix/courtzon-live-phase1`; remote verified by `git ls-remote`; no force-push |
| Deployment | Coolify `1560` (UUID `ghzm4iw4c3edzbunc9ejly8e`), commit `089c14fa...`, webhook=true, created `2026-12-16T21:09:00Z`, finished `2026-12-16T21:12:41Z` |
| Mode | Owner-authorized remediation + isolated Production-host testing + official Coolify deployment + post-deploy verification + documentation; no DB/schema/migration/seed/Redis/payment/secret changes |

---

## 1. Summary

All four targeted findings are **RESOLVED/CLOSED — 2026-12-16** with executed red/green-style targeted verification, isolated Production-host builds/tests, deployment and post-deploy evidence:

| ID | Title | Status | Closure evidence |
|---|---|---|---|
| **PLF-01** | Nginx access logs raw query strings; reset flows put email/reset token in URL | **RESOLVED/CLOSED — 2026-12-16** | Nginx custom `courtzon_safe` log format uses `$uri` (no `$args`); reset token/email moved to URL fragments (`#token=`, `#email=`) with legacy query fallback; backend unit test + frontend helper tests + deployed config/log sentinel verification |
| **PLF-03** | Production frontend bundle ships debug `console.log` of sensitive client data | **RESOLVED/CLOSED — 2026-12-16** | All runtime frontend `console.*` call sites removed; guard test asserts zero console calls and absence of prior sensitive markers; built/deployed assets contain 0 forbidden markers; browser smoke console check found 0 forbidden messages and 0 page errors |
| **ELM-01** | Malformed non-numeric tournament ID renders infinite loading spinner | **RESOLVED/CLOSED — 2026-12-16** | Non-finite ID branch renders explicit `role="alert"` unavailable state + back link before spinner; regression tests for `not-a-number` and `NaN`; post-deploy runtime en desktop/ar mobile PASS (alert/back link/0 spinner/0 API hits) |
| **ELM-06** | GSK Qualification panel shows unresolved template placeholders | **RESOLVED/CLOSED — 2026-12-16** | i18n interpolation now supports legacy double-brace (`{{key}}`) and single-brace (`{key}`) placeholders, replacing all occurrences; registry/DB interpolation tests; post-deploy runtime en/ar Qualification panel renders `Top 2 per group · ordering: rank` with no braces |

Active canonical debt after this remediation: **71 → 67** (**Critical 0**, **High 0**, **Medium 36**, **Low 30**, **Informational 1**). Family counts: PLF canonical **4 active** (`PLF-02/04/05/07`; `PLF-06` alias of BRF-11), ELM **6 active** (`ELM-02/03/04/05/07/08`); all other families unchanged.

---

## 2. Changes implemented

### 2.1 PLF-01 — Nginx access logs and reset URL fragments

- **`frontend/nginx.conf`**: added `log_format courtzon_safe` logging `"$request_method $uri $server_protocol"` (path only; query args omitted) and `access_log /var/log/nginx/access.log courtzon_safe`. Syntax verified with `nginx -t` against the deployed frontend base image as non-root `100:102` with `backend` mapped to loopback for upstream resolution (`NGINX_CONFIG_TEST_EXIT=0`).
- **`backend/src/modules/auth/application/auth.service.ts`**: `forgotPassword` reset link changed from `/reset-password?token=${token}` to `/reset-password#token=${encodeURIComponent(token)}` (fragment is never sent to the server or written to access logs).
- **`frontend/src/pages/auth/resetFlowParams.ts`** (new): `readResetToken`, `readResetEmail`, `resetPasswordPath`, `temporaryResetPath` — fragment-first parsing with legacy query-string fallback; path builders use `#token=` / `#email=`.
- **`frontend/src/pages/auth/ForgotPasswordPage.tsx`**: temporary reset and debug token navigation use the fragment path builders.
- **`frontend/src/pages/auth/ResetPasswordPage.tsx`** and **`TemporaryResetPasswordPage.tsx`**: read token/email from `location.hash` (fallback query) via the helper.
- **Tests:** backend `wave-b-application-repository.spec.ts` asserts `auth:password-reset` emits `/reset-password#token=<64-hex>` and never `?token=`; new frontend `resetFlowParams.spec.ts` covers fragment/query/fallback and path builders.

### 2.2 PLF-03 — Frontend production console logging

Removed all runtime `console.log/info/debug/warn/error` call sites across frontend source, including the prior sensitive debug markers:

- `frontend/src/components/booking/BookingModal.tsx` (prepare/booking payloads, `clientSecret`/paymentId, TRACE logs)
- `frontend/src/pages/profile/ProfilePage.tsx` (profile update/submit/avatar payload PII logs)
- `frontend/src/components/payment/PaymobPixelCard.tsx` (Paymob Pixel flow/error logs)
- `frontend/src/realtime/socket-client.ts` (socket state/connect traces)
- `frontend/src/components/ErrorBoundary.tsx` (raw error/errorInfo console log)
- `frontend/src/components/organisations/OrganisationForm.tsx`, `frontend/src/pages/admin/amenities/AmenitiesPage.tsx`, `frontend/src/pages/admin/bi/ExportPanel.tsx`, `frontend/src/store/auth.store.ts` (error-object console logs)
- **Guard test:** `frontend/src/__tests__/console-logging.guard.spec.ts` scans runtime `frontend/src` TS/TSX for zero `console.log/info/debug/warn/error` calls and absence of the prior nested sensitive markers (`Confirm&Pay`, `TRACE][SocketClient`, `TRACE][React`, `profile] submitting form`, `profile] update success`, `PaymobPixel`, `ErrorBoundary caught`, `FLOW] ▶ PaymobPixelCard`).

### 2.3 ELM-01 — Malformed tournament ID state

- **`frontend/src/pages/player/PublicTournamentDetailPage.tsx`**: added explicit `if (!Number.isFinite(tid))` state before loading spinner; renders `role="alert"` unavailable message and back link to `/tournaments/public`; query remains disabled for non-finite IDs.
- **`PublicTournamentDetailPage.spec.tsx`**: added parameterized regression tests for `/tournaments/public/not-a-number` and `/tournaments/public/NaN` asserting alert text, back link, no Retry button, and zero API calls.

### 2.4 ELM-06 — i18n placeholder interpolation

- **`frontend/src/i18n/index.ts`**: `resolveTranslation` now replaces `{{key}}` before `{key}` and replaces every occurrence (`split(...).join(...)`), supporting both legacy double-brace and single-brace placeholders.
- **`frontend/src/i18n/__tests__/translation-escape-decoding.spec.ts`**: added tests for `financial_position.open_entitlements` and `tournaments.hub.gsk.qualRuleText` generated defaults, DB-backed double-brace strings, and repeated single-brace placeholders.

---

## 3. Isolated Production-host verification (pre-deployment)

All tests/builds ran on the approved Production host in isolated Docker containers with `--network none` (no network/host namespace, no production secrets, no repository `.env`, no `--network host`; no local Windows/WSL/local Docker execution). Evidence directory on host: `/tmp/cz-p8-accept/evidence/`.

| Check | Result | Evidence |
|---|---|---|
| Backend targeted tests (`wave-b-application-repository.spec.ts`, `request-url-logging.security.spec.ts`) | **2 files / 27 tests PASS** (exit 0) | `backend-targeted.txt` |
| Backend build (`npm run build`) | **exit 0** | `backend-build.txt` |
| Frontend targeted tests (6 files: resetFlowParams, translation-escape-decoding, PublicTournamentDetailPage, GskPlayerPublic, console-logging.guard, BookingModal) | **6 files / 51 tests PASS** (exit 0) | `frontend-targeted.txt` |
| Frontend extra regression (6 files: ProfilePage appearance/touch targets, ExportPanel guard/test, auth.store, OrganisationForm) | **6 files / 34 tests PASS** (exit 0) | `frontend-extra.txt` |
| Frontend typecheck (`npm run typecheck`) | **exit 0** | `frontend-typecheck.txt` |
| Frontend production build (`npm run build`) | **exit 0** (entry `assets/index-Kg-EW4jY.js` 416,244 B; i18n `i18n-0dxH3og8.js` 148.47 KB) | `frontend-build.txt` |
| Built-asset forbidden marker scan | All prior sensitive markers **0** (`Confirm&Pay`, socket/react TRACE, Paymob FLOW, profile PII logs, ErrorBoundary caught, PaymobPixel errors) | `dist-marker-scan.txt` |
| Nginx config syntax (`nginx -t`, deployed base image, non-root 100:102, `backend`→loopback) | **exit 0** (`syntax is ok` / `test is successful`) | `nginx-config-test.txt` |
| Default-bridge isolation probe | **112 TCP attempts / 0 connected**; 6 env keys / **0 sensitive env key names**; hostname `cc10081493bc` | `postdeploy-isolation.json` |
| Cleanup | 0 `cz-p8-accept-*` containers/networks/volumes left; production containers/volumes unchanged | verify script |

---

## 4. Deployment and post-deployment verification

- **Commit/push:** `089c14fad125ec2d8c6403d4cc77f2325c2341b7` — `fix(quality): remediate PLF-01, PLF-03, ELM-01 and ELM-06 medium debt`; 22 files changed (230 insertions, 66 deletions); exact staged list verified; unrelated working-tree changes preserved; pushed fast-forward `f943a43c..089c14fa`.
- **Coolify deployment `1560`** (UUID `ghzm4iw4c3edzbunc9ejly8e`), webhook `t`, created `2026-12-16T21:09:00Z`, finished `2026-12-16T21:12:41Z`.
- **Images:**
  - frontend `k10fyzmeoemrg9agnrr90zfk_frontend:089c14fa...` ID `sha256:d797151ce355e26e3cda18c05a8e1a9f749557efa506f2cf4938b6aa8ab72e51` (created `2026-12-16T21:12:15Z`)
  - backend `k10fyzmeoemrg9agnrr90zfk_backend:089c14fa...` ID `sha256:79f8156444e92cb94893af9aab17e49007608595ee44f40e6758b8139ef611f9` (created `2026-12-16T21:10:45Z`; baked `GIT=089c14fa...`, `MIG=211_inventory_p1_permissions_grants`, `BUILD=2026-12-16T21:10:31Z`)
  - mysql `k10fyzmeoemrg9agnrr90zfk_mysql:089c14fa...` ID `sha256:9538208a5b5db44951ec57d13de40e2c77bf75fc9f13d2d10e6aac08b0fda4fd` (created `2026-12-16T21:09:17Z`)
  - redis `redis:7-alpine` unchanged
- **Containers:** `frontend/backend/redis/mysql-k10fyzmeoemrg9agnrr90zfk-20261216T210912` all **healthy**.
- **Health:** internal backend `/health` **200** (`status: ok`; database ok 3 ms, redis ok 2 ms, memory 29.63%); public `https://courtzon.cloud/` **200**; `https://api.courtzon.cloud/health/live` **200**; `/health/ready` **200**.
- **PLF-01 deployed checks:** `/etc/nginx/nginx.conf` contains `courtzon_safe` log format and `access_log ... courtzon_safe`; deployed backend dist `auth.service.js` contains `reset-password#token=` (1) and `reset-password?token=` (0); deployed lazy frontend chunk `assets/resetFlowParams-Ddei8sd5.js` contains `/reset-password#token=`; internal sentinel request `GET /reset-password?token=CZ_PLF01_SENTINEL_20261216_A1B2C3&email=...` returned 200 and access log recorded only `GET /index.html` with **sentinel count 0 / query marker on reset line 0**.
- **PLF-03 deployed checks:** all 8 forbidden markers returned **0** in `/usr/share/nginx/html/assets`; isolated Playwright post-deploy check recorded **0 forbidden console messages** and **0 page errors** across all loaded routes.
- **ELM-01 post-deploy browser check (Playwright container default bridge, allowed hosts app+Google Fonts, non-GET blocked):** `/tournaments/public/not-a-number` (en desktop) and `/tournaments/public/NaN` (ar mobile): HTTP 200, `role="alert"` text `This tournament is unavailable or not public.`, back link present, spinner 0, API hits 0 — **both PASS**.
- **ELM-06 post-deploy browser check:** `/tournaments/public/10` Qualification tab, en desktop and ar mobile: panel text `Top 2 per group · ordering: rank` + incomplete notice, `hasBraces=false` — **both PASS**.
- **PLF-01 frontend hash check:** `/reset-password#token=CZ_PUBLIC_UI_SENTINEL_20261216`: HTTP 200, `location.search=""`, hash token present, 2 password inputs, no missing-token error — **PASS**.
- **Smoke:** 7/7 public routes (`/`, `/login`, `/contact`, `/tournaments/public`, `/about`, `/terms`, `/sell-with-us`) HTTP 200, root present, non-empty text, 0 failed `/assets` — **PASS**.
- **Browser evidence:** `/tmp/cz-p8-accept/evidence/postdeploy-browser.json` (`allPass=true`, `forbiddenConsoleMessageCount=0`, `pageErrorCount=0`, 24 benign console messages).
- **OI-05 preservation:** `courtzon-rollback verify` **PASS 3/3** at `2026-12-16T21:13:34Z` — current `1560`/`089c14fa` (frontend/backend tags `predeploy-20261216T211241Z-089c14fad125`), previous `1559`/`f943a43c`, previous_2 `1558`/`57363664`; host prune guard safe; cron auto-updated manifest at `2026-12-16T21:13:07Z`; no retained images/volumes/backups deleted or pruned.

---

## 5. Limitations / NOT RUN

- Live forgot-password/reset-password execution (would create reset tokens/email side effects) was **NOT RUN**; PLF-01 closure rests on deployed config/log sentinel verification, deployed code markers, backend/frontend tests, and browser hash-route check. A legacy `?token=` client fallback remains intentionally supported for old links.
- No full frontend/backend unit suite was run (targeted regression: 2 backend files/27 tests + 12 frontend files/85 tests + builds/typecheck); Testcontainers/integration suites not run; GitHub Actions **NOT RUN** under owner CI prohibition (static CI contracts unchanged).
- No protected/authenticated browser UAT, mail-flow UAT, DB writes, Redis/queue operations, Paymob/payment operations, schema/migration/seed changes, or secret changes.
- Unrelated pre-existing working-tree modifications/untracked files were preserved untouched.

---

## 6. Register updates

- `docs/release/P8_MEDIUM_REMEDIATION_2026-12-16.md` (this report).
- `docs/release/COURTZON_RELEASE_PROGRESS.md` — section 98 and header/dashboard/status updates.
- `docs/release/TECHNICAL_DEBT.md` — P8-09 inventory resolution notes/counts/change log.
- `docs/release/OUTSTANDING_ISSUES.md` — P8-09 totals/family/priority/change log.
- `docs/release/PHASE_8_ACCEPTANCE_REVIEW_2026-12-16.md` — Phase 8 formal acceptance matrix and full 67-item classification.
