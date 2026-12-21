# Physical Android UAT Plan

| Field | Value |
|---|---|
| Document | `docs/operations/PHYSICAL_ANDROID_UAT_PLAN_2026-11-27.md` |
| Prepared | 2026-11-27 |
| Platform | Physical Android device, Chrome / installed PWA |
| Lifecycle | **NOT RUN** |
| Role | Owner-designated QA/tester with a physical Android device |
| Evidence source | Historically referenced in this plan as a local/untracked preparation artifact: `uat-device-uat-prep-20261127.json`. The referenced artifact was not found during repository verification; it is not included in or retrievable from the committed repository, is unavailable to repository readers, and cannot be independently verified. It is not evidence that physical-device UAT was executed. |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Change impact | None - plan only; no device run, no Live write, no real payment |

> **Current release-status clarification (documentation-only; this plan remains NOT RUN):** This plan preserves the state recorded when it was prepared on 2026-11-27. The Paymob BLOCKED and provider-key fail-closed observations below are historical preparation state, not the current release status. `docs/release/COURTZON_RELEASE_PROGRESS.md` is the authority for later release status and records **Phase 5 (10/10, DONE - acceptance MET 2026-12-15)** and **P5-05 DONE** following executed Production Paymob Sandbox lifecycle evidence (C1/C2 PASS; refund/cancellation lifecycle PASS; Progress section 75). This clarification does not execute or validate any physical-device step; all steps below remain **NOT RUN**, Android physical UAT is not claimed complete, and the existing no-Live/no-charge safeguards and stop conditions remain in force.

## 1. Physical device vs viewport simulation

Playwright `1.60.0` with Chromium `chromium-1223` is available for responsive viewport checks, but that is **browser viewport simulation only**. It does not satisfy the physical-device UAT gate. `adb`, Android SDK emulator, and `sdkmanager` were unavailable in the preparation probe. No physical Android device connection was observed. Therefore every physical step below is **NOT RUN** until an owner-provided device is connected.

## 2. Preconditions

| ID | Precondition | Verification before starting |
|---|---|---|
| PRE-A1 | Owner-provided physical Android device with USB debugging authorized. | `adb devices -l` shows exactly one `device` entry; serial/device identifiers are redacted from evidence. |
| PRE-A2 | Approved test accounts and UAT window. | Owner confirmation recorded; testing uses designated test data only. |
| PRE-A3 | Existing local stack healthy; no Live contact. | `GET /health` and `GET /health/ready` return HTTP 200; frontend URL confirmed as the approved non-Live target. |
| PRE-A4 | Evidence location and PII rules agreed. | Screenshots/recordings stored in the approved evidence folder; phone numbers, emails, serials, and tokens masked. |
| PRE-A5 | Stop conditions understood. | Tester stops immediately on cross-tenant access, privilege bypass, repeated 5xx, data corruption, unapproved write, or any real financial effect. |
| PRE-A6 | Payment scope limited to UI/negative rendering. | No real card, no production gateway credential, no charge. **Historical state recorded at plan preparation (2026-11-27):** Paymob was independently BLOCKED; this is not the current release status (see current-status clarification above). |

## 3. Execution plan

| Step | Role | Action | Expected result | Evidence to capture | Verdict |
|---|---|---|---|---|---|
| A-01 | QA | Connect device; run `adb devices -l`; confirm authorized connection. | One authorized `device` entry, serial redacted. | Redacted command output, device model class. | **NOT RUN** |
| A-02 | QA | Open approved URL in Chrome; sign in with a designated test account; restart app/browser and return. | Login succeeds; session persists; no forced logout. | Screen recording + timestamped screenshot. | **NOT RUN** |
| A-03 | QA | Exercise BottomNav tabs and the More sheet at small and large viewport widths. | All tabs reachable; More sheet opens/closes; no overlap with system navigation. | Screen recording of each tab; layout screenshot. | **NOT RUN** |
| A-04 | QA | Create a booking end-to-end, then cancel it. | Confirmation states appear; list/detail update without browser refresh. | Before/after screenshots, booking reference masked. | **NOT RUN** |
| A-05 | QA | Open card payment and wallet top-up screens only; do not submit a card. | **Historical expectation recorded at plan preparation (2026-11-27):** screens render/fail closed with the provider-key block; this is not the current release status (see clarification above). Regardless of later gateway status, do not submit a card or initiate any payment; no unhandled JS error or blank screen. | Screenshot + console/network errors with secrets redacted. | **NOT RUN** |
| A-06 | QA | Trigger an in-app notification for the test account in foreground and background; open deep link. | Notification arrives; deep link lands on the intended screen without login loop. | Notification screenshot, deep-link result screenshot. | **NOT RUN** |
| A-07 | QA | Install PWA to home screen; launch standalone; toggle offline and back online. | Standalone shell loads; offline state is explicit; reconnect refreshes without duplicate action. | Install prompt/screenshot, offline/online screenshots. | **NOT RUN** |
| A-08 | QA | Check gesture-navigation safe area and BottomNav overlap on all visited screens. | Content and controls remain visible; `cz-pb-safe` spacing respected; no hidden footer actions. | Full-page screenshots, gesture-nav recording. | **NOT RUN** |
| A-09 | QA | Exercise tap targets, scroll, pull-to-refresh, and modal dismissal with touch only. | No mis-taps, stuck scroll, or undismissable modal; BottomNav z-order correct. | Touch recording, issue screenshots if any. | **NOT RUN** |
| A-10 | QA | Open responsive forms/dialogs with the on-screen keyboard; rotate orientation where supported. | Inputs, labels, submit/cancel controls remain reachable; no clipped content. | Keyboard-open and rotated screenshots. | **NOT RUN** |

## 4. PASS / FAIL rule

A step is `PASS` only when the expected result is observed on the physical device and evidence is captured with PII/secrets redacted. A step is `FAIL` when the expected result is not met or a stop condition occurs. `BLOCKED` is used when the device, account, or authorization is unavailable. `NOT RUN` is the current state for all steps. Playwright viewport results may supplement a failure investigation but may not convert a physical step to `PASS`.

## 5. Sign-off block (to be completed only after execution)

| Field | Value |
|---|---|
| Device class / OS build | Not captured |
| UAT window | Not approved |
| Steps PASS / FAIL / BLOCKED | 0 / 0 / 10 currently NOT RUN |
| Incidents / stop conditions | None — no execution |
| Live writes / financial transactions | None authorized in this plan |
| Official status change | None — authority remains the release progress file |
