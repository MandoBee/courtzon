# Consolidated External Dependency Matrix

> **SUPERSEDED — HISTORICAL.** This document is a historical snapshot dated 2026-11-27; its original information and statuses reflect the position as of that date only and are not current operational status. `docs/release/COURTZON_RELEASE_PROGRESS.md` is the authoritative source for current release status. Later decisions and evidence supersede the old status where applicable, including Release Progress §75 for the historical Paymob/C1/C2/P5-05 status, and `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` Amendment A1-R1 with Release Progress §97 / §105 for Testcontainers and integration-test policy/status. Those updates do not retroactively alter the historical findings or prove broader acceptance beyond their documented scope. Readers must not interpret the old BLOCKED, NOT RUN, percentage, or dependency statuses in this document as current.

| Field | Value |
|---|---|
| Document | `docs/operations/EXTERNAL_DEPENDENCY_MATRIX_2026-11-27.md` |
| Prepared | 2026-11-27 |
| Lifecycle | **INFORMATIONAL / NO STATUS CHANGE** |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Scope | Paymob, Android, iPhone, Testcontainers, Live UAT, D-01, P5-05 and their release-candidate dependencies |

## 1. Current official baseline

| Item | Official state |
|---|---|
| Overall completion | **56%** |
| Phase 5 | **9/10 — ACCEPTANCE NOT MET** |
| Phase 6 | **5/10 — IN_PROGRESS** |
| `P5-05` | **IN_PROGRESS** |
| `C1` / `C2` | **BLOCKED / NOT RUN** |
| `CZ-D01` | **DEFERRED** |
| `CZ-E01` / `CZ-E02` | **BLOCKED / BLOCKED** |
| Deviation | **D-01** active |

## 2. Matrix

| Dependency ID | Current state | Blocking prerequisite | Owner / role | Downstream affected | Evidence / authority | Unblock action | Verification gate | Boundary in this wave |
|---|---|---|---|---|---|---|---|---|
| PAYMOB-SB | **BLOCKED / NOT RUN** | Paymob-accepted Test public key for the same Test integration as secret/API key and Integration ID; approved non-Live public HTTPS webhook endpoint; provider-side card/webhook enablement | Owner + QA | `C1`, `C2`, `P5-05`, Phase 5 acceptance, RC payment evidence | Progress §§28, 47–49; `PAYMOB_SANDBOX_OWNER_REQUIREMENTS_2026-11-27.md` | Supply key through approved secret channel, align root env injection points, register webhook, approve fresh lifecycle window | Card form renders; official Sandbox charge; provider webhook/HMAC; idempotency; refund; balanced ledger; no Live contact | No retry of known 403 key; no charge; no credential value/fingerprint recorded |
| ANDROID-PHYS | **NOT RUN** | Physical Android device with USB debugging; approved test accounts/window; evidence/PII rules | Owner + QA | Mobile UAT gate, UI confidence for RC, BottomNav/safe-area/booking/payment screens | `PHYSICAL_ANDROID_UAT_PLAN_2026-11-27.md`; `uat-device-uat-prep-20261127.json` | Connect device and execute A-01…A-10 with redacted evidence | Each step PASS/FAIL on physical device; no Live write; no real payment | `adb` unavailable; Playwright viewport simulation is not physical UAT |
| IPHONE-PHYS | **NOT RUN** | macOS host with Xcode/Safari Web Inspector; trusted physical iPhone; approved test accounts/window | Owner + QA | Mobile UAT gate, iOS Safari/PWA geometry, permission prompts, deep links | `PHYSICAL_IPHONE_UAT_PLAN_2026-11-27.md`; device prep JSON + addendum | Connect iPhone and execute I-01…I-10 with redacted evidence | Each step PASS/FAIL on physical iPhone; no Live write; no real payment | `xcodebuild`/`xcrun`/`ios-webkit-debug-proxy` unavailable; Chromium viewport is not iOS UAT |
| TESTCONTAINERS | **BLOCKED** | Separate explicit authorization for ephemeral containers and `courtzon_test`; Docker capacity; fixture strategy; cleanup/evidence policy | Owner + Backend lead + QA | P2-04 integration confidence, RC verification completeness | `TESTCONTAINERS_PREREQUISITE_REPORT_2026-11-27.md`; `COURTZON_TEST_CONSTITUTION.md` F-10; `INTEGRATION_SAFETY_ASSESSMENT.md` §3.1 / §5 Option B | Satisfy TC-P1–TC-P8, then run a named subset of the 32 container specs | Approved suite list PASS/FAIL; no `courtzon_v3`/Live/volume write; full teardown | Static inspection only; no container, DB, or integration test created |
| LIVE-UAT | **NOT RUN / NOT AUTHORIZED IN THIS WAVE** | Owner-designated Hostinger Live testing environment; explicit scenario authorization; protection of genuine customer/financial records | Owner + QA | Final UAT closure, release acceptance | Release plan/progress; permanent Live UAT owner authorization policy | Open a separately authorized scenario with named records and safeguards | PASS/FAIL/BLOCKED/NOT RUN with writes and sandbox transactions enumerated | No Live access, write, deployment, backup, schema, seed, or migration in this wave |
| D-01 | **DEFERRED / ACTIVE** | Closure of P5-05 external Sandbox conditions and payment lifecycle evidence | Owner + Release manager | Phase 5 acceptance, release readiness, RC decision | Progress §25 / §§47–49; finishing charter CZ-D01 | Either close with full evidence or keep formally deferred; no implicit closure | Progress file updated by authorized release governance only | This document does not alter D-01 |
| P5-05 | **IN_PROGRESS** | PAYMOB-SB unblock plus C1/C2 lifecycle evidence | Owner + QA | Phase 5 9/10 acceptance, overall 56%, RC payment gate | Progress header and §§47–49; plan §12.1 | Execute authorized Sandbox lifecycle after PAYMOB-SB prerequisites | Full charge/webhook/idempotency/refund/ledger evidence; C1/C2 PASS | No status/percentage change from preparation |

## 3. Dependency edges

```text
PAYMOB-SB (BLOCKED)
  ├── C1 / C2 (BLOCKED / NOT RUN)
  ├── P5-05 (IN_PROGRESS)
  ├── D-01 (DEFERRED) ──> Phase 5 acceptance NOT MET
  └── RC payment evidence incomplete

ANDROID-PHYS (NOT RUN) ──> Mobile UAT gate incomplete ──> RC acceptance review
IPHONE-PHYS  (NOT RUN) ──> Mobile UAT gate incomplete ──> RC acceptance review
TESTCONTAINERS (BLOCKED) ──> P2-04 integration confidence limited ──> RC verification review
LIVE-UAT (NOT RUN) ──> final release acceptance ──> deployment decision
```

## 4. Release Candidate consequence

The RC proposal is viable only as a **proposal**: the runtime set is identified, but acceptance remains impossible while PAYMOB-SB, physical Android/iPhone UAT, Live UAT, and the D-01/P5-05 closure conditions are unresolved. Testcontainers is an additional optional verification dependency, not a replacement for provider or physical-device evidence.

No dependency in this matrix was executed, authorized, staged, committed, pushed, deployed, or marked complete by this document.
