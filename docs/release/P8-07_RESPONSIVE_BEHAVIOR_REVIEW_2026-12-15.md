# P8-07 — Responsive Behavior Review (2026-12-15, PRODUCTION HOST ONLY, REVIEW-ONLY)

> **Historical status clarification — 2026-12-21:** This report is a historical evidence snapshot prepared on 2026-12-15. Its phase scores, active-item counts, acceptance status, deployment observations and unresolved findings describe that historical date only and must not be interpreted as current status. Current authoritative records are `docs/release/COURTZON_RELEASE_PROGRESS.md` and `docs/release/TECHNICAL_DEBT.md`. Current Phase 8 status: **10/10 DONE — Acceptance MET on 2026-12-16**; current overall completion: **100/100**; current active technical-debt count: **67**. The following governance statuses remain current: **OI-05 OPEN; P10-F04 OPEN; Governance R-01 FAIL / NOT VERIFIED; F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED.** This clarification does not rewrite, invalidate or reclassify the historical findings recorded in this document.

| Field | Value |
|---|---|
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — Phase 8 Task **P8-07: "Review responsive behavior."** |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Deployment | Coolify `[BASELINE_DEPLOYMENT_REDACTED]`, commit `1f00e542ff33d880eae535a3050388f18a4b1ead`, frontend `assets/index-BfaG7zsh.js`, CSS `assets/index-BmTi4WST.css` |
| Review date (UTC) | 2026-12-15 |
| Mode | Review-only — no code/CSS/config/schema/deploy change; docs local uncommitted |
| Evidence host path (not in repo) | `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/` and `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/out/` |

---

## 1. Executive verdict

**P8-07 verdict: DONE (review-only).**

- The responsive behavior of the actual deployed Production frontend was reviewed with fresh, isolated Production-host browser evidence: **19 public routes × 6 viewports × 2 themes × 2 locales = 456 route/viewport/theme/locale combinations**.
- **All 456 combinations completed with valid post-load content** after re-running 33 records that the initial cold-load sweep captured during the 1.4 s startup splash / before content rendered. Those 33 records were re-run with a content-aware wait and all 33 loaded correctly (HTTP 200, no splash overlay, no overflow/outside/fixed overlay), so no false "empty page" defect was recorded.
- **Layout result:** **410/456 combinations clean**, **46/456 combinations have a confirmed responsive defect** (26 header overflow at 768 pt English, 8 registration-stepper overflow at 320 pt, 4 landing hero-stat clipping at 320 pt, 8 RTL step-connector mispositioning at md+ widths).
- **Findings recorded (5 new, all Open; no Critical or High responsive blocker):**
  - **RSP-01 (Low)** — Landing header right-side CTA (`Get Started`) clips 2–4 px past the right edge at **768–769 px in English** on 13 LandingLayout routes; `#root` has `overflow-x:hidden`, so the overflow is clipped rather than scrollable; fits at ≥770 px. Arabic fits at 768 px.
  - **RSP-02 (Low/Medium)** — Organization and Seller registration 5-step indicator overflows 16 px beyond the viewport at **320 px** in English/Arabic, light/dark: stepper content needs 320 px inside a 288 px container; the last step circle is clipped (x=304..336 en; x=-16..16 ar) and `#root.scrollWidth=336`.
  - **RSP-03 (Low/Medium)** — Landing hero stat `10,000+` (151 px text) overflows its 132 px cell in the 2-column stats grid at **320 px** and is clipped 3 px past the viewport (`/` all locales/themes; x=172..323 en, x=-3..148 ar; `#root.scrollWidth=323`).
  - **RSP-04 (Low; device behavior NOT RUN)** — Form controls across public auth/registration/contact/reset pages compute to **14 px** (`--form-control-font-size: 14px`) at every viewport; this is below the 16 px iOS Safari focus-zoom threshold. Actual iOS auto-zoom is **NOT RUN** (no physical iPhone/Safari test); distinct from existing A11Y6-02 pinch-zoom block.
  - **RSP-05 (Low)** — `/sell-with-us` steps connector in Arabic RTL uses physical `left`/`right` positioning: at md+ widths connectors point away from the next step and extend past the grid right edge (141 px beyond grid at 1366/1440; clipped off-screen at 768: x=664..856 > 768, at 1024: x=851..1101 > 1024). Decorative only; LTR English works correctly.
- **No responsive Critical/High issue was found.** The broader **Phase 8 acceptance criterion remains NOT MET**: existing open critical/serious accessibility findings (A11Y6-03, A11Y6-01/16, A11Y6-02), High BRF-01, Medium PLF-01/02, QPF/TD items, and the new RSP findings have not been remediated. P8-07 is complete as a review-only task; remediation requires separate owner authorization.

---

## 2. Official scope and acceptance criteria

- **Plan task:** Phase 8 — Performance, Quality, and UX, **P8-07 — "Review responsive behavior."** (`COURTZON_RELEASE_READINESS_PLAN.md`, Phase 8 table).
- **Phase 8 acceptance criterion (verbatim):** *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*
- **P8-07 scope executed:** review responsive behavior of the deployed public app across representative mobile/tablet/laptop/desktop viewports, both themes, both locales, breakpoint transitions, mobile navigation, sticky header/footer behavior, long pages, RTL, forms, media/images, and overflow/clipping/overlap checks; record findings, positives, limitations and remaining debt.
- **Review-only decision:** The plan task does not authorize remediation, so **no code, CSS, config, component, design token, build, database, or deployment change was made** under P8-07. Findings are routed to debt/OI registers for an authorized follow-up.
- **Out of scope / not exercised:** login/session creation, authenticated routes, form submissions, business operations, DB/Redis/Paymob operations, error/loading/empty states full review (that is the next task P8-08), accessibility/axe re-run (P8-06 baseline), and physical-device UAT.

---

## 3. Deployment identity

| Item | Evidence |
|---|---|
| Coolify deployment | `[BASELINE_DEPLOYMENT_REDACTED]` |
| Deployed commit | `1f00e542ff33d880eae535a3050388f18a4b1ead` |
| Local HEAD / branch | `1f00e542ff33d880eae535a3050388f18a4b1ead` / `fix/courtzon-live-phase1` (unchanged; no commit/push) |
| Frontend entry asset | `assets/index-BfaG7zsh.js` (baseline; P8-02 local optimization **not deployed**) |
| Frontend CSS | `assets/index-BmTi4WST.css` |
| Production host | `[PRODUCTION_HOST_REDACTED]` |
| Production containers at final check `2026-12-15T17:38:02Z` | `[FRONTEND_CONTAINER_REDACTED]` healthy; `backend-...` healthy; `mysql-...` healthy; `redis-...` healthy; all `Up 15 hours`; frontend/backend/mysql images `1f00e542...` |
| `/health` | HTTP **200** at `2026-12-15T17:06:09.886Z` (isolation session start) and HTTP **200** at `2026-12-15T17:38:02Z` (final check, post-cleanup); checks database/redis/memory ok |
| Browser tooling | Isolated container on Production host, image `mcr.microsoft.com/playwright:v1.60.0-noble`; Playwright **1.60.0** (Chromium 148 headless); read-only node_modules `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/node_modules` (Playwright 1.60.0; @axe-core/playwright 4.14.0; axe-core 4.14.1 present, axe not used in P8-07) |
| Identity / isolation record | `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/identity.txt`, `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/isolation.json` (generated `2026-12-15T17:06:09.585Z`) |

**P8-02 status:** the 10 local uncommitted P8-02 frontend files are untouched and **not deployed**; P8-07 measured only the deployed baseline `assets/index-BfaG7zsh.js`.

---

## 4. Isolation, safety and cleanup

| Control | Executed evidence |
|---|---|
| Isolated runtime | An isolated backend-image container was attached only to Docker **default bridge** (`--network bridge`), **never `--network host`** and never a compose network. Audit browser containers followed the same rule. |
| Isolation proof (`isolation.json`) | Hostname `9d9115076bd0`; interfaces `lo` + `eth0 172.16.0.2`; env keys **6** (`HOME`, `HOSTNAME`, `NODE_ENV`, `NODE_VERSION`, `PATH`, `YARN_VERSION`), **0 sensitive key names**, **0 sensitive values**; all compose container hostnames (`mysql-...`, `redis-...`, `backend-...`, `frontend-...`, `mysql`, `redis`, `backend`, `frontend`, `host.docker.internal`) returned `ENOTFOUND`; `172.17.0.1` timed out; `127.0.0.1` / `[PRODUCTION_HOST_REDACTED]` refused; **48 TCP attempts / 0 connected** — `ISOLATED (0 successful TCP connections)`. |
| No internal service access | No MySQL/Redis/backend-internal/DB/Paymob/session/secret access; no credentials or production secrets injected into audit containers. |
| Browser network guard | Allowed hosts only `courtzon.cloud`, `www.courtzon.cloud`, `fonts.googleapis.com`, `fonts.gstatic.com`. All other hosts aborted before network. All non-`GET`/`HEAD`/`OPTIONS` requests aborted before network. Service workers blocked. Fresh context per viewport/locale/theme with only `localStorage` `locale` / `theme_mode` set. |
| Blocked writes | Main scan: **456/456** records attempted only `POST /auth/refresh`, **aborted before network (0 sent)**; no login, no session, no form submission, no business mutation. |
| Blocked external hosts | `maps.google.com` blocked on **115** scans = 5 CMS routes (`/contact`, `/faq`, `/privacy`, `/terms`, `/sell-with-us`) × 23 loaded scans each; `/contact` map iframe is `https://maps.google.com/maps?q=29.997...&output=embed` (title `Location Map`, layout box 356×200 at 390×844, fits container); external map content itself **not loaded/tested**. |
| Data minimisation | No raw PII, secrets, credentials, cookies, tokens, or database rows exported. Screenshots are public anonymous pages only and remain host-side in `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/out/screenshots/` (14 PNG files); not copied into the repository. |
| Cleanup | Removed only own exited audit containers `cz-p8-07-audit`, `cz-p8-07-manual`, `cz-p8-07-root`, `cz-p8-07-extra`, `cz-p8-07-targeted`, `cz-p8-07-targeted2`, `cz-p8-07-validate`, `cz-p8-07-mini`. At final check: **0 `cz-p8-07-*` containers remain**; production containers/images/volumes untouched and healthy. |
| Workspace preservation | No `git add/commit/push/reset/stash/clean/checkout/rebase/cherry-pick`; no Docker build/recreate/deploy; P8-02's 10 uncommitted frontend files and all pre-existing unrelated changes preserved; only release docs touched (local uncommitted). |

---

## 5. Routes, viewports, themes and locales inspected

### 5.1 Public routes (19)

| Group | Routes |
|---|---|
| Public landing/auth | `/`, `/login`, `/forgot-password`, `/register`, `/register/player`, `/register/organization`, `/register/seller`, `/reset-password`, `/temporary-reset-password` |
| Public tournaments | `/tournaments/public`, `/tournaments/public/26` (non-GSK detail), `/tournaments/public/10` (GSK public detail; 0 bracket rows/matches) |
| Published CMS pages | `/about`, `/mission`, `/contact`, `/faq`, `/privacy`, `/terms`, `/sell-with-us` |

### 5.2 Viewport matrix (6)

| Name | CSS viewport | DPR | Context | User agent |
|---|---|---|---|---|
| `narrow-320x640` | 320 × 640 | 2 | mobile/touch | Android 14 Pixel 7 Chrome 148 |
| `mobile-390x844` | 390 × 844 | 3 | mobile/touch | Android 14 Pixel 7 Chrome 148 |
| `tablet-768x1024` | 768 × 1024 | 2 | mobile/touch | Android 13 SM-X710 Chrome 148 |
| `tablet-1024x768` | 1024 × 768 | 2 | mobile/touch | Android 13 SM-X710 Chrome 148 |
| `laptop-1366x768` | 1366 × 768 | 1 | desktop | Linux x86_64 Chrome 148 |
| `desktop-1440x900` | 1440 × 900 | 1 | desktop | Linux x86_64 Chrome 148 |

- **Themes:** light + dark (document class + `theme_mode` localStorage).
- **Locales:** `en` + `ar` (`document.documentElement.lang` and `dir=rtl` for ar).
- **Automated matrix:** 19 × 6 × 2 × 2 = **456 combinations** (main scan started `2026-12-15T17:07:23.698Z`, finished `17:15:13.033Z`).
- **Extra viewports/checks:** phone landscape 844×390 (8 checks); breakpoint sweep 320–1440; registration stepper width sweep 320–390; header width sweep 767–784; long pages at 320×640; RTL geometry; password overlap classification; sticky/footer `#root` scroll tests.

### 5.3 Protected / authenticated routes

The **13 authenticated routes** from the prior accessibility/public-route scope were **NOT RUN at runtime** (no login/session creation permitted). They remain covered only by source review and historical P6 evidence, not by fresh responsive runtime tests. No claim is made that they were tested.

---

## 6. Methodology

1. **Isolation and identity first:** verified Production deployment identity, container health, `/health`, frontend asset hash, then ran the 48-attempt TCP isolation probe and env-key inspection before any browser work.
2. **Main automated matrix (456 records):** loaded each public route at each viewport/theme/locale with the network guard; waited for `#root` and the locale/theme; measured DOM visibility, document vs app layout, interactive elements outside viewport, clipped text (`clippedHard`/`clippedEllipsis`), overlapping interactive pairs, image natural-vs-rendered aspect/overflow, scroll containers, fixed/sticky positions, input font sizes, lang/dir, console/page errors, blocked hosts/writes. The deployed response is an internal scroll container: `#root { height:100%; overflow-x:hidden; overflow-y:auto }` (`frontend/src/index.css:194-197`), so document-level scrollWidth is masked at viewport width; the supplemental root-level check is essential.
3. **Cold-load splash revalidation:** 33/456 records (11 main with `rootTextLen<50`/one `EMPTY_OR_ERROR`, plus 22 root-supplement records with the full-screen fixed `z-[100]` splash overlay visible) were captured before the 1.4 s `BrandedSplash`/startup splash finished. They were re-run with a content-aware wait (`#root` text ≥30, no visible full-screen fixed overlay, route landmark present, 400 ms settle) across the same viewport/theme/locale: **33/33 loaded correctly** (HTTP 200, text 99–6,202 chars, 0 overflow, 0 outside interactive, 0 fixed overlay). Their data replaces the cold-load snapshots; no product defect is inferred from the splash capture.
4. **Deep `#root` overflow supplement:** because `Document.scrollWidth` stayed equal to the viewport when overflow was hidden inside `#root`, a separate scan measured `#root.scrollWidth/clientWidth/scrollHeight/clientHeight`, element rects outside viewport, and text-node ranges. It covered **228 light-theme route/viewport/locale scans** (19×6×2); 22 splash-captured scans were excluded (same records above), leaving **206 valid light scans** (17 root overflow records). Every affected route/viewport/theme/locale family was then re-tested in **both themes and both locales** in dedicated targeted runs.
5. **Manual/DOM checks:** breakpoint transition 767/768 (and header width sweep 767–784; stepper width sweep 320–390), mobile menu open/close and fit at 390/320 in en/ar light/dark, sticky header and footer after real `#root.scrollTop` scrolling, long-page scroll heights at 320×640, RTL structure, phone landscape 844×390, password field overlap inspection, pricing featured-card scale box, contact map iframe box, and public-page screenshots (14 PNGs host-side).
6. **Result classification:** a "defect combination" is a route×viewport×theme×locale containing at least one confirmed responsive defect. Intentional designs were verified and excluded: the 44×44 password Show/Hide button overlays the password input by design (`PasswordInput.tsx:26,36`, input `paddingRight: 2.75rem`), and the pricing featured card `scale(1.03)` stays inside the viewport at tested widths (320/390 extend ≤5 px into the outer grid padding, 1024 fits inside the grid).
7. **Not repeated:** axe/WCAG contrast/ARIA/keyboard findings from P8-06 were not re-run; error/loading/empty-state review belongs to P8-08; runtime authenticated pages were not tested.

---

## 7. Results by route and viewport

### 7.1 Matrix totals

| Viewport | Combos (19×2×2) | Defective layout combos | Clean layout combos | Defect families present |
|---|---:|---:|---:|---|
| 320×640 (DSF2) | 76 | **12** | 64 | RSP-02 (`/register/organization`, `/register/seller` × en/ar × light/dark = 8), RSP-03 (`/` × en/ar × light/dark = 4) |
| 390×844 (DSF3) | 76 | **0** | 76 | none (RSP-04 computed 14 px form-control risk applies to form routes) |
| 768×1024 (DSF2) | 76 | **28** | 48 | RSP-01 (13 LandingLayout routes × en × light/dark = 26), RSP-05 (`/sell-with-us` ar × light/dark = 2) |
| 1024×768 (DSF2) | 76 | **2** | 74 | RSP-05 (`/sell-with-us` ar × light/dark = 2) |
| 1366×768 (DSF1) | 76 | **2** | 74 | RSP-05 (`/sell-with-us` ar × light/dark = 2) |
| 1440×900 (DSF1) | 76 | **2** | 74 | RSP-05 (`/sell-with-us` ar × light/dark = 2) |
| **Total** | **456** | **46** | **410** | — |

- **All 456 combinations** returned **HTTP 200** after cold-load revalidation; **0 page errors**, **0 locale/dir mismatches** (all 456 had `lang=en/dir=ltr` for en and `lang=ar/dir=rtl` for ar), **0 clipped-hard / clipped-ellipsis** records, **0 images overflowing/distorted**, **0 app-level scroll containers requiring horizontal scroll** on public pages.
- Main scan outside-interactive anomalies: **25** valid main records (12 light + 13 dark, tablet 768 en) all the same `A.Get Started` element at `x=675..770` (25 rather than 26 only because one main record for `/register` was not captured with the anomaly; targeted root tests confirmed `/register` at 768 en light/dark, giving all 13 routes × 2 themes = 26).
- Deep `#root` light scan (206 valid): **17 root-overflow records** (4 at 320: `/` en, org/seller en+ar; 13 at 768 en after targeted `/about` confirmation); no other root overflow in the 206 light scans.
- Password overlap records: **96** records, only password inputs + Show/Hide button (44×44 overlap; 4 routes × 2 password fields × 12 combos = 96; `PasswordInput` design verified); **intentional, not a defect**.
- Input computed font size: minimum **14 px** on every viewport (see RSP-04).
- Console messages: only blocked-resource `Failed to load resource: net::ERR_FAILED` (blocked `/auth/refresh`, blocked `maps.google.com`, external fonts if blocked); no app exceptions.

### 7.2 Per-route responsive result

| Route | 320 | 390 | 768 | 1024 | 1366 | 1440 | Notes |
|---|---|---|---|---|---|---|---|
| `/` | **RSP-03** (en/ar, light/dark) | clean | **RSP-01** (en light/dark) | clean | clean | clean | Hero stats `10,000+` clipped 3 px at 320; CTA 2 px clipped at 768 en; pricing/hero images clean |
| `/login` | clean* | clean* | **RSP-01** (en light/dark) | clean | clean | clean | *RSP-04 form-control 14 px observation; password overlap intentional; 13 LandingLayout route list includes `/login` |
| `/forgot-password` | clean* | clean* | clean | clean | clean | clean | Auth layout without LandingLayout desktop header; *RSP-04 |
| `/register` | clean | clean | **RSP-01** (en light/dark) | clean | clean | clean | 768 en overflow confirmed; 320 clean |
| `/register/player` | clean* | clean* | **RSP-01** (en light/dark) | clean | clean | clean | 3-step stepper fits (scrollWidth 288 ≤ container 288); password overlap intentional; *RSP-04 |
| `/register/organization` | **RSP-02** (en/ar, light/dark) | clean* | **RSP-01** (en light/dark) | clean | clean | clean | 5-step stepper needs 320 px in 288 px container at 320; fits at 340+ without page overflow (full column fit 352); *RSP-04 |
| `/register/seller` | **RSP-02** (en/ar, light/dark) | clean* | **RSP-01** (en light/dark) | clean | clean | clean | Same 5-step stepper overflow as organization; *RSP-04 |
| `/reset-password` | clean* | clean* | clean | clean | clean | clean | Auth layout; password overlap intentional; *RSP-04 |
| `/temporary-reset-password` | clean* | clean* | clean | clean | clean | clean | Auth layout; password overlap intentional; *RSP-04 |
| `/tournaments/public` | clean | clean | clean | clean | clean | clean | Public tournament layout; no landing header; long page scrolls |
| `/tournaments/public/26` | clean | clean | clean | clean | clean | clean | Non-GSK detail; controls fit; no overflow/clipping |
| `/tournaments/public/10` | clean | clean | clean | clean | clean | clean | GSK detail; 0 matches/bracket rows; GSK drawer runtime NOT RUN; layout clean |
| `/about` | clean | clean | **RSP-01** (en light/dark) | clean | clean | clean | 768 en header overflow confirmed after full load (`rootSW=770`) |
| `/mission` | clean | clean | **RSP-01** (en light/dark) | clean | clean | clean | Cold-load `EMPTY_OR_ERROR` was revalidated to text 1066 and clean |
| `/contact` | clean* | clean* | **RSP-01** (en light/dark) | clean | clean | clean | Form fields fit at 390/320; map iframe 356×200 box fits; external map blocked; *RSP-04 |
| `/faq` | clean | clean | **RSP-01** (en light/dark) | clean | clean | clean | Long page scrolls; 320 clean |
| `/privacy` | clean | clean | **RSP-01** (en light/dark) | clean | clean | clean | Long page scrolls; 320 clean |
| `/terms` | clean | clean | **RSP-01** (en light/dark) | clean | clean | clean | 8,233 px root scroll height at 320; clean horizontal |
| `/sell-with-us` | clean* | clean* | **RSP-01** (en light/dark) + **RSP-05** (ar light/dark) | **RSP-05** (ar light/dark) | **RSP-05** (ar light/dark) | **RSP-05** (ar light/dark) | RTL steps connectors misdirected/off-grid; pricing featured scale fits viewport; 768 en header overflow; *RSP-04 contact form inputs |

\* `RSP-04` is a route-level computed-style observation on form controls across all viewports (not a per-viewport layout overflow and not counted in the 46 layout-defect combinations).

### 7.3 Positives verified

- **Mobile navigation/breakpoint transition:** at 320–767 px the landing desktop nav is hidden (`0` links), the 44×44 mobile menu button is visible; at 768+ the 5 desktop nav links are visible and hamburger hidden; exact transition between 767 and 768; header height 65 px. At 320/390 in en/ar light/dark, the opened menu (`aria-expanded=true`) fits (`header 390×425` or `320×425`), shows 8 visible links, 0 links off-screen, `scrollWidth == clientWidth`, and closes back to height 65; no horizontal overflow from the menu.
- **Sticky header/footer:** header is `position: sticky; top:0; height:65`; after real `#root.scrollTop=500` on `/` (desktop 1440 and mobile 390) header stays at top 0..65; sticky header does not overlap first H1; at root bottom footer reaches viewport bottom (`bottom=900` desktop / `bottom=844` mobile); no visible fixed element covers content (`splash` class `hidden`, opacity 0). No `fixed` overflow elements outside the expected sticky header.
- **Long pages:** `/terms` 8,233 px, `/privacy` 2,921 px, `/contact` 3,840 px, `/faq` 1,287 px (en) / 2,718 px (ar) root scroll heights at 320×640; all have `rootSW=rootCW=320`; vertical scrolling reaches bottom.
- **Forms/controls:** contact form fields all fit 320/390 widths; submit button fits; no clipped-hard or clipped-ellipsis; password toggle 44×44 intentional overlap with reserved input padding; all public card grids/images preserve aspect without distortion or overflow.
- **RTL direction:** `lang=ar dir=rtl` applied across all 456 records; extra checked `/contact`, `/tournaments/public/10`, `/tournaments/public` at 390 ar: `scrollWidth=clientWidth=390`, no directional horizontal overflow except the localized RSP-03 (320 hero stat) and RSP-05 (sell-with-us steps connector).
- **Phone landscape:** 844×390 en/ar on `/`, `/login`, `/contact`, `/tournaments/public/10`: 0 outside interactive, `rootSW=844`, no overflow; page scroll works; GSK page has no landing header.
- **Pricing block:** featured card `scale(1.03)` stays within viewport at 320/390 (320: x=12..308; 390: x=11..379; grid x=16..374; within viewport padding) and inside the 3-column grid at 1024; no overlap with viewport edges.
- **No functional page errors:** 0 uncaught page errors and 0 failed navigations across all 456 loaded records after revalidation.

---

## 8. Findings (severity, owner, evidence, closure)

All findings are **Open** — remediation is not authorized under review-only P8-07; no code/CSS changed. Owner for all: **Frontend (release engineering)**, with Product/UX prioritisation by owner.

| ID | Severity | Finding | Affected matrix combos | Evidence | Closure |
|---|---|---|---|---|---|
| **RSP-01** | **Low** | LandingLayout desktop header overflows at the `md` breakpoint (768 px) in English: `Get Started` CTA right edge at **770 px** vs viewport 768 (2 px; some fresh scans 772 px = 4 px); `#root.scrollWidth=770` vs 768; 769 px overflows 1 px; fits at 770+; 767 px uses mobile menu and fits. Root `overflow-x:hidden` clips the CTA right edge (no scroll). Arabic fits at 768. | **26/456**: 13 routes × 768×1024 × en × light/dark. Routes: `/`, `/login`, `/register`, `/register/player`, `/register/organization`, `/register/seller`, `/about`, `/mission`, `/contact`, `/faq`, `/privacy`, `/terms`, `/sell-with-us`. | `responsive-result.json` 25 outside-interactive records (`A.cz-on-gradient-btn "Get Started"` x=675..770); `root-supplement-result.json` 12+ records `rootSW 770–772 / cw 768`; `responsive-targeted.json` header sweep (`768: rootSW/CW 770/768; 769: 770/769; 770+: fit; maxRight=770`); `responsive-mini-result.json` header sweep 767–784; `responsive-targeted2.json` both themes | **Open** — hide/compact a nav item or reduce gaps/CTA padding until 768 en fits (or raise desktop nav breakpoint to ~780); add regression test at 768/769 en; not changed in P8-07 |
| **RSP-02** | **Low/Medium** | Organization and Seller registration 5-step indicator overflows at 320 px: stepper container width 288 px, content width 320 px; last step circle at x=304..336 (en) / x=-16..16 (ar), 16 px beyond viewport; `#root.scrollWidth=336` vs 320; clipped by `#root overflow-x:hidden`. At 340+ no page overflow (stepper scrollWidth 320 inside 308+ container but within viewport); fully fits at ≥352 px. Player 3-step stepper fits (288). | **8/456**: `/register/organization`, `/register/seller` × 320×640 × en/ar × light/dark. | `root-supplement-result.json` four 320 overflow records (`rootSW 336`); `responsive-validation-result.json` `stepper` measurements (container x16..304 w288, scrollW 320, 5 circles); `responsive-mini-result.json` width sweep 320/340/350/351/352/360/375/390; screenshots `org-register-narrow320-en-light.png` / `-ar-light.png` | **Open** — allow stepper wrap/shrink gap/connector width at <sm or make indicator horizontally scrollable/compact; test at 320/360; not changed |
| **RSP-03** | **Low/Medium** | Landing hero stat `10,000+` overflows its 132 px grid cell (151 px text) in the 2-column `grid-cols-2` stats grid at 320 px: text extends 3 px beyond viewport (en x=172..323; ar x=-3..148), clipped by `#root overflow-x:hidden`; `#root.scrollWidth=323` vs 320; grid scrollWidth 307 vs 288; no other route at 320 overflows. | **4/456**: `/` × 320×640 × en/ar × light/dark. | `responsive-targeted2.json` `landing320Cause` (grid 2-col cell 132; `.cz-hero-stat-value` sw 151 vs cw 132; text range x172..323); `responsive-mini-result.json` `landing320ar` (range x=-3..148); `root-supplement-result.json`/`responsive-targeted2.json` `rootSW 323` in light/dark/en/ar; screenshots `landing-narrow320-en-light.png` | **Open** — allow `text-4xl` stat value to scale/wrap or reduce grid gap/font at 320 (e.g. `min-w-0` + responsive clamp or single column at very narrow); not changed |
| **RSP-04** | **Low** (device behavior NOT RUN) | Public form controls render at **14 px** (`--form-control-font-size: 14px`; `.cz-form-control` consumes it) at all viewports, e.g. `/login` country/phone/password, `/contact` inputs/selects/textarea/file, `/register/player` fields. Below the 16 px iOS Safari focus-auto-zoom threshold — potential unexpected page zoom/jump on focus on iPhone. Actual iOS behavior was **not** tested (no physical iPhone/Safari). Related to but distinct from **A11Y6-02** (pinch-zoom gesture/touch-action block). | Cross-cutting computed style on form routes: `/login`, `/forgot-password`, `/register/player`, `/register/organization`, `/register/seller`, `/reset-password`, `/temporary-reset-password`, `/contact` (all 6 viewports, 2 themes, 2 locales; not counted as layout defect). | Source `frontend/src/index.css:64` (`--form-control-font-size: 14px`), `index.css:307` (`font-size: var(--form-control-font-size)`); runtime `responsive-validation-result.json` `fonts*` (14 px inputs/selects/textareas at 390); main `minInputFont=14` all 6 viewports; `A11Y6-02` already records pinch-zoom block | **Open** — set ≥16 px mobile form-control font-size (or iOS-specific media query), verify on physical iPhone UAT; not changed |
| **RSP-05** | **Low** | `/sell-with-us` "How it works" step connectors in Arabic RTL use physical `left-[calc(50%+2rem)]` / `right-0` with a right-pointing arrow: at md+ the connector draws away from the next step and extends 141 px past the 3-column grid's right edge; at 768 it reaches x=664..856 (88 px past viewport) and at 1024 x=851..1101 (77 px past viewport), clipped by `#root overflow-x:hidden`; at 1366/1440 it stays in viewport but is still misaligned to the right of step 0 (connector x=1022..1272 vs grid right 1131; x=1059..1309 vs grid right 1168). English LTR places connectors correctly between steps. Decorative only. Related to A11Y6-12 (Arabic content language) but a distinct layout-direction geometry defect. | **8/456**: `/sell-with-us` × ar × light/dark × 4 md+ viewports (768, 1024, 1366, 1440). | Source `frontend/src/pages/landing/blocks/StepsBlock.tsx:25-26`; `responsive-validation-result.json`/`responsive-targeted2.json` `stepsRtl` (`768 ar step0 520..744 connector 664..856; 1024 ar step0 677..960 connector 851..1101; 1366 ar step0 848..1131 connector 1022..1272`); `responsive-mini-result.json` `stepsArDesktop` 1366/1440; screenshots `sell-with-us-tablet-768x1024-ar-light.png`, `-1024x768-ar-light.png` | **Open** — use logical `start/end` positioning + mirrored arrow direction (or RTL-specific classes) in `StepsBlock`; not changed |

### 8.1 Non-defect observations (verified)

- **Password toggle overlap:** 44×44 button intentionally overlays the input inside the field; input reserves `paddingRight: 2.75rem` (`PasswordInput.tsx:26,36`); no text obscuring or clipping found; keyboard inaccessibility (`tabIndex=-1`) is existing **A11Y6-07**, not duplicated here.
- **Pricing featured scale:** `.cz-landing-pricing-featured` `scale(1.03)` stays in viewport and does not clip at 320/390/1024; no responsive overflow from this block.
- **Contact map iframe:** 356×200 box fits at 390; external `maps.google.com` content was blocked by policy and not tested.
- **Cold-load splash:** 33 records captured during the expected startup splash; revalidated clean, not a responsive defect.
- **No duplicate of existing issues:** A11Y6-01..16, BRF-01..11, PLF-01..07, QPF-01..13, TD-14..18, OI-10..14 are preserved, unmodified, not closed or downgraded. RSP-04 cross-references A11Y6-02; RSP-05 cross-references A11Y6-12.

---

## 9. Historical comparison

- **P8-01 (bundle/load, same deployment `[BASELINE_DEPLOYMENT_REDACTED]`/`1f00e542`):** desktop/mobile lab constants (1440×900, 390×844 DPR3) and image-transfer finding F1 (splash/hero WebP images 1,293,334 B = 70.5 % landing transfer; no responsive image variants) remain **unchanged**; P8-07 found no image distortion/overflow and did not re-measure bundle/loading. P8-02 local uncommitted optimization is still **not deployed** and is not attributed to Production; Production served `index-BfaG7zsh.js` throughout.
- **P8-06 (accessibility, same deployment):** A11Y6 findings remain open and untouched; P8-07 adds responsive evidence only. P8-06's reflow check reported 24/24 320×640 clean and 0 overflow at 240 scans; that was measured at document/reflow level and did not inspect `#root`'s internal `scrollWidth` while `#root { overflow-x:hidden }` masks document overflow. Fresh P8-07 `#root`-level measurement found the residual 320 px RSP-02/RSP-03 and 768 px English RSP-01 clipping; this is new depth, not a contradiction of the preserved P8-06 report. P8-06's historical authenticated 13 routes/admin offscreenHits=3/GSK drawer NOT RUN remain historical and are not claimed tested here.
- **E2E / P6 historical matrix:** viewport constants 1440×900, 390×844, 768×1024, 1024×768; P6 E1/E2/E4/B7 drawer scenarios and historical admin offscreenHits=3 remain historical evidence only. P8-07 confirms the public layouts at those widths with fresh Production-host data and records the 768 px English and 320 px narrow-edge exceptions.
- **Existing registers preserved:** QPF/TD-15/OI-11, BRF/TD-16/OI-12, PLF/TD-17/OI-13, A11Y6/TD-18/OI-14 remain open and unchanged; P8-07 adds **TD-19** and **OI-15** only for RSP-01..05.

---

## 10. NOT RUN / BLOCKED

| Item | Status | Reason / mitigation |
|---|---|---|
| 13 authenticated routes runtime responsive checks | **NOT RUN** | No login/session creation authorized; source review + historical P6 evidence only; no claim of fresh runtime coverage. |
| Admin/org/seller/player dashboards, tables, drawers, modals, booking/payment/wallet screens runtime | **NOT RUN** | Authenticated-only; source context only (e.g., `UserListPage.tsx:118` table wrapper `overflow-x-auto role=region tabIndex=0`, `AdminLayout` drawer `md:static` + fixed z-40 with safe-area classes, `BottomNav` fixed bottom z-[60] `md:hidden`); no runtime responsive verification; historical admin offscreenHits=3 remains unverified. |
| Public GSK drawer runtime | **BLOCKED / NOT RUN** | `/tournaments/public/10` has 0 bracket rows/matches; creating data is not authorized. |
| Physical Android/iPhone UAT; actual iOS Safari focus auto-zoom; real safe-area/notch/landscape device behavior | **NOT RUN** | Only Playwright 1.60.0 Chromium 148 viewport/DPR/touch emulation; no physical device or WebKit/Safari engine in this review. |
| Screen-reader and re-run of contrast/keyboard/reduced-motion checks | **NOT RUN** | Covered by P8-06 baseline; not repeated here. |
| Form submission/login/business operations and full error/loading/empty state review | **NOT RUN** | Prohibited/unnecessary in review-only P8-07; error/loading/empty states are the next task P8-08. |
| External Google Maps content on 5 CMS routes | **BLOCKED / NOT RUN** | `maps.google.com` blocked by network allowlist (115 scans); iframe container measured, remote map content not loaded/tested. |
| Firefox / Safari / Edge / WebKit engines; CI/build/lint local runs | **NOT RUN** | Production-host Chromium/Playwright only; local/CI build/test execution prohibited in this review; no Docker rebuild. |
| Cloudflare/Coolify UI logs | **NOT RUN** | Not accessed/available in this scope. |

---

## 11. Changes confirmation

- **Application/code/CSS/config/schema/seed/permission/secret/queue/session/Git/Docker/deploy changes: NONE.**
  - No source file edited; no migration/seed; no DB or Redis write; no Paymob/payment call; no login/session/form submit; no commit/push/rebuild/recreate/deploy; working tree pre-existing P8-02 10 files and unrelated changes untouched.
- **Documentation files created/updated (local, uncommitted, docs-only):**
  - Created: `docs/release/P8-07_RESPONSIVE_BEHAVIOR_REVIEW_2026-12-15.md`
  - Updated: `docs/release/COURTZON_RELEASE_PROGRESS.md` (P8-07 row/header/dashboard/§84)
  - Updated: `docs/release/TECHNICAL_DEBT.md` (TD-19)
  - Updated: `docs/release/OUTSTANDING_ISSUES.md` (OI-15)
- **Production final check `2026-12-15T17:38:02Z`:** `/health` HTTP 200; frontend asset `assets/index-BfaG7zsh.js` unchanged; frontend/backend/mysql/redis all healthy; deployment still `[BASELINE_DEPLOYMENT_REDACTED]` / `1f00e542`.
- **Evidence on Production host (not committed):** `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/` (`identity.txt`, `isolation.json`, scripts) and `[PRODUCTION_HOST_EVIDENCE_PATH_REDACTED]/out/` (`responsive-result.json` 456 records, `root-supplement-result.json` 228 records, `responsive-validation-result.json`, `responsive-targeted.json`, `responsive-targeted2-result.json`, `responsive-mini-result.json`, `responsive-manual-result.json`, `responsive-extra-manual-result.json`, `screenshots/` 14 PNGs). Audit containers removed; no production container/image/volume touched.

---

## 12. P8-07 completion decision

**DONE (review-only).** The official task "Review responsive behavior" is completed with fresh Production-host evidence on the deployed build, all 14 required report sections, positives, limitations, and five recorded findings (RSP-01..05) with severity/owner/evidence/closure. No remediation was authorized or performed in P8-07; all findings remain **Open** and route to **TD-19 / OI-15** for an authorized follow-up. No Critical/High responsive blocker was found; Phase 8 acceptance is still **NOT MET** because existing critical/serious findings and the new responsive findings are unremediated.

---

## 13. Phase 8 acceptance status

**Phase 8 acceptance: NOT MET.**

- Criterion: *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*
- Measured: P8-01..P8-07 fresh Production-host evidence now covers bundle/load, bundle optimization (local uncommitted), query performance, background/realtime, logging/PII, accessibility, and responsive behavior.
- Critical/serious problems remain unresolved across existing registers: **A11Y6-03 (Critical `/contact` labels), A11Y6-01/A11Y6-16 (Serious contrast), A11Y6-02 (Serious pinch-zoom block), BRF-01 (High hourly digest loop), PLF-01/PLF-02 (Medium logging/PII), QPF Medium items**, plus new **RSP-01..05** (Low/Medium; RSP-04 iOS behavior NOT RUN). Therefore "critical problems resolved" cannot be claimed.
- Remaining debt recorded in `TECHNICAL_DEBT.md` (TD-14..TD-19) and `OUTSTANDING_ISSUES.md` (OI-10..OI-15).
- Progress after P8-07: **Phase 8 7/10 (70 %)**; **overall 77/100 (77 %)**.

---

## 14. Next official task

**P8-08 — Review error, loading, and empty states** (official Phase 8 plan task; plan order preserved). Review-only scope unless separately authorized; keep Production-host isolated read-only constraints, no code/DB/Redis/Docker/Git/deploy changes, and preserve existing P8-02/uncommitted work.
