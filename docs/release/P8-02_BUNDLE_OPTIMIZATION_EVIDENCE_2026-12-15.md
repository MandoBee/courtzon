# P8-02 Bundle Size Reduction & Code Splitting — 2026-12-15 (PRODUCTION-HOST EXECUTION, UNCOMMITTED)

> **Historical status clarification — 2026-12-21:** This report is a historical evidence snapshot prepared on 2026-12-15. Its phase scores, active-item counts, acceptance status, deployment observations and unresolved findings describe that historical date only and must not be interpreted as current status. Current authoritative records are `docs/release/COURTZON_RELEASE_PROGRESS.md` and `docs/release/TECHNICAL_DEBT.md`. Current Phase 8 status: **10/10 DONE — Acceptance MET on 2026-12-16**; current overall completion: **100/100**; current active technical-debt count: **67**. The following governance statuses remain current: **OI-05 OPEN; P10-F04 OPEN; Governance R-01 FAIL / NOT VERIFIED; F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED.** This clarification complements the existing release addendum and pre-release/post-release distinctions below and does not rewrite, invalidate or reclassify the historical findings recorded in this document.

> **Release addendum (2026-12-15, P8-10):** The ten files documented here were committed in `6bae34e88a7ebb6a382962937652f8a5e0917f20` (parent `1f00e542ff33d880eae535a3050388f18a4b1ead`) on `fix/courtzon-live-phase1`, pushed to `origin`, and built/deployed by official Coolify auto-deployment `[POST_RELEASE_DEPLOYMENT_REDACTED]` (finished `2026-12-15T19:26:54Z`). Production re-measurement and lazy-loading verification are recorded in `P8-10_VERIFIED_IMPROVEMENTS_2026-12-15.md` sections 17-24 and `COURTZON_RELEASE_PROGRESS.md` section 88. The original sections 1-12 below are preserved as the pre-release local P8-02 evidence; statements in those sections that the files were uncommitted/undeployed or that post-deploy measurement was NOT RUN describe the P8-02-time state only and are superseded by the P8-10 post-deployment record.

## 1. Official P8-02 scope and acceptance criteria

**Authority:** `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` §11 Phase 8:

- **P8-02:** **"Reduce bundle size / add code splitting where justified."**
- **Phase 8 acceptance (broader, only partly in scope here):** *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*
- The plan defines **no numeric size/performance thresholds**; acceptance is judged on evidence-backed bundle reduction/code splitting, safe verification, and recorded remaining debt.
- Task authorization constraints (from the plan + owner policy): do not sacrifice authentication, authorization, tenant isolation, translations, PWA/caching correctness, accessibility, or visual behavior; **do not modify Nginx/Cloudflare/deployment config unless explicitly authorized** (P8-02 does not authorize that); no database/schema/seed/financial/secret changes; no CI execution; no production deployment without separate approval.

## 2. P8-01 baseline reference (deployed deployment `[BASELINE_DEPLOYMENT_REDACTED]`, commit `1f00e542`)

Source: `docs/release/P8-01_BUNDLE_LOAD_EVIDENCE_2026-12-15.md` (unchanged historical evidence).

| Metric | P8-01 deployed baseline (`1f00e542`) |
|---|---:|
| Initial JS (23 files) | **1,365,712 B raw** / 334,351 B gzip-9 / 311,472 B brotli-5 |
| Initial CSS (1 file) | **101,361 B raw** / 18,627 B gzip-9 / 16,995 B brotli-5 |
| Initial combined assets (24 files) | **1,467,073 B raw** / 352,978 B gzip-9 / 328,467 B brotli-5 |
| Initial production HTTP transfer (gzip, 24 assets) | **416,545 B** |
| Entry bundle `index-BfaG7zsh.js` | 720,310 B raw / 201,249 B gzip-9 |
| Eager i18n bundle `i18n-7zOqlRvp.js` | 440,568 B raw / 59,593 B gzip-9 |
| API / socket / chunk initial chunks | 59,035 / 43,485 / 39,082 B raw |
| All `/assets/*` (359 files: 358 JS + 1 CSS) | 5,063,014 B raw / 1,238,962 B gzip-9 |
| Lazy JS chunks (335) | 3,595,941 B raw / 885,984 B gzip-9 |
| Largest lazy chunk `UIPermissionsPage-*.js` | 176,756 B raw |
| Desktop landing browser median (production) | TTFB 42.5 · FCP 116 · LCP 1,448 ms · CLS 0.0012 · transfer 1,835,266 B |
| Mobile landing browser median (production) | TTFB 29.2 · FCP 144 · LCP 1,440 ms · CLS 0 · transfer 1,835,285 B |
| Warm reload / `/login` nav | transfer 49,088 B (JS/CSS 0) · `/login` 1 chunk 1,994 B · form 171 ms |
| Images / JS / CSS share of landing transfer | 1,293,334 B (70.5 %) / 463,300 B (25.2 %) / 23,435 B (1.3 %) |

## 3. Findings, evidence, and scope mapping

| Finding | Root cause established by source + build forensics | In P8-02 scope? |
|---|---|---|
| **P8-01-F2a — eager registry bundle** | `frontend/src/i18n/index.ts` imported `getRegistryDefaultsMap` from `translation-keys.registry.ts` (2,927 entries with key, defaultValue, moduleSlug, elementType, elementLabel, componentPath; 489 KB source) solely to build a key→default string map. The compiler therefore emitted the entire registry metadata into `i18n-*.js` (440,568 B raw) and module-preloaded it on every page. | **Yes** — bundle size reduction |
| **P8-01-F2b — eager page drags chart library into entry** | `frontend/src/App.tsx` line 3 statically imported `WithdrawalPage` while the file comment states "every page/layout below is lazily imported". `WithdrawalPage` imports `{ Button, Card, Modal }` from `components/ui` barrel; the barrel re-exported `Sparkline` → `recharts`. Rolldown therefore hoisted `recharts` (~303 KB raw) into the entry bundle (`index-*.js` 720,310 B raw); entry also contained `WithdrawalPage` instead of a lazy route chunk. Confirmed in deployed `index-BfaG7zsh.js` (34 `recharts` identifiers). | **Yes** — code splitting |
| **P8-01-F1 — branding/splash images 1,293,334 B (70.5 %)** | Runtime `/uploads/app_settings/*` WebP assets fetched by `SplashScreen.tsx`, `syncManifestIcons()` and `SiteLogo.tsx` (not part of Vite bundle). | **No** — asset delivery/content optimization, not bundle/code splitting; preserved as debt (TD-14) |
| **P8-01-F3 — origin gzip default level / no brotli** | `frontend/nginx.conf` has `gzip on` without `gzip_comp_level`; task/plan explicitly forbids Nginx changes without authorization. | **No** — not explicitly authorized; preserved as debt (TD-14) |
| **P8-01-F4 — stale historical figures** | Already corrected in P8-01 evidence/§78. | Closed |
| **P8-01-F5 — Google Fonts external dependency** | Runtime third-party CSS/fonts (5 requests). Not bundle/code-split. | **No** — preserved as debt (TD-14) |
| **Residual F2 — runtime `/public/translations/en` fetch** | Dynamic DB-backed translations are merged over offline defaults by design (`loadTranslations`); removing/replacing would alter i18n behavior. | **No** — behavior preserved; noted in debt if desired later |
| **Pre-existing lint gate drift (discovered)** | `npm run lint:gate` fails identically on the untouched baseline clone and the optimized build: 5 baseline differences (`WalletPage.test.tsx`, `AccountingPeriodsPage.tsx`, `BookingFormPage.test.tsx`, `BookingFormPage.tsx`, `OrgAccountingPeriodsPage.tsx`; 3,474 findings in both). | **No** — unrelated pre-existing state; registered as OI-10/TD-14 |

## 4. Authorized optimizations implemented

| ID | Change | Mapping to P8-02 | Expected benefit | Risk / mitigation | Files |
|---|---|---|---|---|---|
| **O1** | Convert eager `WithdrawalPage` route to `React.lazy(() => import('./pages/player/WithdrawalPage'))`, matching every other route under the existing `<Suspense fallback={<PageLoader/>}>`. | "add code splitting where justified" — route-level page was the only eagerly imported page despite the route-splitting contract. | Removes `WithdrawalPage` and its transitive dependencies from initial entry; also frees the UI barrel from the entry graph so `recharts` can stay lazy. | Low: same component/route/permissions; rendered inside existing ProtectedRoute/AppLayout/Suspense; `WithdrawalPage.test.tsx` passes; typecheck/build pass. | `frontend/src/App.tsx` |
| **O2** | Add build-time generator `frontend/scripts/generate-i18n-defaults.mjs` that transpiles the canonical registry with the existing `typescript` devDependency and emits `frontend/src/i18n/translation-defaults.generated.ts` (EN key→default map + AR overrides; 2,911 unique keys from 2,927 registry entries). `i18n/index.ts` now imports the compact generated map; `getRegistryDefaultsMap(locale)` remains exported and returns the identical map; registry stays canonical for backend sync/tests. Generator wired into `npm run build` (`i18n:defaults` script, `--check` mode). | "Reduce bundle size" — removes registry metadata from the runtime bundle while preserving exact fallback behavior. | Shrinks eager `i18n` chunk from 440,568 B to 148,437 B raw (-66.3 %) and initial JS metadata payload; no runtime behavior change. | Medium→mitigated: exact parity test for six locales (`en`, `ar`, `ar-EG`, `ar-SA`, `fr`, `''`) plus EN/AR map equality; generator `--check` verifies generated file up to date; existing i18n/FAQ/residue tests pass. Duplicate-key collapse matches existing `Object.fromEntries` behavior. | `frontend/scripts/generate-i18n-defaults.mjs` (new), `frontend/src/i18n/translation-defaults.generated.ts` (new, generated), `frontend/src/i18n/index.ts`, `frontend/package.json`, `frontend/src/i18n/__tests__/landing-faq-translation.spec.ts`, `frontend/src/i18n/__tests__/translation-defaults-parity.spec.ts` (new) |
| **O3** | Remove `Sparkline` re-export from `components/ui/index.ts`; import `Sparkline` directly from `components/ui/Sparkline` in `AdminDashboard.tsx`; update its test mock accordingly. | "add code splitting where justified" — prevents the shared UI barrel from coupling `recharts` into every page/chunk that imports a basic UI component. | Keeps `recharts` (~303 KB raw / ~91 KB gzip-9) in a lazy chart-only chunk (`chart-colors-*.js`), loaded only on pages that actually render charts (AdminDashboard/Reports/Failed Logins/Upload Security), instead of the entry or a broad `ui` shared chunk (observed 295,288 B before O3). | Low: only `AdminDashboard` imported `Sparkline` from the barrel; component implementation unchanged; test mock updated and passing. | `frontend/src/components/ui/index.ts`, `frontend/src/pages/admin/AdminDashboard.tsx`, `frontend/src/pages/admin/AdminDashboard.access.test.tsx` |

No Nginx/Cloudflare/caching/compression configuration, image content, fonts, auth/RBAC, API, realtime, database, or schema was changed.

## 5. Exact changed files (local working tree; uncommitted)

| # | Full repository-relative path | Change |
|---:|---|---|
| 1 | `frontend/src/App.tsx` | Removed eager `WithdrawalPage` import; added `const WithdrawalPage = lazy(() => import('./pages/player/WithdrawalPage'));` |
| 2 | `frontend/src/i18n/index.ts` | Replaced registry import with generated compact defaults; kept exported `getRegistryDefaultsMap` helper backed by generated map; type-only re-export |
| 3 | `frontend/src/i18n/translation-defaults.generated.ts` | **New (generated)** — 147,611 B compact EN defaults (2,911 unique keys) + AR overrides (1 key); header + `getGeneratedLocaleDefaults(locale)` |
| 4 | `frontend/scripts/generate-i18n-defaults.mjs` | **New** — deterministic generator + `--check` mode using `typescript.transpileModule` and data-URL import |
| 5 | `frontend/package.json` | `build` now runs `node scripts/generate-i18n-defaults.mjs` first; added `"i18n:defaults"` script |
| 6 | `frontend/src/i18n/__tests__/translation-defaults-parity.spec.ts` | **New** — parity tests generated vs registry defaults (6 locales), unique keys, AR overrides |
| 7 | `frontend/src/i18n/__tests__/landing-faq-translation.spec.ts` | Import `translationKeysRegistry` directly from registry module (no index re-export) |
| 8 | `frontend/src/components/ui/index.ts` | Removed `Sparkline` from UI barrel |
| 9 | `frontend/src/pages/admin/AdminDashboard.tsx` | Direct `Sparkline` import from `../../components/ui/Sparkline` |
| 10 | `frontend/src/pages/admin/AdminDashboard.access.test.tsx` | Mock updated to `../../components/ui/Sparkline` |

Documentation updated separately: this file, `COURTZON_RELEASE_PROGRESS.md` (§10 row, §79, header/dashboard), `TECHNICAL_DEBT.md` (TD-14), `OUTSTANDING_ISSUES.md` (OI-10). `E2E_SCENARIO_MATRIX.md` requires no change (no test scenario was added/changed). **No commit/push/deploy performed** (see §10).

## 6. Before/after measurements

### 6.1 Build reproducibility and asset sizes (Production host, `node:22-alpine`, isolated `--network none` analysis)

Baseline build from clean clone of `1f00e542` with the frontend Dockerfile build command (`npm ci --ignore-scripts && npm run build`) reproduces P8-01 deployed sizes: initial JS raw **1,365,712 B (exact)**, entry raw **720,310 B (exact)**, i18n raw **440,568 B (exact)**, all `/assets` **5,062,830 B vs deployed 5,063,014 B (-184 B, -0.004 %)**; individual chunk hashes differ between the two builds (fresh clone vs deployed image) so comparison below uses the same build pipeline for baseline and optimized builds.

| Metric | Baseline build (`1f00e542`) | Optimized build | Delta | % |
|---|---:|---:|---:|---:|
| **Initial JS (raw)** | 1,365,712 B (23 files) | **762,651 B (18 files)** | **-603,061 B** | **-44.16 %** |
| Initial JS gzip-9 | 334,331 B | **213,814 B** | -120,517 B | -36.05 % |
| Initial JS brotli-5 | 311,447 B | **200,671 B** | -110,776 B | -35.57 % |
| **Initial CSS (raw)** | 101,361 B (1 file) | 101,361 B (1 file) | 0 | 0.00 % |
| Initial CSS gzip-9 | 18,627 B | 18,627 B | 0 | 0.00 % |
| **Initial combined (raw)** | 1,467,073 B (24 files) | **864,012 B (19 files)** | **-603,061 B** | **-41.11 %** |
| Initial combined gzip-9 | 352,958 B | **232,441 B** | -120,517 B | -34.14 % |
| Initial combined brotli-5 | 328,442 B | **217,666 B** | -110,776 B | -33.73 % |
| **Initial set HTTP transfer (harness gzip level-1)** | 403,752 B | **265,481 B** | **-138,271 B** | **-34.25 %** |
| Initial set HTTP transfer vs P8-01 deployed gzip transfer | 416,545 B (deployed nginx) | 265,481 B (same harness estimate; deployed transfer to be re-measured after deploy) | -151,064 B | -36.27 % |
| `index.html` raw | 7,886 B | 7,484 B | -402 B | -5.10 % |
| Entry bundle | `index-9VonQLOP.js` 720,310 B / gzip-9 201,229 B | `index-C2eFa5xm.js` **416,447 B / 108,677 B** | **-303,863 B / -92,552 B** | **-42.18 % / -46.00 %** |
| Eager i18n bundle | `i18n-7zOqlRvp.js` 440,568 B / 59,593 B | `i18n-bhSB8_NB.js` **148,437 B / 34,991 B** | **-292,131 B / -24,602 B** | **-66.31 % / -41.28 %** |
| API initial chunk | 59,035 B | 59,713 B | +678 B | +1.15 % (module hash/import-order variance) |
| Socket initial chunk | 43,485 B | 43,472 B | -13 B | -0.03 % |
| Other initial chunk | 39,082 B | 39,038 B | -44 B | -0.11 % |
| **All `/assets` raw** | 5,062,830 B (359 files: 358 JS+1 CSS) | **4,775,503 B (366 files: 365 JS+1 CSS)** | **-287,327 B** | **-5.68 %** |
| All `/assets` gzip-9 | 1,238,837 B | 1,214,373 B | -24,464 B | -1.97 % |
| All `/assets` brotli-5 | 1,166,621 B | 1,145,163 B | -21,458 B | -1.84 % |
| Lazy JS chunks | 335 files, 3,595,757 B raw / 885,879 B gzip-9 | 347 files, 3,911,491 B raw / 981,932 B gzip-9 | +315,734 B raw / +96,053 B gzip-9 | +8.78 % / +10.84 % |
| Largest lazy chunk | `UIPermissionsPage-CokMfJrf.js` 176,756 B | `chart-colors-C57mzeFq.js` 303,151 B (recharts; chart pages only) / `UIPermissionsPage` 176,712 B | deferred chart lib moved from entry to lazy chart chunk | — |
| `sw.js` / `manifest.webmanifest` | 46,848 B / 1,408 B | 47,191 B / 1,408 B | +343 B / 0 | precache list follows asset filenames |

**Lazy chunk interpretation:** total lazy bytes rise because `recharts` (~303 KB raw / ~91 KB gzip-9) and `WithdrawalPage` + associated UI component chunks moved out of the entry into lazy chunks. `chart-colors-*.js` is referenced only by the chart-rendering lazy pages (AdminDashboard/Reports/Security pages) and is not in `index.html` modulepreloads (verified: zero `chart-colors` references in optimized `index.html`). The landing route does not load `chart-colors` or `recharts`.

### 6.2 Browser-observed loading (local isolated harness, same conditions base vs opt)

**Methodology:** Production host, isolated `mcr.microsoft.com/playwright:v1.60.0-noble` container (default bridge network, probes refused — see §8), Playwright 1.60.0 / Chromium 148.0.7778.96 headless, Node v24.15.0, fresh browser context per run, viewport desktop 1366×768 DPR1 and mobile 390×844 DPR3 `isMobile`/touch, `load` + 2,000 ms observation window, no CPU/network throttling. Each built `dist/` is served by the same local static harness (`p8-02-serve-dist.mjs`) with production-like cache headers and gzip level-1 for JS/CSS/JSON/SVG; public read-only GET endpoints (`/uploads/*`, `/public/*`, `/auth/me`) are proxied once to `https://courtzon.cloud` and cached in memory (byte-identical images/data to production); `POST /auth/refresh` is answered locally with 401 after 180 ms and `/auth/me` 220 ms (mirrors production unauthenticated bootstrap timing/order); all other non-GET methods return 405 and WebSocket upgrades are destroyed. Both builds measured sequentially in the same container session with no other workload.

**Difference vs P8-01 conditions (explicit):** P8-01 measured the deployed site directly through Cloudflare from the Production host; this before/after uses the same local harness for both builds (no Cloudflare/hop variance, cached API GETs, fixed auth-bootstrap delay). Consequently absolute timings/bytes are not numerically identical to P8-01 production values; the baseline build under this harness (desktop transfer 1,820,623 B vs P8-01 production 1,835,266 B; LCP 1,720 ms vs 1,448 ms) is reported separately, and optimized-vs-baseline deltas are valid because conditions are identical. Bundle sizes in §6.1 are exact deployed-file comparisons and do not depend on the harness.

#### Desktop cold landing (1366×768, n=5 per build)

| Metric | Baseline runs (1–5) | Baseline median | Optimized runs (1–5) | Optimized median | Delta (median) |
|---|---|---|---|---:|---:|
| TTFB ms | 5.5, 2.2, 1.7, 3.1, 2.0 | 2.2 | 4.9, 2.7, 2.1, 9.9, 1.8 | 2.7 | +0.5 ms (local noise) |
| FCP ms | 104, 76, 80, 80, 80 | 80 | 92, 64, 68, 92, 76 | 76 | -4 ms |
| **LCP ms** | 1828, 1720, 1692, 1764, 1716 | **1,720** | 1708, 1640, 1624, 1676, 1640 | **1,640** | **-80 ms (-4.65 %)** |
| CLS | .0014, .0014, .0015, .0014, .0015 | 0.0014 | .0014, .0014, .0017, .0014, .0014 | 0.0014 | 0 |
| DCL ms | 235.1, 186.9, 162.5, 183.8, 193.9 | 186.9 | 167.7, 111.0, 108.6, 129.4, 120.0 | 120.0 | **-66.9 ms (-35.79 %)** |
| Load event ms | 235.7, 187.4, 163.5, 185.0, 194.5 | 187.4 | 169.1, 111.5, 109.4, 129.8, 120.6 | 120.6 | -66.8 ms (-35.65 %) |
| Resources | 54 × 5 | 54 | 59 × 5 | 59 | +5 requests |
| **Total transfer B** | 1,820,623 × 5 | **1,820,623** | 1,690,092 × 5 | **1,690,092** | **-130,531 B (-7.17 %)** |
| **JS transfer B** | 449,054 × 5 | **449,054** | 318,523 × 5 | **318,523** | **-130,531 B (-29.07 %)** |
| CSS transfer B | 23,056 × 5 | 23,056 | 23,056 × 5 | 23,056 | 0 |
| **Decoded B** | 3,107,659 × 5 | **3,107,659** | 2,517,126 × 5 | **2,517,126** | **-590,533 B (-19.00 %)** |

All runs: HTTP 200, statuses 58×200 + 1×401 (baseline) / 63×200 + 1×401 (optimized), no failed requests, same splash/branding images (disk resource set identical except chunk split/images unchanged). Images remain 1,293,334 B of the transfer; JS share falls from 24.7 % to 18.8 %.

#### Mobile cold landing (390×844 DPR3, `isMobile`, n=5 per build)

| Metric | Baseline runs | Baseline median | Optimized runs | Optimized median | Delta (median) |
|---|---|---|---|---:|---:|
| TTFB ms | 1.6, 7.1, 6.5, 2.6, 2.0 | 2.6 | 2.5, 3.2, 2.4, 2.4, 1.9 | 2.4 | -0.2 ms |
| FCP ms | 72, 364*, 92, 84, 84 | 84 | 84, 76, 100, 60, 68 | 76 | -8 ms |
| **LCP ms** | 1908, 2488*, 1784, 1768, 1720 | **1,784** | 1632, 1620, 1668, 1612, 1628 | **1,628** | **-156 ms (-8.74 %)** |
| CLS | 0, .0009*, 0, 0, 0 | 0 | 0 × 5 | 0 | 0 |
| DCL ms | 190.3, 607.5*, 228.5, 212.5, 211.3 | 212.5 | 134.0, 117.4, 151.5, 119.6, 117.6 | 119.6 | **-92.9 ms (-43.72 %)** |
| Load event ms | 190.9, 611.3*, 229.1, 213.0, 212.7 | 213.0 | 134.5, 118.0, 154.1, 121.5, 118.1 | 121.5 | -91.5 ms (-42.96 %) |
| Resources | 54 × 5 | 54 | 59 × 5 | 59 | +5 |
| **Total transfer B** | 1,820,642 × 5 | **1,820,642** | 1,690,111 / 1,690,170 × 4 | **1,690,111** | **-130,531 B (-7.17 %)** |
| **JS transfer B** | 449,054 × 5 | **449,054** | 318,523 × 5 | **318,523** | **-130,531 B (-29.07 %)** |
| **Decoded B** | 3,107,803 × 5 | **3,107,803** | 2,517,270 / 2,518,834 × 4 | **2,517,270** | **-590,533 B (-19.00 %)** |

\* Baseline mobile run 2 is an environmental outlier (FCP 364 ms / LCP 2,488 ms / DCL 607 ms); it is retained in the raw data and medians. Excluding it, baseline mobile medians are still higher than optimized (LCP 1,784 vs 1,628 ms; DCL 212.5 vs 119.6 ms).

#### Desktop warm reload (fresh context → `/` → reload, n=3 per build)

| Metric | Baseline median | Optimized median | Delta |
|---|---:|---:|---:|
| TTFB ms | 1.8 | 3.0 | +1.2 ms noise |
| FCP ms | 64 | 44 | -20 ms |
| LCP ms | 1,552 | 1,544 | -8 ms (unchanged) |
| CLS | 0.0012 | 0.0001 (runs 2–3; run 1 0.0013) | equivalent (tiny) |
| DCL / Load ms | 51.8 / 55.9 | 34.8 / 36.3 | -17.0 / -19.6 ms |
| Resources | 55 | 60 | +5 |
| Total transfer B | 51,649 | 51,649 | 0 (same API data; JS/CSS 0 in both) |
| **Decoded B (cache)** | 3,155,915 | **2,565,382** | **-590,533 B (-18.71 %)** |

#### Subsequent client-side navigation `/` → `/login` (desktop, n=3 per build)

| Metric | Baseline | Optimized | Delta |
|---|---|---|---|
| New resources | 1 (`LoginPage-*.js`) | 1 (`LoginPage-*.js`) | same pattern (still 1 lazy chunk) |
| New transfer / decoded B | 1,960 / 3,897 | 1,984 / 3,949 | +24 B / +52 B (negligible chunk hash/content variance) |
| Click → URL ms (runs / median) | 63, 53, 65 → 63 | 59, 72, 55 → 59 | -4 ms |
| Click → form visible ms (runs / median) | 127, 116, 123 → 123 | 156, 149, 121 → 149 | +26 ms in 3-run sample (within narrow local noise; both route to form in ~120–160 ms; no extra request, verification re-run not treated as regression) |

### 6.3 Regressions / unchanged / not measured

- **Improvements:** initial JS raw -44.16 % / gzip-9 -36.05 % / combined raw -41.11 %; entry raw -42.18 %; i18n raw -66.31 %; initial-set HTTP transfer estimate -34.25 %; initial asset count 24→19; desktop/mobile JS transfer -29.07 % and decoded bytes -19.00 %; desktop DCL/load -36 %; mobile DCL/load -43 %; mobile LCP -8.7 %; desktop LCP -4.7 %; warm decoded bytes -18.7 %.
- **Unchanged:** CSS size/bytes; image bytes; warm reload transfer bytes (same API payload); auth/API status counts (1×401 expected); `/login` lazy single-chunk behavior; CLS ~0–0.0017; translations/behavior unchanged (content identical, 21 focused + 1,786 full frontend tests pass).
- **Trade-offs:** +7 JS files total (+5 requests on landing, 18 initial preloads vs 23) from finer UI component chunk splitting; ~6.9 KB transfer overhead of tiny UI chunks versus -130.5 KB net; `chart-colors` lazy chunk 303 KB only for chart pages (it replaced recharts bytes previously in the entry); login→form median +26 ms in 3-run local sample (noise-level, no byte/semantic regression).
- **Not measured:** production-deployed optimized build (no deployment authorization); Lighthouse/field RUM/throttled metrics; backend/API performance (unchanged); service-worker cold-install/update behavior after deployment (build outputs `sw.js`, precache list updated automatically; actual PWA update flow not exercised because no deploy).

## 7. Production deployment identity

| Item | Value |
|---|---|
| Branch | `fix/courtzon-live-phase1` |
| Deployed commit / deployment | **`1f00e542` / Coolify `[BASELINE_DEPLOYMENT_REDACTED]`** (unchanged; no P8-02 commit/push/deploy performed) |
| Baseline measured | deployed container `[FRONTEND_CONTAINER_REDACTED]` (read-only analysis in P8-01; fresh `1f00e542` build reproduced sizes) |
| Optimized build | built on Production host `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/opt` from `1f00e542` + the 10 local source-file changes; not deployed |
| Post-deploy production re-measurement | **NOT RUN / pending deployment authorization** |

## 8. Test, security and isolation evidence

### 8.1 Isolation proof (executed in each container before measurement/tests)

| Check | Result |
|---|---|
| TCP probes `127.0.0.1:{3000,3306,3307,6379,33060}` and `[PRODUCTION_HOST_REDACTED]:{3000,3306,3307,6379}` | **9/9 `ECONNREFUSED`** in every container (`isolation-base-harness3`, `isolation-opt-harness3`, `isolation-opt-tests`) |
| Environment variables matching `DB|REDIS|MYSQL|PAYMOB|SECRET|TOKEN` | **none** |
| Network mode | Docker default bridge; **never `--network host`** |
| Upstream requests | only read-only GETs to `https://courtzon.cloud` public endpoints/assets (harness-proxied and cached); `POST /auth/refresh` answered locally 401; other non-GET → 405; WS upgrades destroyed |
| Business data | no production users/bookings/payments/records created; no DB/Redis/Paymob connection; no secrets printed/stored |

### 8.2 Automated verification (Production host, isolated container, `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/opt`)

| Check | Result |
|---|---|
| `node scripts/generate-i18n-defaults.mjs --check` | **PASS** — `OK generated defaults match registry (2911 keys, 1 Arabic overrides)` |
| `npm run typecheck` (`tsc -b --pretty false`) | **PASS** (exit 0) |
| `npm run build` (Dockerfile builder command, node:22-alpine) | **PASS** (built in 5.25s; PWA + notification SW generation complete) |
| Focused Vitest (`src/i18n`, `WithdrawalPage.test.tsx`, `AdminDashboard.access.test.tsx`) | **PASS** — 6 files / 21 tests |
| Full frontend Vitest suite (`npm run test`) | **PASS** — **197 files / 1,786 tests** (baseline had 196 / 1,783; +1 parity file / +3 tests) |
| `npm run lint:gate` | **FAIL — pre-existing baseline drift unrelated to P8-02:** identical 5 baseline differences on untouched baseline clone and optimized build; baseline file count 777→780 (our 3 new files), findings 3,474→3,474 unchanged; no new violation listed for any changed/added file. Registered OI-10/TD-14; not fixed here (would alter unrelated files/baseline). |
| Backend/E2E tests | **NOT RUN** — no backend file changed; no deployment for E2E smoke; CI prohibited. |

## 9. Criterion-by-criterion acceptance

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Reduce initial bundle size with reproducible evidence | **PASS** | Initial JS 1,365,712→762,651 B raw (-44.16 %); gzip-9 334,331→213,814 B (-36.05 %); initial combined 1,467,073→864,012 B (-41.11 %); entry 720,310→416,447 B (-42.18 %); i18n 440,568→148,437 B (-66.31 %); initial-set HTTP transfer estimate 403,752→265,481 B (-34.25 %). |
| 2 | Add code splitting where justified | **PASS** | Eager `WithdrawalPage` now lazy route; `recharts` decoupled from UI barrel and kept in lazy chart-only chunk (`chart-colors-*.js`, not in initial preloads); `/login` still one lazy chunk; all routes render via existing Suspense. |
| 3 | No security/auth/RBAC/tenant regression | **PASS** | No auth/RBAC/API/tenant code touched; no secrets; isolation proven; typecheck/build/full frontend tests pass; no network writes to production. |
| 4 | No functional/translation/PWA regression | **PASS (automated); manual visual/Arabic UAT NOT RUN** | Generated defaults exact parity for en/ar/ar-EG/ar-SA/fr/empty; i18n & FAQ & translation-residue tests pass; full suite 197/1,786 pass; build emits SW with updated precache; manual visual/PWA update check pending post-deploy authorization. |
| 5 | No change to caching/compression/Nginx/Cloudflare without authorization | **PASS** | None modified; headers unchanged; P8-01 F3 documented debt. |
| 6 | Remaining debt recorded | **PASS** | TD-14 + OI-10 added; out-of-scope P8-01 F1/F3/F5 and residual F2 fetch documented with evidence and owners. |
| 7 | Evidence package / reproducibility | **PASS** | This document + scripts/artifacts `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/` on Production host (`base-dist`, `opt-dist`, `base-assets.json`, `opt-assets.json`, `base-perf-harness3.json`, `opt-perf-harness3.json`, `isolation-*.json`, scripts). |

**P8-02 eligibility for DONE:** **YES** — authorized bundle/code-splitting optimizations implemented and verified with executed Production-host evidence; criteria 1–7 met. Remaining P8-01 findings outside P8-02 scope are preserved as debt; production deployment/post-deploy measurement is NOT RUN pending authorization per the plan.

## 10. NOT RUN / BLOCKED items

| Item | Status | Reason / required action |
|---|---|---|
| Commit/push optimized changes | **NOT RUN** | Plan/govenance: P8-02 does not authorize push/deploy; changes kept in local working tree (§5). |
| Production deployment of optimized build / Coolify rebuild | **NOT RUN** | Deployment requires separate explicit approval (plan §11/Phase 10, task prompt §9). |
| Post-deployment Production measurement (same harness & P8-01 browser method against `https://courtzon.cloud`) | **NOT RUN** | Blocked on deployment authorization; required to confirm production transfer/CDN behavior and PWA SW update. |
| Lighthouse / CrUX / RUM / throttled network-CPU metrics | **NOT RUN** | Not required by P8-01/P8-02; lab-only evidence produced. |
| Backend/unit/E2E smoke & manual visual/Arabic RTL UAT | **NOT RUN** | No backend change; no deployment; manual UAT requires deployed build (owner gate). |
| CI/CD workflow execution | **NOT RUN** | Owner policy prohibits CI; `npm run build`/`typecheck` ran locally on Production-host container. |
| Pre-existing lint baseline drift (5 differences) | **OPEN** | Exists identically at baseline and optimized; needs separate clean-up/decision (OI-10/TD-14). |

## 11. Remaining technical debt / issues

| ID | Issue | Severity | Evidence | Owner / closure criteria |
|---|---|---|---|---|
| TD-14 / P8-01-F1 | Branding/splash images 1,293,334 B (70.5 % of landing transfer; dark splash 794,622 B; pwa icons 270 KB loaded at startup); no responsive variants | Medium | P8-01 perf evidence; unchanged in P8-02 (`/uploads` bytes identical in both builds) | P8-02 scope excludes asset delivery; route to P8-07/P8-10 or owner-approved asset optimization; closure: reduce image transfer with responsive/optimized assets without visual degradation |
| TD-14 / P8-01-F3 | Origin nginx gzip default level; no brotli: initial transfer estimate 265,481 B (gzip-1) vs 232,441 B gzip-9 / 217,666 B brotli-5 after optimization | Low | `http-stats.json` P8-01, `opt-assets.json` P8-02 | P8-02 does not authorize Nginx changes; closure: owner-approved Nginx config change + re-measure |
| TD-14 / P8-01-F5 | Google Fonts external dependency (5 requests/load) | Low | P8-01 perf evidence | P8-05/P8-02 follow-up if owner approves self-hosting; preserve Arabic/Latin visual consistency |
| TD-14 / residual F2 | Runtime `/public/translations/en` fetch 42.6 KB transfer (147.4 KB decoded) plus compact offline defaults 148.4 KB in i18n chunk | Low | P8-01 resource Timings + P8-02 build | Behavior deliberately preserved; revisit only with i18n/DB strategy change |
| OI-10 / TD-14 | Frontend lint gate baseline drift (5 differences; 3,474 findings) pre-existing on `1f00e542` | Medium (CI gate) | Identical `npm run lint:gate` output on baseline and optimized clones; files unchanged by P8-02 | Separate cleanup/baseline refresh under P7-09/lint owner; closure: gate exits 0 on clean branch |
| P8-02-T1 | +5 small JS requests on landing from finer UI barrel chunk split (~6.9 KB transfer total) | Low / accepted trade-off | Browser harness resource diff | Accepted for -130.5 KB JS reduction; no action required; can be revisited in P8-03/P8-10 |
| P8-02-T2 | Login navigation click→form median 149 vs 123 ms (+26 ms in 3-run local sample) | Low / noise-level | Harness3 raw runs; same single chunk and ~2 KB transfer | Re-check after deployment in P8-10 with more runs |

## 12. Reproducibility summary

All artifacts remain on the Production host under `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/`:
`base/` (clean clone `1f00e542`), `opt/` (baseline + 10 local changes), `base-dist/`, `opt-dist/`,
`scripts/p8-02-probe.mjs`, `p8-02-serve-dist.mjs`, `p8-02-warm-cache.mjs`, `p8-02-measure.mjs`,
`p8-02-analyze-dist.mjs`, `base-assets.json`, `opt-assets.json`, `base-perf-harness3.json`,
`opt-perf-harness3.json`, `isolation-*.json`, build logs (`base-build.log`, `opt-build.log`,
`opt-build2.log`), test logs in the opt container (`typecheck.log`, `focused2.log`,
`fulltest.log`, `lint.log`). Local repo copy of generated module:
`frontend/src/i18n/translation-defaults.generated.ts` (147,611 bytes).

**Safety declaration:** no schema/migration/seed/database writes, no financial/PAYMOB operations,
no secrets/PII exposure, no CI execution, no `--network host`, no production deployment, no commit/push,
no unrelated working-tree changes included or reverted.
