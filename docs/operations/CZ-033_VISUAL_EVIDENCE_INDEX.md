# CZ-033 Visual Evidence Index — 22 Original Screenshots (Remediation Review)

| Field | Value |
|---|---|
| Document | `docs/operations/CZ-033_VISUAL_EVIDENCE_INDEX.md` |
| Created | 2026-12-02 (CZ-033 Phase A) |
| Updated | 2026-12-03 (CZ-033 Phase C evidence remediation, review-only) |
| Scope | 22 original untracked PNG files (preserved) plus remediation status |
| Baseline | Branch `fix/courtzon-live-phase1`, HEAD `3ddb708cb03d152ed124c3366a0d41ff9b71e0f6` |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Change impact | Index content only. No screenshot was moved, renamed, modified, or deleted. No phase or percentage changed. |
| Review level | Metadata and visual review. No PASS/BLOCKED conclusion is derived from any screenshot alone. |

## 1. Evidence-handling policy

- Original screenshots are preserved at their original repository-root paths, untouched.
- Identical files are not independent before/after proof; duplicate pairs are labelled and count as one visual state.
- Missing evidence is recorded as missing; it is never reconstructed.
- No screenshot is deleted; deduplication or relocation requires a separate owner decision.
- No success claim is derived from filenames, byte size, or the act of capturing.
- **Sensitive evidence:** the three `cz-live09-*` originals contain personal data and are prohibited from publication.
- Byte differences are not visual differences.

## 2. Inventory (all 22 files)

Paths are relative to the repository root. `SHA-256 (prefix)` is the first 16 hexadecimal characters recorded during the CZ-033 audit.

| # | File | Dimensions | Bytes | Category | Designation | Related feature | SHA-256 (prefix) | Duplicate relationship | Publication status |
|---:|---|---|---:|---|---|---|---|---|---|
| 1 | `courtzon-bi-dashboard-500.png` | 929×861 | 30,769 | Defect evidence | standalone (no pair) | BI dashboard — error state | `0D86F1078DA5851D` | Unique | OK |
| 2 | `courtzon-league-dashboard-blank.png` | 929×861 | 28,703 | Defect evidence | standalone (no pair) | League dashboard — blank render | `0C5B20BDBF792420` | Unique | OK |
| 3 | `cz-live02-bi-dashboard-after.png` | 1920×945 | 79,198 | Live UAT visual evidence | after (no matching before) | BI dashboard | `1FCF8D3F3487A926` | Unique; **no before counterpart** | OK — see §7 (residual display defects) |
| 4 | `cz-live03-templates-after.png` | 1920×945 | 151,894 | Live UAT visual evidence | after | Templates | `E115466191984326` | Unique pair with #5 | OK |
| 5 | `cz-live03-templates-before.png` | 1920×945 | 46,146 | Live UAT visual evidence | before | Templates | `46705B1EEAEFF059` | Unique pair with #4 | OK |
| 6 | `cz-live04-client-errors-after.png` | 1280×800 | 43,149 | Live UAT visual evidence | after | Client error reporting | `F31D1BC816F7E7EB` | **DUPLICATE — NOT INDEPENDENT BEFORE/AFTER EVIDENCE** with #7 | OK (duplicate) |
| 7 | `cz-live04-client-errors-before.png` | 1280×800 | 43,149 | Live UAT visual evidence | before | Client error reporting | `F31D1BC816F7E7EB` | **DUPLICATE — NOT INDEPENDENT BEFORE/AFTER EVIDENCE** with #6 | OK (duplicate) |
| 8 | `cz-live05-campaigns-after.png` | 1920×889 | 40,395 | Live UAT visual evidence | after | Campaigns | `C1C224C8209FB1B6` | **DUPLICATE — NOT INDEPENDENT BEFORE/AFTER EVIDENCE** with #10 | OK (duplicate) |
| 9 | `cz-live05-campaigns-after-mobile.png` | 390×844 | 13,851 | Live UAT mobile evidence | after (mobile) | Campaigns — mobile viewport | `B7C6FB65DD7F593C` | Unique; no mobile "before" | OK |
| 10 | `cz-live05-campaigns-before.png` | 1920×889 | 40,395 | Live UAT visual evidence | before | Campaigns | `C1C224C8209FB1B6` | **DUPLICATE — NOT INDEPENDENT BEFORE/AFTER EVIDENCE** with #8 | OK (duplicate) |
| 11 | `cz-live06-rewards-after.png` | 1280×720 | 37,116 | Live UAT visual evidence | after | Rewards | `82B60E063C224EA1` | Pair with #13; differs by 26 bytes only | OK (near-duplicate) |
| 12 | `cz-live06-rewards-after-mobile.png` | 390×844 | 13,751 | Live UAT mobile evidence | after (mobile) | Rewards — mobile viewport | `17CC6CC9FE73A842` | Unique; no mobile "before" | OK |
| 13 | `cz-live06-rewards-before.png` | 1280×720 | 37,090 | Live UAT visual evidence | before | Rewards | `F53F50E714BFF627` | Pair with #11; differs by 26 bytes only | OK (near-duplicate) |
| 14 | `cz-live07-academy-filters-after.png` | 1280×720 | 41,849 | Live UAT visual evidence | after | Academy Groups — program filter | `90FAE16B4A5B43DA` | See §8 — **not** a pair with #16 | OK (mapping corrected) |
| 15 | `cz-live07-academy-filters-after-mobile.png` | 390×844 | 17,262 | Live UAT mobile evidence | after (mobile) | Academy Groups — mobile viewport | `CF4331A05C3DF7B4` | Unique; no mobile "before" | OK |
| 16 | `cz-live07-academy-filters-before.png` | 1280×720 | 41,706 | Live UAT visual evidence | **not a before state** | HR Attendance — different screen | `6B26D8C3CA3EB322` | Not a pair with #14 (see §8) | OK (standalone; not before/after) |
| 17 | `cz-live08-customer-picker-after.png` | 1440×900 | 73,539 | Live UAT visual evidence | after | Customer picker | `25933FFCD3D374C8` | Pair with #19 | OK |
| 18 | `cz-live08-customer-picker-after-mobile.png` | 390×844 | 40,593 | Live UAT mobile evidence | after (mobile) | Customer picker — mobile viewport | `9830F4BEBD975E73` | Unique; no mobile "before" | OK |
| 19 | `cz-live08-customer-picker-before.png` | 1440×900 | 72,560 | Live UAT visual evidence | before | Customer picker | `565C4B947CF94654` | Pair with #17 | OK |
| 20 | `cz-live09-appearance-link-after.png` | 390×844 | 43,725 | Live UAT visual evidence | after | Appearance link | `7105F40CE119F47E` | **DUPLICATE** with #21 | **SENSITIVE — PROHIBITED FROM PUBLICATION** |
| 21 | `cz-live09-appearance-link-after-mobile.png` | 390×844 | 43,725 | Live UAT mobile evidence | after (mobile) | Appearance link — mobile viewport | `7105F40CE119F47E` | **DUPLICATE** with #20 | **SENSITIVE — PROHIBITED FROM PUBLICATION** |
| 22 | `cz-live09-appearance-link-before.png` | 390×844 | 47,527 | Live UAT visual evidence | before | Appearance link | `CE7595FFE8F3C535` | Unique "before" | **SENSITIVE — PROHIBITED FROM PUBLICATION** |

Coverage check: **22 of 22** files listed exactly once.

## 3. Duplicate and near-duplicate findings

| Finding | Files | Consequence |
|---|---|---|
| Identical bytes | `cz-live04-client-errors-before.png` = `cz-live04-client-errors-after.png` (`F31D1BC816F7E7EB`) | One visual state only; cannot evidence a change |
| Identical bytes | `cz-live05-campaigns-before.png` = `cz-live05-campaigns-after.png` (`C1C224C8209FB1B6`) | One visual state only; cannot evidence a change |
| Identical bytes | `cz-live09-appearance-link-after.png` = `cz-live09-appearance-link-after-mobile.png` (`7105F40CE119F47E`) | Mobile “after” is a byte copy of the desktop-sized “after”; both contain personal data |
| Near-duplicate (26-byte delta) | `cz-live06-rewards-before/after` | Visually identical; byte delta is not change evidence |
| Different pages (143-byte delta) | `cz-live07-academy-filters-before/after` | Attendance vs Academy Groups — **not** a before/after pair |

## 4. Evidence limitations

1. No execution record (timestamp, environment URL, account, scenario ID, observed result) is embedded in any file.
2. `live04`/`live05` before-after series carry no independent change evidence; `live09` mobile is a byte copy.
3. `cz-live02` and all `*-mobile` “after” files have no before counterpart.
4. Defect screenshots show reported failure states, not fixed states.
5. Visual content is not interpreted as PASS/BLOCKED without a human review + execution record.
6. The three `live09` originals expose personal data and must not be published.
7. No sanitized replacement captures exist yet (see §9).

## 5. Review status summary

| Status | Count | Files |
|---|---:|---|
| Metadata + visual review — unique state | 12 | #1, #2, #3, #4, #5, #9, #12, #15, #17, #18, #19, #22 |
| Duplicate pair member | 6 | #6, #7, #8, #10, #20, #21 |
| Near-duplicate / invalid-pair member | 4 | #11, #13, #14, #16 |
| Sensitive — prohibited from publication | 3 | #20, #21, #22 |
| New sanitized captures created | **0** | — |
| Deleted or renamed | 0 | — |

## 6. Explicit non-claims

- This index does not assert that any Live UAT scenario passed, failed, or was executed.
- It does not change Phase 5 (90%, acceptance NOT MET), Phase 6 (50%), Phase 7 (10%), or the overall 56% figure.
- It does not authorize staging, commit, push, deployment, database access, payment activity, or any environment operation.

## 7. live02 — BI dashboard investigation (2026-12-03, read-only)

- `7d: NaN%` root cause: `frontend/src/pages/admin/bi/BIDashboardPage.tsx:126` divides `last7d / last30d` with `last30d = 0`; `0/0` yields `NaN`. The `?? 1` fallback only covers null/undefined.
- Trend bars not visible: `BarChart` (`BIDashboardPage.tsx:22-46`) applies `height:${pct}%` inside a non-stretched auto-height flex column; percentage height collapses to 0. Revenue is also legitimately 0 (no `payment_status='paid'` rows in 30 days per `bi-presentation.repository.ts:61-66`), while booking data exists (x-axis label rendered).
- Booking date label `10-31T00:00:00.000Z`: `BIDashboardPage.tsx:39` slices an ISO datetime returned from MySQL `DATE` (`bi.controller.ts:33`).
- No code was changed and no fix is claimed. Proposed corrections require separate approval.

## 8. live07 — mapping correction (2026-12-03)

- #14 is the **Academy Groups** screen (`/admin/academy/groups`) with the “All Programs” filter.
- #16 is the **HR Attendance** screen (`/admin/hr/attendance`) with “No attendance records found”.
- They are different pages; #16 is not a “before” state for #14. A valid same-page before/after (All Programs vs selected program) could not be reproduced without an authenticated session. The original “before” state is **unavailable**.

## 9. live09 — sensitive evidence and capture status (2026-12-03)

- #20, #21, #22 are **SENSITIVE** and prohibited from publication: the profile view exposes personal data (name, phone, email, date of birth, photo, gender, timezone). Values are intentionally not recorded in this document.
- The appearance-link behavior is visible (literal `\u2192` before vs rendered arrow after). The current source default (`frontend/src/i18n/translation-keys.registry.ts:879`) renders the arrow; the before state's literal escape indicates a stale/double-escaped translation value. The exact origin (stored DB row vs older build) is unverified.
- **No sanitized replacement screenshots were created.** Live and local both presented unauthenticated sessions (Sign In only); no credentials were used and no session/DB writes were made. A sanitized capture requires an owner-provided authenticated **test** session or an approved redaction workflow.

## 10. New evidence

- None. No files were added, modified, moved, renamed, or deleted during the remediation review.
