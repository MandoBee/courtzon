# P8-01 Bundle Size & Load Performance Measurement — 2026-12-15 (PRODUCTION HOST ONLY)

> **Historical status clarification — 2026-12-21:** This report is a historical evidence snapshot prepared on 2026-12-15. Its phase scores, active-item counts, acceptance status, deployment observations and unresolved findings describe that historical date only and must not be interpreted as current status. Current authoritative records are `docs/release/COURTZON_RELEASE_PROGRESS.md` and `docs/release/TECHNICAL_DEBT.md`. Current Phase 8 status: **10/10 DONE — Acceptance MET on 2026-12-16**; current overall completion: **100/100**; current active technical-debt count: **67**. The following governance statuses remain current: **OI-05 OPEN; P10-F04 OPEN; Governance R-01 FAIL / NOT VERIFIED; F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED.** This clarification does not rewrite, invalidate or reclassify the historical findings recorded in this document.

## 1. Scope and official criteria

**Authority:** `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` §11 Phase 8 — **P8-01 `Measure bundle sizes and loading performance.`** (Phase 8 acceptance is broader: *"performance/UX issues measured, critical problems resolved, remaining debt recorded"* — only P8-01 is in scope for this operation; P8-02…P8-10 remain TODO).

The plan defines **no numeric performance/bundle thresholds** for P8-01. Acceptance is therefore judged on executed, reproducible measurement evidence for:

1. Bundle asset sizes (raw, compressed, initial vs lazy/route-level).
2. Loading performance (browser-observed timings and Core Web Vitals–style lab indicators).
3. Comparison against the previously recorded baseline figures and identification of measurable issues.
4. Reproducible methodology, environment/deployment identity, and honest NOT RUN / limitations.

## 2. Production deployment identity

| Item | Value |
|---|---|
| Branch | `fix/courtzon-live-phase1` |
| Deployed commit | `1f00e542ff33d880eae535a3050388f18a4b1ead` (also local `HEAD`) |
| Coolify deployment | `[BASELINE_DEPLOYMENT_REDACTED]` — `finished 2026-12-15 02:52:23 UTC` (docs/P7 closure commit; code-equivalent to `0dde1d14` / deployment `[PRIOR_DEPLOYMENT_REDACTED]`) |
| Frontend container | `[FRONTEND_CONTAINER_REDACTED]` (Up, healthy; `127.0.0.1:5173->80/tcp`) |
| Backend container | `[BACKEND_CONTAINER_REDACTED]` (Up, healthy) |
| Measurement target | `https://courtzon.cloud/` (public unauthenticated landing page; Cloudflare in front, `server: cloudflare`, `cf-ray ...-FRA`) |
| Measurement window | 2026-12-15 02:58–03:03 UTC (asset inventory / HTTP transfer at ~02:58–03:00 UTC; browser runs generated `2026-12-15T03:02:13.662Z`) |
| Host | Production Linux host `[PRODUCTION_HOST_REDACTED]` |

## 3. Methodology and environment safety

### 3.1 Isolation proof (executed inside every measurement container)

Containers ran on Docker's default bridge network (never `--network host`). Before measurement, the
measurement scripts probed internal service ports; **all 9 probes were refused**:

| Target | Ports probed | Result |
|---|---|---|
| `127.0.0.1` (container-local) | 3000, 3306, 3307, 6379, 33060 | `ECONNREFUSED` (5/5) |
| `[PRODUCTION_HOST_REDACTED]` (host public IP) | 3000, 3306, 3307, 6379 | `ECONNREFUSED` (4/4) |
| Environment variables matching `DB|REDIS|MYSQL|PAYMOB|SECRET|TOKEN` | — | **none** |

The containers had outbound HTTPS only to the public `https://courtzon.cloud` target (and Google
Fonts requested by the page itself). No database, Redis, payment or internal service port was
reachable. No write/POST interaction was performed by the measurement scripts: all traffic was
unauthenticated GET page loads of the public landing page (read-only, 22 page loads total across
scenarios).

### 3.2 Tools and conditions

| Layer | Tool / version | Conditions |
|---|---|---|
| Deployed container files | read-only copy from the deployed frontend container + `sha256sum`; analysis in `node:22-alpine` (`--network none`) | 362 files hash-compared against deployed container (`0` mismatches) |
| Compression estimates | Node `zlib.gzipSync({level:9})`, `zlib.brotliCompressSync({quality:5})` on the exact deployed files | Reported separately from **actual production transfer bytes** |
| Actual production HTTP transfer | Node 22 `https` GET against `https://courtzon.cloud` from `node:22-alpine` isolated container | `Accept-Encoding: gzip, br`; measured `bytesReceived` (wire), `content-encoding`; 24 initial assets + index + manifest/sw/icons; both cold (first pass) and repeat pass recorded |
| Browser-observed loading | `mcr.microsoft.com/playwright:v1.60.0-noble`, `playwright@1.60.0`, **Chromium 148.0.7778.96** headless, Node v24.15.0, isolated container | Fresh browser context per run (empty cache, no SW controller); `page.goto(..., waitUntil:'load')` + 2,000 ms observation window; Navigation Timing L2, Paint Timing, `largest-contentful-paint`, `layout-shift` (CLS excludes recent input), Resource Timing (`transferSize`/`encodedBodySize`/`decodedBodySize`); no CPU/network throttling |

Scenarios (all POST-free, unauthenticated GET):

| Scenario | Viewport / options | Runs | Purpose |
|---|---|---|---|
| Desktop cold landing | 1366×768, DPR 1 | 5 | Initial JS/CSS/transfer/timings |
| Mobile cold landing | 390×844, DPR 3, `isMobile`, touch, Android Chrome UA | 5 | Mobile viewport emulation |
| Desktop warm reload | 1366×768, new context → load `/` → reload | 3 | Cached subsequent full load |
| Desktop client-side navigation | 1366×768, load `/` → click header Sign-in → `/login` form visible | 3 | Route-level lazy chunk on subsequent navigation |

### 3.3 Raw evidence files on the Production host (root-only `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]`)

`asset-stats.json`, `http-stats.json`, `perf-stats.json`, `deployed-sha256.txt`, `analyze.mjs`,
`http-stats.mjs`, `measure.mjs`, `measure.out`, `http-stats.out`, `analyze.out`, plus the read-only
copy `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/deployed/` of the deployed static files.

## 4. Bundle size measurements (deployed build)

Frontend build: Vite `8.3.5` (rolldown output), default build options — **no `manualChunks`, no custom
chunking** (`frontend/vite.config.ts` has no `build` section); 270 `lazy()` route imports in
`frontend/src/App.tsx`. Deployed `/assets/` contains **359 files: 358 JS + 1 CSS** (plus root
`index.html`, `sw.js`, `workbox-5b3f2944.js`, `manifest.webmanifest`). All 362 deployed files matched
the read-only copy hashes (`hashVerification.mismatches = 0`).

### 4.1 Whole asset directory

| Category | Files | Raw bytes | gzip-9 | brotli-5 |
|---|---:|---:|---:|---:|
| All `/assets/*` | 359 | **5,063,014** (5,063.0 KB) | **1,238,962** (1,239.0 KB) | **1,166,844** (1,166.8 KB) |
| JS | 358 | **4,961,653** (4,961.7 KB) | **1,220,335** (1,220.3 KB) | 1,149,849 |
| CSS | 1 | **101,361** (101.4 KB) | **18,627** (18.6 KB) | 16,995 |
| Initial (referenced by `index.html`) | 24 | **1,467,073** (1,467.1 KB) | **352,978** (353.0 KB) | **328,467** |
| — initial JS | 23 | **1,365,712** (1,365.7 KB) | **334,351** (334.4 KB) | 311,472 |
| — initial CSS | 1 | **101,361** (101.4 KB) | **18,627** (18.6 KB) | 16,995 |
| Lazy JS chunks (not referenced by `index.html`) | 335 | **3,595,941** (3,595.9 KB) | **885,984** (886.0 KB) | 838,377 |

Root files: `index.html` 7,886 B raw; `sw.js` 46,848 B raw; `workbox-5b3f2944.js` 23,131 B raw;
`manifest.webmanifest` 1,408 B raw.

### 4.2 Initial JavaScript / CSS set (from `index.html`)

`index.html` references 1 entry script (`index-BfaG7zsh.js`), 22 `modulepreload` scripts and 1
stylesheet (`index-BmTi4WST.css`) — total 24 assets, all 24 returned `200` and `content-encoding: gzip`
over production HTTP/2.

| Asset | Raw bytes | gzip-9 | Production HTTP transfer (gzip) |
|---|---:|---:|---:|
| `index-BfaG7zsh.js` (entry) | 720,310 | 201,249 | **236,058** |
| `i18n-7zOqlRvp.js` (eager modulepreload) | 440,568 | 59,593 | **74,807** |
| `api-C_CD6mM3.js` | 59,035 | 21,652 | 24,717 |
| `socket-CHOU_XrP.js` | 43,485 | 13,506 | 15,836 |
| `chunk-6KYCQHYJ-DmHpyjON.js` | 39,082 | 13,868 | 15,854 |
| `useQuery-iPdz1ozP.js` | 16,518 | 5,499 | 6,326 |
| `QueryClientProvider-BxskkPKz.js` | 7,747 | 3,046 | 3,264 |
| `auth.store-CCdRAP5S.js` | 7,166 | 2,529 | 2,736 |
| `notification.store-CCfnYdCC.js` | 6,457 | 2,285 | 2,436 |
| `theme.store-CBrnPbE-.js` | 5,761 | 2,250 | 2,385 |
| `useMutation-DGVR5N6W.js` | 5,613 | 1,800 | 2,036 |
| remaining 12 JS modulepreloads | 14,970 | 4,015 | 4,989 (sum) |
| `index-BmTi4WST.css` | 101,361 | 18,627 | **23,135** |
| **Initial total (24 assets)** | **1,467,073** | **352,978** | **416,545** |

**Production compression effectiveness (actual HTTP):** 416,545 B transferred for 1,467,073 B decoded
= **71.6 % reduction** (28.4 % of raw). `index.html` was served by Cloudflare as `br` (2,217 B
transfer vs 7,886 B identity). The origin nginx config (`frontend/nginx.conf`) enables `gzip on` with
no `gzip_comp_level` (default level 1) and no brotli module: production transfer is **63,567 B (15.3 %)**
above the gzip-9 size (352,978 B) and **88,078 B (21.1 %)** above brotli-5 (328,467 B) for the same 24
initial assets.

### 4.3 Largest chunks and lazy/route-level chunks

| Rank | Chunk | Kind | Raw | gzip-9 | brotli-5 | Production transfer |
|---:|---|---|---:|---:|---:|---:|
| 1 | `index-BfaG7zsh.js` | initial entry | **720,310** | 201,249 | 184,713 | 236,058 |
| 2 | `i18n-7zOqlRvp.js` | initial modulepreload | **440,568** | 59,593 | 55,511 | 74,807 |
| 3 | `api-C_CD6mM3.js` | initial modulepreload | 59,035 | 21,652 | 21,224 | 24,717 |
| 4 | `socket-CHOU_XrP.js` | initial modulepreload | 43,485 | 13,506 | 13,315 | 15,836 |
| 5 | `chunk-6KYCQHYJ-DmHpyjON.js` | initial modulepreload | 39,082 | 13,868 | 13,511 | 15,854 |
| 1 | `UIPermissionsPage-CokMfJrf.js` | **largest lazy route chunk** | **176,756** | 18,567 | 17,476 | not individually measured |
| 2 | `schemas-C8MG67Wg.js` | lazy (shared) | 84,344 | 23,861 | 22,797 | 28,424 (observed in browser) |
| 3 | `TournamentDetailPage-DHq4pSYr.js` | lazy route | 80,460 | 16,263 | 15,712 | not individually measured |
| 4 | `OrganisationForm-DgfXdYVY.js` | lazy route | 75,872 | 14,352 | 13,476 | not individually measured |
| 5 | `TournamentCreatePage-DDwyxAq3.js` | lazy route | 67,961 | 15,552 | 14,898 | not individually measured |
| 6 | `SubscriptionPage-X7slWxm_.js` | lazy route | 56,484 | 11,732 | 11,465 | not individually measured |
| 7 | `UserListPage-C0YEmhBE.js` | lazy route | 56,395 | 9,809 | 9,468 | not individually measured |
| 8 | `SportsPage-hmWHDZzg.js` | lazy route | 48,464 | 9,609 | 9,235 | not individually measured |
| 9 | `MyBookingsPage-DxxPUV7X.js` | lazy route | 44,358 | 10,288 | 9,939 | not individually measured |
| 10 | `core.esm-DpG0GVfX.js` | lazy (shared) | 41,186 | 13,404 | 13,070 | not individually measured |

Lazy chunking is broad: **335 of 358 JS files (93.6 %)** are lazy chunks totalling 3,595.9 KB raw
(886.0 KB gzip-9). Initial JS raw is dominated by two files: `index-*.js` (52.7 %) + `i18n-*.js`
(32.3 %) = 85.0 % of initial JS raw.

## 5. Browser-observed loading performance results

Per-run raw values (individual values; aggregation = **median**):

### 5.1 Desktop cold landing (1366×768, fresh context, n=5)

| Run | Status | TTFB ms | FCP ms | LCP ms | CLS | DCL ms | Load ms | Resources | Transfer B | JS transfer B | CSS transfer B | Decoded B |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 200 | 73.2 | 188 | 1600 | 0.0012 | 318.0 | 318.6 | 54 | 1,835,266 | 463,300 | 23,435 | 3,107,692 |
| 2 | 200 | 46.5 | 136 | 1448 | 0.0012 | 247.6 | 248.3 | 54 | 1,835,266 | 463,300 | 23,435 | 3,107,692 |
| 3 | 200 | 42.5 | 104 | 1440 | 0.0014 | 229.4 | 229.8 | 54 | 1,835,266 | 463,300 | 23,435 | 3,107,692 |
| 4 | 200 | 40.0 | 116 | 1404 | 0.0012 | 222.9 | 223.9 | 54 | 1,835,266 | 463,300 | 23,435 | 3,107,692 |
| 5 | 200 | 37.5 | 116 | 1464 | 0.0014 | 279.5 | 280.0 | 54 | 1,835,266 | 463,300 | 23,435 | 3,107,692 |
| **Median** | 200 | **42.5** | **116** | **1,448** | **0.0012** | **247.6** | **248.3** | **54** | **1,835,266** | **463,300** | **23,435** | **3,107,692** |

- LCP element: `H1` (size 88,788 px²). TTFB range 37.5–73.2 ms. All resource loads same-origin except
  Google Fonts (`fonts.googleapis.com` CSS 1,042 B + 4 `fonts.gstatic.com` responses).
- Status distribution per run: 58×`200` + 1×`401` (unauthenticated `/auth/me` expected; no failed requests).
- Transfer composition per desktop landing run (bytes): WebP images **1,293,334 (70.5 %)** · JS
  **463,300 (25.2 %)** · CSS 23,435 (1.3 %) · JSON API responses & SVG/manifest ≈ 55,197 (3.0 %).
  Largest single transfers: `/uploads/app_settings/splash-image-dark/…webp` **794,622 B** (CSS
  background image), `/uploads/app_settings/pwa-512/…webp` **231,294 B**, `/uploads/app_settings/site-logo-dark/…webp`
  **228,600 B**, `/uploads/app_settings/pwa-192/…webp` **38,818 B**, `index-BfaG7zsh.js` 236,358 B
  (includes headers), `i18n-7zOqlRvp.js` 74,807 B, `/public/translations/en` 42,644 B.

### 5.2 Mobile cold landing (390×844 DPR3, `isMobile`, n=5)

| Run | Status | TTFB ms | FCP ms | LCP ms | CLS | DCL ms | Load ms | Resources | Transfer B | JS B | CSS B | Decoded B |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 200 | 448.8 | 572 | 1868 | 0 | 671.2 | 671.8 | 54 | 1,835,285 | 463,300 | 23,435 | 3,107,836 |
| 2 | 200 | 36.1 | 192 | 1536 | 0 | 263.9 | 264.8 | 54 | 1,835,285 | 463,300 | 23,435 | 3,107,836 |
| 3 | 200 | 29.2 | 140 | 1376 | 0 | 225.4 | 226.3 | 54 | 1,835,285 | 463,300 | 23,435 | 3,107,836 |
| 4 | 200 | 26.3 | 144 | 1440 | 0 | 231.3 | 231.8 | 54 | 1,835,285 | 463,300 | 23,435 | 3,107,836 |
| 5 | 200 | 23.7 | 120 | 1412 | 0 | 207.4 | 207.8 | 54 | 1,835,344 | 463,300 | 23,435 | 3,109,400 |
| **Median** | 200 | **29.2** | **144** | **1,440** | **0** | **231.3** | **231.8** | **54** | **1,835,285** | **463,300** | **23,435** | **3,107,836** |

Run 1 includes cold DNS/TLS connection setup (TTFB 448.8 ms) — environmental noise; runs 2–5 show
23.7–36.1 ms. Mobile viewport receives the same 54 resources / same bytes (no responsive image
variant observed: identical `splash-image-dark`/`pwa-512`/`site-logo-dark` bytes as desktop).

### 5.3 Desktop warm reload (fresh context → `/` → reload; n=3)

| Run | Status | TTFB ms | FCP ms | LCP ms | CLS | DCL ms | Load ms | Resources | Transfer B | JS transfer B | CSS transfer B | Decoded B |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 200 | 8.6 | 64 | 1232 | 0.0012 | 50.3 | 53.8 | 55 | 49,088 | 0 | 0 | 3,155,948 |
| 2 | 200 | 10.3 | 52 | 1196 | 0.0012 | 43.2 | 45.9 | 55 | 49,088 | 0 | 0 | 3,155,948 |
| 3 | 200 | 10.8 | 56 | 1224 | 0.0022 | 48.2 | 51.0 | 54 | 49,088 | 0 | 0 | 2,361,626 |
| **Median** | 200 | **10.3** | **56** | **1,224** | **0.0012** | **48.2** | **51.0** | **55** | **49,088** | **0** | **0** | **3,155,948** |

Warm reload: JS/CSS and images are served from the browser/HTTP cache (transfer 0); remaining transfer
is `/public/translations/en` (42,644 B) + small public API JSON + manifest (~6 KB). Service worker was
registered (`registrations: 1`) but not yet controlling on the measured load (`controller: false`).

### 5.4 Subsequent client-side navigation (`/` → `/login`, desktop, n=3)

| Run | Final URL | New resources | New transfer B | New decoded B | Click → URL ms | Click → form visible ms |
|---|---|---:|---:|---:|---:|---:|
| 1 | `https://courtzon.cloud/login` | 1 (`LoginPage-BzJ4_JXi.js`) | 1,994 | 3,897 | 56 | 121 |
| 2 | `https://courtzon.cloud/login` | 1 (`LoginPage-BzJ4_JXi.js`) | 1,994 | 3,897 | 88 | 171 |
| 3 | `https://courtzon.cloud/login` | 1 (`LoginPage-BzJ4_JXi.js`) | 1,994 | 3,897 | 94 | 201 |
| **Median** |  | **1** | **1,994** | **3,897** | **88** | **171** |

Route-level code splitting works: navigating to the lazy `/login` route fetched exactly one small
chunk (`LoginPage-*.js`, 1,994 B transfer / 3,897 B decoded) and rendered the form in 121–201 ms.

## 6. Comparison against previously recorded baseline

`COURTZON_RELEASE_PROGRESS.md` §10 previously recorded (without committed raw evidence):
`Main index-CsUjtNSV.js 1,287.8 KB (1.32 MB raw / 311.3 KB gzip); CSS 98.4 KB; largest lazy chunk 168.2 KB.`
The plan's risk register (§13) also cites `Bundle 1.32 MB (311 KB gzip)`.

The current deployment (`1f00e542`, deployment `[BASELINE_DEPLOYMENT_REDACTED]`) does **not** contain `index-CsUjtNSV.js`; the
entry is `index-BfaG7zsh.js` at **720.3 KB raw / 201.2 KB gzip-9 / 236.1 KB actual production
transfer**. The old record is stale/unreproducible and is superseded by the executed measurements in
this document (updated in progress §10 and §78). There are no official numeric thresholds to pass or
fail; the previously recorded risk magnitude (Medium/Low) is now tied to measured data.

## 7. Measurable findings (recorded, not fixed in P8-01)

P8-01 is a **measurement-only** item; the plan assigns bundle reduction/code-splitting changes to
**P8-02**, and production/UX remediation to later Phase 8 items. Findings discovered during
measurement, with reproducible evidence:

| ID | Finding | Evidence | Impact | Severity | Suggested owner / closure |
|---|---|---|---|---|---|
| P8-01-F1 | Four branding/splash WebP images dominate the landing page: `splash-image-dark` **794,622 B**, `pwa-512` 231,294 B, `site-logo-dark` 228,600 B, `pwa-192` 38,818 B = **1,293,334 B (70.5 %)** of the 1,835,266 B landing transfer. The dark 794.6 KB splash is rendered by `SplashScreen.tsx` (fixed overlay, background-image, visible until ~1.7 s after boot) and loaded on first paint even on a light-theme/desktop landing; `pwa-192/512` are loaded by `syncManifestIcons()` (`branding/sync-favicon.ts`) during startup; `SiteLogo.tsx` loads the dark logo variant. Mobile gets identical image bytes (no responsive variants). | `perf-stats.json` desktop/mobile runs; source files above | Large first-load transfer on every cold visit (especially mobile data), unnecessary splash/pwa icon fetch; contribution to LCP occluded render (LCP 1,448 ms vs FCP 116 ms while splash overlay is visible) | **Medium** | P8-02 (asset optimization/responsive/lazy loading) / validate in P8-10 re-measure |
| P8-01-F2 | Large eagerly module-preloaded initial JS: 23 JS files = **1,365.7 KB raw / 334.4 KB gzip-9 / 393.4 KB production transfer**, dominated by entry `index-*.js` 720.3 KB raw and `i18n-*.js` 440.6 KB raw (85 % of initial JS raw). Runtime `/public/translations/en` additionally transfers 42.6 KB (147.4 KB decoded). No `manualChunks` configuration. | `asset-stats.json`, `http-stats.json`, `perf-stats.json`; `frontend/vite.config.ts`, `frontend/src/i18n/index.ts` | Cold start JS parse/transfer + duplicate translation payload path | **Medium/Low** | P8-02 |
| P8-01-F3 | Production origin compression uses nginx default gzip level (no `gzip_comp_level`, no brotli): 24 initial assets transfer **416,545 B** vs 352,978 B at gzip-9 (Δ +63,567 B / +15.3 %) and 328,467 B at brotli-5 (Δ +88,078 B / +21.1 %). HTML is compressed by Cloudflare as brotli (2,217 B), assets are gzip-only. | `http-stats.json` per-asset `bytesReceived`/`contentEncoding`; `frontend/nginx.conf` lines 49–52 | Extra first-load bytes | **Low** | P8-02 (config change only if owner approves; verify caching/security unchanged) |
| P8-01-F4 | Stale P8-01 progress entry (`index-CsUjtNSV.js`, 1.32 MB/311 KB) did not match the current deployment | §6 above; deployment `[BASELINE_DEPLOYMENT_REDACTED]` asset list | Governance/evidence accuracy | **Low** | Fixed in this document/progress update |
| P8-01-F5 | Third-party Google Fonts dependencies (`fonts.googleapis.com` + `fonts.gstatic.com`, 5 responses per landing load; CSS 1,042 B + 4 font files whose sizes are not exposed in Resource Timing) | `perf-stats.json` `responses.byHost` | Minor third-party dependency/privacy/perf consideration | **Low** | P8-02/P8-05 review if owner wants self-hosting |

No critical performance defect was identified in the measured scope: FCP (116 ms desktop / 144 ms
mobile), LCP (1,448 / 1,440 ms, below the 2.5 s "good" reference), CLS (0.0012 / 0), warm TTFB
(10.3 ms) and lazy route navigation (171 ms to form visible) are all healthy in these lab conditions.

## 8. Criterion-by-criterion status

| # | Criterion (derived from plan P8-01 scope) | Status | Evidence |
|---|---|---|---|
| 1 | Initial JS bundle size measured (raw, compressed, transferred) | **PASS** | §4.1–4.2: 23 JS files 1,365,712 B raw / 334,351 B gzip-9 / 393,410 B actual gzip transfer |
| 2 | Initial CSS size measured | **PASS** | §4.1: 101,361 B raw / 18,627 B gzip-9 / 23,135 B transfer |
| 3 | Total assets / full bundle inventory measured | **PASS** | §4.1: 359 assets (358 JS + 1 CSS), 5,063,014 B raw / 1,238,962 B gzip-9; 0 hash mismatches vs deployed container |
| 4 | Largest JS chunks identified | **PASS** | §4.3: entry 720,310 B; i18n 440,568 B; largest lazy 176,756 B |
| 5 | Route/lazy chunk sizes measured | **PASS** | §4.1/4.3: 335 lazy JS chunks 3,595,941 B raw; top-10 listed; `/login` lazy navigation measured |
| 6 | Compression effectiveness measured | **PASS** | §4.2: 71.6 % reduction actual HTTP; gzip-9/brotli-5 comparison; encodings recorded |
| 7 | Loading performance measured (TTFB/FCP/LCP/CLS/DCL/load) | **PASS** | §5 desktop/mobile 5 runs each with individual + median results |
| 8 | Initial vs subsequent navigation measured | **PASS** | §5.3 warm reload (49,088 B, JS/CSS 0 transfer) and §5.4 client login nav (1 new chunk, 171 ms) |
| 9 | Baseline/deployment/tool/methodology recorded & reproducible | **PASS** | §2, §3, §5, §9; raw JSONs + scripts retained on Production host |
| 10 | Comparison against prior recorded figures | **PASS** | §6 |
| 11 | Defects/issues disposition recorded | **PASS** | §7 (findings routed to P8-02/P8-10; no code change in P8-01) |

## 9. Reproducibility and limitations

- **Reproduce:** read-only copy of the deployed frontend static files from the frontend container → `analyze.mjs`
  in `node:22-alpine --network none`; isolated `node:22-alpine` `http-stats.mjs` against
  `https://courtzon.cloud`; isolated `mcr.microsoft.com/playwright:v1.60.0-noble` `measure.mjs`
  (Playwright 1.60.0) against `https://courtzon.cloud/`. Scripts and raw JSON retained in
  `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]` on the Production host.
- **Limitations:**
  - Lab/synthetic measurement, not real-user monitoring (RUM)/field CrUX data; no CPU or network
    throttling. Mobile scenario is viewport/DPR/UA emulation, not a real device/network profile.
  - Runs originated from the Production host's datacenter network with Cloudflare in front
    (`cf-ray ...-FRA`); TTFB (~10–45 ms) is optimistic versus consumer networks. First-run cold
    connection latency (448.8 ms TTFB mobile run 1) is environmental noise.
  - LCP/CLS are Chromium 148 lab values over a 2 s post-load observation window; LCP for the landing
    page includes the app splash/boot behavior.
  - Cross-origin font resources from `fonts.gstatic.com` appeared in Playwright response counts (4)
    but not in Resource Timing entries; their byte sizes are not reported individually.
  - Actual production transfer bytes for lazy chunks other than `/login` were not individually
    fetched over HTTP (sizes reported as raw/gzip-9/brotli-5 from deployed files); `/login` lazy chunk
    and all 24 initial assets were measured over production HTTP.
  - Asset sizes are for deployment `[BASELINE_DEPLOYMENT_REDACTED]` (`1f00e542`); any future build changes hashes and must be
    re-measured (P8-10).
- **Not measured / NOT RUN:** Lighthouse score, throttled network/Core Web Vitals field data,
  long-term/sustained real-user metrics, server-side API latency profiling (P8-03), memory/CPU profiles.

## 10. Safety and production confirmation

- All measurements were read-only GET requests and read-only file inspection on the Production host.
- Isolation proved before measurement (`allProbesBlocked = true`, no DB/Redis/env credentials);
  containers never used `--network host`.
- No schema/migration/seed/data write, no financial record, no payment gateway call, no user/session
  mutation, no security/caching/auth change, no code change for performance.
- No commit, push, image rebuild or deployment was performed for this measurement task; working-tree
  documentation updates (this file + progress §10/§78) are local and uncommitted.
