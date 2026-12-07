# CZ-001 — Execution and Continuity Log

**Issue:** CZ-001 / OI-01 / TD-02 — Orphan booking user references  
**Owner authorization:** Local + Live operational access, temporary QA identities, scoped tests/data, cleanup. Historical booking/user data repair is **not** authorized by this task.

> This is the single durable handoff record for CZ-001. Update it after every meaningful change, test, deployment, and cleanup. Do not create competing handoff documents.

---

## A. Execution identity and environment

| Field | Value |
|---|---|
| Execution started | 2026-12-07 09:35:43 +02:00 (2026-12-07T07:35:43Z) |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch | `fix/courtzon-live-phase1` |
| HEAD before execution | `a25ab27f2155d391c993bcbd5698ef3bb8d083ea` |
| Working tree before execution | 52 entries: 18 modified, 34 untracked (preserved) |
| Local backend container | `courtzon-backend` (Compose service `backend`) |
| Local backend image | `courtzon-backend:latest`, image ID `502ed3421585` |
| Local frontend container | `courtzon-frontend` |
| Live backend container | `backend-k10fyzmeoemrg9agnrr90zfk-20261207T071424` |
| Live frontend container | `frontend-k10fyzmeoemrg9agnrr90zfk-20261207T071424` |
| Live image tag | `a25ab27f2155d391c993bcbd5698ef3bb8d083ea` |
| Node runtime (both containers) | `v22.23.5` |
| Database engine (both) | MySQL `8.0.46`, `REPEATABLE-READ` |
| Local DB target | database `courtzon_v3`; MySQL container `courtzon-mysql`; host-published port `3307` |
| Live DB target | database `courtzon_v3`; Coolify MySQL service associated with the Live stack; internal endpoint only |
| Config names (no values recorded) | `DB_HOST` SET, `DB_PORT` SET, `DB_NAME` SET, `DB_USER` SET, `DB_PASSWORD` SET, `REDIS_HOST` SET, `REDIS_PORT` SET, `REDIS_URL` MISSING, `REDIS_PASSWORD` MISSING, `NODE_ENV` SET, `NOTIFICATION_V2_DISPATCH` MISSING |
| Secret handling | No secret, password, token, cookie, or `.env` value was read or recorded. |

### Environment assumptions
- The local and Live databases are separate MySQL instances that both use the name `courtzon_v3`.
- Live runs the production Compose stack managed by Coolify; local runs the developer Compose stack.
- `NODE_ENV=production` in both backend containers.
- `NOTIFICATION_V2_DISPATCH` is unset; tests explicitly set the flag false where required.

---

## B. Baseline and discoveries

### B.1 Historical evidence (from canonical records, not re-assumed)
Source: `docs/release/OUTSTANDING_ISSUES.md` OI-01, `docs/release/COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` CZ-001, `docs/release/ROADMAP.md` RM-BK-01/RM-BK-02, `docs/release/P8.7.14_RELEASE_RECORD.md`.

- Historical Live data had **22 orphan bookings** referencing **16 missing user ids**.
- Five completed academy bookings (`41458`, `41459`, `41460`, `58348`, `58928`) each produced a `DispatchNotification` command failure and a notification-engine handler failure — **10 level-50 lines** — because `notifications.user_id` had FK `fk_notif_user` to `users.id`.
- Booking completion itself succeeded; no partial notification rows persisted.
- `bookings.user_id` has no FK to `users`; deleting a user therefore leaves booking history.
- Root cause: user deletion path plus absent `bookings.user_id` referential policy; notification dispatch did not validate a missing recipient before inserting.

### B.2 Fresh Local measurement (read-only consistent snapshot)
Command: in-container Node script, `SET SESSION TRANSACTION READ ONLY; START TRANSACTION WITH CONSISTENT SNAPSHOT`.

- `bookings` total: **279**
- Orphan bookings (`LEFT JOIN users ... WHERE users.id IS NULL`): **23**
- Distinct missing user ids: **17**
- Orphan date range: `2026-09-03` .. `2026-12-22`
- Orphan rows with `branch_id IS NULL`: **6**
- Breakdown:
  - `private_match` — pending 3, cancelled 8, completed 4, checked_in 1, no_show 1
  - `academy` — completed 5, confirmed 1
- The historical 22 rows are reproduced; one additional academy booking `59981` (user `780822592`, date `2026-12-22`, status `confirmed`) was created after the historical snapshot.
- `bookings.user_id` FK count: **0**
- `notifications` total: **197,522**
- Orphan `notifications.user_id` rows: **1,317** across **84** missing users, created 2026-09-03 .. 2026-11-22, despite `fk_notif_user` existing.
  - This proves the local database has historical integrity-bypass residue (likely user deletion/cleanup with FK checks disabled). It is **not** treated as production evidence and is **not** repaired in this task.
  - Top event names: `tournament:prize-awarded` 440, `wallet:withdrawal-submitted` 380, `tournament:match-progressed` 258, `payment:refunded` 37, `tournament:team-invitation` 35.
- `notifications` FK `fk_notif_user` (`user_id` → `users.id`, `ON DELETE CASCADE`) exists.

### B.3 Fresh Live measurement (read-only consistent snapshot)
- `bookings` total: **9**
- Orphan bookings: **0**
- Distinct missing user ids: **0**
- Orphan date range: none
- `bookings.user_id` FK count: **0**
- `users` total: **93**
- `notifications` total: **69,222**
- Orphan `notifications.user_id` rows: **0**
- `notifications` FK `fk_notif_user` exists with `ON DELETE CASCADE`.

**Interpretation:** the historical 22 Live orphans are no longer present in the current Live dataset (0/0). The code defect remains reproducible in the local dataset, but Live data itself currently satisfies the “no orphan bookings” data condition. We must not infer how the Live rows disappeared without evidence.

### B.4 Current pending implementation (pre-existing uncommitted work)
The following changes were already in the working tree at preflight; they are **not** authored by this execution and must be preserved/continued:

- `backend/src/database/database.transaction.ts` — rollback/release failures are logged without masking the original callback error.
- `backend/src/infrastructure/queue/queue.service.ts` — `removeJob()` returns `0|1` instead of falsely logging success.
- `backend/src/modules/notifications/application/dispatcher.service.ts` — single/bulk recipient guard; bulk creation transaction; enqueue compensation (exact job IDs, exact notification IDs, delivery-aware deletion).
- `backend/src/modules/notifications/application/notification.service.ts` — create return type `number|null`.
- `backend/src/modules/notifications/commands/dispatch-notification.command.ts` — null recipient maps to `recipient_missing`.
- `backend/src/modules/notifications/infrastructure/notification.worker.ts` — digest/scheduled recipient guard and null handling.
- `backend/src/modules/notifications/infrastructure/repositories/notification.repository.ts` — atomic `INSERT ... SELECT FROM users`, `recipientExists`, `hardDeleteByIdsIfNoDelivery`.
- New tests:
  - `backend/src/modules/notifications/__tests__/notification.repository.recipient.spec.ts`
  - `backend/src/modules/notifications/__tests__/notification.worker.recipient.spec.ts`
  - `backend/src/infrastructure/queue/__tests__/queue.service.remove-job.spec.ts`
- Modified tests: dispatcher, dispatch command, notification preference, rule10 dispatcher, transaction-connection integration, database transaction.
- `docs/release/COURTZON_FINISHING_EXECUTION_CHARTER_2026-11-19.md` already contains unrelated pre-existing documentation edits (CZ-041/CZ-053); preserve them.

### B.5 Confirmed / disproved defects
- **Confirmed:** missing recipient INSERT against `fk_notif_user` produced level-50 failures; the new atomic recipient guard is the correct narrow fix.
- **Confirmed:** `bookings.user_id` still has no FK; historical orphan bookings survive user deletion.
- **Confirmed:** Live currently has zero orphan bookings and zero orphan notifications; historical 22 cannot be re-measured there.
- **Confirmed:** local has 23 orphan bookings and 1,317 orphan notifications; local is test residue, not Live.
- **Disproved for current Live:** “22 orphan rows still exist on Live” — current Live count is 0.
- **Open:** whether enqueue-failure compensation should also cover single-recipient dispatch and whether a crash between DB commit and queue add requires an outbox/recovery mechanism.

---

## C. Decisions and assumptions

| Decision | Reason | Alternatives rejected |
|---|---|---|
| Continue the existing pending implementation | It already targets the confirmed FK/recipient defect and includes tests; rewriting would risk regression and duplicate work | Fresh rewrite of notification dispatch |
| Do not repair/delete/reassign historical booking or notification rows | No owner decision for the specific data operation; task explicitly separates code remediation from data remediation | Back-fill users, delete bookings, add FK now |
| Do not add schema/migrations | Current evidence does not justify structural change; `bookings.user_id` FK policy remains an owner decision | Add FK or cascade |
| Treat soft-deleted users as existing recipients | Preserves existing behavior; only hard-deleted/missing rows are the identified failure | Filter by `account_status` (would change notification behavior) |
| Verify missing-recipient behavior with controlled temporary data | Live currently has no orphan rows; need code-path proof without touching historical data | Fabricate or modify real bookings/users |
| Preserve all 52 pre-existing working-tree entries | User work must not be lost | Reset/stash/clean |

### Assumptions still requiring verification
- Live deployment of the fix is required before any Live missing-recipient test can be meaningful.
- The V2 command path (`NOTIFICATION_V2_DISPATCH`) is disabled in the current environment; its pre-commit enqueue behavior is therefore latent, not currently active.

### Decision on outbox / transaction-queue consistency (2026-12-07)
- **No notification-specific outbox was added.** The confirmed CZ-001 failure is an FK violation caused by dispatching to a missing recipient. The atomic `INSERT ... SELECT FROM users` guard prevents the row before the FK can fire. Notification delivery is a non-financial side effect; booking state is committed independently and is not corrupted by a missing notification.
- The existing domain-event outbox (`published_events`) provides at-least-once event delivery. Notification rows plus BullMQ retries/DLQ provide delivery retry handling.
- The bulk path creates rows in one transaction and compensates known enqueue failures with exact job IDs and delivery-aware deletion. Conservative retention is preferred when enqueue outcome is uncertain.
- **Residual risk (documented, not a CZ-001 blocker):** the legacy V2 command path enqueues inside its command transaction while `NOTIFICATION_V2_DISPATCH` is enabled; the flag is unset in both Local and Live. If the flag is enabled later, enqueue should move to an after-commit hook or an outbox. This is not active production behavior today.
- **Residual risk:** single-recipient V1 dispatch has no enqueue-failure row compensation; a queue failure can leave an in-app row without a delivery job. It does not affect booking state and is covered by event-level retry semantics. No broad rewrite was justified by the evidence.

---

## D. Changes

### D.1 This execution (initial)
- Created this continuity record at `C:\Users\mniaz\Desktop\CourtZon-V2\docs\release\CZ-001_EXECUTION_AND_CONTINUITY_LOG.md`.
- No application code, schema, migration, or database data changed yet.

### D.2 Pre-existing uncommitted changes to preserve
See §B.4. They remain uncommitted and unstaged until the CZ-001 implementation is reviewed and verified.

---

## E. Commands and verification

### E.1 Read-only data measurement
| Command | Working directory | Result |
|---|---|---|
| In-container Node read-only snapshot query (Local) | `courtzon-backend` | Exit 0; 279 bookings; 23 orphans; 17 missing users; 1,317 orphan notifications |
| Same script (Live) | Live backend container | Exit 0; 9 bookings; 0 orphans; 0 orphan notifications |
| FK/constraint query (Local/Live) | both containers | Exit 0; `bookings.user_id` FK absent on both; `fk_notif_user` present on both |

### E.2 Focused tests
| Command | Result |
|---|---|
| `npx vitest run src/modules/notifications src/infrastructure/queue/__tests__/queue.service.remove-job.spec.ts src/tests/database.transaction.spec.ts src/shared/command/transaction-conn.integration.spec.ts` | **PASS — 42 files / 342 tests**, exit 0 |
| `npx tsc --noEmit` | **PASS**, exit 0 |

Warnings observed are test-expected logs (SMTP failure, DLQ, no event configuration); no test failure.

### E.3 Full backend regression and build (2026-12-07)
| Command | Result |
|---|---|
| `npm test` (`backend/`) | **PASS — 578 files / 7745 tests**, exit 0 |
| `npm run build` (`backend/`) | **PASS**, exit 0; 2,927 translation keys generated |

No new test failures. The full suite includes the CZ-001 recipient, bulk compensation, transaction rollback/release, queue removal, worker digest/scheduled, and existing retry/DLQ tests.

### E.4 Not yet run
- Frontend regression/build (unaffected, but required by release workflow).
- Docker rebuild and Live deployment.
- Live recipient-missing journey.
- Temporary QA cleanup and final residue check.
- Canonical charter CZ-001 row update.

---

## F. Current execution state

### Completed
- Preflight inventory and working-tree preservation check.
- Canonical CZ-001/OI-01/RM-BK evidence review.
- Existing pending implementation and tests inspection.
- Fresh Local/Live orphan and FK measurements.
- Focused CZ-001 tests **342/342 PASS**; TypeScript **PASS**.
- This continuity record created.

### In progress
- Review of single-recipient dispatch enqueue failure and transaction/queue consistency.
- Decision on outbox vs compensation.

### Blocked
- Historical orphan-data repair: **BLOCKED** pending explicit owner decision. No repair attempted.
- Live code-path verification: pending deployment of the fix.

### Remaining risks
- Local orphan notification residue (1,317) is a local-data integrity anomaly; not repaired.
- Live has no orphan bookings, so production data proof is “0 current orphans”, not a repair proof.
- Single-recipient dispatch may still leave a notification row if queue add fails; evaluate and test.
- Crash between DB commit and queue add remains a possible missing-delivery window unless an outbox/recovery mechanism is proven present.

### Exact next action
Inspect the single-recipient `dispatchToUser` enqueue path and decide whether to add the same exact-ID compensation used by bulk dispatch. Then add focused tests, run the full backend suite and build, and proceed to Docker/Git/Live verification.

### What must NOT be repeated
- Do not re-measure the historical counts as if they were current; the fresh Local/Live numbers above are the baseline.
- Do not repair/delete historical bookings or notifications without a separate owner decision.
- Do not reset, stash, clean, switch branches, or stage unrelated files.
- Do not claim Live deployment or closure from a Git push alone.
