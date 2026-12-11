import { createModuleLogger } from '../../../shared/utils/logger.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import type { EventEnvelope } from '../../../shared/event-bus/event-envelope.js';
import type { Worker } from 'bullmq';

/**
 * B39 — durable replay for TERMINAL payment events.
 *
 * `payment:succeeded` / `payment:refunded` already have a durable path through
 * the existing `accounting-replay` subscriber (`ACCOUNTING_REPLAY_EVENTS`).
 * The terminal events below had **no** durable subscriber: their in-memory
 * handlers run only after commit in the same process, so a crash between
 * COMMIT and handler execution lost the booking cancellation / wallet / socket /
 * notification side effects permanently (the outbox poller skips event names
 * that no subscriber is registered for).
 *
 * This subscriber reuses the established mechanism: the durable worker calls
 * `replayPaymentTerminalEvent`, which re-invokes every in-memory handler that is
 * registered for that event name — the same single-source-of-logic pattern as
 * `accounting-event.listener.ts` (`replayDispatch` + `getInMemoryHandlers`).
 * Failures are propagated (never swallowed) so the BullMQ worker retries and the
 * existing `processed_events` marker is written only after success.
 *
 * Initial cursor: `'latest'` (the existing convention). On its FIRST registration
 * the subscriber's `outbox_cursors` row is initialised to
 * `MAX(published_events.id)`; events committed before that moment are therefore
 * **not** replayed. This is deliberate: a full backfill would re-run terminal
 * handlers (booking cancellation, notifications) for historical payments whose
 * in-memory delivery already happened, and a crash-window loss from before this
 * subscriber existed cannot be distinguished from an already-delivered event
 * without an audit. From the first registration onward, every committed terminal
 * event is recovered by the poller. The initial-cursor behaviour is stated in the
 * registration log so it is never silent.
 */
const log = createModuleLogger('payment-terminal-replay');

/** Stable durable subscriber id + BullMQ queue name (one queue, four events). */
export const PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID = 'payment-terminal-replay';
export const PAYMENT_TERMINAL_REPLAY_QUEUE = PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID;

/** Terminal events recovered by this subscriber. `payment:succeeded` is NOT here: it already has a durable path. */
export const PAYMENT_TERMINAL_REPLAY_EVENTS = [
  'payment:failed-event',
  'payment:cancelled-event',
  'payment:expired-event',
  'payment:completed',
] as const;

export const PAYMENT_TERMINAL_REPLAY_ATTEMPTS = 6;
export const PAYMENT_TERMINAL_REPLAY_BACKOFF_MS = 2000;
export const PAYMENT_TERMINAL_REPLAY_CONCURRENCY = 2;
export const PAYMENT_TERMINAL_REPLAY_STARTING_CURSOR = 'latest';

let registered = false;

/** Test-only: clear the guard so the registration can be re-run in a fresh test. */
export function resetPaymentTerminalReplayRegistrationForTests(): void {
  registered = false;
}

/**
 * Dispatch one recovered terminal event to every in-memory handler registered
 * for its name.
 *
 * Fail-closed: this subscriber exists to recover terminal events. If an event
 * reaches it with **no** registered in-memory handler, nothing would execute —
 * recording it as processed would silently drop the recovery, so it is rejected
 * instead (the durable worker then retries and the delivery ends in the DLQ
 * rather than disappearing).
 *
 * A synchronous throw is converted into a rejection (Promise.resolve().then) and
 * `Promise.all` rejects on the first failure, so the durable worker sees a failed
 * delivery and retries it instead of recording it as processed.
 */
export async function replayPaymentTerminalEvent(
  eventName: string,
  payload: unknown,
): Promise<void> {
  const handlers = eventBusV2.getInMemoryHandlers(eventName);
  if (handlers.length === 0) {
    const message =
      `No in-memory handler is registered for terminal payment event "${eventName}" ` +
      `(subscriber ${PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID}); refusing to record it as processed`;
    log.error({ eventName, subscriberId: PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID }, message);
    throw new Error(message);
  }
  try {
    await Promise.all(handlers.map((handler) => Promise.resolve().then(() => handler(payload))));
  } catch (err) {
    log.error({ err, eventName, handlers: handlers.length }, 'Terminal payment replay dispatch failed');
    throw err;
  }
}

export function registerPaymentTerminalReplaySubscribers(): void {
  if (registered) {
    log.info('Terminal payment replay subscribers already registered — skip');
    return;
  }
  registered = true;

  for (const eventName of PAYMENT_TERMINAL_REPLAY_EVENTS) {
    eventBusV2.subscribe({
      subscriberId: PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID,
      eventName,
      queueName: PAYMENT_TERMINAL_REPLAY_QUEUE,
      handler: (envelope: EventEnvelope) => replayPaymentTerminalEvent(envelope.eventName, envelope.payload),
      options: {
        deliveryGuarantee: 'at-least-once',
        attempts: PAYMENT_TERMINAL_REPLAY_ATTEMPTS,
        backoffDelay: PAYMENT_TERMINAL_REPLAY_BACKOFF_MS,
        concurrency: PAYMENT_TERMINAL_REPLAY_CONCURRENCY,
        startingCursor: PAYMENT_TERMINAL_REPLAY_STARTING_CURSOR,
      },
    });
  }

  log.info(
    {
      events: PAYMENT_TERMINAL_REPLAY_EVENTS.length,
      subscriberId: PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID,
      startingCursor: PAYMENT_TERMINAL_REPLAY_STARTING_CURSOR,
    },
    'Terminal payment replay subscribers registered (events before first registration are not replayed)',
  );
}

export async function createPaymentTerminalReplayWorkers(): Promise<Worker[]> {
  // Lazy dynamic import, matching the accounting replay worker: subscriber.worker
  // pulls redis.config/env and must not be imported by unit specs.
  const { createSubscriberWorker } = await import('../../../shared/event-bus/subscriber.worker.js');
  const worker = createSubscriberWorker({
    subscriberId: PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID,
    queueName: PAYMENT_TERMINAL_REPLAY_QUEUE,
    handler: (envelope: EventEnvelope) => replayPaymentTerminalEvent(envelope.eventName, envelope.payload),
    concurrency: PAYMENT_TERMINAL_REPLAY_CONCURRENCY,
    attempts: PAYMENT_TERMINAL_REPLAY_ATTEMPTS,
    backoffDelay: PAYMENT_TERMINAL_REPLAY_BACKOFF_MS,
  });
  log.info({ queue: PAYMENT_TERMINAL_REPLAY_QUEUE }, 'Terminal payment replay worker created');
  return [worker];
}
