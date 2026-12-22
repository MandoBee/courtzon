# Testcontainers Prerequisite Report

> **SUPERSEDED — HISTORICAL.** This document is a historical snapshot dated 2026-11-27; its original information and statuses reflect the position as of that date only and are not current operational status. `docs/release/COURTZON_RELEASE_PROGRESS.md` is the authoritative source for current release status. Later decisions and evidence supersede the old status where applicable, including `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` Amendment A1-R1 and Release Progress §97 / §105 for Testcontainers and integration-test policy/status. Those updates do not retroactively alter the historical findings or prove broader acceptance beyond their documented scope. Readers must not interpret the old BLOCKED, NOT RUN, percentage, or dependency statuses in this document as current.

| Field | Value |
|---|---|
| Document | `docs/operations/TESTCONTAINERS_PREREQUISITE_REPORT_2026-11-27.md` |
| Prepared | 2026-11-27 |
| Mode | Static inspection only — no container, ephemeral database, stack, volume, backup, migration, or integration test was created or run |
| Lifecycle | **BLOCKED** |
| Governance | `docs/release/COURTZON_TEST_CONSTITUTION.md` §3 / F-10; `docs/release/INTEGRATION_SAFETY_ASSESSMENT.md` §3.1 and §5 Option B |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Change impact | None — report only; no official status or percentage change |

## 1. What was inspected

- `backend/vitest.integration.config.ts`: process isolation with `isolate: true`, `pool: "forks"`, `globalSetup`, `setupFiles`, `maxWorkers: 1`, and `fileParallelism: false`.
- `backend/vitest.integration.setup.ts`: defaults target the existing local `127.0.0.1:3307 / courtzon_v3` and fail closed on an unapproved target.
- `backend/src/tests/helpers/integration-setup.ts`: creates generic MySQL/Redis test containers, applies ephemeral ports to `process.env`, uses `courtzon_test`, and includes container teardown.
- `backend/src/tests/helpers/redis-test-container.ts`: connects to the existing local Redis only; it is not a container launcher.
- Repository grep for `GenericContainer`, `MySqlContainer`, `withExposedPorts`, `mysql:8.0`, and `testcontainers` in changed and existing test files.
- Existing decision records in `INTEGRATION_SAFETY_ASSESSMENT.md` and `COURTZON_TEST_CONSTITUTION.md`.

No Docker daemon action, `docker compose` command, Testcontainers call, SQL statement, database connection, or test execution was performed for this report.

## 2. Findings

| Finding | Evidence |
|---|---|
| The repository contains an established Testcontainers pattern. | `integration-setup.ts` uses `GenericContainer`, exposed ports, `courtzon_test`, and disposable MySQL/Redis lifecycle. Multiple integration specs import the helper or `GenericContainer`. |
| Inventory counted **32** Testcontainers-based specs out of **163** integration specs. | `INTEGRATION_SAFETY_ASSESSMENT.md` §3 / §3.1. The remaining 131 target the persistent local DB; 129 of those contain destructive cleanup and are separately restricted. |
| The existing integration config is designed to keep container env mutation isolated from persistent-DB specs. | `vitest.integration.config.ts` comments and `pool: "forks"` / `isolate: true`. |
| The constitution distinguishes the architecture from permission to run it. | F-10 says creating a new UAT/Live environment is prohibited, but the Testcontainers architecture itself is not forbidden; however, **no run, container creation, or temporary DB creation is authorized in the current UAT campaign without separate explicit approval**. |
| Prior decision Option B was not used. | `INTEGRATION_SAFETY_ASSESSMENT.md` §5: running the 32 container specs does not touch `courtzon_v3`, but violates the no-new-container/no-new-database decision. |
| Helper includes destructive lifecycle SQL for the disposable DB. | `integration-setup.ts` creates/drops `courtzon_test`; therefore it cannot be treated as read-only even though it is isolated from `courtzon_v3`. |

## 3. Prerequisites before Testcontainers may be authorized

| ID | Prerequisite | Why it is required | Owner / role | Verification |
|---|---|---|---|---|
| TC-P1 | Explicit written authorization **separate from the current UAT campaign** for ephemeral containers and `courtzon_test`. | F-10 and the safety assessment require separate approval; this preparation has none. | Owner | Approval recorded in the official governance record before execution. |
| TC-P2 | Docker daemon available on the execution host with sufficient CPU, memory, and disk for MySQL + Redis containers. | The helper starts real containers; the local Windows stack must not be destabilized. | Owner / DevOps | Readiness check before a test wave; heavy Docker builds delegated per Windows policy. |
| TC-P3 | Disposable DB scope explicitly limited to `courtzon_test`; no `courtzon_v3`, Live, backup, or volume write. | The helper drops/creates a database; boundary must be fail-closed. | Owner / QA | Environment assertions in setup and a pre-run target check. |
| TC-P4 | Approved schema/fixture strategy for the ephemeral DB. | Integration specs need schema state; ad hoc migrations/seeds are not authorized in this preparation. | Owner / Backend lead | Documented baseline/migration path and fixture inventory before run. |
| TC-P5 | Test-only credentials and no production secrets/cards. | Container tests must not inherit production payment or database credentials. | Owner / Security | Secret-shape audit only; values never printed. |
| TC-P6 | Cleanup and evidence policy, including failure retention and no PII leakage. | Containers are disposable, but logs/artifacts can leak data. | QA / Security | Redaction rules and artifact location approved before run. |
| TC-P7 | Stop conditions for cross-tenant access, privilege bypass, repeated 5xx, corruption, or unapproved write. | Release constitution requires immediate stop and owner notification. | QA | Stop-condition checklist attached to the authorized wave. |
| TC-P8 | Explicit statement of which of the 32 specs are in scope. | Running all 32 is broad; scoped execution needs a named list and expected evidence. | QA / Backend lead | Approved suite list and PASS/FAIL matrix before execution. |

## 4. Decision

**BLOCKED / NOT RUN.** The architecture exists and is isolated by design, but the current task expressly forbids new containers, databases, infrastructure, and test execution, and the test constitution withholds authorization for the current UAT campaign. No prerequisite above has been satisfied by this report.

## 5. Downstream impact

| Dependent item | Effect of this block |
|---|---|
| P2-04 Stage A integration confidence | Testcontainers-based Fastify/auth/IDOR suites remain unexecuted; persistent-DB scoped evidence remains the available substitute. |
| P5-05 / Paymob | No provider evidence is gained; Paymob remains externally blocked on its own public-key/webhook prerequisites. |
| Release candidate proposal | Testcontainers evidence cannot be counted as a completed gate; the RC remains a proposal only. |
| Official status | No change. Phase counts, 56%, D-01, and blocker IDs remain under `COURTZON_RELEASE_PROGRESS.md`. |
