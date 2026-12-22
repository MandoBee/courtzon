# Paymob Sandbox Owner Requirements Package

> **SUPERSEDED — HISTORICAL.** This document is a historical snapshot dated 2026-11-27; its original information and statuses reflect the position as of that date only and are not current operational status. `docs/release/COURTZON_RELEASE_PROGRESS.md` is the authoritative source for current release status. Later decisions and evidence supersede the old status where applicable, including Release Progress §75 for the historical Paymob/C1/C2/P5-05 status. That update does not retroactively alter the historical findings or prove broader acceptance beyond its documented scope. Readers must not interpret the old BLOCKED, NOT RUN, percentage, or dependency statuses in this document as current.

| Field | Value |
|---|---|
| Document | `docs/operations/PAYMOB_SANDBOX_OWNER_REQUIREMENTS_2026-11-27.md` |
| Prepared | 2026-11-27 |
| Lifecycle | **BLOCKED** |
| Scope | Owner-facing requirements to unblock Paymob Sandbox `C1`/`C2` and `P5-05`; preparation and requirements only |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` (§§28, 47–49) |
| Safety | No secret value, credential fingerprint, token, client secret, card value, Live write, real charge, or credential-recovery instruction is recorded here |
| Change impact | None — this document does not alter phase, percent, blocker, manifest, Git index, database, Docker stack, or deployment state |

## 1. Current recorded position

| Item | Recorded state |
|---|---|
| `P5-05` | **IN_PROGRESS** — Phase 5 closure condition not met |
| Phase 5 | **9/10 — ACCEPTANCE NOT MET** |
| Phase 6 | **5/10 — IN_PROGRESS** |
| Overall completion | **56%** |
| `C1` card booking payment | **BLOCKED / NOT RUN** |
| `C2` wallet top-up | **BLOCKED / NOT RUN** |
| `CZ-D01` | **DEFERRED** — Sandbox lifecycle not closed |
| `CZ-E01` | **BLOCKED** — external Paymob dependency |
| `CZ-E02` | **BLOCKED / NOT RUN** — C1/C2 dependence on the same block |

Server-side Sandbox calls previously reached the allowlisted API origin: auth token, Test intention, and order status were created successfully. The hosted checkout/Pixel card-element endpoint then returned HTTP **403** with the public-key authentication error. Propagation of the owner-updated Test public key into the backend runtime and the frontend build was verified without printing values; the external key is still not accepted by Paymob for that intention/integration. The already-rejected key was not replayed in the preparation wave, and no charge was attempted.

## 2. Sanitized configuration-shape evidence only

| Check | Result (shape/equality only) |
|---|---|
| Provider and mode | Paymob; Sandbox flag present |
| Public key | Test-labelled; backend public key equals the owner-managed root value |
| Secret / API key / HMAC | Present in root and backend runtime; no value inspected into evidence |
| Secret key shape | Test-labelled |
| Integration ID | Numeric; root value equals backend runtime value |
| API origin | Allowlisted `https://accept.paymob.com`; regional hosted checkout host corrected per official documentation |
| Webhook base | HTTPS-shaped but Live-domain-shaped; **not** used for Sandbox callbacks |
| Prior 403 | Recorded in progress §§28, 47–49; no replay and no charge in this preparation |
| Built-asset scan | Sources disagree by scope: Docker image scan in §48 found the propagated value in built assets; a later host-side asset fetch did not. Do **not** treat either as proof of Paymob acceptance. Re-verify after the owner supplies a new key. |

Evidence files (no credential values): `uat-paymob-prep-20261127.txt`, `uat-paymob-container-key-fp.json` (fingerprints exist in the source evidence but are not reproduced here), and progress §§47–49.

## 3. Owner requirements — must be supplied before any retry

| ID | Requirement | Acceptance test | Owner action |
|---|---|---|---|
| REQ-P1 | A Paymob **Test** public key that the card-element endpoint accepts for the **same Test integration** as the existing Secret key, API key, and numeric Integration ID. | Hosted checkout/Pixel renders actual card inputs and buttons; the intention-element request is no longer a public-key 403. | Confirm in the Paymob Test dashboard that the public key, secret key, and Integration ID belong to one merchant integration. Supply the key only through the approved owner-managed secret channel; do not paste it into Git, chat, logs, screenshots, or documentation. |
| REQ-P2 | Both application injection points aligned to that accepted key. | Backend runtime and frontend built assets match the owner-supplied value by equality/fingerprint check, with values never printed. | Set the authorized root environment values for `PAYMOB_PUBLIC_KEY` and `VITE_PAYMOB_PUBLIC_KEY`. Compose sources the root environment and frontend build argument; do not rely on secondary local env files. |
| REQ-P3 | Provider-side enablement of hosted checkout/card elements and webhook events for that Test integration if the dashboard requires it. | Card form and webhook event configuration are visible/enabled in the Test integration; no 403/permission rejection. | Enable or confirm in Paymob Test settings. |
| REQ-P4 | An owner-approved, publicly reachable **HTTPS** webhook endpoint that is **not** the Live `courtzon.cloud` domain. | Paymob can deliver a signed Test webhook to the non-Live callback; the application verifies HMAC and records delivery. | Provide/approve an endpoint and register it in the same Paymob Test integration. A `localhost` callback is not reachable by Paymob and is not sufficient. |
| REQ-P5 | Written UAT window and approved test accounts for Sandbox card booking and wallet top-up. | Scenarios C1/C2 can run with official Sandbox test data only; no Live record is touched. | Confirm window, accounts, and that only official Sandbox test cards/credentials will be used. |
| REQ-P6 | Explicit go-ahead for a new lifecycle attempt after P1–P5. | A fresh authorized wave is opened; the rejected key is not reused. | Approve the retry after confirming P1–P5. |

## 4. Evidence required after unblock

Only after REQ-P1–P6 are met may an authorized Sandbox wave collect:

1. Accepted key evidence: element endpoint renders card fields; no public-key 403.
2. Charge evidence: official Sandbox test card only; Sandbox transaction ID and status captured in sanitized form.
3. Booking evidence: booking/payment row state before and after, slot release/recheck, and no duplicate charge.
4. Wallet evidence: top-up balance change, wallet transaction, and ledger entry for `C2`.
5. Webhook evidence: provider-delivered callback, HMAC verification, duplicate-webhook idempotency, duplicate-notification prevention, expiry/retry path.
6. Accounting evidence: balanced journal/general-ledger entries, settlement/refund linkage, and no duplicate postings.
7. Refund evidence: Sandbox refund and duplicate-refund handling.
8. Regression evidence: focused backend/frontend/E2E suites and health checks after any config propagation.
9. Sanitization evidence: no key, token, client secret, HMAC, card number, or Live-domain callback value in logs/reports.

## 5. Explicit non-claims and boundaries

- No Paymob Sandbox request was repeated in this preparation wave.
- No card was submitted, no charge occurred, and no wallet, booking, ledger, settlement, or refund row was created by this document.
- No Live endpoint, Live database, genuine customer record, or real financial record was accessed.
- No schema, migration, seed, baseline, Docker stack, volume, backup, Git index, or deployment state was changed.
- Offline signed-HMAC and mocked lifecycle suites remain regression evidence only; they are **not** provider evidence.
- Completion of this requirements package does **not** change `C1`/`C2`, `P5-05`, `CZ-D01`, `CZ-E01`, `CZ-E02`, phase counts, or the 56% overall figure.
