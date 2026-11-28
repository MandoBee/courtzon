import { Worker } from 'bullmq';
import { getRedisClient } from '../../infrastructure/redis/redis.client.js';
import { getPool } from '../../database/mysql.js';
import { createModuleLogger } from '../utils/logger.js';
import { processedEventsRepository } from '../../infrastructure/event-bus/processed-events.repository.js';
import { deadLetterRepository } from '../../infrastructure/dead-letter/dead-letter.repository.js';
import { queueService, customBackoff } from '../../infrastructure/queue/queue.service.js';
import { registry } from '../../infrastructure/metrics/metrics.js';
import client from 'prom-client';
import type { EventEnvelope } from './event-envelope.js';
import type { SubscriberWorkerConfig } from './event-bus.types.js';

const log = createModuleLogger('event-bus');

const subscriberDuration = new client.Histogram({
  name: 'courtzon_eventbus_subscriber_duration_seconds',
  help: 'Subscriber handler execution time',
  labelNames: ['event_name'] as const,
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
  registers: [registry],
});

const subscriberErrorsTotal = new client.Counter({
  name: 'courtzon_eventbus_subscriber_errors_total',
  help: 'Total subscriber handler errors',
  labelNames: ['event_name'] as const,
  registers: [registry],
});

const processedTotal = new client.Counter({
  name: 'courtzon_eventbus_subscriber_processed_total',
  help: 'Total events processed/skipped by subscriber workers',
  labelNames: ['event_name', 'result'] as const,
  registers: [registry],
});

export const SUBSCRIBER_DLQ_MESSAGE_TYPE = 'event-bus.subscriber-exhausted';
export const SUBSCRIBER_DLQ_SWEEP_JOB = 'sweep_subscriber_dlq';

/** Persist an exhausted delivery instead of losing it to a log line. */
async function recordSubscriberDeadLetter(
  subscriberId: string,
  envelope: EventEnvelope,
  err: unknown,
): Promise<void> {
  const messageId = `${envelope.eventId}:${subscriberId}`.slice(0, 128);
  const existing = await deadLetterRepository.findPendingByMessageIdAndType(
    messageId,
    SUBSCRIBER_DLQ_MESSAGE_TYPE,
  );
  if (existing) return;
  await deadLetterRepository.insert({
    messageId,
    messageType: SUBSCRIBER_DLQ_MESSAGE_TYPE,
    messageCategory: 'event',
    source: 'event-bus.subscriber',
    subscriberId,
    correlationId: envelope.correlationId || undefined,
    causationId: envelope.causationId || undefined,
    payload: envelope as unknown as Record<string, unknown>,
    errorMessage: err instanceof Error ? err.message : String(err),
    errorStack: err instanceof Error ? err.stack : undefined,
  });
}

/**
 * Re-enqueue durable subscriber deliveries that exhausted their BullMQ retries.
 * processed_events still dedupes on the consumer side, so replay is safe.
 */
export async function handleSubscriberDlqSweep(): Promise<void> {
  const rows = await deadLetterRepository.findRetryableByType(SUBSCRIBER_DLQ_MESSAGE_TYPE, 100);
  for (const row of rows) {
    const envelope = row.payload as EventEnvelope | null;
    const queueName = row.subscriber_id;
    if (!envelope?.eventId || !queueName) {
      await deadLetterRepository.markResolved(row.id, 'ignored');
      continue;
    }
    try {
      await queueService.addToQueue(queueName, envelope as unknown as Record<string, unknown>, {
        jobId: `${envelope.eventId}--${queueName}--replay-${row.retry_count}`,
        attempts: 6,
        backoffDelay: 2000,
      });
      await deadLetterRepository.markResolved(row.id, 'resolved');
    } catch (err) {
      await deadLetterRepository.incrementRetry(row.id);
      log.error({ err, deadLetterId: row.id, eventId: envelope.eventId }, 'event.subscriber_dlq_replay_failed');
    }
  }
}

export function createSubscriberWorker(config: SubscriberWorkerConfig): Worker {
  const worker = new Worker(
    config.queueName,
    async (job) => {
      const envelope = job.data as EventEnvelope;
      const subscriberId = config.subscriberId;
      const start = Date.now();

      if (await processedEventsRepository.hasBeenProcessed(envelope.eventId, subscriberId)) {
        log.debug({ eventId: envelope.eventId, subscriberId }, 'event.skipped');
        processedTotal.inc({ event_name: envelope.eventName, result: 'skipped' });
        return { status: 'skipped', reason: 'already_processed' };
      }

      try {
        await config.handler(envelope);

        await processedEventsRepository.recordProcessing(envelope.eventId, subscriberId);

        const duration = (Date.now() - start) / 1000;
        subscriberDuration.observe({ event_name: envelope.eventName }, duration);
        processedTotal.inc({ event_name: envelope.eventName, result: 'processed' });

        log.info({ eventId: envelope.eventId, subscriberId, duration }, 'event.processed');
        return { status: 'processed' };
      } catch (err: any) {
        subscriberErrorsTotal.inc({ event_name: envelope.eventName });
        log.warn({ err, eventId: envelope.eventId, subscriberId, attempt: job.attemptsMade },
          'event.failed');
        throw err;
      }
    },
    {
      connection: getRedisClient(),
      concurrency: config.concurrency,
      lockDuration: 30000,
      stalledInterval: 15000,
      settings: {
        backoffStrategy: (attemptsMade: number, type?: string) =>
          (type === 'custom' ? customBackoff(attemptsMade) : -1),
      },
    },
  );

  worker.on('failed', (job, err) => {
    if (job && job.attemptsMade >= (job.opts?.attempts || 6)) {
      log.error({ eventId: job.data.eventId, subscriberId: config.subscriberId, err },
        'event.dead_letter');
      void recordSubscriberDeadLetter(config.subscriberId, job.data as EventEnvelope, err)
        .catch((dlqErr) =>
          log.error({ dlqErr, eventId: job.data.eventId }, 'event.subscriber_dead_letter_write_failed'),
        );
    }
  });

  return worker;
}
