import type mysql from 'mysql2/promise';
import { getPool } from '../../database/mysql.js';
import { createModuleLogger } from '../utils/logger.js';
import { createEnvelope, type EventEnvelope, type EnvelopeContext } from './event-envelope.js';
import { publishedEventsRepository, type PublishedEventCreate } from '../../infrastructure/event-store/published-events.repository.js';
import { deadLetterRepository } from '../../infrastructure/dead-letter/dead-letter.repository.js';
import { onAfterCommit, isInTransaction, getTransactionConnection } from '../../database/database.transaction.js';
import { queueService, type OutboxRetryJob } from '../../infrastructure/queue/queue.service.js';
import { registry } from '../../infrastructure/metrics/metrics.js';
import client from 'prom-client';
import type { SubscriberRegistration } from './event-bus.types.js';

const log = createModuleLogger('event-bus');

/** Durable retry jobs used when the outbox INSERT fails after business commit. */
export const OUTBOX_RETRY_JOB = 'process_outbox_retry';
export const OUTBOX_RETRY_DLQ_SWEEP_JOB = 'sweep_outbox_retry_dlq';
const OUTBOX_RETRY_MESSAGE_TYPE = 'event-bus.outbox-retry';
const OUTBOX_RETRY_SUBSCRIBER_ID = 'event-bus.outbox-retry';
const OUTBOX_RETRY_ATTEMPTS = 12;
const OUTBOX_RETRY_DLQ_DELAY_MS = 60_000;

const emitTotal = new client.Counter({
  name: 'courtzon_eventbus_emit_total',
  help: 'Total number of EventBus emit() calls',
  labelNames: ['event_name'] as const,
  registers: [registry],
});

const emitFailedTotal = new client.Counter({
  name: 'courtzon_eventbus_emit_failed_total',
  help: 'Total number of EventBus emits that failed to persist to the outbox',
  labelNames: ['event_name'] as const,
  registers: [registry],
});

const emitDuplicateTotal = new client.Counter({
  name: 'courtzon_eventbus_emit_duplicate_total',
  help: 'Total number of EventBus emits skipped because the event_id already exists',
  labelNames: ['event_name'] as const,
  registers: [registry],
});

const enqueueTotal = new client.Counter({
  name: 'courtzon_eventbus_enqueue_total',
  help: 'Total number of events enqueued to subscriber queues',
  labelNames: ['queue'] as const,
  registers: [registry],
});

const enqueueFailedTotal = new client.Counter({
  name: 'courtzon_eventbus_enqueue_failed_total',
  help: 'Total number of enqueue failures',
  labelNames: ['queue'] as const,
  registers: [registry],
});

function toOutboxRetryJob(envelope: EventEnvelope): OutboxRetryJob {
  return {
    eventId: envelope.eventId,
    eventName: envelope.eventName,
    schemaVersion: envelope.schemaVersion,
    occurredAt: envelope.occurredAt,
    correlationId: envelope.correlationId,
    causationId: envelope.causationId,
    actorId: envelope.actorId,
    aggregateType: envelope.aggregateType,
    aggregateId: envelope.aggregateId,
    aggregateVersion: envelope.aggregateVersion,
    payload: envelope.payload,
    metadata: envelope.metadata as Record<string, unknown>,
  };
}

function toPublishedEventCreate(job: OutboxRetryJob): PublishedEventCreate {
  return {
    eventId: job.eventId,
    eventName: job.eventName,
    aggregateType: job.aggregateType,
    aggregateId: job.aggregateId,
    aggregateVersion: job.aggregateVersion,
    correlationId: job.correlationId,
    causationId: job.causationId,
    payload: job.payload,
    metadata: job.metadata,
    occurredAt: new Date(job.occurredAt),
    schemaVersion: job.schemaVersion,
  };
}

/**
 * Persist the durable retry record on the SAME connection as the originating
 * business transaction. A later rollback removes this row with the business
 * work; a commit leaves it durable even if Redis is unavailable. That is the
 * missing half of "no silently lost financial event" for non-awaited callers.
 */
async function persistOutboxRetryRecord(
  envelope: EventEnvelope,
  error: unknown,
  conn?: mysql.PoolConnection,
): Promise<number | undefined> {
  const job = toOutboxRetryJob(envelope);
  const message = error instanceof Error ? error.message : String(error);
  try {
    const existing = await deadLetterRepository.findPendingByMessageIdAndType(
      envelope.eventId,
      OUTBOX_RETRY_MESSAGE_TYPE,
      conn,
    );
    if (existing) return existing.id;
    return await deadLetterRepository.insert({
      messageId: envelope.eventId,
      messageType: OUTBOX_RETRY_MESSAGE_TYPE,
      messageCategory: 'event',
      source: 'event-bus',
      subscriberId: OUTBOX_RETRY_SUBSCRIBER_ID,
      correlationId: envelope.correlationId || undefined,
      causationId: envelope.causationId || undefined,
      payload: job as unknown as Record<string, unknown>,
      errorMessage: message,
      errorStack: error instanceof Error ? error.stack : undefined,
      nextRetryAt: new Date(Date.now() + OUTBOX_RETRY_DLQ_DELAY_MS),
    }, conn);
  } catch (dlqErr) {
    log.error({ dlqErr, eventId: envelope.eventId }, 'event.outbox_retry_dlq_failed');
    return undefined;
  }
}

/** Enqueue the fast BullMQ retry only after the business transaction commits. */
async function scheduleOutboxRetry(envelope: EventEnvelope, deadLetterId?: number): Promise<void> {
  const job = toOutboxRetryJob(envelope);
  if (deadLetterId !== undefined) job.deadLetterId = deadLetterId;
  try {
    await queueService.add(OUTBOX_RETRY_JOB, job, {
      jobId: `outbox-retry--${envelope.eventId}`,
      attempts: OUTBOX_RETRY_ATTEMPTS,
      backoff: { type: 'custom', delay: 2000 } as any,
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });
  } catch (queueErr) {
    // The DLQ row remains; the periodic sweeper retries when Redis returns.
    log.error({ queueErr, eventId: envelope.eventId }, 'event.outbox_retry_enqueue_failed');
  }
}

/**
 * Restore a failed published_events row. Delivery is then owned by OutboxPoller,
 * so this handler must never invoke in-memory handlers or subscriber queues.
 */
export async function handleOutboxRetry(job: OutboxRetryJob): Promise<void> {
  try {
    const inserted = await publishedEventsRepository.insertOnce(toPublishedEventCreate(job));
    if (!inserted) {
      log.info({ eventId: job.eventId }, 'event.outbox_retry_duplicate');
    }
  } catch (err) {
    if (job.deadLetterId) {
      await deadLetterRepository.incrementRetry(job.deadLetterId).catch((dlqErr) =>
        log.error({ dlqErr, deadLetterId: job.deadLetterId }, 'event.outbox_retry_increment_failed'),
      );
    }
    throw err;
  }

  if (job.deadLetterId) {
    await deadLetterRepository.markResolved(job.deadLetterId, 'resolved').catch((dlqErr) =>
      log.error({ dlqErr, deadLetterId: job.deadLetterId }, 'event.outbox_retry_resolve_failed'),
    );
  }
}

/** Fallback sweep for retries whose BullMQ job was lost during a Redis outage. */
export async function handleOutboxRetryDlqSweep(): Promise<void> {
  const rows = await deadLetterRepository.findRetryableByType(OUTBOX_RETRY_MESSAGE_TYPE, 100);
  for (const row of rows) {
    const job = row.payload as OutboxRetryJob | null;
    if (!job?.eventId) {
      await deadLetterRepository.markResolved(row.id, 'ignored');
      continue;
    }
    try {
      await handleOutboxRetry({ ...job, deadLetterId: row.id });
    } catch (err) {
      // handleOutboxRetry has already pushed next_retry_at forward.
      log.error({ err, deadLetterId: row.id, eventId: job.eventId }, 'event.outbox_retry_sweep_failed');
    }
  }
}

class EventBusV2 {
  private subscribers = new Map<string, SubscriberRegistration[]>();
  private inMemoryHandlers = new Map<string, Array<(data: any) => void>>();

  subscribe(registration: SubscriberRegistration): void {
    const { eventName, subscriberId } = registration;
    const existing = this.subscribers.get(eventName) || [];
    existing.push(registration);
    this.subscribers.set(eventName, existing);

    if (registration.options?.startingCursor === 'latest') {
      this.initCursorLatest(subscriberId, registration.queueName);
    } else {
      this.initCursorAt(subscriberId, registration.queueName, typeof registration.options?.startingCursor === 'number' ? registration.options.startingCursor : 0);
    }

    log.info({ subscriberId, eventName, queueName: registration.queueName }, 'subscriber.registered');
  }

  private async initCursorLatest(subscriberId: string, queueName: string): Promise<void> {
    try {
      const pool = getPool();
      const [rows] = await pool.execute('SELECT COALESCE(MAX(id), 0) as max_id FROM published_events');
      const maxId = (rows as any[])[0]?.max_id || 0;
      await pool.execute(
        'INSERT IGNORE INTO outbox_cursors (subscriber_id, last_event_id) VALUES (?, ?)',
        [queueName || subscriberId, maxId],
      );
    } catch (err) {
      log.warn({ subscriberId, err }, 'subscriber.cursor_init_failed');
    }
  }

  private async initCursorAt(subscriberId: string, queueName: string, eventId: number): Promise<void> {
    try {
      const pool = getPool();
      await pool.execute(
        'INSERT IGNORE INTO outbox_cursors (subscriber_id, last_event_id) VALUES (?, ?)',
        [queueName || subscriberId, eventId],
      );
    } catch (err) {
      log.warn({ subscriberId, err }, 'subscriber.cursor_init_failed');
    }
  }

  /**
   * Public emit contract.
   *
   * The returned promise is the SAME promise used internally, so awaiting
   * callers still observe (and can roll back on) outbox persistence failures.
   * Attaching a no-op rejection observer here means a fire-and-forget caller
   * cannot turn that failure into a process-level unhandled rejection. Failure
   * logging/counting happens in emitInternal before the rejection is returned;
   * no duplicate event or duplicate delivery is introduced.
   */
  emit(
    eventName: string,
    payload: Record<string, unknown>,
    context?: Partial<EnvelopeContext>,
    conn?: mysql.PoolConnection,
  ): Promise<void> {
    const work = this.emitInternal(eventName, payload, context, conn);
    void work.catch(() => {});
    return work;
  }

  private async emitInternal(
    eventName: string,
    payload: Record<string, unknown>,
    context?: Partial<EnvelopeContext>,
    conn?: mysql.PoolConnection,
  ): Promise<void> {
    const envContext: EnvelopeContext = {
      aggregateType: context?.aggregateType || 'unknown',
      aggregateId: context?.aggregateId || '0',
      aggregateVersion: context?.aggregateVersion || 1,
      correlationId: context?.correlationId,
      causationId: context?.causationId,
      actorId: context?.actorId,
      metadata: context?.metadata,
      schemaVersion: context?.schemaVersion,
    };

    const envelope = createEnvelope(eventName, payload, envContext);
    // Bind the outbox insert to the current transaction whenever emit() is
    // called from a transaction owner. Without this, a rolled-back business
    // transaction could leave a durable published_events row whose delivery
    // hook was discarded - the outbox poller would later publish a phantom.
    const outboxConn = conn ?? getTransactionConnection();

    let inserted = false;
    try {
      inserted = await publishedEventsRepository.insertOnce({
        eventId: envelope.eventId,
        eventName: envelope.eventName,
        aggregateType: envelope.aggregateType,
        aggregateId: envelope.aggregateId,
        aggregateVersion: envelope.aggregateVersion,
        correlationId: envelope.correlationId,
        causationId: envelope.causationId,
        payload: envelope.payload,
        metadata: envelope.metadata as Record<string, unknown>,
        occurredAt: new Date(envelope.occurredAt),
        schemaVersion: envelope.schemaVersion,
      }, outboxConn ?? undefined);
    } catch (err) {
      emitFailedTotal.inc({ event_name: eventName });
      log.error({ err, eventName, eventId: envelope.eventId }, 'event.publish_failed');
      // A non-awaited caller would otherwise commit its business work and lose
      // this event forever. Persist the retry record on the same connection so
      // it commits/rolls back with the business work. The after-commit hook is
      // registered SYNCHRONOUSLY, before the DLQ write settles: a fire-and-
      // forget emitter must not miss the owner's hook flush just because the
      // DLQ insert was still in flight. Await the write before rejecting so the
      // caller cannot commit concurrently on the same connection.
      const persisted = persistOutboxRetryRecord(envelope, err, outboxConn ?? undefined);
      onAfterCommit(async () => scheduleOutboxRetry(envelope, await persisted));
      await persisted;
      throw err;
    }

    if (!inserted) {
      // The outbox row already exists. Its original delivery is the single
      // authoritative one; replaying in-memory/queue side effects here would
      // duplicate notifications. Durable subscribers still dedupe via
      // processed_events, so skipping is safe for both paths.
      emitDuplicateTotal.inc({ event_name: eventName });
      log.info({ eventName, eventId: envelope.eventId }, 'event.duplicate_skipped');
      return;
    }

    emitTotal.inc({ event_name: eventName });

    const subs = this.subscribers.get(eventName) || [];
    const handlers = this.inMemoryHandlers.get(eventName) || [];

    if (isInTransaction()) {
      onAfterCommit(async () => {
        for (const sub of subs) {
          try {
            await queueService.addToQueue(sub.queueName, envelope as unknown as Record<string, unknown>, {
              jobId: `${envelope.eventId}--${sub.queueName}`,
              attempts: sub.options?.attempts ?? 6,
              backoffDelay: sub.options?.backoffDelay ?? 2000,
            });
            enqueueTotal.inc({ queue: sub.queueName });
          } catch (err) {
            enqueueFailedTotal.inc({ queue: sub.queueName });
            log.error({ err, queue: sub.queueName, eventId: envelope.eventId }, 'event.enqueue_failed');
          }
        }

        for (const handler of handlers) {
          try {
            const result = (handler as any)(envelope.payload);
            if (result && typeof result.catch === 'function') {
              result.catch((err: unknown) =>
                log.error({ err, eventName }, 'event.in_memory_handler_failed'),
              );
            }
          } catch (err) {
            log.error({ err, eventName }, 'event.in_memory_handler_failed');
          }
        }
      });
    } else {
      for (const handler of handlers) {
        try {
          const result = (handler as any)(envelope.payload);
          if (result && typeof result.catch === 'function') {
            result.catch((err: unknown) =>
              log.error({ err, eventName }, 'event.in_memory_handler_failed'),
            );
          }
        } catch (err) {
          log.error({ err, eventName }, 'event.in_memory_handler_failed');
        }
      }

      if (subs.length > 0) {
        onAfterCommit(async () => {
          for (const sub of subs) {
            try {
              await queueService.addToQueue(sub.queueName, envelope as unknown as Record<string, unknown>, {
                jobId: `${envelope.eventId}--${sub.queueName}`,
                attempts: sub.options?.attempts ?? 6,
                backoffDelay: sub.options?.backoffDelay ?? 2000,
              });
              enqueueTotal.inc({ queue: sub.queueName });
            } catch (err) {
              enqueueFailedTotal.inc({ queue: sub.queueName });
              log.error({ err, queue: sub.queueName, eventId: envelope.eventId }, 'event.enqueue_failed');
            }
          }
        });
      }
    }
  }

  /**
   * Best-effort variant for post-commit / notification-style emissions: an
   * outbox persistence failure is awaited, logged and counted, never allowed
   * to become an unhandled rejection or to invalidate a committed business
   * result. Transactional callers that require atomicity must use emit().
   */
  async emitSafely(
    eventName: string,
    payload: Record<string, unknown>,
    context?: Partial<EnvelopeContext>,
    conn?: mysql.PoolConnection,
  ): Promise<boolean> {
    try {
      await this.emit(eventName, payload, context, conn);
      return true;
    } catch (err) {
      log.error({ err, eventName }, 'event.emit_safely_failed');
      return false;
    }
  }

  on(eventName: string, handler: (data: any) => void): void {
    const existing = this.inMemoryHandlers.get(eventName) || [];
    existing.push(handler);
    this.inMemoryHandlers.set(eventName, existing);
  }

  /** In-memory handlers registered for an event (used by durable replay dispatchers). */
  getInMemoryHandlers(eventName: string): Array<(data: any) => void> {
    return this.inMemoryHandlers.get(eventName) || [];
  }

  getSubscribersFor(eventName: string): SubscriberRegistration[] {
    return this.subscribers.get(eventName) || [];
  }

  getAllSubscriberIds(): string[] {
    const ids = new Set<string>();
    for (const subs of this.subscribers.values()) {
      for (const sub of subs) {
        ids.add(sub.queueName || sub.subscriberId);
      }
    }
    return Array.from(ids);
  }
}

export const eventBusV2 = new EventBusV2();
