import { Queue, type JobsOptions } from 'bullmq';
import { getRedisClient } from '../redis/redis.client.js';
import { createModuleLogger } from '../../shared/utils/logger.js';

const log = createModuleLogger('queue');

export type JobType = 'send_email' | 'process_settlement' | 'cancel_expired_bookings' | 'database_backup'
  | 'saga_repair'
  | 'run_settlements' | 'auto_complete_bookings' | 'sync_pending_payments' | 'expire_stale_payments'
  | 'process_notification' | 'send_notification_batch'
  | 'process_notification_digest' | 'send_scheduled_notification' | 'process_dead_letter'
  | 'retry_failed_deliveries' | 'trigger_digest_processing' | 'run_cleanup'
  | 'cancel_abandoned_orders'
  | 'expire_subscriptions'
  | 'send_subscription_reminders'
  | 'expire_memberships'
  | 'send_membership_reminders'
  | 'booking_settlement_eligibility'
  | 'activate_entitlements'
  | 'complaint_period_activation'
  | 'complaint_receipt_timeout'
  | 'complaint_collection_escalation'
  | 'match_result_deadlines'
  | 'match_lifecycle'
  | 'expire_academy_holds'
  // G11.4 — tournament entitlement activation (CARD after gateway settlement,
  // CASH after the current draw is locked).
  | 'tournament_entitlement_activation'
  // G11.22 P2 — membership subscription lifecycle sweeps.
  | 'membership_subscription_expiry'
  | 'membership_installment_overdue'
  | 'membership_subscription_reminders'
  // Outbox durability: retry a published_events INSERT that failed after the
  // originating business transaction committed, and sweep the DB-backed
  // fallback when Redis/queue delivery is unavailable.
  | 'process_outbox_retry'
  | 'sweep_outbox_retry_dlq'
  | 'sweep_subscriber_dlq';

export interface EmailAttachment {
  filename: string;
  path: string;
  contentType?: string;
}

export interface SendEmailJob {
  to: string;
  subject: string;
  body: string;
  html?: string;
  attachments?: EmailAttachment[];
}

export interface ProcessSettlementJob {
  orgId: number;
  periodStart: string;
  periodEnd: string;
}

export interface CancelExpiredBookingsJob {
  cutoffMinutes?: number;
}

export interface ExpireAcademyHoldsJob {
  _?: undefined;
}

export interface SagaRepairJob {
  /** Grace window (minutes) before a session-less coach booking is treated as stale. */
  graceMinutes?: number;
}

export interface DatabaseBackupJob {
  pruneOldHours?: number;
}

export interface RunSettlementsJob {
  _?: undefined;
}

export interface AutoCompleteBookingsJob {
  _?: undefined;
}

export interface SyncPendingPaymentsJob {
  _?: undefined;
}

export interface ExpireStalePaymentsJob {
  timeoutMinutes?: number;
}

export interface ProcessNotificationJob {
  notificationId: number;
  userId: number;
  channel: 'in_app' | 'push' | 'email' | 'sms';
  deliveryId: number;
  templateId?: number;
  locale?: string;
  eventName?: string;
  categorySlug?: string;
  title: string;
  body?: string;
  actionKey?: string;
  actionPayload?: Record<string, any>;
  actions?: any[];
  imageUrls?: Record<string, string>;
  priority?: string;
  organisationId?: number;
  branchId?: number;
  relatedEntityType?: string;
  relatedEntityId?: string;
  senderId?: number;
}

export interface SendNotificationBatchJob {
  items: Array<Omit<ProcessNotificationJob, 'channel'>>;
  channel: 'in_app' | 'push' | 'email' | 'sms';
}

export interface ProcessNotificationDigestJob {
  userId: number;
  categorySlug: string;
  eventName: string;
  windowId: number;
  count: number;
  /** Deterministic per-recipient/frequency/window key used to suppress retry duplicates. */
  idempotencyKey?: string;
}

export interface SendScheduledNotificationJob {
  templateId: number;
  userId: number;
  scheduledAt: Date;
  payload: Record<string, any>;
  locale: string;
}

export interface ProcessDeadLetterJob {
  deadLetterId: number;
}

export interface RetryFailedDeliveriesJob {
  maxRetries?: number;
}

/** Payload for a durable retry of a failed published_events INSERT. */
export interface OutboxRetryJob {
  eventId: string;
  eventName: string;
  schemaVersion: number;
  occurredAt: string;
  correlationId: string;
  causationId: string;
  actorId: number | null;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: number;
  payload: Record<string, unknown>;
  metadata: Record<string, unknown>;
  /** Set when a dead_letter_entries row backs this retry. */
  deadLetterId?: number;
}

export interface OutboxRetryDlqSweepJob {
  _?: undefined;
}

export interface SubscriberDlqSweepJob {
  _?: undefined;
}

export type JobPayloadMap = {
  send_email: SendEmailJob;
  process_settlement: ProcessSettlementJob;
  cancel_expired_bookings: CancelExpiredBookingsJob;
  saga_repair: SagaRepairJob;
  database_backup: DatabaseBackupJob;
  run_settlements: RunSettlementsJob;
  auto_complete_bookings: AutoCompleteBookingsJob;
  sync_pending_payments: SyncPendingPaymentsJob;
  expire_stale_payments: ExpireStalePaymentsJob;
  process_notification: ProcessNotificationJob;
  send_notification_batch: SendNotificationBatchJob;
  process_notification_digest: ProcessNotificationDigestJob;
  send_scheduled_notification: SendScheduledNotificationJob;
  process_dead_letter: ProcessDeadLetterJob;
  retry_failed_deliveries: RetryFailedDeliveriesJob;
  trigger_digest_processing: Record<string, never>;
  run_cleanup: Record<string, never>;
  cancel_abandoned_orders: { timeoutMinutes?: number };
  expire_subscriptions: Record<string, never>;
  send_subscription_reminders: Record<string, never>;
  expire_memberships: Record<string, never>;
  send_membership_reminders: Record<string, never>;
  booking_settlement_eligibility: Record<string, never>;
  activate_entitlements: Record<string, never>;
  complaint_period_activation: Record<string, never>;
  // G11.4 — no payload: the worker re-scans PENDING tournament entitlements and
  // applies the custody-correct release conditions itself (idempotent).
  tournament_entitlement_activation: Record<string, never>;
  complaint_receipt_timeout: Record<string, never>;
  complaint_collection_escalation: Record<string, never>;
  match_result_deadlines: Record<string, never>;
  match_lifecycle: Record<string, never>;
  expire_academy_holds: ExpireAcademyHoldsJob;
  // G11.22 P2 — no bulk data; the workers re-scan the DB themselves.
  membership_subscription_expiry: Record<string, never>;
  membership_installment_overdue: Record<string, never>;
  membership_subscription_reminders: Record<string, never>;
  process_outbox_retry: OutboxRetryJob;
  sweep_outbox_retry_dlq: OutboxRetryDlqSweepJob;
  sweep_subscriber_dlq: SubscriberDlqSweepJob;
};

export const DEFAULT_QUEUE_NAME = 'default';
export const NOTIFICATION_QUEUE_NAME = 'notifications';

function customBackoff(attemptsMade: number): number {
  return Math.min(2000 * Math.pow(4, attemptsMade - 1), 3_600_000);
}
export { customBackoff };

class QueueService {
  private queues = new Map<string, Queue>();

  getQueue(name: string): Queue {
    const existing = this.queues.get(name);
    if (existing) return existing;

    const redis = getRedisClient();
    const queue = new Queue(name, {
      connection: redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 86400 },
        removeOnFail: { age: 604800 },
      },
      // The named `custom` retry strategy is resolved by the Worker's
      // `settings.backoffStrategy`; the Queue does not need (and its typings do
      // not accept) a backoff-strategy setting.
    });

    this.queues.set(name, queue);
    return queue;
  }

  /** Add a job to a named queue with optional jobId and custom backoff for event subscribers. */
  async addToQueue(
    queueName: string,
    data: Record<string, unknown>,
    opts?: {
      jobId?: string;
      attempts?: number;
      backoffDelay?: number;
    },
  ): Promise<string | undefined> {
    const queue = this.getQueue(queueName);
    const job = await queue.add('event', data, {
      jobId: opts?.jobId,
      attempts: opts?.attempts ?? 6,
      backoff: opts?.backoffDelay
        ? { type: 'custom' as any, delay: opts.backoffDelay }
        : { type: 'exponential', delay: 2000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 5000 },
    });
    log.info({ jobId: job?.id, queue: queueName }, `Event enqueued: ${queueName}`);
    return job?.id;
  }

  async add<T extends JobType>(
    type: T,
    data: JobPayloadMap[T],
    opts?: JobsOptions,
  ): Promise<string | undefined> {
    const queueName = type.startsWith('process_notification') || type.startsWith('send_notification')
      || type === 'process_dead_letter' || type === 'retry_failed_deliveries'
      ? NOTIFICATION_QUEUE_NAME : DEFAULT_QUEUE_NAME;
    const queue = this.getQueue(queueName);
    const job = await queue.add(type, data, opts);
    log.info({ jobId: job?.id, type, queue: queueName }, `Job added: ${type}`);
    return job?.id;
  }

  async addBulk<T extends JobType>(
    type: T,
    items: { data: JobPayloadMap[T]; opts?: JobsOptions }[],
  ): Promise<void> {
    const queueName = type.startsWith('process_notification') || type.startsWith('send_notification')
      || type === 'process_dead_letter' || type === 'retry_failed_deliveries'
      ? NOTIFICATION_QUEUE_NAME : DEFAULT_QUEUE_NAME;
    const queue = this.getQueue(queueName);
    await queue.addBulk(
      items.map((item) => ({ name: type, data: item.data, opts: item.opts })),
    );
    log.info({ type, count: items.length, queue: queueName }, `Bulk jobs added: ${type}`);
  }

  /**
   * G11.12 - remove a queued job by its deterministic id (e.g. a delayed
   * tournament start reminder).
   *
   * Returns BullMQ's removal result explicitly:
   *   1 = removed;
   *   0 = not removed (locked/active, or otherwise not removable).
   *
   * Queue#remove returns 0 for a locked job without throwing, so callers that
   * need exact-ID cleanup must inspect this result rather than assuming success.
   * Unknown ids are treated by BullMQ as a no-op removal.
   */
  async removeJob(type: JobType, jobId: string): Promise<0 | 1> {
    const queueName = type.startsWith('process_notification') || type.startsWith('send_notification')
      || type === 'process_dead_letter' || type === 'retry_failed_deliveries'
      ? NOTIFICATION_QUEUE_NAME : DEFAULT_QUEUE_NAME;
    const queue = this.getQueue(queueName);
    const removed = await queue.remove(jobId);
    if (removed === 1) {
      log.info({ jobId, type, queue: queueName }, `Job removed: ${type}`);
      return 1;
    }
    log.warn({ jobId, type, queue: queueName, result: removed }, `Job not removed: ${type}`);
    return 0;
  }

  async close(): Promise<void> {
    for (const queue of this.queues.values()) {
      await queue.close();
    }
    this.queues.clear();
  }
}

export const queueService = new QueueService();
