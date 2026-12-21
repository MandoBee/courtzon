# Event Delivery Integrity Audit — Atomicity Residual-Risk Wave

Scope: read-only audit of `eventBusV2.emit()` / `emitSafely()` call sites plus the
shared transaction/outbox/queue core. No Live, database, migration, seed,
payment, deployment, or Git publication operation was performed.

## 1. Core contract (verified in source)

| Concern | Behaviour |
|---|---|
| `emit()` signature | `Promise<void>`. The public method returns the internal promise and attaches a no-op rejection observer, so a fire-and-forget caller cannot create a process-level `unhandledRejection`. An awaiting caller still observes the rejection and can roll back. |
| Outbox insert | `publishedEventsRepository.insertOnce()` is awaited in `emitInternal()`. Failures are counted (`courtzon_eventbus_emit_failed_total`), logged as `event.publish_failed`, and rethrown to awaiting callers. |
| Transaction binding | Explicit `conn` wins; otherwise `getTransactionConnection()` from `AsyncLocalStorage`. The outbox row therefore uses the same connection as the business transaction. |
| Duplicate protection | `insertOnce()` returns `false` on `ER_DUP_ENTRY`. `emit()` then increments `courtzon_eventbus_emit_duplicate_total`, logs `event.duplicate_skipped`, and skips in-memory/queue side effects. No duplicate notification is produced. |
| Pre-commit | Hooks are buffered in the ALS transaction context. They are discarded on rollback and flushed only after `COMMIT`. |
| Post-commit | Queue enqueue failures are logged/counted (`courtzon_eventbus_enqueue_failed_total`) and never roll back committed work. In-memory handler sync throws and async rejections are caught/logged; later handlers still run. |
| Handler waiting | `await emit()` does **not** await `eventBusV2.on()` handlers. Durable `subscribe()`/BullMQ workers await their handlers, dedupe via `processed_events`, and retry using BullMQ `jobId` + attempts/backoff. |
| `emitSafely()` | Best-effort variant: awaits `emit()`, logs/counts failure, returns `false`. Available for explicit post-commit signals; no production call site was migrated in this wave. |
| Outbox recovery | `OutboxPoller` is started in `normal-server.ts` and can replay committed rows for registered subscribers. |

No new outbox table or schema change was introduced; the existing
`published_events` table is the outbox.

## 2. Call-site inventory

Source scan (excluding specs/integration tests): **285** `eventBusV2.emit*()`
calls.

| Pattern | Count | State after this wave |
|---|---:|---|
| `await emit(...)` | 44 | Awaiting callers still receive persistence failures; transaction owners can roll back. |
| `emit(...).catch(...)` | 12 | Explicitly handled; unchanged. |
| No `await` / ineffective sync `try{}catch{}` / `void` | 229 | Previously could surface an outbox rejection as `unhandledRejection`; now the EventBus boundary observer prevents that. No call-site edits and no automatic `await` were added. (The earlier "230" figure counted 11 handled promises; the corrected count is 229.) |

Financial/accounting subset (accounting, financial, wallet, settlement,
marketplace, booking, payment, refund): **72** unawaited calls without an
explicit promise handler. These are covered by the boundary fix and by the
`unawaited outbox failure never becomes an unhandled rejection` regression
test.

### Material financial/accounting call sites

- Accounting: `year-closing.service.ts:149,243`; `accounting.controller.ts:956`; `financial/application/accounting-event.listener.ts:958`.
- Financial: `financial-entitlement.service.ts:50,83,110,175,310,340,383`; `ledger.service.ts:41,69`; `financial-entitlement.worker.ts:24`.
- Wallet: `wallet.service.ts:116,125,133,184,193,201`; `wallet-payment.listener.ts:104,112`; `withdrawal.service.ts:64,123,159`.
- Settlement: `gateway-settlement.service.ts:276,397`; `unified-settlement.service.ts:164,296,378` (awaited).
- Booking: `booking.service.ts:458,533,552,855,927,1418,2025,2371,2414,2674,2861,3046,3055`; `booking-payment.listener.ts:103,290`; `recurring-payment.service.ts:556`; `booking-settlement-eligibility.worker.ts:33`.
- Marketplace: `marketplace.service.ts:99,203,638,664,1324,1332,1334,1339,1341,1346,1482,1522,1717,1727,1932,2154,2175,2344`; `marketplace-complaint.service.ts:137,241,262,289,308,336,363,402,411,442,474,482,516,542,762,783`.
- Payment/refund (awaited): `payment.service.ts:507,705,712,720,728,963,1432,1574,1649`; `refund-case.service.ts:166,273,398,511`.
- Other awaited examples: `match-result.service.ts:207-817`, `tournament-refund.service.ts:380,527`, `command-pipeline.ts:79`.

Paths are relative to `backend/`.

## 3. Findings and disposition

1. **B33 class (229 unhandled-emit candidates) — mitigated at the EventBus boundary.** The core now attaches its own rejection observer. Awaiting behaviour and error propagation are unchanged, so transactional callers keep atomicity. No call sites were rewritten.
2. **Listener failure policy — intentionally unchanged.** In-memory listener failures remain best-effort and observable in logs; they do not fail the business operation. Financial audit listener findings D1–D5 from the earlier review remain documented and were not modified.
3. **Duplicate/retry — existing mechanisms retained.** ULID + unique `published_events.event_id` + `insertOnce()` dedup + subscriber `processed_events` dedup + BullMQ retry/backoff. No new schema or business-key idempotency was introduced in this wave.
4. **Post-commit safety — preserved.** Queue failures and in-memory handler failures after commit never roll back committed business work.

## 4. Verification

- Targeted Vitest: 6 files / 74 tests PASS (`event-bus.failure-regression`, `event-bus.transaction-safe`, `unified-settlement.service`, `booking-settlement-unification`, `transaction-wrapper-lifecycle`, `wave-b-application-repository`).
- Backend full unit suite: PASS — 521 files / 7094 tests (timeout flags `--hookTimeout=30000 --testTimeout=15000`).
- Backend TypeScript `npx tsc --noEmit`: PASS; `npm run build`: PASS.
- `node scripts/ci-validate.js`: PASS (0 errors, 1 warning).
- `git diff --check`: PASS.

Manual UAT, Android/iPhone verification, integration tests using
Testcontainers, Paymob, Live/Coolify/Hostinger operations, commits and
deployment were **NOT RUN / not permitted in this wave**.

## 5. Independent re-verification (2026-11-27)

A separate read-only audit re-checked the whole chain instead of relying on the
earlier passing suite. It confirmed the transaction contract
(`begin → commit → release → afterCommit`, rollback discards hooks, booking owns
the connection for Booking↔Settlement) and the EventBus dedup contract
(`insertOnce()` duplicate skips all delivery). It also found four defects that
the earlier tests did not expose:

| # | Defect | Evidence | Fix |
|---|---|---|---|
| 1 | A failed `published_events` INSERT inside a fire-and-forget `emit()` was logged/counted and swallowed. With no row in the outbox, `OutboxPoller` had nothing to recover — a committed business transaction could permanently lose a financial event. | `event-bus.v2.ts` catch + `outbox-poller.ts` scan | The retry record is now written to `dead_letter_entries` on the **same transaction connection** (`persistOutboxRetryRecord`), so commit keeps it and rollback removes it. A BullMQ `process_outbox_retry` job is registered via `onAfterCommit` **synchronously** before the DLQ write settles (avoids missing the owner's hook flush), and `sweep_outbox_retry_dlq` recovers rows when Redis was down. Retry re-inserts via `insertOnce()` and lets `OutboxPoller` own delivery; duplicates resolve the DLQ row. |
| 2 | Subscriber deliveries that exhausted BullMQ retries were only logged; the event was never re-driven. | `subscriber.worker.ts` `worker.on('failed')` | On exhaustion write `event-bus.subscriber-exhausted` to `dead_letter_entries`; `sweep_subscriber_dlq` re-enqueues it and `processed_events` prevents duplicate side effects. |
| 3 | B35-3: the `settlement:paid` accounting listener swallowed GL errors after some legs had posted, so the replay worker marked the event processed with a partial journal. | `accounting-event.listener.ts` catch | Re-throw non-`ER_DUP_ENTRY` errors; `hasPosting()`/`uk_dedup` make a full retry idempotent. |
| 4 | B35-2: recovery-collection counters advanced even when the GL posting was skipped as an idempotent duplicate. | `booking-settlement.service.ts` | Gate `updateOrgRecoveryCollected`/`updateRecoveryCollected` on `postAccountingEvent()` returning `true`. |

No schema, migration, seed, permission, or accounting-rule change was made.
D1–D5 remain documented-only findings. The historical `230` call-site figure was
corrected to **229** (44 awaited, 12 with `.catch`, 229 without).

### Residual risks (not fixed, disclosed)

- If both the DLQ INSERT and the BullMQ enqueue fail in the same incident, the
  fast path is gone; only the 60-second DLQ sweeper can recover. The same-connection
  write was chosen deliberately: an independent connection would require a
  rollback hook and could replay a phantom event after a crash.
- Subscribers registered with `startingCursor: 'latest'` set their cursor to
  `MAX(published_events.id)` at registration. Rows committed before that point
  are not replayed. Changing all financial subscribers to a persisted cursor is
  a separate, larger policy change and was not made here.
- In-memory `on()` handlers remain best-effort (logged, not retried); financial
  correctness is carried by durable subscribers + `processed_events`.
- The 241 non-awaited `emit()` calls were classified (CRITICAL/HIGH/LOW); no
  mechanical `await` was added because that would change transaction boundaries.

### Verification after the fixes

- Targeted Vitest: **8 files / 107 tests PASS**.
- Full backend suite: **521 files / 7107 tests PASS**
  (`--hookTimeout=30000 --testTimeout=15000`).
- `npx tsc --noEmit`: PASS; `npm run build`: PASS; `node scripts/ci-validate.js`:
  PASS (0 errors, 1 warning); `git diff --check`: PASS.

## 6. CZ-033 audit addendum — later counts are not a rerun (2026-12-02)

This section is an appended note only; it does not alter any result, finding, or fix recorded above.

- The figures in §4 (**521 files / 7,094 tests**) and in §5 "Verification after the fixes"
  (**521 files / 7,107 tests**) are **historical results** from the 2026-11-27 wave. They were not
  re-executed as part of this addendum.
- For comparison only, the CZ-033 repository audit (2026-12-02) reported the latest known full
  backend unit-suite count as **546 files / 7,312 tests**. That is a **reported count from the
  audit**, not a newly executed test result, and it neither replaces nor invalidates the historical
  results above.
- No event-delivery source or test file was changed by this addendum. No test, Docker, database,
  Paymob, CI, or Live operation was performed.

Status impact: none. Official percentages and phase states remain under
`docs/release/COURTZON_RELEASE_PROGRESS.md` (Phase 5 = 90%, Phase 6 = 50%, Phase 7 = 10%,
overall = 56%).
