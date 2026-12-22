# Release Candidate Proposal — 467-Entry Working Tree

| Field | Value |
|---|---|
| Document | `docs/operations/RELEASE_CANDIDATE_PROPOSAL_2026-11-27.md` |
| Prepared | 2026-11-27 |
| Lifecycle | **SUPERSEDED — HISTORICAL PROPOSAL** (originally `PROPOSAL ONLY`) |
| Source | 467-entry working-tree manifest snapshot `uat-manifest-snapshot-20261127-125927.json` / `.md` / `.summary.json` |
| HEAD | `c1c5340a3046366977afa0bb9db1ecd377a44a2b` |
| Branch | `fix/courtzon-live-phase1` |
| Progress blob hash | `f49632455cb2c84ff0d7c0f48afb67c1701887a0` |
| Staging | **None** — no `git add`, commit, push, merge, tag, stash, reset, clean, revert, or deploy |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |

> **SUPERSEDED — HISTORICAL PROPOSAL (marked 2026-12-02, CZ-033 Phase A).**
> This document is preserved unchanged as a historical record of the 2026-11-27 working tree
> (HEAD `c1c5340a3046366977afa0bb9db1ecd377a44a2b`, 467 entries). It is **not** an approval to
> release, **not** the current release baseline, and its 467-entry analysis must **not** be read as
> a current inventory. The current repository reference recorded by the CZ-033 audit is HEAD
> `31c644e60cf865d271c89c0a1aa3881badf0c17b`; that reference identifies the repository state only
> and is not a release approval either. Authoritative status and percentages remain in
> `docs/release/COURTZON_RELEASE_PROGRESS.md` (Phase 5 = 90%, Phase 6 = 50%, Phase 7 = 10%,
> overall = 56%), which this notice does not change.

## 1. Manifest baseline

| Measure | Result |
|---|---:|
| Initial baseline entries | 453 |
| Previous manifest entries | 467 |
| Current working-tree entries | 467 |
| Missing vs initial baseline | 0 |
| Added vs initial baseline | 14 |
| Status changes vs initial baseline | 0 |
| Hash changes vs initial baseline | 7 |
| Missing / added / status changed / hash changed vs previous manifest | 0 / 0 / 0 / 0 |
| Database working-tree entries | 0 |
| Original 467 path/hash integrity before this document | 467 / 467, 0 mismatches |

Classification: Production backend **299**, Production frontend **5**, Scripts and infrastructure **13**, Backend tests **109**, Frontend tests **4**, E2E/UAT tooling **17**, Documentation **20**. Total **467**.

## 2. Minimal coherent production set

The smallest coherent deployable unit is the **full runtime set of 317 entries**: 299 production backend files, 5 production frontend files, and 13 scripts/infrastructure files. Splitting within these groups creates import, route, permission, or build-argument breaks because several application services and controllers were extracted together with new repository files and paired with changed Docker/build configuration.

| Set | Count | Recommendation | Reason |
|---|---:|---|---|
| Production backend | 299 | **Include in RC runtime** | Application services, controllers, repositories, event bus, gateway, metrics, security, and accounting/settlement code form one dependency graph. |
| Production frontend | 5 | **Include in RC runtime** | `SplashScreen`, `CommandPalette`, `index.css`, `SystemHealthPage`, and `permissions/registry.ts` are paired runtime/UI permission changes. |
| Scripts and infrastructure | 13 | **Include in RC runtime/build** | Dockerfiles, Compose, env examples, CI validator, deployment-config tests, and monitoring config define reproducible startup and validation. |
| Backend tests | 109 | **Include in verification set, not runtime image** | Unit/integration regression coverage for the runtime set; no runtime dependency. |
| Frontend tests | 4 | **Include in verification set, not runtime image** | Component/permission/hotkey coverage. |
| E2E/UAT tooling | 17 | **Include in verification set, not runtime image** | Scenario automation and page objects; C1/C2 remain blocked. |
| Documentation | 20 | **Include as governance evidence, not runtime image** | Status authority, runbooks, matrices, configuration audit, and this proposal; no runtime dependency. |

## 3. Dependency map

| Dependency group | Changed files rely on | Risk if partially selected |
|---|---|---|
| Backend Wave B repository extraction | Application services/controllers plus the new `backend/src/modules/**/infrastructure/repositories/*.repository.ts` files in the same manifest. | Selecting a service without its repository causes module import/runtime failure or divergent persistence behaviour. |
| Payments / settlement / accounting | `gateway-factory.ts`, `paymob-gateway.ts`, `payment.service.ts`, settlement services, accounting listeners/repositories, `env.ts`, payment controller, and Docker/env config. | Partial selection can produce an unbalanced ledger, missing entitlement settlement, or fail-open gateway configuration. |
| RBAC and admin health | `frontend/src/permissions/registry.ts`, `SystemHealthPage.tsx`, backend `admin-metrics.*`, `security.routes.ts`, and metrics tests. | UI may show actions without backend permission, or backend metrics endpoints may exist without registered UI keys. |
| Frontend UI | `SplashScreen`, `CommandPalette`, `index.css`, their tests, and `SearchProvider.hotkey.test.tsx`. | Styling/hotkey regressions or missing permission-gated UI elements. |
| E2E/UAT scenarios | Page objects plus booking/payment/wallet/settlement/P6/inventory specs and `playwright.d2.config.ts`. | Tests fail against partially deployed code; false confidence if a scenario is excluded without a BLOCKED record. |
| Docker/build reproducibility | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `.env.example`, `deployment/env/.env.example`, `monitoring/prometheus.yml`, and config-consistency tests. | Built image may not match validated source; startup validator or config guard may fail. |
| Documentation/governance | Release progress, plan-derived records, E2E matrix, runbooks, handover docs. | Audit trail and official status authority become inconsistent with deployed code. |

## 4. Tests and fixtures already recorded

| Evidence | Result | Scope |
|---|---|---|
| D3 unified-settlement E2E (fresh isolated fixtures) | **8/8 PASS**, 11.055s, T1–T8 | `d3-finance-settlements.spec.ts`; fixtures 6 rows, settlements 3 rows; full scoped cleanup with pre-existing rows unchanged, 0 residue. Twelve coincidental pre-existing booking-series ledger rows were explicitly excluded from cleanup. |
| Paymob focused backend suites | **151/151 PASS** | HMAC, sandbox config/lifecycle, refund-state lookup, env guards, payment-route authorization. Mocked/offline evidence only, **not** Sandbox acceptance. |
| CZ-041 | Technical **PASS** | `AppLayout may need cz-pb-safe` warning intentionally not applied; applying it would cancel `pb-20` and break BottomNav spacing. |
| CI validator | Prior preparation run: **0 errors / 1 warning** | Not rerun here; documentation-only wave. |
| Health endpoints | HTTP **200** for `/health` and `/health/ready` in prior preparation | Local stack only; no Live check. |
| Full backend/frontend suites | **NOT RUN** in this wave | Explicitly excluded by scope; no application code changed. |

## 5. Exclusions from the RC runtime proposal

- No actual secret or environment value file is included; only `.env.example` templates and configuration keys.
- No database baseline, migration, seed, backup, or Live data file appears in the 467 entries.
- No local-only generated artifact is present in this classification.
- Tests, E2E scenarios, and documentation are excluded from the runtime image but retained as verification/governance artifacts.
- Paymob Sandbox evidence is excluded from any PASS claim; `C1`/`C2` remain `BLOCKED / NOT RUN`.
- Physical Android/iPhone UAT and Testcontainers evidence are excluded because they are `NOT RUN` / `BLOCKED`.
- No staging operation was performed: the Git index is unchanged and all 467 original entries remain modified/untracked exactly as found.

## 6. Review items before acceptance

1. Owner review of the 14 entries added and 7 hash-changed since the initial baseline.
2. Confirm the runtime dependency graph is complete (no missing repository or permission key).
3. Confirm RBAC-by-default coverage for all changed endpoints, UI actions, fields, reports, and financial values.
4. Resolve or formally accept the remaining CI validator warning and any known pre-existing validator debt.
5. Close or maintain explicit deviations for Paymob (`CZ-D01`, `CZ-E01`, `CZ-E02`) and D-01.
6. Execute and record Android and iPhone physical UAT; viewport simulation is not a substitute.
7. Decide separately whether to authorize Testcontainers under TC-P1–TC-P8.
8. Obtain owner authorization for any Live UAT writes; none are authorized by this proposal.
9. After approvals, rebuild/recreate Docker images and verify health before any deployment; no build was run for this documentation-only wave.

## 7. Partial-selection risks

| Partial selection | Consequence |
|---|---|
| Backend only, without frontend/permission registry | UI may expose unavailable actions or hide available ones; route/permission mismatch. |
| Frontend only, without backend | New screens call missing/old endpoints; health/metrics UI may be inaccurate. |
| Runtime code without infrastructure/config files | Docker image or startup validator may fail; env/build-arg propagation may differ from validated state. |
| Application service without extracted repository | Import failure or split persistence behaviour; likely runtime 500s. |
| Payment subset without accounting/wallet/settlement | Ledger imbalance, duplicate postings, or entitlement state drift. |
| Runtime without tests/E2E | No regression evidence for the selected code; UAT gaps become invisible. |
| Documentation-only selection | No functional change; must not be represented as release completion. |
| Selecting D3 evidence as general payment PASS | Invalid: D3 covers settlement finance flows, not Paymob Sandbox C1/C2. |

## 8. Proposal decision

**PROPOSED, NOT STAGED, NOT ACCEPTED.** This document identifies the minimal coherent runtime set and the verification/governance artifacts, but it does not authorize staging, commit, push, deployment, Live contact, database change, or an official status/percentage update.
