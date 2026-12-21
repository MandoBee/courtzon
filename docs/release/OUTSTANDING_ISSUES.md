# CourtZon -- Outstanding Issues Register (P8.7.14 era)

| Field | Value |
|---|---|
| Scope | Issues discovered or re-confirmed during P8.7.14.5 -- P8.7.14.13 (2026-10-30 / 2026-10-31) |
| Baseline | `HEAD = 7b9ca362696269edc43a9ddfc64072cc54645904` (two local, unpushed commits: `75f3c16d` booking fix, `7b9ca362` baseline docs); working tree 213 entries; backend image `sha256:5ae6bc915713...94aa` |
| Authority | Subordinate to [`COURTZON_RELEASE_READINESS_PLAN.md`](./COURTZON_RELEASE_READINESS_PLAN.md); release record in [`P8.7.14_RELEASE_RECORD.md`](./P8.7.14_RELEASE_RECORD.md) |
| Status vocabulary | `Open` / `Planned` / `Blocked` / `Completed` (only `Completed` with executed evidence) |
| Historical registers | `docs/HANDOVER_CURRENT/26_KNOWN_ISSUES.md` (2026-10-04 snapshot) and `docs/HANDOVER_CURRENT/28_TECHNICAL_DEBT.md` remain **historical references** and are not superseded by this file |

Evidence labels: `[CONFIRMED]` observed with recorded output; `[HYPOTHESIS]` consistent with evidence but unproven;
`[RECOMMENDATION]` proposal only; `[UNVERIFIED]` not established.

Priorities below are **agent recommendations** for sequencing, not owner decisions.

> **Current OI-05 governance status reconciliation — 2026-12-20 (documentation-only):** **OI-05 is OPEN** based on the latest Gate 3E evidence. The historical `RESOLVED/CLOSED - 2026-12-16` entry for OI-05 below is preserved unchanged as the status at that date and is superseded by later Gate 3A/3C/3E evidence. Latest residual closure evidence: `GATE_3E_PHASE2_RESIDUAL_FINDINGS_CLOSURE_EVIDENCE_2026-12-20.md` (local, uncommitted evidence; not yet in repository; untracked). Local repository/synthetic closure of local residual findings **R-01 through R-08** does not prove Production retention or cleanup survival and does not close OI-05. **Preserved related governance statuses:** **Governance R-01: FAIL / NOT VERIFIED** (distinct from local residual R-01); **F-05: OPEN**; **Gate 3D: NOT AUTHORIZED**; **Production migration: BLOCKED / NOT AUTHORIZED**. Historical records, overall completion/phase counts, and Phase 8/9/10 acceptance records remain unchanged.

---

## OI-01 -- W1: orphan booking user references

| Field | Value |
|---|---|
| Status | **PARTIALLY VERIFIED** - notification-recipient remediation verified on Local and Live; Local historical residue OWNER ACCEPTED / RETAINED; booking-user referential policy DEFERRED. See `docs/release/CZ-001_EXECUTION_AND_CONTINUITY_LOG.md` Section G. |
| Class | Data integrity (referential), notification side effect |
| Suggested priority | **Medium** (no financial or completion impact; user-visible notification loss for a narrow record set) |
| Owner | Owner decisions 2026-12-07: Local residue **RETAIN**; booking-user policy **DEFER**. No database write authorized. |
| Source | P8.7.14.11 Phase A; `/health` session logs of container `aeb9e434fb61...` |

### Owner decisions (2026-12-07 10:05:26 +02:00)

- Local historical residue: **RETAIN** - 23 orphan bookings and 1,317 orphan notifications across 84 users remain unchanged. No delete, back-fill, reassign, repair, or future database modification is authorized.
- Booking-user deletion policy: **DEFER** - Soft Delete, `SET NULL`, and `RESTRICT` remain unselected; RM-BK-01 remains open for a future explicit owner decision.
- Live state remains **0 orphan bookings / 0 orphan notifications**; operational notification remediation is verified.
- CZ-001 remains **PARTIALLY VERIFIED** because the architectural policy decision is deferred, not because the code path is unverified.
- Exact next action: wait for a separate explicit owner decision on booking-user lifecycle/referential integrity. No code change or historical-data remediation is authorized by these decisions.

### Confirmed facts

- `[CONFIRMED]` `bookings` has **no foreign key on `user_id`**. `information_schema.referential_constraints` for
  `bookings` returned only `fk_booking_branch` (-> `branches`, `ON DELETE SET NULL`) and `fk_bookings_tax_rate`
  (-> `tax_rates`, `ON DELETE SET NULL`).
- `[CONFIRMED]` 22 booking rows reference a `user_id` with no matching `users` row: 16 distinct missing user ids,
  5 rows with `branch_id IS NULL`, all rows have a `resource_id`; `booking_date` range 2026-09-03 .. 2026-10-30;
  distribution `private_match` 17 (`pending` 3, `checked_in` 1, `cancelled` 8, `completed` 4, `no_show` 1) and
  `academy` 5 (`completed`).
- `[CONFIRMED]` The five newly completed Academy bookings (`41458`, `41459`, `41460`, `58348`, `58928`) each produced one
  `DispatchNotification` command failure and one `notification-engine` handler failure -- **10 level-50 lines total**,
  all timestamped `22:40:00Z`.
- `[CONFIRMED]` Failure text: `Cannot add or update a child row: a foreign key constraint fails
  (courtzon_v3.notifications, CONSTRAINT fk_notif_user ... user_id -> users.id)`.
- `[CONFIRMED]` Booking completion was unaffected: the five rows moved to `completed`, the worker reported
  `failed:0`, `notifications` stayed at 3,036 rows (no partial/failed rows persisted).
- `[CONFIRMED]` No notification retry loop: the error count stayed at 10 and the last error timestamp did not advance.
- `[CONFIRMED]` No record was repaired, deleted, or back-filled during the release.

### Evidence-based hypothesis (not proven)

- `[HYPOTHESIS]` The orphans are test/E2E residue. Supporting evidence, not proof:
  - `backend/scripts/e2e-validation.mjs:441` performed `DELETE FROM users WHERE email = ?` (remediated in P7-02,
    2026-12-15 commit `9cc990b6`: cleanup is now transaction-scoped to the exact run-created user/session and
    reports failure; it no longer deletes by wildcard or swallows errors);
  - `backend/scripts/e2e-year-end-sim.mjs:178, 489` perform `DELETE FROM users WHERE id IN (...)` / `... WHERE id = ?`
    (guarded by `manual-write-policy`, limited to its `E2E-*-%` test users);
  - no `database/**/*.sql` file references any of the sampled missing user ids;
  - because `bookings.user_id` has no FK, deleting a user leaves its bookings intact.
  - No audit row or log links these deletions to a specific run, so provenance is **not proven**.

### Impact

- Recipient-facing `booking:completed` notifications are silently not created for these bookings (level-50 log noise).
- No ledger, settlement, entitlement, or booking-state impact; no user data corruption.
- No PII is exposed by these findings; deleted users have no profile rows.

### Recommendation (`[RECOMMENDATION]`)

1. Validate the recipient before dispatch and treat a missing/hard-deleted recipient as a **non-error**: skip with a
   `warn` (`recipient_missing`) instead of letting the FK raise.
2. Run a **separate, explicitly authorized** orphan-data investigation (read-only first) before any repair; decide
   between back-filling users, archiving the bookings, or adding an FK.
3. Do not add `ON DELETE CASCADE` to `bookings.user_id` -- historical booking records must survive user deletion
   (see `AGENTS.md` historical-data policy).

---

## OI-02 -- W2: `tournament:*` notification template refresh on startup

| Field | Value |
|---|---|
| Status | **Open** (behaviour accepted for now, no defect proven) |
| Class | Write amplification / startup idempotency |
| Suggested priority | **Low** |
| Source | Startup logs at `2026-10-30T22:35:53Z`; read-only `notification_templates` inspection |

### Confirmed facts

- `[CONFIRMED]` 52 rows in `notification_templates` were written on backend startup: `category_slug = 'tournament'`,
  `event_name` values such as `tournament:created`, `tournament:starting-soon`, `tournament:match-scheduled`,
  `tournament:result`, `tournament:registration-open`, `tournament:registration-closed` (en and ar locales).
- `[CONFIRMED]` Total template count was 337 before and after; `created_at` for these rows was not touched
  (`0` rows created after the deploy timestamp) => **UPDATE, not INSERT**.
- `[CONFIRMED]` This is pre-existing behaviour, already recorded for P8.7.11 in
  `COURTZON_RELEASE_PROGRESS.md` section 20.1 ("52 `tournament:*` templates refreshed (existing startup behaviour)").
- `[CONFIRMED]` No notification count change (3,036) and no error lines related to template refresh.

### Impact

- 52 row updates per backend start; benign at current scale, but it obscures template `updated_at` provenance and
  creates unnecessary InnoDB write traffic / replication churn in larger deployments.

### Recommendation (`[RECOMMENDATION]`)

Compare the desired template content hash with the stored `version`/content and skip the UPDATE when identical; record
an audit line only on actual change. Do not disable the refresh until the comparison exists.

---

## OI-03 -- Backend unit test failures (12 across six suites)

| Field | Value |
|---|---|
| Status | **Open** |
| Class | Test determinism / working-tree drift |
| Suggested priority | **Medium** (masks real regressions in the full-suite signal) |
| Source | P8.7.14.12 `npm test` in `backend/` |

### Confirmed facts

- `[CONFIRMED]` Result: 354 files (348 passed / 6 failed), 4,475 tests (4,463 passed / 12 failed), 77.83 s.
- `[CONFIRMED]` Failing suites and observed assertions:

| Suite | Failures | Assertion |
|---|---|---|
| `src/modules/organisations/__tests__/view-assignments-status.spec.ts` | 3 | period `18/08 -> 18/09` resolves `expired`, expected `active` |
| `src/modules/organisations/__tests__/current-subscription-resolution.spec.ts` | 2 | expired historical row chosen instead of the active period |
| `src/infrastructure/migrations/__tests__/migration-guard.spec.ts` | 3 | `expected -1 to be greater than 3993` / `16015`; missing `Stamping migration_history ...` text |
| `src/tests/proxy-contract.spec.ts` | 2 | `Active API prefixes missing from Nginx routing: /broken, /demo, /protected` (and the Vite equivalent) |
| `src/infrastructure/migrations/__tests__/static-validation.spec.ts` | 1 | `expected 212 to be 210` |
| `src/modules/membership/__tests__/membership-p2.spec.ts` | 1 | GRACE-window eligibility expected `true`, received `false` |

- `[CONFIRMED]` None of the six suites references booking code (`0` occurrences of "booking" in each file).
- `[CONFIRMED]` `backend/docker-entrypoint.sh` and `scripts/migrate.sh` are **modified in the working tree** (109 and 707
  changed lines respectively) and `static-validation.spec.ts` is untracked -- all pre-existing 216-entry state.
- `[CONFIRMED]` The P8.7.14.5-focused suite passed 31/31 in the same session.

### Assessment

- `[HYPOTHESIS]` All 12 failures are pre-existing/environmental: four are calendar-dependent (period end dates already
  passed on 2026-10-31), two suites assert content of working-tree files that are themselves modified, one asserts a
  migration count that no longer matches the tree, and one asserts route prefixes that drifted from `nginx.conf`/Vite.
- `[UNVERIFIED]` Definitive proof requires reverting the uncommitted changes or pinning a fixed clock; both were out of
  scope for a read-only unit-test task.

### Recommendation (`[RECOMMENDATION]`)

Inject a fixed "now" in subscription/membership specs; derive expected values from the same source the code uses
(Nginx/Vite config, manifest) rather than hard-coded lists; make migration-guard assertions structural rather than
byte offsets. Do not "fix" by loosening assertions.

---

## OI-04 -- Migration history integrity (legacy hashes and orphan row)

| Field | Value |
|---|---|
| Status | **Open** |
| Class | Auditability / migration provenance |
| Suggested priority | **Medium** (integrity evidence, no runtime failure observed) |
| Source | Startup checksum report `2026-10-30T22:35:44Z`; read-only `migration_history` inspection |

### Confirmed facts

- `[CONFIRMED]` Latest audit: `212 applied file(s) checked, CONTENT_DRIFT=0, LEGACY_FORMAT_MISMATCH=0,
  UNVERIFIABLE_LEGACY_HASH=22, ORPHAN_HISTORY_ROW=1, MISSING_HISTORY_ROW=0`.
- `[CONFIRMED]` `103b_coa_cleanup.sql` is recorded in `migration_history` but has no corresponding file on disk.
- `[CONFIRMED]` `migration_history` has **no UNIQUE constraint on `filename`** (only `KEY idx_mh_filename_id`), and
  `204_convergence_idx_status_enddate.sql` / `205_tournaments_max_events_check.sql` each appear twice -- once as
  `direction='up'`, once as `direction='failed'`.
- `[CONFIRMED]` The 22 unverifiable rows use legacy hash formats (`manual`, short 4-hex values such as `091`, `GROUP2`,
  or full hashes captured with `hash_kind='unknown'`).
- `[CONFIRMED]` Total rows 215 before and after the deployment; no new migration executed.

### Risk

- Duplicate `filename` rows make "is this migration applied?" checks count-sensitive; today every consumer uses
  `COUNT(*) > 0`, but a future strict equality check would misreport.
- Legacy hashes cannot be verified, so a future content edit to an old migration file would be undetectable.

### Recommendation (`[RECOMMENDATION]`)

Preserve historical checksums exactly as recorded -- never rewrite or invent hashes. Add a reconciliation report that
lists the 22 unverifiable rows and the orphan row with evidence of when/why they were recorded, then decide (owner
decision) whether to introduce a partial unique index on `(filename)` with a documented duplicate policy.

---

## OI-05 -- Rollback image retention

| Field | Value |
|---|---|
| Status | **RESOLVED/CLOSED - 2026-12-16** (all official closure criteria MET; implementation commit `4c245d87`, Coolify deployment `1556`; evidence `OI-05_REMEDIATION_2026-12-16.md`, runbook `docs/operations/ROLLBACK_RUNBOOK.md`) |
| Current status (superseding, 2026-12-20) | **OPEN** — latest Gate 3E evidence establishes OI-05 OPEN; local repository/synthetic closure of local residual findings R-01..R-08 does not prove Production retention or cleanup survival; reference (local, uncommitted evidence; not yet in repository): `docs/release/GATE_3E_PHASE2_RESIDUAL_FINDINGS_CLOSURE_EVIDENCE_2026-12-20.md` (untracked); Governance R-01 remains FAIL / NOT VERIFIED (distinct from local residual R-01); F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED. |
| Class | Deployment / disaster recovery |
| Suggested priority | **High** for the next deployment window |
| Source | P8.7.14.7 (build), P8.7.14.8 (read-only rollback assessment), P8.7.14.10 (deploy) |

### Confirmed facts

- `[CONFIRMED]` The previously running image `sha256:02b2184fee94681968231b5550d9aa5ccc31e828de3c7ff79ed472bc9f8dc1e4`
  became **unaddressable** (by ID and by repo digest) after `latest` moved; `docker image ls --filter dangling=true`
  reported 0 images. The running container continued unaffected until it was intentionally recreated.
- `[CONFIRMED]` `courtzon-backend:rollback-p876` =
  `sha256:4ebd04ed797049888e2eb50dee91486b8efb248fa00383e906a9200c02ecb95f` (628 MB, created
  `2026-10-25T09:28:26Z`, baked `expected-migration = 203_convergence_indexes`).
- `[CONFIRMED]` That rollback image **lacks** `db-tls.sh`/`db-tls.js`, `scripts/migrate.sh`, and the
  confirmation-gated/global-scoped permission sync present in the current image; its `scripts/migrate.js` wrapper
  references a `migrate.sh` that does not exist in the image.
- `[CONFIRMED]` The database is at migration 205 and all 210 rollback-image migration filenames are already recorded,
  so a rollback would apply **0** migrations and only additive permission upserts.

### Risk

- The only older backend image available is a 5-day-old snapshot that also regresses TLS enforcement and the canonical
  migration runner. A rollback is therefore a **functional** rollback, not a like-for-like revert.

### Recommendation (`[RECOMMENDATION]`)

Before every tag move, copy the current image to an immutable, dated tag (for example
`courtzon-backend:predeploy-<UTC date>-<short sha>`), verify it exists by ID, and only then build/deploy. See
[DEPLOYMENT_GOVERNANCE.md](./DEPLOYMENT_GOVERNANCE.md).

### Resolution (`[RESOLVED/CLOSED 2026-12-16]`)

- **Root cause confirmed:** historical mutable `latest` made previous image unaddressable; later Coolify commit-SHA build tags lacked deterministic dated pre-deploy snapshots/manifest, while host `docker image prune -af --filter until=24h` and Coolify cleanup could remove tagged images beyond the intended window; rollback docs relied on `latest`/rebuild.
- **Implemented mechanism (2026-12-16):** `scripts/rollback-release.py` (unit tests `scripts/tests/rollback-release.test.py`, 8/8 PASS in isolated `python:3.12-alpine --network none`) creates deterministic immutable `predeploy-<UTC finished_at>-<sha12>` tags for frontend/backend, verifies each by image ID + RepoDigests, records deployment-to-image mapping in `/var/lib/courtzon/rollback/manifest.json`, and verifies backend baked commit + required TLS/migration/security scripts (`db-tls.sh/js`, `migrate.sh/js`, `load-file-secrets.sh`, `startup-db-sync.sh`, `migration-guard.sh`, confirmation-gated `sync-role-permissions.mjs`, `role-permission-templates.mjs`, expected migration `211_inventory_p1_permissions_grants`). Coolify `docker_images_to_keep=2` and Deployment Governance §2 establish the documented retention window **current + 2 previous successful deployments**; Coolify cleanup execution `178` confirmed the current + 2 previous behavior. Host `/etc/cron.d/docker-image-prune` changed to dangling-only `docker image prune -f --filter "until=24h"` (original preserved; helper fails closed on `-a/--all`); `/etc/cron.d/courtzon-rollback-sync` runs `sync --quiet` every minute and automatically updated the manifest after deployment `1556`.
- **Restoration runbook:** [`docs/operations/ROLLBACK_RUNBOOK.md`](../operations/ROLLBACK_RUNBOOK.md) — executable verification/selection/override/restore steps, exact immutable refs/digests, health/identity checks, safe forward recovery, and monthly isolated drill cadence aligned with existing monthly restore-drill policy. Restoration only touches `frontend`/`backend`, uses `pull_policy: never`, `--no-build`, and `COURTZON_SKIP_STARTUP_DB_SYNC=1`; never rebuilds or retags `latest`; no database rollback.
- **Objective drill evidence:** isolated internal Docker network (`Internal=true`), default-bridge and drill-network probes each **75 TCP attempts/0 connected** (no sensitive env keys), no production DB/Redis/Paymob/secrets/volumes; simulated current deployment `1555` (`7bf27fe9...`) restored to previous deployment `1554` (`83a08ca9...`) via the runbook command: exit 0, **21/21 checks PASS**, 8.36s, restored image IDs/digests matched manifest, backend baked commit `83a08ca9...`, `COURTZON_SKIP_STARTUP_DB_SYNC=1`, `/health/live` 200 `ok`, frontend HTTP 200/index hash matched, `no_rebuild=true`, production containers untouched, 0 leftover drill containers/networks. Evidence `/tmp/cz-oi05/drill/summary.json` and `/tmp/cz-oi05/drill/evidence/restore-20261216T170928Z-previous-1554.json`; report `OI-05_REMEDIATION_2026-12-16.md`.
- **Closure criteria all MET:** pre-deploy immutable dated tag verified by image ID (tags + manifest + drill); documented retention window (current + 2 previous; Coolify setting + governance; host guard); periodic restore drill (executed 2026-12-16 PASS + monthly runbook cadence); rollback image contains required TLS/migration/security fixes (verified by helper and drill on 1554 image).
- **Deployment/verification:** implementation commit `4c245d87` deployed via Coolify `1556` (UUID `big1pf7tllida0h728oey7wu`, finished `2026-12-16T17:15:11Z`); new images `frontend` ID `sha256:5c740bfb...`, `backend` ID `sha256:d9b0c844...`; retained previous tags 1555/1554 verified; containers healthy; internal `/health` 200; public `https://courtzon.cloud/` 200, `api.courtzon.cloud/health/live` 200, `/health/ready` 200; post-deploy `courtzon-rollback verify` PASS 3/3; cron auto-snapshot 1556 logged. OI-09 remains open; Phase 8/overall unchanged.

### Status reconciliation (`[OPEN / superseding 2026-12-20]`)

- **Current OI-05 status: OPEN** based on the latest Gate 3E evidence. The `RESOLVED/CLOSED - 2026-12-16` resolution above is preserved as the historical status at that date and is superseded by later Gate 3A/3C/3E evidence. Latest residual closure evidence: `GATE_3E_PHASE2_RESIDUAL_FINDINGS_CLOSURE_EVIDENCE_2026-12-20.md` (local, uncommitted evidence; not yet in repository; untracked).
- **Scope limitation:** local repository/synthetic closure of local residual findings R-01..R-08 does not prove Production retention or cleanup survival and does not close OI-05.
- **Preserved separate governance statuses:** **Governance R-01: FAIL / NOT VERIFIED** (distinct from local residual R-01); **F-05: OPEN**; **Gate 3D: NOT AUTHORIZED**; **Production migration: BLOCKED / NOT AUTHORIZED**. Overall completion percentage, completed phase counts, and historical Phase 8/9/10 acceptance records remain unchanged.

---

## OI-06 -- Build provenance (`gitCommit = unknown`)

| Field | Value |
|---|---|
| Status | **Open** |
| Class | Traceability / release engineering |
| Suggested priority | **Low** |
| Source | `/health/version` on the deployed container; image layer `git-commit.txt` |

### Confirmed facts

- `[CONFIRMED]` `/health/version` returns `gitCommit: "unknown"`, `imageGitCommit: "unknown"`,
  `gitCommitConsistent: false`, `gitCommitMismatch: false`.
- `[CONFIRMED]` The image contains `git-commit.txt` = `unknown`; compose passes `SOURCE_COMMIT=${SOURCE_COMMIT:-unknown}`
  and no value was supplied at build time.
- `[CONFIRMED]` `build-time.txt` is correct (`2026-10-30T21:59:51Z`), so only the commit stamp is missing.

### Impact

- An operator cannot prove which commit produced a running container; rollback and audit comparisons rely on
  build time and manual notes.

### Recommendation (`[RECOMMENDATION]`)

Pass `SOURCE_COMMIT=$(git rev-parse HEAD)` at build time for local and CI builds, and record it in the release record.

---

## OI-07 -- Stale startup-validator table list

| Field | Value |
|---|---|
| Status | **Open** |
| Class | Observability noise / documentation drift |
| Suggested priority | **Low** |
| Source | Level-40 startup log line on the deployed container (2026-10-30) |

### Confirmed facts

- `[CONFIRMED]` Every boot logs: `Non-critical tables missing: courts, payments. Run migrations to create them.`
  (module `startup-validator`, level 40), while `/health/database` reports `330 tables` and the stack is healthy.
- `[CONFIRMED]` `REQUIRED_TABLES` in `backend/src/infrastructure/startup/startup-validator.ts` still lists `courts` and
  `payments`.
- `[HYPOTHESIS]` The current schema uses `resources` and `payment_transactions` instead; the validator list predates
  that naming. Not verified in this task because SQL execution was out of scope.

### Impact

- False alarm on every boot; contributes to alert fatigue and could hide a genuine missing-table warning.

### Recommendation (`[RECOMMENDATION]`)

Reconcile `REQUIRED_TABLES` with the baseline schema and assert the list in a unit test (no DB required) so drift is
caught at build time.

---

## OI-08 -- MySQL/MariaDB CLI deprecation warnings

| Field | Value |
|---|---|
| Status | **Open** (cosmetic) |
| Class | Maintenance |
| Suggested priority | **Low** |
| Source | Entrypoint output on the deployed container, 2026-10-30 |

### Confirmed facts

- `[CONFIRMED]` Startup prints repeated `/usr/bin/mysql: Deprecated program name. It will be removed in a future
  release, use '/usr/bin/mariadb' instead`.
- `[CONFIRMED]` Startup and migrations still succeed (`No new migrations to apply`, healthy stack).

### Recommendation (`[RECOMMENDATION]`)

Switch the CLI invocations in `docker-entrypoint.sh` / `scripts/migrate.sh` to `mariadb`, keeping the same TLS flag
mapping, in a dedicated change with tests. Do not bundle it with a functional release.

---

## OI-09 -- Integration test isolation vs Amendment A1

| Field | Value |
|---|---|
| Status | **RESOLVED/CLOSED - 2026-12-16** (owner decision option B — disposable isolated database / Amendment A1-R1; implementation commit `57363664`, Coolify deployment `1558`; evidence `OI-09_REMEDIATION_2026-12-16.md` / progress §97) |
| Class | Test safety / release governance |
| Suggested priority | **High** before any integration run |
| Source | P8.7.14.6 and P8.7.14.11 Phase A inspections |

### Confirmed facts

- `[CONFIRMED]` `backend/vitest.integration.config.ts` registers
  `globalSetup: ./vitest.integration.global-setup.ts`, which hard-codes `127.0.0.1:3307/courtzon_v3` (credentials are
  embedded in that test-only file and are deliberately not repeated here) and INSERTs (or reuses) a platform accounting
  period for the current business date.
- `[CONFIRMED]` Most integration specs target that persistent database; the Testcontainers helpers in
  `backend/src/tests/helpers/integration-setup.ts` start an ephemeral `mysql:8.0` + Redis pair for the remainder.
- `[CONFIRMED]` `COURTZON_RELEASE_READINESS_PLAN.md` **Amendment A1** explicitly mandates that testing uses the existing
  `courtzon_v3` database only and forbids creating additional databases/containers.
- `[CONFIRMED]` Stated plan risk: "All tests write to `courtzon_v3` (user-approved, Amendment A1); safety depends on
  exact target pinning + deferred explicit cleanup".

### Assessment

- `[CONFIRMED]` The recommendation recorded in P8.7.14.11/12 ("never run integration/E2E against the persistent
  development database") **conflicts** with Amendment A1. Resolving this requires a documented, user-approved plan
  amendment -- it must not be changed silently by this documentation set.

### Recommendation (`[RECOMMENDATION]`)

Ask the owner to choose: (a) keep Amendment A1 and require the guarded, explicitly authorized cleanup path, or
(b) authorize a disposable isolated database for integration runs. Until decided, integration execution stays
`BLOCKED` and must not be represented as passed.

### Resolution (`[RESOLVED/CLOSED 2026-12-16]`)

- **Owner decision (2026-12-16):** The owner explicitly selected **option (b)**: authorize a disposable isolated database for integration runs. Recorded as **Amendment A1-R1** in `COURTZON_RELEASE_READINESS_PLAN.md` (original Amendment A1 preserved for audit; E2E DB access remains disabled by CZ-033 E1-R; phase denominators/acceptance unchanged).
- **Configuration/guards:** `e2e/helpers/cleanup-guard.ts` adds `assertDisposableIntegrationTarget()` requiring exact `COURTZON_INTEGRATION_DISPOSABLE_DB=1`, refusing `NODE_ENV=production` / `COURTZON_MIGRATION_ENV=production`, and keeping the loopback:3307/`courtzon_v3` address allowlist inside the disposable environment. `backend/vitest.integration.setup.ts` and `backend/vitest.integration.global-setup.ts` now call the guard before connecting, read DB target/credentials from env, and contain no hard-coded DB credentials or `.env` read. CI workflow `test-integration` explicitly sets the marker; workflow contract asserts it. New/updated unit regression tests cover all guard paths and static alignment.
- **Tests:** Red regression against original HEAD `d066deb1` + new test file: **7 tests failed** (exit 1). Final: **9 test files / 101 tests passed**; backend `npm run build` **exit 0**; CI workflow/typecheck contract **15/15 passed**; missing-marker and production-env negative checks both exited 1 with refusal before connection.
- **Authorized isolated integration run:** Production-host isolated internal network `cz-oi09-net` with disposable MySQL 8.0 + Redis sharing anchor network namespace (loopback-only, tmpfs no volumes, no `--network host`/Docker socket/production secrets); probes **75 TCP attempts/0 connected** default bridge, **250/0** pre-start anchor, post-start **250 attempts/2 connected** only disposable `127.0.0.1:3307`/`6379`, 0 extra connections. Disposable DB initialized from baseline + canonical seeds + RBAC sync (no persistent/Live DB touched). Selected existing integration specs **4 files / 36 tests passed** exit 0; global setup created platform period `#6653` in the disposable DB; production containers/volumes unchanged; cleanup left 0 containers/0 networks. Evidence `/tmp/cz-oi09/evidence/`, report `OI-09_REMEDIATION_2026-12-16.md`, runbook `docs/operations/INTEGRATION_TEST_RUNBOOK.md`.
- **Deployment/verification:** implementation commit `57363664b14286bfe5a4bf3396296dbdd75fa548` pushed `d066deb1..57363664`, deployed via Coolify **`1558`** (UUID `ydorivnnvbj5qc1kqmcydzti`, finished `2026-12-16T20:15:59Z`); images frontend ID `sha256:12e4d5a8872964931bd5e751450b93389134adb0c1a1541f66f1f49eda593d3b`, backend ID `sha256:d906147bdf6edc6e071a8526a431bc0e324d9b9d8f8dba88c130ba496bf97ed6` (baked commit `57363664...`), mysql ID `sha256:cb16ec251f3139af3619bd10de88be65b1263a5359eb1f867c4604263010b0d7`; containers healthy; internal `/health` 200; public `/`, `/health/live`, `/health/ready` 200; OI-05 `courtzon-rollback verify` **PASS 3/3** (1558/1557/1556); cron auto-updated manifest with `predeploy-20261216T201559Z-57363664b142` tags.
- **Closure criteria all MET:** owner-documented decision/amendment; test configuration/guards aligned; authorized integration run executed cleanly under the chosen disposable model. Excluded from active count: **71 active** (Critical 0 / High 0 / Medium 40 / Low 30 / Informational 1; Legacy TD/OI 10 active); no other issue closed/altered; Phase 8/overall/Phase 9 unchanged. Limitations: representative 4-file/36-test run not full 171-file suite; Testcontainers specs remain isolated by construction and were not run on Production host; GitHub Actions execution NOT RUN under owner policy; legacy 004 fresh-baseline seed limitation avoided; two empty anonymous Docker volumes created by Redis during initial failed setup attempts before tmpfs fix left untouched per no-volume-deletion restriction and unused by production.

---

## OI-10 -- Frontend lint baseline drift on a clean branch

| Field | Value |
|---|---|
| Status | **Open** (pre-existing; unrelated to P8-02) |
| Class | CI gate / baseline maintenance |
| Suggested priority | **Medium** (lint gate exits non-zero on the branch) |
| Source | P8-02 Production-host isolated verification 2026-12-15 (baseline clone + optimized build) |

### Confirmed facts

- `[CONFIRMED]` `npm run lint:gate` (in `frontend/`) fails on an untouched clean clone of `1f00e542` and on the P8-02
  optimized build with the identical five baseline differences:
  - new: `src/pages/player/WalletPage.test.tsx` -> `@typescript-eslint/no-explicit-any:error` (+6);
  - increased: `AccountingPeriodsPage.tsx` (11->12), `BookingFormPage.test.tsx` (3->7), `BookingFormPage.tsx` (12->13),
    `OrgAccountingPeriodsPage.tsx` (10->11).
- `[CONFIRMED]` Totals are unchanged at **3,474 findings (3,391 errors, 83 warnings)** in both runs; file count changes
  777 -> 780 only because P8-02 adds 3 files, and none of the P8-02 changed/added files appears in the delta.
- `[CONFIRMED]` The baseline clone and optimized build were run in isolated Production-host containers with no local
  execution.

### Recommendation (`[RECOMMENDATION]`)

Fix the five pre-existing findings or deliberately refresh `frontend/lint-baseline.json` in a separate reviewed change
(not P8-02); then verify `npm run lint:gate` exits 0.

---

## OI-11 -- Query performance review findings and DB telemetry gap (P8-03)

| Field | Value |
|---|---|
| Status | **Open** (review complete; remediation not authorized under review-only P8-03) |
| Class | Database performance / observability |
| Suggested priority | **Medium** (owner-approved indexes/telemetry first; no Critical/High confirmed issue) |
| Source | P8-03 Production read-only review 2026-12-15 (`P8-03_QUERY_PERFORMANCE_REVIEW_2026-12-15.md`, `/tmp/cz-p8-03/`) |

### Confirmed facts

- `[CONFIRMED]` Production MySQL 8.0.46 (`courtzon_v3`): 333 base tables (all with PK), data 40.28 MB, index 70.69 MB;
  `Slow_queries=0`, slow query log OFF (`long_query_time=10`), `Select_full_join=0`, `Created_tmp_disk_tables=0`,
  buffer pool 128 MB > 111 MB database.
- `[CONFIRMED]` Runtime digest captured only text-protocol statements: outbox poll query **12,525 runs / 4,187 s
  (~3.0/s), avg 0.19 ms** (15 subscribers, 5 s interval, cursors at max id 12,221, 0 rows returned) and academy
  expired-holds scan **34 runs, avg 1.59 ms, max 29.51 ms, SELECT_SCAN** (table empty). Prepared `pool.execute()`
  queries did not appear in digest; no application DB timing/APM exists.
- `[CONFIRMED]` Read-only EXPLAIN found full scan+filesort on `notification_audit_trail` (78,264 rows, no created_at
  index) and `notification_analytics` from/to filters (77,796 rows); 112 prefix-overlap index pairs and 9 exact duplicate
  index sets; potential repeated-query/N+1 patterns in auth `checkPermission`, per-request session activity UPDATE, org
  guards, settlement entitlements, booking-settlement page, academy schedule conflict evaluation, marketplace shipping
  and template apply; leading-wildcard LIKE searches; widespread `SELECT *`.
- `[CONFIRMED]` No code/schema/index/settings change was made in P8-03; production remained at deployment `1546` /
  `1f00e542` serving baseline `index-BfaG7zsh.js` (P8-02 local changes uncommitted/undeployed).

### Recommendation (`[RECOMMENDATION]`)

Enable owner-approved DB telemetry (slow query log threshold / app query timing) and re-baseline before latency
optimization claims; add indexes or rewrite queries for notification audit/analytics; consolidate duplicate indexes via a
reviewed migration; batch the N+1 loops with transaction/authorization tests; filter permission queries and throttle
session activity updates while preserving RBAC/session semantics. Track as TD-15.

---

## OI-12 -- Background jobs and realtime findings (P8-04)

| Field | Value |
|---|---|
| Status | **Open** (umbrella: **BRF-01 RESOLVED/CLOSED 2026-12-16** — owner-authorized formal closure; all three TD-16 criteria MET; historical backlog retained unchanged; remaining BRF findings open) |
| Class | Background jobs / realtime / observability / operational resilience |
| Suggested priority | **Resolved/Closed (High):** BRF-01 formal closure 2026-12-16 (all TD-16 criteria MET; owner-approved Alternative A — Retain All; no backlog changes/writes); **Medium** (BRF-02 backup, BRF-03 observability, BRF-05 presence, BRF-06 socket eviction); Low rest |
| Source | P8-04 Production read-only review 2026-12-15 (`P8-04_BACKGROUND_REALTIME_REVIEW_2026-12-15.md`, `/tmp/cz-p8-04/`) |

### Confirmed facts

- `[CONFIRMED runtime+source]` **BRF-01 (High; RESOLVED/CLOSED 2026-12-16)** hourly digest feedback loop: 86,998 `system:digest` notifications since 2026-11-01, **86,995 unread across 108/116 users**; 1,836 created on 2026-12-15 by 15:44Z (108/hour; 216 at 08:00); last-hour unread 108/108 are digests; `notification_delivery` 87,824 (87,004 queued / 820 delivered); `notification_audit_trail` 89,506. Cause: `listUnreadDigestUsers` includes prior unread digest notifications; each hourly/daily run creates another unread digest + queued delivery. **PARTIALLY VERIFIED code-level remediation (2026-12-15):** `listUnreadDigestUsers` excludes `system:digest` (NULL/other events preserved); scheduler/due-window jobs use deterministic BullMQ `jobId` + payload `idempotencyKey`; digest worker suppresses duplicate retries via existing `hasExisting(... 'digest_run', key)` and stores related key; commit `1976d80fd18058dd9e2983a1b2bc52135ff6e421` pushed/deployed Coolify `1550`; isolated red 8 failed/9 passed -> green 5 files/27 tests passed + backend typecheck exit 0; deployed backend dist markers verified; health/public checks 200; historical backlog untouched (no DB/Redis writes or manual digest trigger). Remaining closure criteria: live >=2 hourly Production cycles with flat unread/delivery counts now **MET** per historical evidence reconciliation 2026-12-16 (cycle1 22:00:00Z + cycle2 23:00:00Z naturally scheduled repeat jobs post-fix; `digest_created_window=0`; unread 88,501 total/87,643 digest and delivery 88,472 total/87,652 queued/820 delivered/87,646 digest queued flat; raw evidence hashes/windows in `COURTZON_RELEASE_PROGRESS.md` §92); owner-approved backlog cleanup plan requirement satisfied by **Alternative A — Retain All** (2026-12-16: historical `system:digest` backlog + all associated delivery/audit/analytics/published-events/outbox/orphan/unknown-origin records must remain unchanged; no delete/archive/soft-delete/expire/modify; no cleanup policy activation or cleanup jobs/SQL data modifications); tests exclusion/dedup MET historical; **owner-authorized formal closure 2026-12-16** — all three TD-16 criteria MET (tests exclusion/dedup; live >=2 natural hourly cycles with flat unread/delivery counts; owner-approved Alternative A — Retain All); closure rationale/evidence recorded in `COURTZON_RELEASE_PROGRESS.md` §93 and `BRF-01_REMEDIATION_2026-12-15.md` §11; historical backlog and all associated records retained unchanged (no cleanup/writes); excluded from active count (76 active; High 5).
- `[CONFIRMED runtime historical]` **BRF-02 (Medium)** 7 consecutive nightly `database_backup` failures 2026-12-08..14 (`BACKUP_ENCRYPTION_KEY is required: AES-256-GCM is the only supported backup format`); 2026-12-15 00:00 artifact 3,696,277 B with SHA-256 MATCH; current node env includes `BACKUP_ENCRYPTION_KEY`; next run 2026-12-16T00:00:00Z scheduled; stale failed records + no backup alert remain.
- `[CONFIRMED source+runtime]` **BRF-03 (Medium)** no queue/worker/job/outbox-lag/socket alert metrics; `NotificationDeliveryFailure` and `RedisUnavailable` alert expressions mis-targeted; outbox metric counts poll cycles (9,162) not events. Extends QPF-13 (OI-11/TD-15) without reclassifying it.
- `[CONFIRMED runtime]` Queue state healthy at observation: 17 queues, waiting/active/paused/stalled 0, delayed 43 repeat placeholders, default completed 313 / failed 7 (backup history), notifications completed 2,815 / failed 89 (Oct 31 history), Redis 8.56 MB/512 MB evicted 0, blocked_clients 17; outbox 15 subscribers cursors all 12,223 lag 0, 9 DLQ rows all resolved. Realtime: socket clients 0, rooms 0, presence keys 0, reconnect_queue keys 105, 0 SocketAuth logs, 0 active sessions; live socket behavior NOT RUN.
- `[CONFIRMED source]` **BRF-05 (Medium)** presence TTL 120 s never refreshed (`refreshPresence` 0 call sites) + single-socket disconnect deletes presence; **BRF-06 (Medium)** logout/revocation does not evict established sockets (no `disconnectSockets` in source; advisory `user.force.logout` only); **BRF-07 (Low)** `finance`/`marketplace:seller:*`/`branch:*` rooms never joined; **BRF-08 (Low/Medium)** single-instance in-memory Socket.IO/no Redis adapter; **BRF-09 (Low)** outbox new-subscriber default cursor 0/no overlap guard; **BRF-10 (Low)** unknown handler silently completes/dead job types; **BRF-11 (Low)** first-role/first-org socket scoping, non-atomic/uncapped reconnect queue, SocketAuth console identity logs (P8-05 note); **BRF-04 (Low)** historical Oct 31 digest failures not recurring, stale failed records cleanup unverified.
- `[CONFIRMED]` No code/config/schema/queue/session change made in P8-04; production remains deployment `1546` / `1f00e542` serving baseline `index-BfaG7zsh.js` (P8-02 uncommitted/undeployed); QPF-01/02/09/13 untouched; P8-04 review-only DONE; Phase 8 acceptance NOT met pending authorized remediation of BRF-02/03/05/06 (BRF-01 resolved/closed 2026-12-16).

### Recommendation (`[RECOMMENDATION]`)

BRF-01 is **RESOLVED/CLOSED 2026-12-16** (owner-authorized formal closure; all three TD-16 criteria MET): code-level remediation deployed 2026-12-15 (commit `1976d80f`, Coolify `1550`; isolated red/green tests + typecheck; deployed dist markers; historical backlog untouched); owner approved **Alternative A — Retain All** 2026-12-16 (documentation only; historical backlog + all associated delivery/audit/analytics/outbox/orphan/unknown-origin records remain unchanged; no cleanup/writes), satisfying the backlog cleanup plan requirement; live >=2 hourly Production cycles with flat counts **MET** per historical evidence reconciliation 2026-12-16 (cycle1 22:00:00Z/cycle2 23:00:00Z, zero new digest rows, unread/delivery flat; evidence cited in `COURTZON_RELEASE_PROGRESS.md` §92); formal closure recorded in §93 and `BRF-01_REMEDIATION_2026-12-15.md` §11; historical backlog must not be claimed resolved/cleaned. Remaining follow-up remediation task: verify next backup and add backup staleness/failure alert (BRF-02); add BullMQ/outbox/socket metrics and correct alerts (BRF-03); refresh presence and evict sockets on session revocation (BRF-05/BRF-06); join/target authorized seller/finance rooms or drop dead targets (BRF-07); document single-replica constraint or add Redis adapter before scaling (BRF-08); harden outbox cursor default/overlap guard/metric and fail unknown handlers (BRF-09/10); scope all active roles/orgs, atomic cap reconnect queue, and review SocketAuth logs under P8-05 (BRF-11). Track as TD-16.

---

## OI-13 -- Production logging and sensitive-data exposure findings (P8-05)

| Field | Value |
|---|---|
| Status | **Open** (review complete; remediation not authorized under review-only P8-05) |
| Class | Production logging / sensitive-data exposure / privacy |
| Suggested priority | **Medium** (PLF-01 nginx query/reset token+email logging, PLF-02 mailer PII/body logging); **Low/Medium** (PLF-03 frontend debug console PII/clientSecret); Low rest; Informational PLF-07 |
| Source | P8-05 Production read-only review 2026-12-15 (`P8-05_PRODUCTION_LOGGING_SECURITY_REVIEW_2026-12-15.md`, `/tmp/cz-p8-05/` summaries only) |

### Confirmed facts

- `[CONFIRMED deployed config/source; not observed]` **PLF-01 (Medium):** nginx default combined access log active to Docker stdout (`/var/log/nginx/access.log -> /dev/stdout`; no `access_log` directive/redaction); 4,507 access lines include client IP+UA all lines; 4 query lines only `cz-theme`/`t`; frontend temp-reset flag baked `true`, email in URL `/temporary-reset-password?email=...`, reset link `/reset-password?token=...` (1 h TTL) → any reset flow logs email/token to frontend logs (operator-accessible; Docker json-file 10 MB ×3 rotation).
- `[CONFIRMED source+config; not observed]` **PLF-02 (Medium):** `mailer.service.ts` logs recipient/subject always and full body under default `log` transport; production `MAIL_TRANSPORT=unset`; public `POST /public/contact` calls `sendEmail` directly with PII; 0 mailer lines/contact rows current window; notification email channel currently unused (`user_channel_preferences=0`, default in_app).
- `[CONFIRMED deployed]` **PLF-03 (Low/Medium):** deployed frontend debug console logs booking payloads + `clientSecret`/paymentId and full profile user/form PII (browser console local device only; no server persistence/cross-user; no server secrets; no sourcemaps/.env; no frontend `/run/secrets` mount).
- `[CONFIRMED source+deployed; potential]` **PLF-04 (Low):** backend URL sanitizer only `token`; search query values potentially PII logged verbatim; observed query keys only `cz-theme`/`t`; client IP in backend 2,530 request lines and nginx 4,507 lines (operator-only).
- `[CONFIRMED source; not observed]` **PLF-05 (Low):** raw error-object logging via pino default `err` serializer (`app.log.error(error)`, `request.log.error`, `{err}`); Fastify logger lacks redaction/allowlisted error serializer; root logger redaction 4 paths only; production window 29,734 info/2 warn/0 error; 0 err/stack/headers objects.
- `[CONFIRMED source+deployed; not observed]` **PLF-06 / BRF-11 (Low, still Open):** SocketAuth console userId/role/orgId + err code/message in source and deployed dist (`SocketAuth`=1, `ACCEPT: userId=`=1); 0 SocketAuth lines in current logs (0 socket connections/sessions); not closed.
- `[OBSERVED DB]` **PLF-07 (Informational):** `audit_logs` 996 rows (IP 809, UA 803, before_state 18, after_state 441, email 76 USER.REGISTER, 0 password/hash/token/resetLink; `/admin/audit-logs` auth+`audit.view`); `client_error_reports`/`web_vitals_metrics` 0 rows (ErrorBoundary telemetry unwired; future wiring must sanitize error_message/stack/page_url/user_agent).
- `[CONFIRMED]` **No actual secret value** (password/token/cookie/JWT/API key/HMAC/DB/Redis credential/card PAN) observed in sampled production logs/metrics/frontend config; backend log audit found 0 mailer/SocketAuth/err/stack/header lines; metrics 448 series 0 suspicious labels; MySQL/Redis logs no sensitive patterns; raw logs not exported. Cloudflare/Coolify UI/historical rotated logs NOT RUN. No code/config/schema/secret/queue/session change in P8-05; P8-02 preserved uncommitted/undeployed; production `1546`/`1f00e542`, `/health` 200 at 16:00:57Z. P8-05 review-only DONE; Phase 8 acceptance remains NOT met pending authorized remediation of BRF-01/02/03/05/06 and PLF-01/02 etc.

### Recommendation (`[RECOMMENDATION]`)

Authorize a remediation task: disable or sanitize nginx access logging (`$uri` without args) and move reset token/email out of URL query (PLF-01); remove recipient/subject/body logging from mailer and require explicit production transport (PLF-02); remove/DEV-gate frontend debug logs and strip console in prod build (PLF-03); expand URL query redaction keys or log route templates, document IP logging (PLF-04); configure allowlisted error serializer + extended redaction tests (PLF-05); replace SocketAuth console with structured minimal logs, coordinate BRF-11 closure (PLF-06); document audit retention/access and sanitize client telemetry before enabling (PLF-07). Track as TD-17.

---

## OI-14 -- Accessibility audit findings (P8-06)

| Field | Value |
|---|---|
| Status | **Open** (umbrella: **A11Y6-03 RESOLVED/CLOSED 2026-12-15**; **A11Y6-01, A11Y6-16 & A11Y6-02 RESOLVED/CLOSED 2026-12-16** — A11Y6-02 via owner-confirmed physical mobile pinch-zoom UAT; remaining A11Y6 findings open) |
| Class | Accessibility / WCAG 2.1 A-AA / UX |
| Suggested priority | **Resolved Critical:** A11Y6-03 `/contact` labels closed 2026-12-15 (deployment `1548`). **Resolved High:** A11Y6-01 GSK tab/group-filter contrast and A11Y6-16 pricing featured contrast closed 2026-12-16 (commit `eefb498a`, deployment `1553`); A11Y6-02 pinch-zoom closed 2026-12-16 (source fix + automated checks PASS + owner-confirmed physical mobile pinch-zoom UAT). **Medium** A11Y6-04..12, 15; Low/Info rest |
| Source | P8-06 Production-host audit 2026-12-15 (`P8-06_ACCESSIBILITY_AUDIT_2026-12-15.md`, `/tmp/cz-p8-06/out/`) |

### Confirmed facts

- `[CONFIRMED runtime]` Fresh isolated Production-host audit (deployment `1546` / `1f00e542`): 240 axe scans (Playwright 1.60.0, @axe-core/playwright 4.14.0, axe-core 4.14.1, tags wcag2a/2aa/21a/21aa) on 19 public route instances: 224 PASS / 16 FAIL records. Core 11 public routes ×4 viewports ×light/dark ×en/ar = **176/176 PASS, 0 violations**; GSK `/tournaments/public/10` 8 scans: **4 dark-theme FAIL serious `color-contrast`** selected tab `#ffffff` on `#10b981` **2.53:1** (`PublicTournamentDetailPage.tsx:191-201`); CMS 7 pages 56 scans: `/contact` **8/8 FAIL critical `label`** (file input) + **critical `select-name`** (3 selects countryId/subject/referralSource; `ContactFormBlock.tsx:194-295`), `/sell-with-us` light **4 FAIL serious `color-contrast`** 9 nodes `#64748b` on `#f2faf8` **4.48:1** (`PricingPlansBlock.tsx:112-150`, `index.css:656`) — A11Y6-16.
- `[CONFIRMED runtime+source+deployed]` **A11Y6-02 pinch-zoom blocked:** viewport meta allows zoom (`width=device-width, initial-scale=1.0, viewport-fit=cover`), but runtime synthetic `gesturestart` `defaultPrevented=true` and `main.tsx:15-20` prevents gesturestart/gesturechange/gestureend; `index.css:1041` `body { touch-action: pan-x pan-y; }`; deployed bundle contains gesture markers. Historical P6 A11Y-007 meta fix remains but behavioral pinch-zoom block is still open (recorded fresh; historical evidence not rewritten).
- `[CONFIRMED runtime/source]` **Manual/source A11Y6-04..15:** (plus A11Y6-16 pricing serious contrast above) missing H1 on 5 public routes + skipped heading levels; missing landmarks `/forgot-password`/`/reset-password`/`/temporary-reset-password`/`/tournaments/public*` and no skip link; identical page title all routes; `PasswordInput.tsx:33-35` Show password `tabIndex=-1` keyboard-unreachable; form errors unassociated/unannounced (`Input.tsx:46-49`, `PasswordInput.tsx:51`, `PhoneNumberInput.tsx:57`) + required/autocomplete gaps; `Toast.tsx:46-58` no live region/close label; `Modal.tsx` `a11yDialog` opt-in only 7/101 usages, `BottomNav.tsx:100` More sheet and `AdminLayout.tsx:36-49` drawer lack dialog semantics/focus trap/restore; public non-GSK match card inert focusable `<button>` (`MatchCard.tsx:78-80`); Arabic `lang=ar dir=rtl` works but content mostly/entirely English without `lang="en"` parts (landing 112 Arabic vs 2,011 Latin; tournaments public 0/687); reduced-motion ignored for splash/landing animations; touch targets <24px observations; GSK tabs incomplete ARIA keyboard pattern.
- `[CONFIRMED positive]` 0 overflow at 240 scans + 24/24 reflow 320×640 combos; 0 offscreen/page errors/failed navigations; visible focus indicators on all reached tab stops; all images alt; isolation 48 TCP attempts/0 connected + 0 sensitive env keys; non-GET only `POST /auth/refresh` aborted (0 sent); no login/forms/state change; P6 A11Y-001..006 fixes retained; historical authenticated 13 routes/admin offscreenHits=3/GSK drawer NOT RUN (no authorized session/public GSK matches); screen reader/device UAT NOT RUN.
- `[CONFIRMED]` No code/CSS/config/schema/secret/session/deploy change in P8-06; P8-02 preserved uncommitted/undeployed; production unchanged at 16:53:11Z (`/health` 200, asset `index-BfaG7zsh.js`). P8-06 review-only DONE; Phase 8 acceptance NOT met pending authorized remediation of critical/serious findings plus prior BRF/PLF items.

- `[RESOLVED/CLOSED 2026-12-15]` **A11Y6-03:** `/contact` `ContactFormBlock.tsx` fixed with explicit `htmlFor`/`id` labels for country/subject/message/attachments/referral and `aria-invalid`/`aria-describedby` error association; new `ContactFormBlock.a11y.test.tsx` red 3/3 fail on original/green 9/9 pass fixed + typecheck exit 0 on isolated Production host; commit `bebd4c4c` pushed (`6bae34e8..bebd4c4c`) and deployed by Coolify `1548` (finished `2026-12-15T20:56:04Z`, images `...:bebd4c4c...`, four containers healthy); post-deploy isolated `/contact` 8/8 combinations (en/ar x light/dark x desktop/mobile) HTTP 200, axe 0 violations (0 critical/serious/moderate/minor), 0 `label`/`select-name`, `inputsMissingLabel=0`, all four controls explicit label association + accessible names in rendered accessibility tree (`Country *`/`الدولة *`, `Subject *`, `How did you hear about us? *`, `Attachments (optional)`); smoke 10/10 public routes 200, 0 page/console/asset-HTTP errors; evidence `A11Y6-03_REMEDIATION_2026-12-15.md`. Remaining A11Y6 findings open; Phase 8 acceptance NOT MET.
- `[RESOLVED/CLOSED 2026-12-16]` **A11Y6-01 (High):** commit `eefb498a0b95afb49608c00c9526114ccea7dac6` pushed and deployed via Coolify `1553` (finished `2026-12-16T16:06:45Z`); selected GSK tab and group-filter pills changed from `bg-[var(--color-primary)] text-white` to approved `bg-[var(--color-primary-dark)] text-white` (`PublicTournamentDetailPage.tsx`); isolated Production-host tests red 3 files/4 failed on original -> green 10 files/83 tests + landing 9 files/44 tests + typecheck/build exit 0; post-deploy 8/8 `/tournaments/public/10` (light/dark x en/ar x desktop/mobile) HTTP 200, axe 0 violations; measured selected white on `#15803D` **5.02:1** light / white on `#047857` **5.48:1** dark; unselected `#64748B` on `#FFFFFF` 4.76:1 light / `#CBD5E1` on `#0D1B2A` 11.72:1 dark; focus/hover verified; group-filter same AA token verified by unit test (production dataset has no groups); evidence `A11Y6_HIGH_REMEDIATION_2026-12-16.md` / `COURTZON_RELEASE_PROGRESS.md` section 94; excluded from active count.
- `[RESOLVED/CLOSED 2026-12-16]` **A11Y6-16 (High):** commit `eefb498a` / Coolify deployment `1553`; scoped `--color-text-muted-featured: color-mix(in srgb, var(--color-text) 15%, var(--color-text-muted))` in `:root`, dark `html.dark` aliases standard muted (`--color-text-muted` unchanged), `.cz-landing-pricing-featured` uses scoped token; new `PricingPlansBlock.a11y.test.tsx` 4 tests; post-deploy 8/8 `/sell-with-us` (light/dark x en/ar x desktop/mobile) HTTP 200, axe 0 violations; light 9 muted nodes `#57677C` on `#F2FAF8` **5.48:1** (was 4.48:1), dark unchanged `#CBD5E1` on `#142F37` **9.48:1**; non-featured cards unchanged `#64748B`; evidence `A11Y6_HIGH_REMEDIATION_2026-12-16.md` / progress section 94; excluded from active count.
- `[PARTIALLY VERIFIED / OPEN - High 2026-12-16 — historical; superseded by RESOLVED/CLOSED below]` **A11Y6-02:** source fix committed `eefb498a` and deployed via Coolify `1553`; removed `preventPinchZoom` gesture listeners from `main.tsx` and `body { touch-action: pan-x pan-y }` from `index.css`; new `main.zoom.a11y.test.ts` 3 tests; post-deploy `/`, `/sell-with-us`, `/tournaments/public/10` mobile 390x844: viewport meta permits scaling; synthetic `gesturestart/gesturechange/gestureend` `defaultPrevented=false`, `dispatchReturn=true` (was true/false); computed `html/body/#root` `touch-action=auto`; CDP scale 2 applied; `#root` scroll 0->300/300/160 and `Matches` tab click verified; **physical iOS/Android UAT NOT RUN**, official closure criterion not met; remains active High pending physical mobile UAT.

### Recommendation (`[RECOMMENDATION]`)

- `[RESOLVED/CLOSED 2026-12-16 — owner-confirmed physical mobile UAT]` **A11Y6-02:** all four official closure criteria MET. Code/test/deployment evidence: commit `eefb498a0b95afb49608c00c9526114ccea7dac6`, Coolify deployment `1553` (finished `2026-12-16T16:06:45Z`), final deployment `1554` (`83a08ca9`) same verified assets `index-us-N5TCm.js`/`index-B92tOnJm.css`; JS gesture listeners/`preventPinchZoom` removed; body `touch-action: pan-x pan-y` removed; synthetic gestures `defaultPrevented=false`/`dispatchReturn=true`; computed touch-action `auto`; viewport meta permits scaling; CDP scale 2 applied; `#root` scrolling and tab click verified; `main.zoom.a11y.test.ts` 3 tests and red/green/typecheck/build PASS. **Physical mobile UAT:** owner explicitly confirmed pinch-to-zoom was successfully tested on a real physical mobile phone on 2026-12-16; recorded as owner-confirmed UAT distinct from independently captured technical evidence; phone model, OS/browser/version, timestamp, screenshots, recordings, device logs and additional scenarios were not supplied and are not invented. A11Y6-02 excluded from active count; evidence `A11Y6_HIGH_REMEDIATION_2026-12-16.md` section 10 / progress section 95.

A11Y6-03 (`/contact` label/select associations) is RESOLVED/CLOSED 2026-12-15 (commit `bebd4c4c`, Coolify deployment `1548`, 8/8 axe/accessibility-tree PASS). A11Y6-01 (GSK selected tab/group filter contrast) and A11Y6-16 (`/sell-with-us` featured pricing contrast) are RESOLVED/CLOSED 2026-12-16 (commit `eefb498a`, Coolify deployment `1553`, axe 0 8/8 each; contrast 5.02/5.48 and 5.48/9.48). A11Y6-02 (pinch-zoom access) is RESOLVED/CLOSED 2026-12-16 (commit `eefb498a`, Coolify deployment `1553`; automated checks PASS + owner-confirmed successful physical mobile phone pinch-to-zoom UAT; no device details invented). Remaining accessibility remediation follow-up: form error/required/autocomplete + password toggle keyboard + heading/landmark/title + Toast/Modal/drawer semantics + inert match card + Arabic content/language parts + reduced motion + touch targets + GSK tabs. Verify with isolated axe (240-scan matrix), manual keyboard/DOM, screen reader/device UAT; update A11Y-007 closure only with new evidence. Track as TD-18.

---

## OI-15 -- Responsive behavior findings (P8-07)

| Field | Value |
|---|---|
| Status | **Open** (review complete; remediation not authorized under review-only P8-07) |
| Class | Responsive / layout / mobile UX / RTL |
| Suggested priority | **Low/Medium** RSP-02 320 px registration stepper, RSP-03 320 px landing hero stat clip; **Low** RSP-01 English landing header clip at 768–769 px, RSP-04 14 px form controls iOS focus-zoom risk (device UAT NOT RUN), RSP-05 `/sell-with-us` Arabic RTL step connectors off-grid |
| Source | P8-07 Production-host responsive review 2026-12-15 (`P8-07_RESPONSIVE_BEHAVIOR_REVIEW_2026-12-15.md`, `/tmp/cz-p8-07/out/`) |

### Confirmed facts

- `[CONFIRMED runtime]` Fresh isolated Production-host review (deployment `1546` / `1f00e542`, asset `index-BfaG7zsh.js`): **456 combinations** (19 public routes × 6 viewports 320×640 DSF2 / 390×844 DSF3 / 768×1024 DSF2 / 1024×768 DSF2 / 1366×768 DSF1 / 1440×900 DSF1 × light/dark × en/ar); 33 cold-load/splash-captured records revalidated 33/33 clean; all 456 HTTP 200 after revalidation; 0 page errors, 0 locale/dir mismatch, 0 clipped-hard/ellipsis, 0 image overflow/distortion; **410/456 layout clean**, **46/456** with confirmed responsive defect. Isolation 48 TCP attempts/0 connected + 0 sensitive env keys; non-GET only `POST /auth/refresh` aborted (0 sent); `maps.google.com` blocked 115 scans; no login/forms/state change.
- `[CONFIRMED runtime+source]` **RSP-01 (Low):** English landing header `Get Started` CTA right edge 770 px at 768 viewport (`#root.scrollWidth=770`, some scans 772 = 4 px; 769 overflow 1 px; fits at ≥770) on 13 LandingLayout routes × en × light/dark = 26 combos; clipped by `#root overflow-x:hidden`; Arabic fits. Source `LandingLayout.tsx:95,109,133`.
- `[CONFIRMED runtime+source]` **RSP-02 (Low/Medium):** `/register/organization` and `/register/seller` 5-step indicator overflows 16 px beyond 320 px viewport (container 288 px, content 320 px; last circle x=304..336 en / x=-16..16 ar; `#root.scrollWidth=336`; 8 combos). Player 3-step fits; no page overflow at 340+; fits column at 352. Source `OrganizationRegisterPage.tsx:234-243`, `SellerRegisterPage.tsx:243-252`.
- `[CONFIRMED runtime+source]` **RSP-03 (Low/Medium):** `/` hero stat `10,000+` (151 px) overflows 132 px cell in 2-column hero stats grid at 320 px; clipped 3 px (en x=172..323; ar x=-3..148); `#root.scrollWidth=323`; grid scrollWidth 307 vs 288; 4 combos (en/ar light/dark). Source `StatsBlock.tsx:11-15`, `index.css:609,461`.
- `[CONFIRMED source+computed; iOS behavior NOT RUN]` **RSP-04 (Low):** public form controls compute 14 px (`--form-control-font-size: 14px` `index.css:64`, `.cz-form-control` `index.css:307`) at all viewports; below 16 px iOS Safari focus auto-zoom threshold; actual iOS behavior NOT RUN; related to but distinct from A11Y6-02 pinch-zoom block.
- `[CONFIRMED runtime+source]` **RSP-05 (Low):** `/sell-with-us` Arabic RTL steps connectors (physical `left`/`right`, `StepsBlock.tsx:25-26`) draw away from next step and 141 px beyond grid right; clipped off-screen at 768 (x=664..856) and 1024 (x=851..1101), misaligned at 1366/1440; 8 combos (ar × light/dark × 4 md+ viewports); English LTR works. Related A11Y6-12 but distinct geometry root cause.
- `[CONFIRMED positive]` Breakpoint transition exact 767→768; mobile menu opens/fits/closes at 390/320 en/ar light/dark (8 links, 0 offscreen); sticky header top 0..65 after `#root.scrollTop=500`, footer reaches bottom, no visible fixed overlay; long pages `/terms` 8,233 px `/privacy` 2,921 `/contact` 3,840 `/faq` 1,287/2,718 at 320 clean horizontal; phone landscape 844×390 8 checks clean; pricing scale within viewport; password overlap intentional 44×44 (96 records; `PasswordInput.tsx:26,36`).
- `[CONFIRMED]` No code/CSS/config/schema/secret/session/deploy change in P8-07; P8-02 preserved uncommitted/undeployed; production unchanged at 17:38:02Z (`/health` 200, asset `index-BfaG7zsh.js`); own `cz-p8-07-*` containers removed; authenticated 13 routes/admin/GSK drawer runtime/physical device/iOS auto-zoom/WebKit/forms/error-loading-empty states/external map content NOT RUN/BLOCKED; P8-07 review-only DONE; Phase 8 acceptance NOT met (RSP + prior critical/serious findings open).

### Recommendation (`[RECOMMENDATION]`)

Authorize a responsive remediation follow-up: fix 320 px registration stepper (allow wrap/compact connectors) and hero stat clipping (responsive stat font/grid), fix English header at 768–769 px (compact nav/gaps or raise md breakpoint), set ≥16 px form-control font on mobile and verify on physical iPhone UAT, and use logical/RTL positioning in `StepsBlock`. Add regression checks measuring `#root.scrollWidth` at 320/768/769/1024 en/ar light/dark on affected routes; re-run public responsive matrix after deploy. Track as TD-19.

---

## OI-16 -- Error, loading and empty-state findings (P8-08)

| Field | Value |
|---|---|
| Status | **Open** (review complete; remediation not authorized under review-only P8-08) |
| Class | Error / loading / empty states / UX / accessibility / localization |
| Suggested priority | **Medium** ELM-02 CMS fetch failure shown as 404 no Retry, ELM-03 ignored query errors → false empty/zero states (source-reviewed; protected runtime NOT RUN); **Low/Medium** ELM-01 malformed tournament ID infinite spinner, ELM-04 raw error detail exposure, ELM-05 missing accessible loading/error status semantics, ELM-06 GSK Qualification unresolved placeholders; **Low** ELM-07 GSK public Groups organizer-only copy + non-GSK standings omitted, ELM-08 LegalConsent modal no Retry (source-reviewed) |
| Source | P8-08 Production-host review 2026-12-15 (`P8-08_ERROR_LOADING_EMPTY_STATES_REVIEW_2026-12-15.md`, `/tmp/cz-p8-08/out/`) |

### Confirmed facts

- `[CONFIRMED runtime]` Fresh isolated Production-host review (deployment `1546` / `1f00e542`, asset `index-BfaG7zsh.js`): **64 natural records** (8 public routes/scenarios × 390×844 DSF3 / 1440×900 × light/dark × en/ar) all HTTP 200 shell, **0 page errors**, **0 body overflow**; natural API 404s observed for `/public/tournaments/999999999` and `/public/pages/nonexistent-public-route-xyz`; GSK 6 tabs ×8 combos; client-side interception delays/synthetic-500 (no server errors/mutations) observed loading + error + Retry recovery (list 258→1152, detail 55→500). Isolation 48 TCP attempts/0 connected + 5 env keys/0 sensitive; non-GET only `POST /auth/refresh` aborted (0 sent); blocked hosts `[]`; no login/forms/state/record/DB/Redis/Paymob changes.
- `[CONFIRMED runtime+source]` **ELM-01 (Low/Medium):** `/tournaments/public/not-a-number` 8/8 combos infinite spinner (root textLen 0, 1 spinner, 0 buttons/links, 0 alert/status/live); `PublicTournamentDetailPage.tsx:47-50` `if (isLoading || !Number.isFinite(tid)) return Spinner`.
- `[CONFIRMED runtime simulation + source]` **ELM-02 (Medium):** client-side 500 on `/public/pages/about` renders `404 Page not found Go Home` + full landing layout (textLen 289/388), identical to real missing CMS slug 404 (textLen 289, byte-identical PNG), no Retry; `LandingPage.tsx:47-58,77-85` catch maps all failures to `'Page not found'`.
- `[CONFIRMED source-reviewed]` **ELM-03 (Medium):** many admin/org/public queries ignore `isError` → false empty/zero states with no retry; `AdminDataErrorState` used 3 admin surfaces (`AdminDashboard.tsx:44`, `OrdersPage.tsx:45`, `BookingsTable.tsx:181`) + `FinanceDashboardPage.tsx:64-73` custom; confirmed examples `OrganisationListPage.tsx:56,70,329`, `AuditLogPage.tsx:29,34,61-62`, `AcademyListPage.tsx:6,8,31`, `UserListPage.tsx:68,95,215`, `ProductsPage.tsx:18,43,72`, `AccountingDashboardPage.tsx:31,40-45,51-55`, `ContactFormBlock.tsx:53,67,229,297`; heuristic 90/266 files using `useQuery` lacked recognized error marker (upper-bound; 6 samples manually confirmed). Protected runtime NOT RUN.
- `[CONFIRMED runtime+source]` **ELM-04 (Low/Medium):** PublicTournamentsPage synthetic 500 displays `(Request failed with status code 500)` (`PublicTournamentsPage.tsx:33-34`); `ErrorBoundary.tsx:40` renders raw `error.message`, reset-only Try Again, no role alert; `LandingPage.tsx:129` JSON.parse risk.
- `[CONFIRMED runtime+source]` **ELM-05 (Low/Medium):** public spinners lack role/aria-label/aria-busy; public error/404/empty states and 64 natural records `alertCount=0`/`live=[]`/`status=0`; source `Spinner.tsx:12-24`, `PageLoader` `App.tsx:329-334`, `LegalConsent.tsx:103-110`; P8-06 explicitly deferred loading/error states (existing A11Y6-08/09 preserved, not duplicated).
- `[CONFIRMED runtime+source]` **ELM-06 (Low/Medium):** GSK Qualification tab 8/8 combos shows literal `Top {2} per group{} · ordering: {rank}`; `GskCompetitionViews.tsx:149,272` double-brace default vs `i18n/index.ts:105` single-brace replacement; generated defaults double-brace keys `tournaments.hub.gsk.qualRuleText` and latent `financial_position.open_entitlements`.
- `[CONFIRMED runtime+source]` **ELM-07 (Low):** GSK Groups public empty copy tells anonymous viewers “Generate groups from the competition actions.” (no public control; `GskCompetitionViews.tsx:24-26`, `PublicTournamentDetailPage.tsx:249`) in 8/8 combos; non-GSK `/tournaments/public/26` renders Details/Venue/Bracket but omits Standings section with no empty message (`PublicTournamentDetailPage.tsx:326`); GSK Matches/Knockout/Standings copy clear.
- `[CONFIRMED source; runtime NOT RUN]` **ELM-08 (Low):** `LegalConsent.tsx:24-31,103-130` loading spinner no status; failure message “Unable to load this document right now. Please try again later.” with no Retry control; runtime NOT RUN (component on later registration step; step 1 openCount 0; form progression prohibited).
- `[CONFIRMED positive]` Public list/detail Retry recovers after client-side 500; natural 404 detail terminal no retry loop + back link; NotFoundPage clear 404 + Back to Home; AdminDataErrorState role=alert/no backend echo + MatchErrorState + retryUnlessNotFound + source tests; root/AppContent/layout ErrorBoundaries exist; 64/64 runtime records 0 page errors/0 body overflow; 0 blocked hosts/other writes.
- `[CONFIRMED]` No application/CSS/config/schema/secret/session/DB/Redis/record/deploy change in P8-08; P8-02 preserved uncommitted/undeployed; production unchanged at `18:09:23Z` (backend internal `/health` 200 JSON, 4 containers healthy, asset `index-BfaG7zsh.js`); own `cz-p8-08-*` containers removed. P8-08 review-only DONE; Phase 8 acceptance NOT met (ELM + prior critical/serious findings open).

### Recommendation (`[RECOMMENDATION]`)

Authorize an error/loading/empty-state remediation follow-up: fix non-finite tournament ID to render an explicit unavailable state with back link; differentiate CMS 404 vs network/5xx with Retry/Home and role=alert; standardize query error handling across admin/org/public data views using `AdminDataErrorState`-style surface (never map error→empty/zero, add error/retry tests); remove raw error.message from user UI and harden ErrorBoundary fallback (localized message, recovery actions, reporting); add accessible status/alert/live/aria-busy semantics to `Spinner`/`PageLoader`/public async states; fix GSK double-brace i18n placeholders and add interpolation tests; add public-specific Groups pending copy and non-GSK standings empty state; add LegalConsent error Retry + status semantics. Re-run isolated runtime matrix (natural + client-side failure/retry), protected UAT after authorized login, and record under TD-20.

---

## P8-09 Consolidated Traceability, Severity and Priority View (2026-12-15)

**Authority:** P8-09 (`COURTZON_RELEASE_READINESS_PLAN.md` Phase 8 — *"Record remaining technical debt with severity and rationale."*). This section consolidates status and traceability in the existing issue register; it does not create a parallel tracker, delete IDs, close findings, or rewrite prior evidence. Detailed 14-field active inventory is recorded in `TECHNICAL_DEBT.md` **P8-09 Consolidated Active Debt Inventory**.

### P8-09 totals (canonical active items counted once)

| Severity band | Count |
|---|---:|
| Critical | 0 |
| High | 0 |
| Medium | 36 |
| Low | 30 |
| Informational | 1 |
| **Total canonical active items** | **67** |

- **P8-10/A11Y6-03/BRF-01/A11Y6-01/A11Y6-16/A11Y6-02/OI-05/OI-09 updates:** TD-13 was **resolved** by the owner-authorized P8-02 release (commit `6bae34e8`, Coolify deployment `1547`, P8-10 sections 17-18/22); **A11Y6-03 was resolved/closed** by the owner-authorized remediation release (commit `bebd4c4c`, Coolify deployment `1548`, `A11Y6-03_REMEDIATION_2026-12-15.md`); **BRF-01 was formally closed (RESOLVED/CLOSED) 2026-12-16** by explicit owner authorization after all three TD-16 closure criteria were MET (tests exclusion/dedup historical; live >=2 natural hourly cycles flat counts reconciled in `COURTZON_RELEASE_PROGRESS.md` §92; owner-approved backlog plan Alternative A — Retain All with historical backlog unchanged); all resolved inventory rows (P8-09 and subsequent) are preserved as resolved historical records and excluded from active count. **A11Y6-01, A11Y6-16, and A11Y6-02** were resolved/closed 2026-12-16 (A11Y6-01/16: commit `eefb498a`, Coolify deployment `1553`, axe 0 8/8 each, contrast 5.02/5.48 and 5.48/9.48; A11Y6-02: source fix/automated checks commit `eefb498a`/deployment `1553` + owner-confirmed successful physical mobile pinch-zoom UAT, report section 10 / progress section 95). P8-09 snapshot totaled **79** active items (Critical 1/High 7); P8-10/A11Y6-03 snapshot 77; A11Y6-01/16 closure 74; A11Y6-02 closure 73; **OI-05 resolved/closed 2026-12-16** in commit `4c245d87`, Coolify deployment `1556` (immutable predeploy tags + retention window + runbook + isolated drill PASS; `OI-05_REMEDIATION_2026-12-16.md` / progress section 96); **OI-09 resolved/closed 2026-12-16** (owner decision option B / Amendment A1-R1 disposable isolated integration database; implementation commit `57363664`, Coolify deployment `1558`; guards/tests/isolated 4-file 36-test run PASS; `OI-09_REMEDIATION_2026-12-16.md` / progress section 97); **PLF-01, PLF-03, ELM-01 and ELM-06 were resolved/closed 2026-12-16** in implementation commit `089c14fad125ec2d8c6403d4cc77f2325c2341b7` / Coolify deployment `1560` (UUID `ghzm4iw4c3edzbunc9ejly8e`, finished `2026-12-16T21:12:41Z`; isolated tests/builds + post-deploy verification PASS; `P8_MEDIUM_REMEDIATION_2026-12-16.md` / progress section 98); **current active count is 67** (**Critical 0**; High **0**; Medium 36; Low 30; Informational 1). Phase 8 acceptance is **MET / DONE 2026-12-16** per `PHASE_8_ACCEPTANCE_REVIEW_2026-12-16.md` / progress section 99. P8-02 main optimization is Production-verified in deployment `1547`; residual TD-14 components and all other findings remain active.
- **Family counts (canonical):** Legacy TD/OI **10 active** (TD-13 resolved/excluded; OI-05 resolved/closed 2026-12-16; OI-09 resolved/closed 2026-12-16 and excluded; P8-09 snapshot 13); P8-01/P8-02/TD-14 components **7**; QPF **13**; BRF **10 active** (BRF-01 resolved/closed 2026-12-16 and excluded; P8-09 snapshot 11); PLF canonical **4 active** (PLF-02, PLF-04, PLF-05, PLF-07; PLF-01/PLF-03 resolved/closed 2026-12-16; PLF-06 counted under BRF-11 logging facet); A11Y6 **12 active** (A11Y6-03 resolved 2026-12-15; A11Y6-01, A11Y6-16 & A11Y6-02 resolved 2026-12-16; P8-09 snapshot 16); RSP **5**; ELM **6 active** (ELM-01/ELM-06 resolved/closed 2026-12-16; P8-09 snapshot 8).
- **Evidence classification (primary per item):** Runtime-observed **44**, Source-reviewed **22**, Historical **13**. Runtime NOT RUN/BLOCKED conditions remain explicit in each item's dependencies/explanation; protected/admin runtime and physical-device/screen-reader UAT are not claimed.
- **Severity changes:** **NONE (0).** No item was downgraded, upgraded, closed, or silently rewritten by P8-09. Composite labels (`Medium/Low`, `Low/Medium`, `Medium-High`, `Low/Informational`, `Serious`) are preserved verbatim in item Severity; for summary bands, composite labels are counted in the **higher** named band (conservative, no downgrade), `Serious` mapped to High band, and `Low/Informational` counted Low (higher). Informational-only item is PLF-07. Legacy TD-02/TD-09/TD-10/TD-11/TD-04 labels are preserved in the alias table, not altered.
- **P8-02 release status (P8-10 update):** the ten P8-02 frontend files were committed as `6bae34e8`, pushed, and deployed by Coolify deployment `1547`; Production now serves `assets/index-BcObE2m1.js` / `i18n-bhSB8_NB.js`; P8-02 in-scope bundle/code-splitting improvements are Production-verified (initial JS -44.16%, combined -41.11%, entry -42.19%, i18n -66.31%, initial HTTP transfer -34.30%, browser JS transfer -29.17%). TD-14 residual components (P8-01-F1/F3/F5/F2-residual, OI-10, P8-02-T1/T2) remain active/open; all other findings remain open. Historical P8-09 pre-release statement above is superseded only for this release status.

### Duplicate / overlap relationships (preserved, not merged or deleted)

| Relationship | Relationship type / explanation | Canonical preservation / disposition |
|---|---|---|
| BRF-11 ↔ PLF-06 | **Identical defect facet (duplicate re-verification):** SocketAuth console.log userId/role/orgId + err code/message. BRF-11 is broader (also room scope/reconnect queue); PLF-06 is the P8-05 logging re-verification of the same SocketAuth logging facet. | Canonical counted item: **BRF-11** (logging facet included). PLF-06 preserved as alias/cross-reference, remains Open; not counted twice; neither closed/merged. |
| A11Y6-01 ↔ tournament contrast observations | **Identical root cause within same component:** selected tab and group filter pills both use bg-[var(--color-primary)] text-white with #10b981 2.53:1; group filter lines 217/227 included in A11Y6-01 scope. A11Y6-16 /sell-with-us pricing contrast is **related contrast theme**, different component/background/token context, not identical. | A11Y6-01 resolved/closed 2026-12-16 (deployment `1553`); A11Y6-16 also resolved/closed 2026-12-16 (deployment `1553`); historical rows preserved. |
| A11Y6-02 ↔ RSP-04 | **Related shared mobile-zoom impact, distinct root causes:** A11Y6-02 = JS gesture preventDefault + body touch-action blocking pinch zoom; RSP-04 = 14px form-control font-size below 16px iOS focus-auto-zoom threshold. Neither proven identical; RSP-04 iOS behavior NOT RUN. | A11Y6-02 resolved/closed 2026-12-16 (commit `eefb498a`, Coolify `1553`; automated checks PASS + owner-confirmed successful physical mobile pinch-zoom UAT; report section 10 / progress section 95); RSP-04 remains Open (iOS behavior NOT RUN); still distinct defects and counted separately; remediation must not assume fixing one closes the other; RSP-04 requires physical iPhone/Safari UAT. |
| A11Y6-03 ↔ ELM-05 | **Related accessibility/forms-state component overlap, distinct defects:** A11Y6-03 = critical unlabeled controls on /contact (labels/select-name); ELM-05 = general lack of loading/error status/live/alert/busy semantics across public async states. | A11Y6-03 resolved/closed 2026-12-15 (deployment `1548`); ELM-05 remains Open/counted separately; fixing labels did not add async live regions; cross-referenced. |
| A11Y6-08 ↔ ELM-05; A11Y6-09 ↔ ELM-05 | **Related accessibility/status-message theme, distinct components/states:** A11Y6-08 form validation attributes/errors; A11Y6-09 Toast live region/close name; ELM-05 async loading/error spinner/card semantics. | All preserved/Open, not merged; P8-06 explicitly deferred loading/error states to P8-08. |
| A11Y6-12 ↔ RSP-05 / ELM-06 / ELM-07 | **Related Arabic/RTL/i18n area, distinct root causes:** A11Y6-12 untranslated English content/language tags; RSP-05 physical CSS RTL connector geometry; ELM-06 double-brace placeholder formatting; ELM-07 public empty copy semantics. | All preserved/Open, counted separately; cross-referenced. |
| QPF-03/QPF-04 ↔ BRF-01 | **Related data-scale interaction, distinct root causes:** BRF-01 digest feedback loop continuously grew notifications/audit/delivery; QPF-03/QPF-04 missing created_at indexes still cause full scans on 78k tables independently. | BRF-01 **RESOLVED/CLOSED 2026-12-16** (Alternative A Retain All preserves historical backlog data); QPF-03/QPF-04 remain Open/counted separately; BRF-01 fix reduces future growth but does not replace index/pagination work; cross-referenced. |
| QPF-13 ↔ BRF-03 ↔ TD-12 | **Related observability theme, distinct scopes/components:** QPF-13 DB query telemetry; BRF-03 queue/worker/outbox/socket metrics-alerts; TD-12 startup/log noise classification. | All Open/counted separately; not identical; shared ops observability owner. |
| TD/OI legacy mirrored pairs (TD-01/02/03/04/05/07/08/09/10/11 and OI-01/02/03/04/05/06/09) | **Identical / overlap / subset relationships** documented in alias mapping above; no history deleted. | Canonical IDs counted once; all original TD/OI IDs, evidence and historical statuses preserved; severity labels preserved (composite legacy labels included as recorded). |
| TD-14 components and P8-02 release | **Container relationship, not duplicate findings:** TD-14 umbrella contains P8-01-F1/F3/F5/F2-residual, OI-10, P8-02-T1/T2; P8-01-F2 main initial-JS/i18n reduction was released in commit `6bae34e8` / Coolify deployment `1547` and Production-verified by P8-10; P8-01-F4 fixed/superseded. | 7 active component items counted under TD-14 container; P8-02 main optimization is Production-verified/excluded historical; TD-14 residual components remain active/open. |

### Legacy/new ID alias and traceability mapping (all records accounted for)

| Existing ID | Area | Original severity / priority preserved | Canonical counted ID | Relationship / traceability note | Evidence class |
|---|---|---|---|---|---|
| TD-01 | Backend notifications | Medium | TD-01 (canonical) | Related to OI-01 (not identical: dispatch classification vs residue/policy). | Historical |
| TD-02 | Data integrity / referential | Medium-High (legacy label preserved) | OI-01 (policy facet) | Overlapping/duplicate policy decision: booking-user referential policy DEFER / RM-BK-01; TD-02 preserved as debt rationale. | Historical |
| TD-03 | Test cleanup / governance | High | OI-09 (governance) + TD-03 remediation record | Overlap for residual database-choice governance; cleanup-script sub-items remediated P7-02 (not active); residual governance resolved 2026-12-16 via owner option B + OI-09 closure (disposable isolated integration DB / Amendment A1-R1). | Historical |
| TD-04 | Startup template sync | Low-Medium (legacy label preserved) | OI-02 | Identical underlying behavior (startup template refresh write amplification); canonical OI-02. | Historical |
| TD-05 | Migration history | Medium | OI-04 | Identical underlying defect (legacy hashes/orphan/duplicate rows); canonical OI-04. | Historical |
| TD-06 | Migration runner safety | Medium | TD-06 (canonical) | Unique tooling safety debt; related OI-05/TD-08 and OI-03/TD-05; preserved. | Historical |
| TD-07 | Build provenance | Low | OI-06 | Identical underlying defect (gitCommit unknown); canonical OI-06. | Historical |
| TD-08 | Rollback image retention | High | OI-05 | Identical underlying defect (immutable rollback retention); canonical OI-05. | Historical |
| TD-09 | Test determinism (fixed clocks) | Medium | OI-03 (subset) | Same root cause as 4 calendar-dependent failures in OI-03; not separately counted; preserved. | Historical |
| TD-10 | Proxy contract tests | Low-Medium (legacy label preserved) | OI-03 (subset) | Same root cause as 2 proxy-contract failures in OI-03; not separately counted; preserved. | Historical |
| TD-11 | Static migration validation | Low-Medium (legacy label preserved) | OI-03 (subset) | Same root cause as 1 static-validation failure in OI-03; not separately counted; preserved. | Historical |
| TD-12 | Observability/alert noise | Medium | TD-12 (canonical) | Related to OI-01/TD-01, OI-02/TD-04, OI-07, OI-08 and BRF-03 (shared observability component, different root causes). | Historical |
| TD-13 | Uncommitted working-tree dependence | High | TD-13 (resolved 2026-12-15; historical) | Unique reproducibility debt; no duplicate; **resolved by P8-10 owner-authorized P8-02 release: commit `6bae34e8` pushed, Coolify deployment `1547` built/deployed images tagged `...:6bae34e8...` from that commit, four containers healthy; closure criteria met**. Historical row preserved; excluded from active count. | Historical |
| TD-14 | Frontend asset/compression/fonts/i18n/lint | Medium (umbrella) | P8-01-F1/F3/F5/F2-residual + OI-10 + P8-02-T1/T2 | Container for 7 active component items; P8-02 in-scope main bundle optimization is local/uncommitted/unpublished and not Production behavior; P8-01-F4 fixed/historical excluded. | Runtime-observed (components) |
| TD-15 | Query performance | Medium (umbrella) | QPF-01..13 / OI-11 | Container only; findings counted individually. | Runtime-observed/Source-reviewed |
| TD-16 | Background jobs/realtime | High/Medium/Low (umbrella) | BRF-01..11 / OI-12 | Container only; findings counted individually. | Runtime-observed/Source-reviewed |
| TD-17 | Production logging/PII | Medium..Informational (umbrella) | PLF-01..05, PLF-07 / OI-13; PLF-06 alias of BRF-11 | Container only; PLF-06 is identical logging facet of BRF-11 (not counted twice; preserved); findings counted individually. | Runtime-observed/Source-reviewed |
| TD-18 | Accessibility | Critical..Low (umbrella) | A11Y6-01..16 / OI-14 | Container only; findings counted individually. | Runtime-observed/Source-reviewed |
| TD-19 | Responsive behavior | Low/Medium/Low (umbrella) | RSP-01..05 / OI-15 | Container only; findings counted individually. | Runtime-observed |
| TD-20 | Error/loading/empty states | Medium..Low (umbrella) | ELM-01..08 / OI-16 | Container only; findings counted individually. | Runtime-observed/Source-reviewed |
| OI-01 | Orphan refs/policy | Medium | OI-01 (canonical) | Related TD-01 (dispatch), TD-02 (policy overlap), TD-03 (cleanup); local residue owner-accepted, policy deferred (PARTIALLY VERIFIED). | Historical |
| OI-02 | Template refresh | Low | OI-02 (canonical) | Identical TD-04; not separately duplicated. | Historical |
| OI-03 | Backend unit failures | Medium | OI-03 (canonical) | Umbrella for 6 suites; TD-09/TD-10/TD-11 are subsets/root-cause details; not separately counted. | Historical |
| OI-04 | Migration history | Medium | OI-04 (canonical) | Identical TD-05; not separately duplicated. | Historical |
| OI-05 | Rollback retention | High | OI-05 (canonical) | Identical TD-08; not separately duplicated. Resolved/Closed 2026-12-16 (commit `4c245d87` / Coolify deployment `1556`; immutable rollback tags/retention/runbook + isolated drill PASS; `OI-05_REMEDIATION_2026-12-16.md`). | Historical |
| OI-06 | Build provenance | Low | OI-06 (canonical) | Identical TD-07; not separately duplicated. | Historical |
| OI-07 | Startup validator list | Low | OI-07 (canonical) | Related TD-12 shared log-noise umbrella; specific stale list distinct. | Historical |
| OI-08 | CLI deprecation warnings | Low | OI-08 (canonical) | Related TD-12 shared log-noise umbrella; cosmetic specific item distinct. | Historical |
| OI-09 | Integration test governance | High | OI-09 (canonical) | Overlaps TD-03 residual governance; cleanup-script remediation P7-02 recorded in TD-03. Resolved/Closed 2026-12-16 (owner option B / Amendment A1-R1 disposable isolated integration DB; commit `57363664` / Coolify `1558`; guards + 4-file/36-test isolated run PASS; `OI-09_REMEDIATION_2026-12-16.md`). | Historical |
| OI-10 | Lint baseline drift | Medium | OI-10 (component under TD-14) | Counted once as component of TD-14; preserved. | Runtime-observed |
| OI-11 | Query performance findings | Medium | Container for QPF-01..13 | No separate finding count; findings counted individually. | Runtime-observed/Source-reviewed |
| OI-12 | Background/realtime findings | High..Low | Container for BRF-01..11 | No separate finding count; findings counted individually. | Runtime-observed/Source-reviewed |
| OI-13 | Logging/PII findings | Medium..Informational | Container for PLF-01..05/07; PLF-06 alias BRF-11 | No separate finding count; PLF-06 preserved as alias of BRF-11. | Runtime-observed/Source-reviewed |
| OI-14 | Accessibility findings | Critical..Low | Container for A11Y6-01..16 | No separate finding count; findings counted individually. | Runtime-observed/Source-reviewed |
| OI-15 | Responsive findings | Low/Medium/Low | Container for RSP-01..05 | No separate finding count; findings counted individually. | Runtime-observed |
| OI-16 | Error/loading/empty findings | Medium..Low | Container for ELM-01..08 | No separate finding count; findings counted individually. | Runtime-observed/Source-reviewed |

### Historical / closed / excluded items (preserved in prior records)

- **A11Y-001** (historical P6 login select-name fixed) and **A11Y-002..006** (historical contrast/link fixes retained, fresh 176 core scans 0 violations): **Historical fixed — not active**; historical records not rewritten.
- **A11Y-007** (historical viewport meta zoom): meta fix remains valid, but behavioral pinch-zoom block is active under **A11Y6-02**; historical record not rewritten.
- **P8-01-F4** (stale P8-01 progress entry): **Fixed/superseded** in P8-01 docs; excluded from active count; historical note preserved.
- **P8-01-F2 main initial-JS/i18n chunk reduction:** implemented in P8-02 commit `6bae34e8`, deployed via Coolify `1547`, and **Production-verified by P8-10** (initial JS 1,365,712 -> 762,651 B raw -44.16%, i18n 440,568 -> 148,437 B -66.31%, entry 720,310 -> 416,447 B -42.19%); **resolved/excluded from active open debt**; residual runtime translation fetch remains active under P8-01-F2-residual.
- **TD-13 (uncommitted working-tree dependence):** **resolved 2026-12-15 by P8-10** - ten reviewed P8-02 files committed `6bae34e8`, pushed `origin/fix/courtzon-live-phase1`, official Coolify webhook deployment `1547` built/deployed images tagged `...:6bae34e8...` from that commit; all four Production containers healthy; working-tree/no-reset policy documented; unrelated docs/e2e changes remain local and are not Docker build inputs. Preserved as resolved historical record; excluded from active count (78 active).
- **A11Y6-03** (Critical `/contact` unlabeled controls): **Resolved/Closed 2026-12-15** - commit `bebd4c4c` deployed via Coolify `1548`; regression red/green + typecheck on isolated Production host; post-deploy 8/8 `/contact` axe 0 violations + explicit labels + accessible names in rendered tree; evidence `A11Y6-03_REMEDIATION_2026-12-15.md`; excluded from active count (77 active), historical P8-06 audit row preserved.
- **BRF-01** (High hourly digest feedback loop): **Resolved/Closed 2026-12-16** - owner-authorized formal closure; all three TD-16 closure criteria MET: tests exclusion/dedup (historical green 5 files/27 tests + backend typecheck exit 0), live >=2 natural hourly cycles with zero new `system:digest` rows and flat unread/delivery counts (evidence `COURTZON_RELEASE_PROGRESS.md` §92; raw JSON image-digest attribution limitation disclosed), owner-approved backlog plan **Alternative A — Retain All** (historical backlog and all associated records retained unchanged; no cleanup/writes); formal closure record `COURTZON_RELEASE_PROGRESS.md` §93 and `BRF-01_REMEDIATION_2026-12-15.md` §11; excluded from active count (**76 active**; High 5); historical evidence preserved.
- **A11Y6-01** (High GSK selected tab / group filter contrast): **Resolved/Closed 2026-12-16** - commit `eefb498a`, Coolify deployment `1553`; selected tab and group-filter pills use approved `--color-primary-dark` (white on `#15803D` 5.02:1 light / `#047857` 5.48:1 dark); post-deploy 8/8 axe 0 violations; evidence `A11Y6_HIGH_REMEDIATION_2026-12-16.md`; excluded from active count (74 active at that step; after A11Y6-02 closure 73 active / High 2); historical P8-06 audit row preserved.
- **A11Y6-16** (High `/sell-with-us` featured pricing contrast): **Resolved/Closed 2026-12-16** - commit `eefb498a`, Coolify deployment `1553`; scoped `--color-text-muted-featured` light 5.48:1 (was 4.48:1), dark unchanged 9.48:1; post-deploy 8/8 axe 0 violations; evidence `A11Y6_HIGH_REMEDIATION_2026-12-16.md`; excluded from active count; historical P8-06 audit row preserved.
- **A11Y6-02** (High pinch-zoom block): **Resolved/Closed 2026-12-16 (owner-confirmed physical mobile UAT)** - source fix commit `eefb498a` / Coolify deployment `1553` removed JS gesture listeners and body touch-action suppression; automated synthetic gesture (`defaultPrevented=false`), computed touch-action `auto`, browser scale 2, `#root` scrolling and tab interaction PASS; owner explicitly confirmed pinch-to-zoom was successfully tested on a real physical mobile phone on 2026-12-16 (owner-confirmed UAT; no phone model/OS/browser/timestamp/screenshots/recordings/logs supplied or invented); final deployment `1554` (`83a08ca9`) carries same verified assets; excluded from active count (73 active; High 2); prior partial lifecycle preserved in report section 10 / progress section 95.
- **OI-05** (High rollback image retention): **Resolved/Closed 2026-12-16** - implementation commit `4c245d87`, Coolify deployment `1556`; immutable `predeploy-<UTC>-<sha12>` tags + manifest, documented current+2 retention window, host prune guard, runbook `docs/operations/ROLLBACK_RUNBOOK.md`, 8/8 unit tests, isolated drill 21/21 PASS (no rebuild/DB/Redis/secrets, production untouched); evidence `OI-05_REMEDIATION_2026-12-16.md`; excluded from active count (72 active; High 1 [OI-09]); historical facts preserved.
- **PLF-01** (Medium nginx query logging/reset URL): **Resolved/Closed 2026-12-16** - commit `089c14fad125ec2d8c6403d4cc77f2325c2341b7` / Coolify `1560`; nginx `courtzon_safe` `$uri` log format, reset token/email moved to `#` fragments with legacy fallback; tests + deployed config/log sentinel PASS; evidence `P8_MEDIUM_REMEDIATION_2026-12-16.md`; excluded from active count (67 active).
- **PLF-03** (Low/Medium frontend console logging): **Resolved/Closed 2026-12-16** - commit `089c14fad125ec2d8c6403d4cc77f2325c2341b7` / Coolify `1560`; runtime console calls removed, guard test + deployed marker scan + browser console check PASS; excluded from active count (67 active).
- **ELM-01** (Low/Medium malformed tournament ID spinner): **Resolved/Closed 2026-12-16** - commit `089c14fad125ec2d8c6403d4cc77f2325c2341b7` / Coolify `1560`; explicit `role="alert"` unavailable state + back link; tests + post-deploy en/ar browser PASS; excluded from active count (67 active).
- **ELM-06** (Low/Medium GSK placeholder text): **Resolved/Closed 2026-12-16** - commit `089c14fad125ec2d8c6403d4cc77f2325c2341b7` / Coolify `1560`; double/single-brace interpolation support; tests + post-deploy en/ar runtime PASS; excluded from active count (67 active).
- **OI-09** (High integration test governance/isolation vs Amendment A1): **Resolved/Closed 2026-12-16** - owner decision option B recorded as **Amendment A1-R1** (disposable isolated integration database per run; E2E DB remains disabled); implementation commit `57363664`, Coolify deployment `1558`; fail-closed `COURTZON_INTEGRATION_DISPOSABLE_DB=1` guard, production-env refusal, no hard-coded credentials/`.env`, CI marker + contract; red 7 failed -> green 9 files/101 tests, build exit 0, CI contract 15/15, negative guard exit 1; isolated Production-host disposable MySQL/Redis run 4 files/36 tests PASS, probes 75/0 & 250/0 pre-start and 250/2 only disposable endpoints post-start, production containers/volumes unchanged, 0 leftovers; evidence `OI-09_REMEDIATION_2026-12-16.md` / progress section 97; excluded from active count (**71 active**; High 0); historical OI-09 facts/recommendation preserved.
- **OI-01 local residue:** 23 orphan bookings / 1,317 orphan notifications retained by explicit owner decision 2026-12-07; not a remediation task; policy decision remains active under OI-01.
- **BRF-04 historical failures (Oct 31):** non-recurring historical observation; still tracked active Low for regression-test confirmation/stale failed-record cleanup because cleanup unverified; not claimed as current production failure.

### Practical priority and dependency view (not a new roadmap; official task order unchanged)

| Priority group (recommended sequencing only) | Active items (canonical IDs) | Dependencies / blockers / verification requirements |
|---|---|---|
| **1. High blockers to Phase 8 acceptance (BRF-01/A11Y6-01/A11Y6-02/A11Y6-03/A11Y6-16/OI-05/OI-09/TD-13 closed)** | High: none (0 active). **Resolved/Closed:** BRF-01 (owner-authorized formal closure 2026-12-16; TD-16 criteria MET; evidence §93), A11Y6-01 & A11Y6-16 (2026-12-16, deployment `1553`), A11Y6-02 (2026-12-16, owner-confirmed physical mobile pinch-zoom UAT; report section 10 / progress section 95), OI-05 (2026-12-16, immutable rollback retention/runbook/drill; commit `4c245d87`, deployment `1556`; report OI-05 / progress section 96), OI-09 (2026-12-16, owner option B / Amendment A1-R1 disposable isolated integration DB, fail-closed guard + isolated run PASS; commit `57363664`, deployment `1558`; report OI-09 / progress section 97), A11Y6-03 (2026-12-15, deployment `1548`), TD-13 (P8-10, deployment `1547`). | A11Y6-02 closed 2026-12-16 (owner-confirmed physical mobile pinch-zoom UAT; automated checks PASS); OI-05 closed 2026-12-16 (immutable rollback retention + runbook + isolated drill PASS); screen-reader UAT remains outstanding; OI-09 closed 2026-12-16 (owner decision option B; disposable isolated DB run + guards/tests PASS); A11Y6-01/16 closed 2026-12-16 (axe/contrast verified); BRF-01 closed without altering historical backlog (Alternative A Retain All). |
| **2. Medium security/ops/product debt requiring disposition** | PLF-02; BRF-02, BRF-03, BRF-05, BRF-06; ELM-02, ELM-03, ELM-04, ELM-05; RSP-02, RSP-03; QPF-03, QPF-04, QPF-05, QPF-06, QPF-07, QPF-09, QPF-13; A11Y6-04,05,06,07,08,09,10,11,12; TD-01, TD-12, OI-01, OI-03, OI-04, TD-06, P8-01-F1, OI-10. | Most require authorization; protected/admin runtime verification (ELM-03, A11Y6-10, authenticated QPF) requires approved login/session UAT; PLF-02 needs config/log-flow change + authorized mail UAT (PLF-01/PLF-03 resolved 2026-12-16); BRF-02 waits next nightly backups + alert; BRF-05/06 need isolated socket test; QPF indexes/telemetry require DBA/owner approval; RSP-02/03 CSS+responsive regression; A11Y6 needs axe/manual + AT UAT; P8-01-F1 needs owner-approved asset optimization; OI-10 requires dedicated lint cleanup; OI-01/OI-03/OI-04/TD-06 need owner decisions/test env. |
| **3. Low polish / hygiene debt** | QPF-01,02,08,10,11,12; BRF-04,07,08,09,10,11; PLF-04,05; A11Y6-13,14,15; RSP-01,04,05; ELM-07,08; OI-02,06,07,08; P8-01-F3,F5,F2-residual; P8-02-T2. | Low remediation priority; still require authorization/deploy regression for fixes; RSP-04 and A11Y6-14/02 need physical iPhone/mobile UAT; A11Y6-13 reduced-motion browser check; P8-02-T2 waits P8-10 post-deploy re-measure; PLF-04/05 logging config; P8-01-F3/F5 waiting owner decisions; BRF-08 pre-scale gate; BRF-11 logging facet closure coordinated with PLF-06. |
| **4. Accepted / deferred / informational (tracked, no active remediation required now)** | P8-02-T1 (accepted trade-off; Production re-measured P8-10), PLF-07 (informational), QPF-12 (Low/Informational), A11Y6-14 (Low/Informational; included low band above), BRF-04 historical non-recurring note; OI-01 local residue retained owner decision; A11Y-001..006 fixed historical (excluded); TD-13 resolved P8-10 historical excluded; P8-01-F2 main Production-verified P8-10 historical excluded. | Informational/monitoring only; P8-02-T1 confirmed +5 JS requests / net -135,123 B JS transfer; P8-02-T2 remains Low/Open/inconclusive after post-deploy n=3; telemetry enablement (PLF-07) requires owner approval; no closure of open items without evidence/regression. |

### Quality checks executed (documentation only)

- All 71 active canonical items as of OI-09 closure 2026-12-16 (historical 79 in P8-09 snapshot; 78 P8-10; 77 A11Y6-03 closure; 76 BRF-01 closure; 74 after A11Y6-01/16 closure; 73 after A11Y6-02 closure; 72 after OI-05 closure; TD-13 resolved P8-10; A11Y6-03 resolved 2026-12-15; BRF-01 resolved 2026-12-16; A11Y6-01/A11Y6-16 resolved 2026-12-16; A11Y6-02 resolved 2026-12-16 owner-confirmed physical mobile pinch-zoom UAT; OI-05 resolved 2026-12-16 immutable rollback retention/runbook/drill; OI-09 resolved 2026-12-16 owner option B disposable isolated integration DB/guards/run, all preserved below with resolution status) have stable IDs, titles, severity/band/literal label, category, component, evidence reference, evidence class, technical explanation, impact, rationale, owner, dependencies/blockers, testable closure criteria, and remediation authorization state (verified programmatically by the P8-09 generator; P8-10/A11Y6-03/BRF-01/OI-05/OI-09 updates documented in technical debt inventory/change log).
- All alias/legacy IDs TD-01..TD-20 and OI-01..OI-16 are mapped above; no existing finding removed/downgraded/closed by P8-09; authorized closures recorded with evidence; duplicate relationships preserve history and canonical counting.
- Evidence references point to existing P8-01..P8-08 reports, `TECHNICAL_DEBT.md`/`OUTSTANDING_ISSUES.md`, or existing source paths; historical vs runtime vs source-reviewed distinguished.
- P8-09: P8-02 ten files untouched; no code/build/test/DB/Redis/Docker/Git/deploy change in P8-09 (documentation-only). P8-10 update (2026-12-15): authoritative owner authorization executed the P8-02 release (commit `6bae34e8`, Coolify deployment `1547`) and Production post-deployment verification; TD-13 resolved by that executed evidence; remaining active findings preserved, no other closure/severity change.


---

## Change log for this register

| Date | Change |
|---|---|
| 2026-10-31 | Created from P8.7.14.5 -- P8.7.14.13 evidence. No status marked `Completed` in this release. |
| 2026-12-15 | OI-10 added: pre-existing frontend lint baseline drift observed identically on baseline and P8-02 optimized builds. |
| 2026-12-15 | OI-11 added: P8-03 query performance review findings and DB telemetry gap (QPF-01..13, TD-15). |
| 2026-12-15 | OI-12 added: P8-04 background jobs/realtime findings (BRF-01..11, TD-16) incl. High hourly digest feedback loop and backup/observability/presence/socket-revocation items. |
| 2026-12-15 | OI-13 added: P8-05 production logging/sensitive-data review findings PLF-01..07 (TD-17); BRF-11 remains Low/Open. |
| 2026-12-15 | OI-14 added: P8-06 accessibility audit findings A11Y6-01..16 (TD-18): critical /contact labels, GSK dark tab contrast, pricing light contrast, pinch-zoom JS/CSS block, manual keyboard/form/dialog/i18n/reduced-motion findings. |
| 2026-12-15 | OI-15 added: P8-07 responsive behavior review findings RSP-01..05 (TD-19): 768–769 px English header CTA clip, 320 px org/seller stepper overflow, 320 px landing hero stat clip, 14 px form controls iOS focus-zoom risk, /sell-with-us Arabic RTL step connectors off-grid. |
| 2026-12-15 | OI-16 added: P8-08 error/loading/empty states review findings ELM-01..08 (TD-20): malformed tournament ID infinite spinner, CMS failures shown as 404 without Retry, ignored query errors → false empty/zero states, raw error detail exposure, missing accessible loading/error status semantics, GSK Qualification unresolved placeholders, GSK Groups public organizer copy/non-GSK standings omission, LegalConsent no retry. |
| 2026-12-15 | P8-09 consolidated traceability/severity/priority view added: 79 canonical active items (Critical 1/High 7/Medium 40/Low 30/Informational 1); duplicate mappings (BRF-11=PLF-06 logging facet, legacy TD/OI aliases, related-but-distinct A11Y/RSP/ELM/QPF/BRF); no severity changed, no finding removed/closed/downgraded. |
| 2026-12-15 | P8-10 update: TD-13 resolved by owner-authorized P8-02 release (commit 6bae34e8, Coolify deployment 1547) with deployed images/healthy containers verified; active canonical items now 78 (Critical 1/High 6/Medium 40/Low 30/Informational 1; P8-09 snapshot 79 preserved); P8-02 main optimization Production-verified (initial JS -44.16%, combined -41.11%, entry -42.19%, i18n -66.31%, HTTP initial -34.30%, JS transfer -29.17%); TD-14 residuals/P8-02-T1/T2 and all other findings remain open; no other closure/severity change. |
| 2026-12-15 | A11Y6-03 remediation closure: commit `bebd4c4c` deployed Coolify `1548`; post-deploy `/contact` 8/8 axe/accessibility-tree PASS; A11Y6-03 resolved/closed; active canonical items now 77 (Critical 0/High 6/Medium 40/Low 30/Informational 1; P8-09 snapshot 79 preserved); remaining A11Y6/BRF/PLF/QPF/RSP/ELM/legacy items remain open; no other closure/severity change. |
| 2026-12-15 | BRF-01 code-level remediation: `listUnreadDigestUsers` excludes `system:digest`; deterministic `jobId`/`idempotencyKey` for scheduler + due windows; worker duplicate-retry suppression via `digest_run`; commit `1976d80f` deployed Coolify `1550`; isolated red 8 failed/9 passed -> green 27/27 + typecheck exit 0; deployed dist markers + health 200; historical backlog untouched; BRF-01 PARTIALLY VERIFIED/Open; active canonical count unchanged 77 (Critical 0/High 6/Medium 40/Low 30/Informational 1); no other closure/severity change. |
| 2026-12-16 | BRF-01 owner approval **Alternative A — Retain All: APPROVED** (documentation only): historical `system:digest` backlog and all associated delivery/audit/analytics/published-events/orphan/unknown-origin records remain unchanged; no delete/archive/soft-delete/expire/modify; no cleanup policy activation/cleanup jobs/SQL modifications. Backlog-plan closure criterion satisfied; live >=2-hourly-run flat-count observation remains pending in official status; BRF-01 remains **PARTIALLY VERIFIED / OPEN — High** (not closed); active canonical count unchanged **77**; no database/Redis/Docker/payment/deployment operations. |
| 2026-12-16 | BRF-01 historical live-monitoring evidence reconciliation **Decision A — MET (existing evidence sufficient)**: existing raw cycle1/cycle2 evidence at `2026-12-15T22:00:00Z` and `2026-12-15T23:00:00Z` (natural repeat hourly runs after fix deployment); zero new `system:digest` rows in both windows (`digest_created_window=0`), unread counts flat 88,501 total / 87,643 digest, delivery counts flat 88,472 total / 87,652 queued / 820 delivered / 87,646 digest queued; baseline/cycle1/cycle2 raw evidence hashes/timestamps cited in `COURTZON_RELEASE_PROGRESS.md` §92. Live criterion now **MET**; tests exclusion/dedup MET historical; backlog plan MET owner-approved Alternative A; **BRF-01 status unchanged PARTIALLY VERIFIED / OPEN — High (not closed)**; active canonical count 77 unchanged; no runtime/DB/Redis/tests/builds/Docker/payment/deployment operations. |
| 2026-12-16 | **BRF-01 formal closure (owner-authorized): RESOLVED/CLOSED 2026-12-16** — all three TD-16 closure criteria MET (tests exclusion/dedup historical green 5 files/27 tests + typecheck exit 0; live >=2 natural hourly cycles 22:00:00Z/23:00:00Z with zero new `system:digest` rows and flat unread/delivery counts per §92; owner-approved backlog plan Alternative A — Retain All preserving historical backlog and all associated records unchanged/no cleanup/writes). Formal closure recorded in `COURTZON_RELEASE_PROGRESS.md` §93 and `BRF-01_REMEDIATION_2026-12-15.md` §11; BRF-01 excluded from active count — active canonical items now **76** (Critical 0 / High 5 / Medium 40 / Low 30 / Informational 1; historical 79/78/77 snapshots preserved); OI-12 umbrella remains Open for remaining BRF findings; Phase 8 tasks 10/10 DONE, IN_PROGRESS, acceptance NOT MET, overall 80/100, Phase 9 gated — unchanged. |
| 2026-12-16 | A11Y6 High remediation release: commit `eefb498a`, Coolify `1553` finished `2026-12-16T16:06:45Z`; **A11Y6-01 resolved/closed** (GSK selected tab/group-filter `--color-primary-dark`; light 5.02:1, dark 5.48:1; axe 0 8/8), **A11Y6-16 resolved/closed** (`/sell-with-us` featured muted text light 5.48:1 vs 4.48:1, dark unchanged 9.48:1; axe 0 8/8), **A11Y6-02 partially verified/open High** (gesture/touch-action blockers removed and automated synthetic/scroll/scale checks pass; physical iOS/Android UAT NOT RUN); regression `/contact` A11Y6-03 8/8 and 76/76 public scans PASS; active canonical items now **74** (Critical 0 / High 3 [A11Y6-02, OI-05, OI-09] / Medium 40 / Low 30 / Informational 1; A11Y6 family 13 active; historical 76/77/78/79 preserved); BRF-01 remains RESOLVED/CLOSED; Phase 8 tasks 10/10 DONE, IN_PROGRESS, acceptance NOT MET, overall 80/100, Phase 9 gated - unchanged. |
| 2026-12-16 | A11Y6-02 formal closure (owner-confirmed physical mobile pinch-zoom UAT; documentation-only): all four official criteria MET (JS gesture listeners/body touch-action removed; viewport meta permits scaling; synthetic gestures defaultPrevented=false and touch-action auto; owner explicitly confirmed pinch-to-zoom successfully tested on a real physical mobile phone 2026-12-16; no device details/artifacts supplied or invented). Status PARTIALLY VERIFIED / OPEN - High -> RESOLVED/CLOSED - 2026-12-16; evidence A11Y6_HIGH_REMEDIATION_2026-12-16.md section 10 / progress section 95; active canonical items now **73** (Critical 0 / High 2 [OI-05, OI-09] / Medium 40 / Low 30 / Informational 1; A11Y6 family 12 active; historical 74/76/77/78/79 preserved); A11Y6-01/A11Y6-16/BRF-01 remain closed; Phase 8 tasks 10/10 DONE, IN_PROGRESS, acceptance NOT MET, overall 80/100, Phase 9 gated - unchanged; no commit/push. |
| 2026-12-16 | **OI-05 resolved/closed (rollback image retention):** implementation commit `4c245d87`, Coolify deployment `1556` (UUID `big1pf7tllida0h728oey7wu`, finished `2026-12-16T17:15:11Z`); all four official criteria MET (deterministic `predeploy-<UTC>-<sha12>` frontend/backend tags verified by image ID/RepoDigests + manifest; documented current + 2 previous successful deployments retention from Coolify `docker_images_to_keep=2` + Governance §2 with host prune cron changed to dangling-only and fail-closed guard; periodic monthly restore drill cadence + executed isolated drill PASS 21/21 checks, 75 TCP/0 connected x2, no rebuild, production untouched, 0 leftovers; backend rollback images verified for TLS/migration/security fixes + expected migration `211_inventory_p1_permissions_grants`); runbook `docs/operations/ROLLBACK_RUNBOOK.md`; 8/8 isolated tests PASS; post-deploy verify PASS 3/3 (1556/1555/1554) and cron auto-snapshot confirmed; active canonical items now **72** (Critical 0 / High 1 [OI-09] / Medium 40 / Low 30 / Informational 1; Legacy TD/OI 11 active; A11Y6 12 active; BRF 10 active; historical 73/74/76/77/78/79 preserved); OI-09 remains OPEN; A11Y6-01/A11Y6-02/A11Y6-03/A11Y6-16/BRF-01 remain closed; Phase 8 tasks 10/10 DONE, IN_PROGRESS, acceptance NOT MET, overall 80/100, Phase 9 gated - unchanged; evidence `OI-05_REMEDIATION_2026-12-16.md` / progress section 96. |
| 2026-12-16 | **OI-09 resolved/closed (integration test isolation):** owner decision option (b) — disposable isolated database for integration runs — recorded as Amendment A1-R1 in plan (original A1 preserved; E2E DB remains disabled); implementation commit `57363664`, Coolify deployment `1558` (UUID `ydorivnnvbj5qc1kqmcydzti`, finished `2026-12-16T20:15:59Z`); fail-closed `COURTZON_INTEGRATION_DISPOSABLE_DB=1` guard, production-env refusal, env DB target/no hard-coded credentials or `.env`, CI marker/contract; red 7 failed -> green 9 files/101 tests PASS + build exit 0 + CI contract 15/15 + negative guard exit 1; authorized Production-host isolated disposable MySQL/Redis run 4 files/36 tests PASS (probes 75/0 default bridge, 250/0 pre-start, 250/2 only disposable endpoints post-start; production containers/volumes unchanged; 0 leftovers); active canonical items now **71** (Critical 0 / High 0 / Medium 40 / Low 30 / Informational 1; Legacy TD/OI 10 active; historical 72/73/74/76/77/78/79 preserved); OI-05 and other closures unchanged; Phase 8 tasks 10/10 DONE, IN_PROGRESS, acceptance NOT MET, overall 80/100, Phase 9 gated - unchanged; evidence `OI-09_REMEDIATION_2026-12-16.md` / progress section 97. |
| 2026-12-16 | **PLF-01/PLF-03/ELM-01/ELM-06 resolved/closed (P8 medium debt remediation):** implementation commit `089c14fad125ec2d8c6403d4cc77f2325c2341b7` pushed `f943a43c..089c14fa` and deployed via Coolify `1560` (UUID `ghzm4iw4c3edzbunc9ejly8e`, finished `2026-12-16T21:12:41Z`); isolated Production-host backend 2 files/27 tests + frontend 12 files/85 tests PASS, builds/typecheck/nginx -t exit 0, dist markers 0, browser post-deploy ELM-01/ELM-06/PLF-01/PLF-03/smoke allPass, 0 page errors; active canonical items **71 → 67** (Critical 0 / High 0 / Medium 36 / Low 30 / Informational 1; historical 71/72/73/74/76/77/78/79 preserved); Phase 8 acceptance **MET / DONE 2026-12-16** per `PHASE_8_ACCEPTANCE_REVIEW_2026-12-16.md` / progress section 99; overall 80/100, Phase 9 TODO 0/10 (gate satisfied, separate authorization required). |
| 2026-12-20 | **OI-05 governance status reconciliation (documentation-only):** current OI-05 status set to **OPEN** based on the latest Gate 3E evidence; historical `RESOLVED/CLOSED - 2026-12-16` entry preserved untouched and marked superseded by later Gate 3A/3C/3E evidence; Governance R-01 remains FAIL / NOT VERIFIED (distinct from local residual R-01); F-05 OPEN; Gate 3D NOT AUTHORIZED; Production migration BLOCKED / NOT AUTHORIZED; local repository/synthetic closure of local residual findings R-01..R-08 does not prove Production retention or cleanup survival; reference (local, uncommitted evidence; not yet in repository): `docs/release/GATE_3E_PHASE2_RESIDUAL_FINDINGS_CLOSURE_EVIDENCE_2026-12-20.md` (untracked); overall completion/phase counts and Phase 8/9/10 acceptance records unchanged. |


## Phase 10 Final Gate Findings (2026-12-17 — new, post-Phase-8 snapshot)

These four findings were newly confirmed by executed Phase 10 final gates. They are **additional to the preserved 67-item Phase 8 active-debt snapshot** (Phase 8 historical status and counts remain unchanged) and are assigned to Phase 10 / pre-release remediation; **no remediation was performed in Phase 10** (no code/Docker/dependency/workflow change authorized). Full details and closure criteria: [`P10_RELEASE_NOTES_LIMITATIONS_RISK_REGISTER_2026-12-17.md`](./P10_RELEASE_NOTES_LIMITATIONS_RISK_REGISTER_2026-12-17.md); final report: [`P10_FINAL_RELEASE_READINESS_REPORT_2026-12-17.md`](./P10_FINAL_RELEASE_READINESS_REPORT_2026-12-17.md).

| ID | Title | Severity | Category | Evidence | Impact / rationale | Owner / required action | Closure criteria | Status / assignment |
|---|---|---|---|---|---|---|---|---|
| P10-F01 | Frontend production container image critical/high Alpine package vulnerabilities | **Critical** (release-blocking security gate) | Security / container image / release gate | Trivy 0.76.2 on deployed frontend image `sha256:9435853b...` (Alpine 3.21.3): **3 CRITICAL / 77 HIGH**, exit 1; critical e.g. `brotli-libs` CVE-2026-111497, `libcrypto3`/`libssl3` CVE-2026-31789; fixes available; backend image 0 HIGH/CRITICAL exit 0. | Known critical/high vulnerabilities with available fixes in production frontend image; fail-closed P10-04/P7-05 container gate fails; release readiness blocked. | Release/Platform owner: authorize frontend Dockerfile/base-image/package hardening + rebuild via Coolify (separate production deployment approval) + Trivy rescan to 0 HIGH/CRITICAL + health/rollback verification. | Hardened rebuilt frontend image scans 0 HIGH/CRITICAL; health/rollback verified. | OPEN — BLOCKED release gate; assigned Phase 10 pre-release remediation / next authorized phase. |
| P10-F02 | Frontend full-tree dependency audit critical Vite dev-server advisory | **High** (upstream critical; dev/build-only exposure) | Security / dependency / CI gate | `npm audit --audit-level=high` frontend full exit 1: 1 critical (`vite@8.3.5`, range 8.3.0–8.3.6, GHSA-p4f5-76q4-ffq7, fix available), 18 moderate, 2 low; frontend prod 0; automatic GitHub Actions frontend dependency scan failed. | Critical advisory in dev/build tooling, not shipped in production static bundle, but fails fail-closed security gate and can affect development/CI environments. | Owner/Frontend: authorize in-range Vite update/lockfile + build/typecheck/tests + re-audit, or formal documented dev-only risk acceptance. | `npm audit --audit-level=high` frontend exit 0 (or owner risk acceptance documented); build/typecheck/tests PASS. | OPEN — BLOCKED P10-04/P10-06; assigned Phase 10 pre-release remediation / next authorized phase. |
| P10-F03 | Residual dependency advisories (backend prod moderate `bullmq`/`semver`; dev/test moderate/low) | **Medium** | Security / dependencies | Backend prod 2 moderate (`bullmq 5.76.10` / `semver 7.8.0` ReDoS; fix requires bullmq major 6.7.15 per npm audit), backend full 11 moderate; frontend full 18 moderate + 2 low (plus P10-F02 critical); backend/frontend prod high/critical 0 except P10-F02 dev-only; backend/root `--audit-level=high` exit 0; backend image Trivy 0. | Moderate server-side ReDoS in production dependency plus dev/test advisories; does not fail backend high gate but differs from CZ-031 earlier zero-vulnerability record. | Owner/Backend+Frontend: schedule reviewed dependency maintenance/compatibility review; re-audit all scopes; document accepted residual risk. | Reviewed update/compatibility; audit counts recorded; no high/critical in production; residual risks accepted by owner. | OPEN — tracked risk; assigned next authorized dependency maintenance. |
| P10-F04 | Automatic GitHub Actions runs fail on release branch; CI config/triggers conflict with owner CI prohibition | **Medium** | CI / release governance | Public GitHub API: push triggers on `fix/courtzon-live-phase1` created automatic runs for `7beeefb9`/`c19f710f`/earlier (373 branch runs). Observed failures: Lint Frontend (`lint:gate` OI-10); Security Scan frontend Trivy + frontend dependency audit; Test Backend/Integration seed step; CourtZon CI Docker Build `docker compose up -d`; historical G4 Linux Verification failure. Some jobs pass. No manual workflow dispatch/enablement in Phase 10; Phase 10 push uses `[skip ci] [skip actions]`. | Red/partially red CI signal and automatic runs despite owner CI prohibition; broken seed/compose jobs reduce pipeline trust. | Release owner: decide workflow repair vs trigger/branch-policy change under separate authorization; no silent failures. | Owner decision recorded; CI config fixed/validated in authorized scope or triggers intentionally disabled/aligned. | OPEN — governance debt; assigned Phase 10 / CI maintenance. |

## Phase 10 Remediation Closure (2026-12-17)

The Phase 10 findings and OI-10 were remediated under explicit owner authorization; original historical rows/counts above remain preserved. Evidence: [`P10_REMEDIATION_EVIDENCE_2026-12-17.md`](./P10_REMEDIATION_EVIDENCE_2026-12-17.md), progress §102.

| Item | Pre-remediation severity | Actual verification result | Updated status |
|---|---|---|---|
| **P10-F01** Frontend production image critical/high Alpine CVEs | Critical (release-blocking security gate) | Base changed `nginx:1.27-alpine` → `nginx:1.29-alpine` + `apk upgrade --no-cache`; candidate `sha256:09b9e474...` (Alpine 3.23.8/nginx 1.29.8) Trivy HIGH/CRITICAL **0 findings**; official deployed frontend image `sha256:f4c2ed74e0a9ac9bfc7e033fac62e67ca3b681865c73f092972faf21f8112417` (Coolify `1564`/`daa608b4`) Trivy **0 HIGH/CRITICAL** on exact deployed image; official backend image Trivy 0; health/rollback verified. | **RESOLVED/CLOSED — 2026-12-17** |
| **P10-F02** Frontend full-tree critical Vite dev/build-only advisory | High (upstream critical; dev/build-only) | `vite` updated to `^8.3.7`/lock 8.3.7; frontend full `npm audit --audit-level=high` **exit 0: 0 critical/0 high/18 moderate/2 low**; frontend prod 0; typecheck/build PASS; targeted tests 29 PASS + full suite 202 files/1,806 tests PASS; official image built/deployed/verified. | **RESOLVED/CLOSED — 2026-12-17** |
| **P10-F03** BullMQ/semver advisory + residual dependency advisories | Medium | `backend/package.json` override `semver: 7.8.6`; lock root semver 7.8.6, nested sharp semver removed; BullMQ 5.76.10/queue contracts unchanged; backend prod audit **0 vulnerabilities**; backend full 9 moderate/0 high/0 critical exit 0; typecheck/build PASS + queue tests 7 files/31 tests PASS; no Redis/BullMQ operations. Residual dev/test moderate/low documented/accepted under P10-06 sign-off. | **RESOLVED/CLOSED (BullMQ/semver) — 2026-12-17**; residual accepted/documented |
| **P10-06** Dependency audit sign-off | Blocked | All `--audit-level=high` scopes exit 0: backend prod 0, backend full 9 moderate/0 high/0 critical, frontend prod 0, frontend full 18 moderate+2 low/0 high/0 critical, root 0; zero production runtime vulnerabilities; build/typecheck/lint/tests PASS; commit `daa608b4` linked. | **DONE / SIGNED OFF — 2026-12-17** |
| **OI-10** Frontend lint gate baseline drift | Medium | Fixed 13 new/increased `no-explicit-any` findings in 5 files with proper types; post-fix gate only 3 disappeared prior-fix differences; deliberate baseline refresh (786 files/3,458 findings; added=0/increased=0/decreased=3/files removed=0/directives unchanged); `lint:gate` **PASS exit 0**; selftest **6/6 PASS**; full frontend suite 202 files/1,806 tests PASS. Historical Phase 8 acceptance snapshot 67 preserved; current Phase 8-lineage active 66. | **RESOLVED/CLOSED — 2026-12-17** |
| **P10-F04** GitHub Actions workflow failures / CI config/triggers | Medium governance debt | Investigated/documented causes: Test seed applies legacy `004_chart_of_accounts.sql` on fresh empty baseline (self-referential FK; documented OI-09; skipped in OI-09 disposable run); CourtZon CI Docker Build `docker compose up -d` fails because Compose requires literal `/etc/courtzon/secrets/{mysql,redis,backend}` binds (`create_host_path:false`) + backend file secrets while CI only sets `REDIS_PASSWORD`; historical G4 node-test failure not reproduced in isolated Linux (non-root 93 pass/3 skip + 42 pass/4 skip; root 95 pass/1 skip + 46 pass); exact GitHub log unavailable (403). No workflow/settings change and no manual trigger; automatic runs on `daa608b4`: Security/Lint/Build/Frontend Smoke success, CourtZon CI failure only Docker Build, Test failure only seed step. Owner decision/authorization needed for authorized workflow/Compose/seed repair vs trigger policy. | **OPEN — Medium governance debt (investigated/documented 2026-12-17)** |

- **Phase 10 / progress:** all 10 official tasks **DONE (10/10, 100%)**; Phase 10 acceptance **MET — 2026-12-17 after remediation**; overall **100/100 (100%)**; remediation commit `daa608b454aef0d4317bd38f4ccd6b5e4ab16756` pushed fast-forward and deployed via Coolify `1564`; original Phase 1–9 accepted historical records preserved; no database/schema/migration/seed/Redis/payment/secret/deletion operations; unrelated working-tree changes preserved.

## P10-F04 Source-Level Remediation — 2026-12-17 (still OPEN — runtime/log evidence pending)

Source-level remediation implemented under explicit owner authorization (no DB/Production/workflow execution): archived legacy `004_chart_of_accounts.sql` to `archive/database/seeds/004_chart_of_accounts.sql` (historical content preserved); `005_accounting_defaults.sql` is canonical seed source; active bootstrap/test/docs references updated; added isolated `docker-compose.ci.yml` (project `courtzon-ci`, synthetic credentials, mock payments, explicit backend `/health/ready` healthcheck), updated `.github/workflows/ci.yml` Docker Build job to use it explicitly, and added static isolation regression tests. Static contract tests: 29/29 PASS. Full evidence: [`P10_F04_REMEDIATION_2026-12-17.md`](./P10_F04_REMEDIATION_2026-12-17.md).

**Remaining blockers / closure criteria (P10-F04 stays OPEN Medium):**
1. **L4 fresh-bootstrap execution is BLOCKED** — Docker fresh branch stamps migrations as `baseline_covered` without executing L4 data portions; mixed schema/data migrations (`104`, `106`) are unsafe to replay on baseline; requires approved data-only migration split/bootstrap manifest. Account code `5200` has no active source definition; do not invent one.
2. **G4 historical logs still unavailable** — `gh` unavailable/no token; GitHub API logs returned HTTP 403 (`Must have admin rights to Repository`); exact failing test/assertion unknown; no G4 code change.
3. **No runtime CI verification yet** — workflow execution/CI run/Compose startup/seed fresh execution NOT RUN under current authorization; do not claim PASS.
4. **Governance decisions unchanged/required** — branch protection/rulesets, default branch divergence, workflow default permissions, action SHA pinning, release/tag consistency, fork policy; read-only audit only.

---

## B3 — G4 Linux Verification — CLOSED (Technical Resolution) — 2026-12-17

**Status:** **B3 CLOSED — technical resolution** (B3 only; **P10-F04 remains OPEN**; B4/B5/B6 unchanged).

- **Confirmed root cause:** `actions/setup-node@v4` places Node 22 at `/opt/hostedtoolcache/node/22.23.5/x64/bin/node`; `backend/scripts/load-file-secrets.sh` trusted-bin default `/usr/local/bin:/usr/bin:/bin` cannot resolve it; GitHub runner `/usr/local/bin` is `0777` and rejected as unsafe. Reproduced in an isolated disposable `--network none` environment (`6` `file-secrets-loader` failures: `ERROR: node is required for hardened secret reads`; unsafe-directory error with runner-like `0777`).
- **Fix:** `.github/workflows/g4-linux-verification.yml` creates private 0700 secure bin dirs (runner `$HOME`; root `/root`), copies active `node` and `/usr/bin/env`, sets `CZ_SECRET_TRUSTED_BIN` to the secure dir, invokes the copied secure `node` for both non-root and root-only steps, and emits concise failure annotations; `scripts/tests/g4-workflow-trusted-node.test.mjs` guards the workflow contract.
- **Verification:** isolated simulations passed non-root (97 tests: 94 pass/3 skip; 46 tests: 42 pass/4 skip) and root-only (18/18 pass) with runner-like `0777` toolcache/`/usr/local/bin`. Actual GitHub Actions **G4 Linux Verification** run [`50136327288`](https://github.com/MandoBee/courtzon/actions/runs/50136327288) at commit `8422958f051d8f8c2a70991e3401ac0027ed445b`: **success**; `G4 Node and shell tests` success (30s), `G4 backup isolation and TypeScript` success (22s); only Node.js 20 deprecation warnings. Authenticated raw logs remain HTTP 403 unauthenticated.
- **Evidence:** [`B3_G4_LINUX_VERIFICATION_REMEDIATION_2026-12-17.md`](./B3_G4_LINUX_VERIFICATION_REMEDIATION_2026-12-17.md). **P10-F04 remains OPEN** until all its remaining documented closure criteria are independently satisfied; B3 closure alone does not close it.