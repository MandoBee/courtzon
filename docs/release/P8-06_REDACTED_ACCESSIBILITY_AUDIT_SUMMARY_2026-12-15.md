# P8-06 — Redacted Accessibility Audit Summary

**Historical audit date:** 2026-12-15
**Document type:** Redacted summary of a historical Production-host accessibility audit
**Status of this document:** Local draft candidate — not approved for publication, Git commit, or distribution
**Original report:** Detailed historical P8-06 evidence report retained separately and unchanged

---

## 1. Purpose, Scope, and Historical Context

This document summarizes the historical P8-06 task (audit date 2026-12-15): **Run an accessibility audit** for the CourtZon release-readiness Phase 8 work. The broader Phase 8 acceptance wording was: *"performance/UX issues measured, critical problems resolved, remaining debt recorded."*

The release-readiness plan defined no page list, no viewport/theme/locale matrix, no numeric threshold, no WCAG rule-set mandate beyond the audit wording, and no remediation authorization for P8-06. The audit was therefore executed as **review-only**: no application code, CSS, configuration, schema, migration, seed, secret, permission, commit, push, or deployment change was made. No remediation was applied.

The historical Phase 6 methodology was used only as a reference baseline: axe tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`; four viewports `1440×900`, `390×844`, `768×1024`, `1024×768`; light and dark themes; and a distinction between automated axe violations and manual findings. Historical Phase 6 PASS results were not reused as fresh P8-06 measurements.

The audit ran against the deployed public application from an isolated Production-host environment:

- Isolated containers used Docker default bridge; no host networking was used.
- Browser access was restricted to the public application and approved public font hosts; service workers were blocked; fresh browser contexts were used per locale/theme with no session state.
- All non-GET/HEAD/OPTIONS requests were aborted before reaching the network, including the application bootstrap refresh request; zero requests reached the server.
- No login, session, form submission, business action, database, Redis, payment, secret, or permission change was performed; no raw Production PII was exported.
- Pre-existing local work was preserved; no commit, push, rebuild, or deployment occurred.

## 2. Audit Methodology and Exact Coverage

**Tooling:** Playwright 1.60.0 with bundled Chromium; `@axe-core/playwright` 4.14.0; `axe-core` 4.14.1; axe rule tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`. WCAG 2.2 rules were not enabled, so target-size findings are recorded as observations.

**Fresh automated coverage:**

- **Core public scan:** 11 anonymous public routes × 4 viewports × 2 themes (light/dark) × 2 locales (`en` LTR, `ar` RTL) = **176 scans**.
  - Routes: `/`, `/login`, `/forgot-password`, `/register`, `/register/player`, `/register/organization`, `/register/seller`, `/reset-password`, `/temporary-reset-password`, `/tournaments/public`, `/tournaments/public/26`.
- **Supplemental GSK public detail:** `/tournaments/public/10` × 2 viewports (`1440×900`, `390×844`) × 2 themes × 2 locales = **8 scans**, plus a keyboard tab check.
- **Supplemental CMS landing pages:** `/about`, `/mission`, `/contact`, `/faq`, `/privacy`, `/terms`, `/sell-with-us` × 2 viewports × 2 themes × 2 locales = **56 scans**.
- **Total fresh automated scans: 240** on **19 distinct public route instances** (11 core + 1 GSK detail + 7 CMS pages). The count is numerically similar to Phase 6, but the route set is different because the earlier 19 included 13 authenticated routes.

**Manual/DOM coverage:**

- Semantics, landmarks, headings, images, forms, and touch targets at `1440×900` and `390×844`.
- Keyboard tab sequences on `/`, `/login`, `/forgot-password`, `/register/player`, `/tournaments/public`, `/tournaments/public/26` at desktop and mobile, dark theme.
- Dialog/drawer behavior; language switch to Arabic; `prefers-reduced-motion: reduce`; pinch-zoom gesture behavior; GSK tab keyboard behavior.
- Reflow at `320×640` across 6 core pages × 2 locales × 2 themes = **24 combinations**.
- Form attribute inspection without submitting any form; no login or state change.

**Method limitations:** axe cannot establish full WCAG conformance. It does not test keyboard operability, focus order/trapping, screen-reader announcements, form error behavior, reduced motion, pinch-zoom, language-of-parts, or authenticated pages. Real screen-reader testing was unavailable and is marked NOT RUN. No authenticated page was loaded because that would require Production login/session creation, which was not authorized.

## 3. Automated Results, Positive Controls, and Qualified Wins

**Core public scan — 176/176 PASS, 0 axe violations:**

- 176 scans had status OK; 0 axe violations across all 11 core routes, 4 viewports, both themes, and both locales.
- 0 horizontal overflow, 0 off-screen interactive controls, 0 page-level JS errors, 0 failed navigations, 0 locale/theme application mismatches; viewport meta was identical in all 176 scans.
- 0 blocked external hosts; the only aborted non-GET request was the application bootstrap refresh, aborted before network.
- Console messages were limited to font/CSP network observations and were not counted as accessibility violations.
- Manual heading checks found a gap not detected by the axe tag set: `h1Count=0` on 5 routes × 16 scans = 80 scan records (`/register/player`, `/register/organization`, `/register/seller`, `/reset-password`, `/temporary-reset-password`); recorded as A11Y6-04.

**Supplemental GSK public detail — 8 scans, 4 PASS / 4 FAIL:**

- Light theme (`en` and `ar`, desktop and mobile): PASS (0 violations).
- Dark theme (`en` and `ar`, desktop and mobile): FAIL — serious `color-contrast`, 1 node per scan. Selected "Overview" tab was white on `#10b981` = **2.53:1** at 12 px normal text versus 4.5:1 required. A11Y6-01.
- The same styling pattern existed on group-filter buttons, but no groups were active in the observed dataset.

**Supplemental CMS landing pages — 56 scans, 44 PASS / 12 FAIL:**

- All 56 scans status OK, 0 horizontal overflow, and all pages had `h1Count=1`.
- `/contact`: FAIL in 8/8 scans (both themes, `en`/`ar`, both viewports) — **critical `label`** (1 node: file input without implicit/explicit label or accessible name) and **critical `select-name`** (3 nodes: the country, subject, and referral-source selects without label association/accessible name). Runtime `inputsMissingLabel=4` per scan. A11Y6-03.
- `/sell-with-us`: FAIL in 4/8 scans (light theme, `en`/`ar`, desktop and mobile) — **serious `color-contrast`**, 9 nodes on the featured pricing card's muted text: `#64748b` on `#f2faf8` = **4.48:1** at 18 px normal text versus 4.5:1 required. Dark theme passed. A11Y6-16.
- `/about`, `/mission`, `/faq`, `/privacy`, `/terms`: PASS in all 8 scans each.
- Automated totals: **240 scans = 224 PASS / 16 FAIL records**; **3 distinct axe rules across 3 routes**, recorded as 4 violation groups (critical `label` and critical `select-name` on `/contact`; serious `color-contrast` on `/tournaments/public/10` dark selected tab and on `/sell-with-us` light featured pricing card). Zero critical/serious violations were found on the other 16 fresh public URL instances.

**Manual positive controls and verified improvements (qualified):**

- Every reached tabbable control on the scanned public routes showed a visible focus indicator; tab order followed DOM visual order; no keyboard trap on public pages; Enter activated links/buttons.
- All observed images had `alt` present (`missingAlt=0`; measured empty-alt count 0); many icon-only controls had accessible names; language/theme switchers were focusable where applicable.
- 24/24 reflow combinations at `320×640` had 0 horizontal overflow and 0 clipped controls; all 240 standard-viewport scans had 0 overflow.
- Language switch applied `lang` and `dir` correctly; Arabic scans produced 0 horizontal overflow and 0 axe violations; RTL mechanics worked technically, while content localization gaps remain A11Y6-12.
- Prior Phase 6 accessibility fixes A11Y-001 through A11Y-006 remained present and showed no regression on scanned public routes.
- Isolation was verified with 48 TCP attempts / 0 connected and 0 sensitive environment keys; no code/CSS/config/secret/session/deployment change occurred.

These wins are bounded by axe coverage limits, manual-only checks, unavailable screen-reader testing, unexecuted authenticated routes, and the findings below. They do **not** establish complete WCAG conformance.

## 4. Findings Register — A11Y6-01 through A11Y6-16

Severity labels are preserved exactly as recorded in the original report. Historical status is the status recorded in the 2026-12-15 audit; current status is taken separately from current governing records.

### A11Y6-01 — Serious / High (axe serious) — Contrast

- **Evidence qualification:** Confirmed runtime on the deployed public GSK detail (fresh axe, dark theme, `en`/`ar`, desktop and mobile; 4 failing scans, 1 node each).
- **Technical finding:** Selected "Overview" tab used white text on the primary green token `#10b981` at 12 px normal text, measuring **2.53:1** against a required 4.5:1. The same token pattern applied to group-filter pills, though no groups were active on the observed dataset; light theme passed. The primary token lacked the darkening already used by other components.
- **Qualified impact:** Low-vision users cannot reliably read the selected tab or potentially the same group-filter styling.
- **Historical status (2026-12-15):** Open.
- **Current status:** **RESOLVED/CLOSED — 2026-12-16.** Remediation applied an approved AA token to selected tabs and group filters; post-deploy axe recorded 0 violations in 8/8 combinations; selected-tab contrast measured **5.02:1** light / **5.48:1** dark; unselected tabs measured **4.76:1** light / **11.72:1** dark; group-filter token verified by unit test because the production dataset has no groups.

### A11Y6-02 — Serious / Medium-High — Pinch-Zoom Blocked

- **Evidence qualification:** Confirmed runtime and source, with deployed-bundle markers. Fresh runtime synthetic gesture testing on `/` showed `defaultPrevented=true` and `dispatchReturn=false`; source gesture listeners prevented default behavior and body `touch-action` suppressed pinch zoom. Deployed bundle contained the relevant markers.
- **Technical finding:** Although viewport metadata allowed zoom, JavaScript gesture listeners and CSS `touch-action` still blocked pinch zoom at runtime. Historical Phase 6 A11Y-007 had verified only the viewport meta tag; this audit found the behavioral block remained and recorded it as fresh evidence without rewriting prior history.
- **Qualified impact:** Low-vision mobile users cannot magnify content.
- **Historical status (2026-12-15):** Open.
- **Current status:** **RESOLVED/CLOSED — 2026-12-16.** Gesture listeners and body `touch-action` suppression were removed; automated checks showed synthetic gestures not prevented, computed `touch-action=auto`, viewport scaling permitted, and scale 2 applied; tests passed. Closure includes **owner-confirmed successful physical mobile pinch-to-zoom UAT on 2026-12-16**; no phone model, OS, browser, screenshots, recordings, or device logs were supplied or invented.

### A11Y6-03 — Critical (axe critical) — Unlabeled Contact Controls

- **Evidence qualification:** Confirmed runtime on `/contact` across all 8 fresh axe scans (both themes, `en`/`ar`, both viewports), with runtime `inputsMissingLabel=4`; source confirmed missing label associations and unassociated error markup.
- **Technical finding:** The file input had no implicit or explicit label/accessible name (`label`, 1 node), and 3 selects (`countryId`, `subject`, `referralSource`) had no label association or accessible name (`select-name`, 3 nodes). This affected WCAG 4.1.2, 3.3.2, and 1.3.1.
- **Qualified impact:** Screen-reader users cannot identify the three selects or the file upload control; error association was also absent.
- **Historical status (2026-12-15):** Open.
- **Current status:** **RESOLVED/CLOSED — 2026-12-15.** Explicit label/id associations and error association were added; tests went from red 3/3 fail to green 9/9 pass with typecheck passing; post-deploy 8/8 combinations had HTTP 200, 0 axe violations, `inputsMissingLabel=0`, and all four controls had accessible names in the rendered accessibility tree.

### A11Y6-04 — Medium — Missing H1 and Skipped Heading Levels

- **Evidence qualification:** Confirmed runtime via manual DOM and automated metrics; axe tags did not flag missing H1.
- **Technical finding:** `h1Count=0` on 5 routes (`/register/player`, `/register/organization`, `/register/seller`, `/reset-password`, `/temporary-reset-password`) across 16 scans each = 80 scan records. Skipped heading levels were recorded on `/login` (`[1,4,4,4]`), `/register/player` (`[2,4,4,4]`), and `/tournaments/public/26` (`[1,2,2,2,4]`). Design started at H2/styled labels without semantic H1.
- **Qualified impact:** Screen-reader and heading-navigation users lack a page title heading and encounter skipped levels.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-05 — Medium/Low — Missing Landmarks and Skip Link

- **Evidence qualification:** Confirmed runtime via manual DOM counts.
- **Technical finding:** `/forgot-password`, `/reset-password`, `/temporary-reset-password`, and `/tournaments/public*` (including `/tournaments/public/26` and `/tournaments/public/10`) rendered without header/nav/main/footer landmarks; no skip link existed on any scanned public page, including `/`, `/login`, and `/register*`; no explicit ARIA landmark roles were used.
- **Qualified impact:** Keyboard and screen-reader users cannot jump to main content or navigate by landmarks; repeated header navigation lacks a bypass mechanism.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-06 — Medium/Low — Identical Page Title Across Routes

- **Evidence qualification:** Confirmed runtime/manual and source-reviewed.
- **Technical finding:** All 11 core public routes returned the same generic title, "CourtZon - Sports Facility Booking"; no route-specific `document.title` update was found. Only the site-name title was set from application settings.
- **Qualified impact:** Users identifying tabs, history entries, or screen-reader windows cannot distinguish pages.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-07 — Medium — Password Reveal Control Keyboard-Unreachable

- **Evidence qualification:** Confirmed runtime and source.
- **Technical finding:** Password reveal buttons had `tabIndex=-1`. Runtime keyboard sequences showed `passwordToggleReachableByTab=false` on `/login` (1 toggle) and `/register/player` (2 toggles). The component is used by login, player registration, reset, temporary reset, and organization/seller account setup.
- **Qualified impact:** Keyboard-only users cannot toggle password visibility; assistive-technology/touch activation may still work, but the keyboard path was removed without justification.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-08 — Medium — Form Error Association, Required State, and Autocomplete Gaps

- **Evidence qualification:** Confirmed runtime attribute inspection and source; runtime error submission flows were NOT RUN, but the error markup was statically confirmed absent/associationless.
- **Technical finding:** On `/login`, `/forgot-password`, `/register/player`, `/reset-password`, and `/temporary-reset-password`, checked fields had `aria-invalid=null` and `aria-describedby=null`; `/login`, `/forgot-password`, and `/register/player` had 0 `role=alert`/`aria-live` regions. Required-state gaps included login password lacking `required`; player Full Name, Email, Gender, and Birth Date visibly marked `*` but `required=false` and `aria-required=null`; country and password fields visually marked `*` without required attributes. Autocomplete gaps included `/forgot-password` email lacking `autocomplete`, and player full name/email/birth date lacking `name`/`email`/`bday` autocomplete. Error `<p>` elements lacked id/role/live semantics.
- **Qualified impact:** Screen-reader users are not told which fields are required or how validation failed; missing autocomplete increases cognitive and motor burden.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-09 — Medium/Low — Toast Live Region and Dismiss Name

- **Evidence qualification:** Source-confirmed; runtime toasts were NOT RUN because no business actions were triggered.
- **Technical finding:** The Toast container had no `role="status"`, `role="alert"`, or `aria-live`; the dismiss button `×` had no accessible name beyond the symbol; auto-dismiss was 4-5 seconds without pause. The Toast provider wraps the application.
- **Qualified impact:** Screen-reader users may not hear success/error/warning toasts; the close control may be announced only as "times."
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-10 — Medium — Modal/Drawer Dialog Semantics and Focus Management

- **Evidence qualification:** Source-confirmed via source review/grep; protected admin runtime NOT RUN; public GSK drawer runtime BLOCKED (no match rows).
- **Technical finding:** Modal dialog semantics were opt-in and defaulted off; only 7 of 101 Modal usages opted in. The BottomNav "More" sheet used the default Modal; the AdminLayout mobile drawer lacked dialog role, `aria-modal`, focus trap, and focus restore (only Escape/overlay close). Historical Phase 6 admin-drawer testing covered only open/Escape/overlay. The MatchDetailsDrawer did opt into dialog semantics and had a unit test, but the test was not executed and its public GSK runtime path was blocked by lack of match data.
- **Qualified impact:** Many dialogs/sheets are not announced as dialogs, lack accessible names and focus containment/return, and can allow keyboard/screen-reader users to tab into obscured background content or lose context.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-11 — Medium/Low — Inert Public Match-Card Button

- **Evidence qualification:** Confirmed runtime and source; GSK drawer runtime was BLOCKED.
- **Technical finding:** On `/tournaments/public/26` (non-GSK public detail), the third Tab stop was a focusable match-card `<button>` whose Enter activation changed nothing (`dialogCount=0`, URL/body unchanged). The match-card component always rendered a button even when no click handler was supplied; the non-GSK public detail omitted the click handler.
- **Qualified impact:** A focusable button with no action misleads keyboard and screen-reader users and adds a dead tab stop.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-12 — Medium — Arabic Content and Language-of-Parts Gaps

- **Evidence qualification:** Confirmed runtime and source. `lang="ar"` and `dir="rtl"` were applied correctly, but content was mostly or entirely English and lacked `lang="en"` wrappers on English segments.
- **Technical finding:** Arabic/Latin character ratios recorded on `/` 112/2,011; `/login` 176/267; `/register` 112/502; `/register/player` 196/381; `/register/organization` 112/1,008; `/register/seller` 122/725; `/temporary-reset-password` 0/161; `/tournaments/public` 0/687; `/tournaments/public/26` 0/310. The GSK detail H1, tab labels, and headings remained English. Hardcoded English and English CMS landing content were also recorded.
- **Qualified impact:** Arabic screen readers mispronounce English text under Arabic language rules; Arabic users do not receive localized content on several public pages; RTL applied to English-dominant layouts may affect reading order.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-13 — Low — Reduced-Motion Preference Not Honored for Splash/Entrance Animations

- **Evidence qualification:** Confirmed runtime with `prefers-reduced-motion: reduce` emulation (`matchesReduce=true`).
- **Technical finding:** Animations still ran: on `/`, looping splash dots ×3 plus fade-in on H1/cards and slide-up on hero subtitle/CTA; on `/login` and `/tournaments/public`, splash dots ×3 were running. The inline splash stylesheet had no reduced-motion rule, and the reduced-motion CSS block covered only selected classes, not all entrance/splash utilities.
- **Qualified impact:** Users requesting reduced motion still see looping and entrance animations.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-14 — Low/Informational — Touch Targets Below 24 px

- **Evidence qualification:** Confirmed runtime mobile observation at `390×844`; WCAG 2.2 AA 2.5.8 is not in the axe tag set, so this was not an axe finding.
- **Technical finding:** 11/11 core pages had at least one interactive element with width or height below 24 px. Examples included the footer theme button `97×20`, inline footer "Sign In" links `45×17/15`, "← Back to ..." links `198×20/17`, and a login/register checkbox `16×16` inside a larger label. Inline links may qualify for the inline exception; standalone theme/back controls likely do not.
- **Qualified impact:** Small touch targets are harder for motor-impaired and mobile users.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-15 — Low — Incomplete ARIA Tabs Keyboard Pattern

- **Evidence qualification:** Confirmed runtime on `/tournaments/public/10`.
- **Technical finding:** The GSK tablist had 6 tabs with `role=tablist`/`role=tab`/`aria-selected`, but no `aria-controls`, no roving tabindex, and no arrow-key handler. All 6 tabs were individually tabbable; ArrowRight on the focused "Overview" tab did not change focus or selection; `aria-controls=null` on all tabs. Tabs remained operable via Tab/Enter.
- **Qualified impact:** Keyboard users must Tab through every tab and arrow keys do nothing despite tab semantics; usability issue, not a blocker.
- **Historical status (2026-12-15):** Open.
- **Current status:** **Open/residual**; no documented closure record.

### A11Y6-16 — Serious (axe serious) — Featured Pricing Card Contrast

- **Evidence qualification:** Confirmed runtime on `/sell-with-us` in the light theme, `en`/`ar`, desktop and mobile (4 failing scans, 9 nodes each); dark theme passed.
- **Technical finding:** Muted text on the featured pricing card measured `#64748b` on `#f2faf8` = **4.48:1** at 18 px normal text versus 4.5:1 required. The marginal shortfall came from the muted token on the tinted featured background; prior contrast fixes did not cover this CMS featured card.
- **Qualified impact:** Low-vision users cannot reliably read secondary text in the light-theme featured pricing card.
- **Historical status (2026-12-15):** Open.
- **Current status:** **RESOLVED/CLOSED — 2026-12-16.** A scoped featured muted token was introduced; post-deploy axe recorded 0 violations in 8/8 combinations; light contrast measured **5.48:1** (was 4.48:1), dark unchanged at **9.48:1**; non-featured cards were unchanged.

### Finding-Specific Closure Criteria (Historical)

The original report's closure criteria are preserved below for every finding. They describe required future evidence at the historical review point and do not indicate that P8-06 itself implemented or closed any finding.

- **A11Y6-01:** axe dark/light 0 serious on `/tournaments/public/10` and GSK group filters; contrast >=4.5 verified; deployed.
- **A11Y6-02:** runtime gesture not defaultPrevented and CSS allows pinch-zoom; physical mobile UAT confirms zoom; historical A11Y-007 note updated separately by owner.
- **A11Y6-03:** axe `/contact` 0 critical both themes/locales/viewports; screen-reader/manual form UAT label names verified; deployed.
- **A11Y6-04:** fresh axe/manual check `h1Count=1` and logical heading levels on all public routes; deployed.
- **A11Y6-05:** DOM landmark counts >=1 main on every public page plus skip link on nav pages; keyboard UAT first Tab reaches main via skip link; deployed.
- **A11Y6-06:** each public route title unique/descriptive including Arabic; automated/manual verification; deployed.
- **A11Y6-07:** Tab reaches reveal button on login/register/reset, Space/Enter toggles, `aria-pressed` updates; keyboard test/UAT; deployed.
- **A11Y6-08:** DOM/axe attributes plus keyboard/screen-reader validation tests (no live production form submit required; isolated test/UAT); deployed.
- **A11Y6-09:** unit/manual assistive-technology test shows toasts announced with descriptive close button; deployed.
- **A11Y6-10:** automated role/`aria-modal`/focus tests for dialogs plus manual keyboard UAT on admin/player dialogs/drawers; deployed.
- **A11Y6-11:** public non-GSK cards are not announced as dead buttons (or Enter opens an accessible drawer); source/unit plus public UAT; deployed.
- **A11Y6-12:** Arabic UAT shows localized content or correct language tags on remaining English; axe/manual language checks; deployed.
- **A11Y6-13:** with reduce preference, `document.getAnimations()` shows 0 non-essential animations on public pages; deployed.
- **A11Y6-14:** fresh mobile measurement shows no standalone controls <24 px; UAT; deployed.
- **A11Y6-15:** keyboard test verifies arrow keys/roving focus/`aria-controls` and axe pass; deployed.
- **A11Y6-16:** axe `/sell-with-us` both themes 0 serious; contrast >=4.5 measured; deployed.

## 5. Prior Phase 6 Findings and Regression Context

- **A11Y-001 (login select label):** Historical FIXED; fresh `/login` runtime axe recorded 0 violations and label association remained present. Not reopened.
- **A11Y-002 through A11Y-006 (contrast/link fixes):** Historical FIXED; markers remained and fresh core 176 scans recorded 0 violations. New contrast issues on previously unscanned routes (`/tournaments/public/10` dark tab and `/sell-with-us` light featured pricing card) were recorded as fresh A11Y6-01/A11Y6-16 and did not reopen the historical fixes.
- **A11Y-007 (viewport meta pinch zoom):** Historical record correctly noted the viewport meta no longer disabled zoom; fresh A11Y6-02 found the behavioral pinch-zoom block remained via JavaScript gesture listeners and CSS `touch-action`. Historical evidence was not rewritten.
- **Historical admin-users table `offscreenHits=3`:** Not re-run fresh because authenticated pages were not authorized; source showed a keyboard-focusable scroll region; historical result retained as historical, not fresh-verified. Admin off-screen state remains to verify in authorized authenticated UAT.
- **Historical admin drawer open/Escape/overlay PASS:** Not re-run fresh; source review additionally found missing dialog semantics/focus trap/restore (A11Y6-10) not covered by the historical check.
- **Historical GSK drawer NOT EXERCISED:** Fresh GSK public tournament 10 had `bracketCount=0` and no match cards, so drawer runtime remained NOT RUN/BLOCKED; no data was created. MatchDetailsDrawer source opted into dialog semantics and had an unexecuted unit test; non-GSK public match card was found inert (A11Y6-11).

## 6. Corrections, Historical Eligibility, and Historical Phase 8 Acceptance

- **Corrections made:** None. P8-06 was review-only; no application code, CSS, configuration, schema, migration, seed, settings, secret, permission, session, commit, push, or deployment change was made. Existing local work and pre-existing working-tree changes were preserved. The original report was documentation-only and locally uncommitted at that historical point.
- **P8-06 eligibility for DONE (historical):** **YES** — a review-only accessibility audit was executed and evidenced.
- **Historical Phase 8 acceptance (2026-12-15):** **NOT MET.** The audit itself passed its bounded scope, with actual deployed application audited and isolation recorded; automated engine run with recorded versions and counts; bounded manual checks; classified findings; prior Phase 6 evidence compared and not blindly reused; safety/no-secret conditions met; and remaining debt recorded. However, the Phase 8 criterion *"critical problems resolved"* was NOT MET because fresh critical `/contact` label/select-name findings, serious contrast findings on the GSK dark tab and `/sell-with-us` light pricing card, pinch-zoom block, and other forms/dialog/i18n findings remained open, with prior BRF/PLF items also open. Remediation was not authorized under P8-06.
- **Historical report closure note:** P8-06 Phase 8 acceptance was not to be marked MET until authorized remediation and fresh regression verification closed the critical/serious findings (at minimum A11Y6-01, A11Y6-02, A11Y6-03, A11Y6-16 and medium findings) and remaining BRF/PLF items were resolved as recorded.
- **Existing unrelated issues preserved (historical):** The original audit recorded that existing BRF/PLF/QPF/TD-14/OI-10/11/12/13 and P8-02 issues remained open/unmodified and that P8-06 did not close or downgrade them. Current statuses are governed separately as described in Sections 7 and 9.

## 7. Current Governance and Finding Statuses

Current authoritative records show:

- **P8-06:** remains **DONE — review-only**.
- **A11Y6-03 (Critical):** **RESOLVED/CLOSED — 2026-12-15** per the dedicated remediation record.
- **A11Y6-01 (Serious/High):** **RESOLVED/CLOSED — 2026-12-16**.
- **A11Y6-02 (Serious/Medium-High):** **RESOLVED/CLOSED — 2026-12-16**, including owner-confirmed physical mobile pinch-to-zoom UAT.
- **A11Y6-16 (Serious):** **RESOLVED/CLOSED — 2026-12-16**.
- **A11Y6-04 through A11Y6-15 (12 findings):** remain **Open/residual**; no closure records.
- **TD-18 / OI-14:** remain **Open** for residual accessibility findings.
- **Current active canonical debt:** **67** — Critical **0** / High **0** / Medium **36** / Low **30** / Informational **1**. Active A11Y6 items: **12** of the 67.
- **Phase 8 acceptance:** **MET — 2026-12-16** (Phase 8 tasks 10/10 DONE; overall completion 100/100). This does not close the remaining A11Y6 findings and does not itself establish WCAG conformance.

Current global governance statuses relevant to this record:

- **F-05:** OPEN
- **Governance R-01:** FAIL / NOT VERIFIED
- **OI-05:** OPEN — the 2026-12-16 closure is preserved as historical status and was superseded by the later 2026-12-20 reconciliation; local repository/synthetic closure of local residual findings R-01..R-08 does not prove Production retention or cleanup survival and does not close OI-05
- **R-02:** PASS — repository/isolated scope only
- **MIG-01:** PASS — repository/isolated scope only; Production migration not performed
- **P10-F04:** OPEN
- **Gate 3D:** NOT AUTHORIZED
- **Production migration:** NOT PERFORMED — BLOCKED / NOT AUTHORIZED

Phase 8 acceptance MET and the recorded A11Y6 closures do **not** imply that all remaining A11Y6 findings (A11Y6-04 through A11Y6-15) were closed, that complete WCAG conformance was achieved, or that this historical audit establishes current Production readiness.

## 8. Evidence Limitations and NOT RUN Items

All limitations recorded by the historical audit are preserved:

- **Authenticated 13 routes** from the prior 19-page list (`/app`, `/my/wallet`, `/bookings`, `/matches`, `/marketplace`, `/profile`, `/notifications`, `/book/9?...`, `/admin`, `/admin/users`, `/admin/roles`, `/admin/unified-settlements`, `/admin/finance/reports`): **NOT RUN / BLOCKED**. Would require Production login/session creation and audit writes; only source review + historical Phase 6 evidence retained. Verify in authorized authenticated UAT.
- **Public GSK match-details drawer runtime** (dialog role/focus trap/focus restore/Escape): **NOT RUN / BLOCKED** — no public GSK match rows existed and creating data was not authorized; source MatchDetailsDrawer opted into dialog semantics with an unexecuted unit test.
- **Real screen-reader testing** (NVDA, JAWS, VoiceOver, TalkBack): **NOT RUN / BLOCKED** — no screen reader/device available in the isolated container; requires authorized device/AT UAT.
- **Form submission/validation/submit success/error flows, multi-step registration progression, contact form submission, payment/booking dialogs:** **NOT RUN** — prohibited to submit Production forms or trigger business actions; error markup reviewed statically and empty runtime states inspected.
- **Physical Android/iPhone device UAT** (pinch-zoom, touch targets, mobile menu, RTL rendering): **NOT RUN** at the historical audit; only headless viewport emulation was used.
- **Other automated tools** (Lighthouse, WAVE, Pa11y, IBM Equal Access, WCAG 2.2 axe rules): **NOT RUN** — not required by the plan; axe-core 4.14.1 WCAG 2 A/AA + 2.1 tags were used; no tool results were invented.
- **Cloudflare/edge/Coolify page-level logs and real-user monitoring:** **NOT RUN** — no access/credentials; outside P8-06 audit scope.
- **Local/CI/typecheck/build/tests** (including the MatchDetailsDrawer unit test): **NOT RUN** — local/CI test/build execution was prohibited; no code changes were made; executable checks ran in Production-host isolated containers.
- **Remediation implementation/deployment of A11Y6-01..16:** **NOT RUN / NOT AUTHORIZED** under review-only P8-06; required explicit owner authorization, deployment, and fresh regression audit.
- **P8-02 deployment verification:** **NOT RUN / STILL UNDEPLOYED** at the historical audit point. (Later Phase 8/10 governance records show P8-02 was subsequently released; that later release is not a P8-06 re-audit and does not alter the historical limitation.)
- **Axe and manual scope:** Axe cannot establish full WCAG conformance; it does not test keyboard operability, focus trapping, screen-reader announcements, form error behavior, reduced motion, pinch-zoom, language-of-parts, or authenticated pages. No authenticated page was loaded.
- **Safety boundary:** No database writes, schema/migrations/seeds, Redis commands/mutations, Paymob calls, form submissions, booking/payment/membership/subscription/user creation, business actions, auth bypass, or tenant/RBAC changes occurred. `/auth/refresh` was the only non-GET request attempted by the SPA and was aborted before network in every scan; 0 blocked external hosts; 0 unexpected writes reached the server. No secrets, cookies, or storage state were saved; evidence contained only public route names, labels, selectors, palette colors, synthetic public test names/IDs, and aggregate counts.

## 9. Unresolved Documentary/Governance Discrepancies

Three documentary discrepancies remain unresolved and are preserved without choosing one record to invalidate another:

1. **TD-18 / OI-14 stale critical/serious wording versus recorded closures:**
   TD-18 and OI-14 record A11Y6-03 closed on 2026-12-15 and A11Y6-01/A11Y6-02/A11Y6-16 closed on 2026-12-16. However, TD-18's Phase 8 acceptance note still states that critical/serious findings (A11Y6-01/02/03/16) remain open and require explicit remediation/deployment and fresh regression audit, and OI-14 retains wording that Phase 8 acceptance was not met pending remediation of critical/serious findings plus prior BRF/PLF items. This is an unresolved documentary/governance discrepancy; it is not silently reconciled here.
2. **TD-16 / OI-12 residual BRF wording versus Phase 8 acceptance MET:**
   TD-16 and OI-12 retain wording that BRF-02/03/05/06 remain open and require authorized remediation before "critical problems resolved" can be claimed / Phase 8 acceptance was not met, while the release-progress record records Phase 8 acceptance as **MET on 2026-12-16** (with active debt recorded and BRF-01 formally closed 2026-12-16). This is an unresolved documentary/governance discrepancy and is not silently reconciled here.
3. **TD-17 / OI-13 stale PLF-01/PLF-03 wording versus recorded closures:**
   TD-17 and OI-13 still contain wording that presents PLF-01 and PLF-03 as open/priority findings and states Phase 8 acceptance remains unmet pending remediation, while the dedicated remediation closure record and current release-progress/canonical-debt counts record PLF-01 and PLF-03 as **RESOLVED/CLOSED on 2026-12-16**. This is an unresolved documentary/governance discrepancy and is not silently reconciled here.

## 10. Redaction and Publication Boundary

The original P8-06 report remains **LOCAL-ONLY / restricted** and unchanged. It contains private IP information, public Production origins/domains/URLs and tool image references, commit/deployment/container/asset identifiers, privileged operational/reproduction instructions, raw Production artifact locations, infrastructure details, and source-line-level reproduction details that are unsuitable for direct publication.

This summary is a **redacted candidate only** and requires independent review and separate **owner/security publication approval**. It intentionally removes or generalizes:

- Private IP addresses and internal topology.
- Public Production origins, domains, URLs, and public tool image references.
- Commit, deployment, container, image, asset, tag, and UUID identifiers.
- Raw Production artifact paths, host paths, and infrastructure/environment details.
- Secret-file paths, environment-variable names, credentials, tokens, keys, and passwords.
- Exact privileged commands and operational/reproduction procedures.
- Source-line-level details that could enable reproduction of sensitive Production operations.

It retains all 16 findings and their severity labels, technical meaning and qualified impact, evidence categories and limitations, historical-versus-current distinctions, governance statuses, unresolved discrepancies, and meaningful counts/measurements. It contains no secrets, credentials, tokens, or personal data.

This summary does **not** establish current Production readiness or complete WCAG conformance, and it does not grant publication approval.

**Document status:** DRAFT — LOCAL ONLY — PENDING INDEPENDENT REVIEW AND OWNER/SECURITY APPROVAL
