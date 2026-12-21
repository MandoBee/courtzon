# Physical iPhone UAT Plan

| Field | Value |
|---|---|
| Document | `docs/operations/PHYSICAL_IPHONE_UAT_PLAN_2026-11-27.md` |
| Prepared | 2026-11-27 |
| Platform | Physical iPhone, Safari / standalone PWA |
| Lifecycle | **NOT RUN** |
| Role | Owner-designated QA/tester with a macOS host and physical iPhone |
| Evidence source | Historically referenced in this plan as local/untracked preparation artifacts: `uat-device-uat-prep-20261127.json` and `uat-device-uat-prep-20261127.addendum.json`. The referenced artifacts were not found during repository verification; they are not included in or retrievable from the committed repository, are unavailable to repository readers, and cannot be independently verified. They are not evidence that physical-device UAT was executed. |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Change impact | None - plan only; no device run, no Live write, no real payment |

> **Current release-status clarification (documentation-only; this plan remains NOT RUN):** This plan preserves the state recorded when it was prepared on 2026-11-27. The Paymob BLOCKED and provider-key fail-closed observations below are historical preparation state, not the current release status. `docs/release/COURTZON_RELEASE_PROGRESS.md` is the authority for later release status and records **Phase 5 (10/10, DONE - acceptance MET 2026-12-15)** and **P5-05 DONE** following executed Production Paymob Sandbox lifecycle evidence (C1/C2 PASS; refund/cancellation lifecycle PASS; Progress section 75). This clarification does not execute or validate any physical-device step; all steps below remain **NOT RUN**, iPhone physical UAT is not claimed complete, and the existing no-Live/no-charge safeguards and stop conditions remain in force.

## 1. Physical device vs viewport simulation

The preparation host is Windows. `xcodebuild`, `xcrun simctl`, and `ios-webkit-debug-proxy` were unavailable; no macOS host, iOS simulator, or physical iPhone was observed. Playwright Chromium viewport automation is available but is **not** iOS Safari and **not** physical iPhone UAT. Every iPhone step below is **NOT RUN** until an owner-provided macOS host with Safari Web Inspector and a trusted physical iPhone are available.

## 2. Preconditions

| ID | Precondition | Verification before starting |
|---|---|---|
| PRE-I1 | Owner-provided macOS host with Xcode, Safari Web Inspector, and a physical iPhone. | Device trust accepted; Safari inspector or approved WebKit proxy attaches; identifiers redacted from evidence. |
| PRE-I2 | Approved test accounts and UAT window. | Owner confirmation recorded; designated test data only. |
| PRE-I3 | Existing local stack healthy; no Live contact. | `GET /health` and `GET /health/ready` return HTTP 200; approved non-Live frontend URL confirmed. |
| PRE-I4 | Evidence location and PII rules agreed. | Recordings/screenshots stored in approved folder; phone, email, Apple ID, tokens, and device identifiers masked. |
| PRE-I5 | Stop conditions understood. | Tester stops on cross-tenant access, privilege bypass, repeated 5xx, data corruption, unapproved write, or any real financial effect. |
| PRE-I6 | Payment scope limited to UI/negative rendering. | No real card, no production gateway credential, no charge. **Historical state recorded at plan preparation (2026-11-27):** Paymob was independently BLOCKED; this is not the current release status (see current-status clarification above). |

## 3. Execution plan

| Step | Role | Action | Expected result | Evidence to capture | Verdict |
|---|---|---|---|---|---|
| I-01 | QA | Connect iPhone to macOS host; accept trust; attach Safari Web Inspector or approved WebKit proxy. | Device inspected; identifiers redacted. | Redacted inspector attachment screenshot. | **NOT RUN** |
| I-02 | QA | Open approved URL in Safari; sign in; restart Safari and relaunch as standalone PWA. | Session persists; no forced login loop. | Screen recording + screenshots. | **NOT RUN** |
| I-03 | QA | Exercise BottomNav and More sheet including notch/dynamic-island geometry. | No overlap with status bar/home indicator; all actions reachable. | Full-page screenshots and touch recording. | **NOT RUN** |
| I-04 | QA | Create a booking end-to-end, then cancel it. | Confirmation states appear; list/detail refresh without manual reload. | Masked booking reference, before/after screenshots. | **NOT RUN** |
| I-05 | QA | Open card payment and wallet top-up screens only; do not submit a card. | **Historical expectation recorded at plan preparation (2026-11-27):** render/fail closed on the provider-key condition; this is not the current release status (see clarification above). Regardless of later gateway status, do not submit a card or initiate any payment; no unhandled JS exception or blank screen. | Screenshot + redacted console/network evidence. | **NOT RUN** |
| I-06 | QA | Trigger in-app notification and permission prompt; open deep link. | Notification delivered; permission state explicit; deep link lands on intended screen. | Notification and deep-link screenshots. | **NOT RUN** |
| I-07 | QA | Add to Home Screen; launch standalone; test offline shell and update behaviour. | Standalone shell works; offline state explicit; update does not duplicate actions. | Install/standalone/offline screenshots. | **NOT RUN** |
| I-08 | QA | Verify safe-area spacing on iPhone X-and-newer geometry across visited screens. | `env(safe-area-inset-*)` spacing observed; BottomNav/content not hidden behind home indicator. | Notch and home-indicator screenshots. | **NOT RUN** |
| I-09 | QA | Exercise touch interactions: tap targets, swipe sheets, and double-tap zoom where relevant. | No accidental zoom where disabled; sheets dismiss; tap targets reliable. | Touch recording, issue screenshots. | **NOT RUN** |
| I-10 | QA | Open responsive forms/dialogs with the virtual keyboard in portrait and landscape. | Inputs and actions remain reachable; no clipped content or hidden submit button. | Keyboard-open portrait/landscape screenshots. | **NOT RUN** |

## 4. PASS / FAIL rule

A step is `PASS` only when observed on the physical iPhone with captured, redacted evidence. A step is `FAIL` when the expected result is not met or a stop condition occurs. `BLOCKED` applies when the macOS host, device, or authorization is unavailable. `NOT RUN` is the current state for all steps. Chromium viewport simulation cannot satisfy any physical iPhone step.

## 5. Sign-off block (to be completed only after execution)

| Field | Value |
|---|---|
| Device class / iOS build | Not captured |
| UAT window | Not approved |
| Steps PASS / FAIL / BLOCKED | 0 / 0 / 10 currently NOT RUN |
| Incidents / stop conditions | None — no execution |
| Live writes / financial transactions | None authorized in this plan |
| Official status change | None — authority remains the release progress file |
