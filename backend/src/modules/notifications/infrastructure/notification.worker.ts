import { getPool } from '../../../database/mysql.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import {
  createDelivery, updateDeliveryStatus, recordAnalytics, sendToDeadLetter,
  getFailedDeliveries, retryFromDeadLetter, getDelivery, findDeliveredDelivery,
} from './repositories/delivery.repository.js';
import { getTemplate, resolveTemplate } from '../application/template.service.js';
import { isOnline, queueForReconnect } from '../application/presence.service.js';
import { deliverToChannel } from './providers/provider.interface.js';
import { notificationRepository } from './repositories/notification.repository.js';
import type { DeliveryChannel } from './providers/provider.interface.js';
import { isInQuietHours, shouldBypassQuietHours } from '../application/quiet-hours.service.js';
import { recordAuditEvent } from '../application/audit.service.js';
import { reportAuditPersistenceFailure } from '../../audit-log/infrastructure/audit-failure.observability.js';
import { selectVariant, recordAbResult } from '../application/ab-testing.service.js';
import { isFeatureEnabled } from '../application/feature-flags.service.js';
import type {
  ProcessNotificationJob, SendNotificationBatchJob,
  ProcessNotificationDigestJob, SendScheduledNotificationJob,
  ProcessDeadLetterJob, RetryFailedDeliveriesJob,
} from '../../../infrastructure/queue/queue.service.js';

const log = createModuleLogger('notification-worker');

type RowData = RowDataPacket[];

async function logAudit(notificationId: number, userId: number, event: any, opts?: any) {
  try {
    await recordAuditEvent(notificationId, userId, event, opts);
  } catch (err) {
    // Defensive boundary: recordAuditEvent is already best-effort, but a
    // mocked/injected failure must never be swallowed silently (CZ-023B).
    reportAuditPersistenceFailure(err, {
      source: 'notification_worker_audit',
      action: typeof event === 'string' ? event : undefined,
      entityType: 'notification',
      entityId: notificationId,
    });
  }
}

export async function handleProcessNotification(
  job: ProcessNotificationJob & { renderedTitle?: string; renderedBody?: string },
): Promise<void> {
  const renderedTitle = job.renderedTitle || job.title;
  const renderedBody = job.renderedBody || job.body;
  const channel = job.channel as string;

  // At-least-once queue delivery: never send the same notification/channel twice
  // when a job is retried after a successful send.
  const alreadyDelivered = await findDeliveredDelivery(job.notificationId, job.userId, channel);
  if (alreadyDelivered) {
    log.info(
      { notificationId: job.notificationId, userId: job.userId, channel, deliveryId: alreadyDelivered },
      'Duplicate delivery suppressed — already delivered',
    );
    await logAudit(job.notificationId, job.userId, 'duplicate_suppressed', {
      channel,
      metadata: { deliveryId: alreadyDelivered },
    });
    return;
  }

  const deliveryId = await createDelivery(job.notificationId, job.userId, channel);
  await logAudit(job.notificationId, job.userId, 'queued', { channel });

  try {
    await updateDeliveryStatus(deliveryId, 'processing');
    await logAudit(job.notificationId, job.userId, 'processing', { channel, providerSlug: channel });

    const quietCheck = await isInQuietHours(job.userId);
    const isCritical = await shouldBypassQuietHours(job.priority || 'normal');

    if (quietCheck.inQuietHours && !isCritical) {
      const deferEnabled = await isFeatureEnabled('quiet_hours');
      if (deferEnabled) {
        await updateDeliveryStatus(deliveryId, 'queued');
        await logAudit(job.notificationId, job.userId, 'quiet_hours_deferred', {
          channel,
          metadata: { resumeIn: quietCheck.resumeAt },
        });

        const { queueService } = await import('../../../infrastructure/queue/queue.service.js');
        await queueService.add('process_notification', job, {
          delay: quietCheck.resumeAt || 3600000,
          attempts: 3,
        });
        return;
      }
    }

    const result = await deliverToChannel(channel as DeliveryChannel, {
      ...job,
      renderedTitle: renderedTitle!,
      renderedBody: renderedBody || undefined,
    });

    if (!result.success) {
      // A provider that reports failure is a FAILED delivery, not a success:
      // retry via the queue and dead-letter on terminal exhaustion.
      throw new Error(result.error || 'Provider delivery failed');
    }

    await updateDeliveryStatus(deliveryId, 'delivered');
    await recordAnalytics(job.notificationId, job.userId, 'delivered', channel);
    await logAudit(job.notificationId, job.userId, 'delivered', {
      channel,
      providerSlug: result.provider,
      metadata: result.metadata,
    });
  } catch (err: any) {
    log.error({ err, job }, 'Failed to process notification');

    await updateDeliveryStatus(deliveryId, 'failed', err.message);
    await recordAnalytics(job.notificationId, job.userId, 'failed', channel);
    await logAudit(job.notificationId, job.userId, 'delivery_failed', {
      channel,
      providerSlug: channel,
      metadata: { error: err.message },
    });

    // Terminal failure → persist a replayable dead letter exactly once.
    const delivery = await getDelivery(deliveryId);
    if (delivery && delivery.attempts >= delivery.maxRetries) {
      const deadLetterId = await sendToDeadLetter(
        job.notificationId, job.userId, channel, err.message, delivery.attempts, job as any,
      );
      await updateDeliveryStatus(deliveryId, 'dead_letter', err.message);
      await logAudit(job.notificationId, job.userId, 'dead_letter', {
        channel,
        metadata: { deadLetterId },
      });
    }

    throw err;
  }
}

export async function handleSendNotificationBatch(job: SendNotificationBatchJob): Promise<void> {
  const channel = job.channel as string;

  for (const item of job.items) {
    try {
      await handleProcessNotification({ ...item, channel: channel as 'in_app' | 'push' | 'email' | 'sms' });
    } catch (err: any) {
      log.error({ err, userId: item.userId }, 'Batch notification item failed');
    }
  }
}

export async function handleProcessNotificationDigest(job: ProcessNotificationDigestJob): Promise<void> {
  const pool = getPool();

  const recipientExists = await notificationRepository.recipientExists(job.userId);
  if (!recipientExists) {
    log.warn({ userId: job.userId, eventName: 'system:digest', reason: 'recipient_missing' }, 'Notification recipient missing; skipping digest');
    return;
  }

  if (job.idempotencyKey) {
    const existing = await notificationRepository.hasExisting(
      job.userId,
      'system:digest',
      'digest_run',
      job.idempotencyKey,
    );
    if (existing) {
      log.info(
        { userId: job.userId, eventName: 'system:digest', idempotencyKey: job.idempotencyKey, reason: 'duplicate_suppressed' },
        'Duplicate digest suppressed - already created',
      );
      return;
    }
  }

  const ab = await selectVariant('system:digest', job.categorySlug, job.userId);
  const effectiveTemplateId = ab.templateId;

  const template = effectiveTemplateId
    ? (await getTemplate('system:digest', 'en'))
    : await getTemplate('system:digest', 'en');

  if (!template) return;

  const resolved = resolveTemplate(template, { count: job.count });

  const notificationId = await notificationRepository.create({
    userId: job.userId,
    title: resolved.title,
    body: resolved.body ?? undefined,
    categorySlug: job.categorySlug,
    type: 'info',
    eventName: 'system:digest',
    templateId: effectiveTemplateId || template.id,
    templateVersion: template.version,
    renderedTitle: resolved.title,
    renderedBody: resolved.body ?? undefined,
    relatedEntityType: job.idempotencyKey ? 'digest_run' : undefined,
    relatedEntityId: job.idempotencyKey,
  });

  if (notificationId === null) {
    log.warn({ userId: job.userId, eventName: 'system:digest', reason: 'recipient_missing' }, 'Notification recipient missing; skipping digest');
    return;
  }

  await logAudit(notificationId, job.userId, 'created', { channel: 'in_app' });

  if (ab.templateId && ab.variant && ab.testId) {
    await recordAbResult(ab.testId, notificationId, job.userId, ab.variant, ab.templateId, template.version);
    await logAudit(notificationId, job.userId, 'ab_variant_selected', {
      channel: 'in_app',
      metadata: { variant: ab.variant, testId: ab.testId },
    });
  }

  await createDelivery(notificationId, job.userId, 'in_app');
  await recordAnalytics(notificationId, job.userId, 'digested', 'in_app');

  const online = await isOnline(job.userId);
  if (online) {
    await deliverToChannel('in_app', {
      notificationId,
      userId: job.userId,
      channel: 'in_app',
      deliveryId: 0,
      title: resolved.title,
      body: resolved.body,
      renderedTitle: resolved.title,
      renderedBody: resolved.body,
      eventName: 'system:digest',
      categorySlug: job.categorySlug,
    } as any);
  }
}

export async function handleSendScheduledNotification(job: SendScheduledNotificationJob): Promise<void> {
  const pool = getPool();
  const eventName = job.payload.eventName || 'system:scheduled';

  // G11.14 — tournament starting-soon reminders go through the CANONICAL
  // notification dispatcher so they regain the shared delivery guarantees:
  // rate limiting, category preferences, quiet hours, dead-letter handling,
  // audit trail, analytics, deduplication, actionPayload/deep-link support,
  // channel preferences and digest handling. No second worker architecture.
  // The reminder is suppressed when the tournament is cancelled/archived, when
  // it has already started, or when the participant is no longer eligible.
  if (eventName === 'tournament:starting-soon') {
    const { dispatchToUser } = await import('../application/dispatcher.service.js');
    const tournamentId = Number(job.payload.tournamentId);
    if (!Number.isSafeInteger(tournamentId) || tournamentId <= 0) return;
    const [tRows] = await pool.execute<RowData>(
      `SELECT status FROM tournaments WHERE id = ?`, [tournamentId],
    );
    if (!tRows.length) return;
    const tStatus = String((tRows[0] as any).status);
    if (['cancelled', 'archived', 'completed', 'running', 'in_progress'].includes(tStatus)) return;
    const [pRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS c FROM tournament_participants
       WHERE tournament_id = ? AND status = 'active'
         AND JSON_CONTAINS(member_user_ids, CAST(? AS JSON)) = 1`,
      [tournamentId, job.userId],
    );
    if (Number((pRows[0] as any).c ?? 0) === 0) return; // withdrew / disqualified / replaced
    const [localeRows] = await pool.execute<RowData>(
      `SELECT l.code FROM users u
       LEFT JOIN languages l ON l.id = u.language_id
       WHERE u.id = ? LIMIT 1`,
      [job.userId],
    );
    const locale = localeRows.length && String((localeRows[0] as any).code ?? '') !== ''
      ? String((localeRows[0] as any).code)
      : 'en';
    await dispatchToUser({
      userId: job.userId,
      eventName: 'tournament:starting-soon',
      categorySlug: 'tournament', // G11.14 — tournament category, never 'system'
      locale,
      data: {
        ...job.payload,
        startDate: job.payload.startDate,
      },
      relatedEntityType: 'tournament',
      relatedEntityId: String(tournamentId),
      action: { route: `/tournaments/${tournamentId}` },
    });
    return;
  }

  const recipientExists = await notificationRepository.recipientExists(job.userId);
  if (!recipientExists) {
    log.warn({ userId: job.userId, eventName, reason: 'recipient_missing' }, 'Notification recipient missing; skipping scheduled notification');
    return;
  }

  const ab = await selectVariant(eventName, 'system', job.userId);

  const template = ab.templateId
    ? (await getTemplate(eventName, job.locale))
    : await getTemplate(eventName, job.locale);

  if (!template) return;

  const resolved = resolveTemplate(template, job.payload);

  const notificationId = await notificationRepository.create({
    userId: job.userId,
    title: resolved.title,
    body: resolved.body ?? undefined,
    categorySlug: 'system',
    type: 'reminder',
    eventName,
    templateId: ab.templateId || template.id,
    templateVersion: template.version,
    renderedTitle: resolved.title,
    renderedBody: resolved.body ?? undefined,
  });

  if (notificationId === null) {
    log.warn({ userId: job.userId, eventName, reason: 'recipient_missing' }, 'Notification recipient missing; skipping scheduled notification');
    return;
  }

  await logAudit(notificationId, job.userId, 'created', { channel: 'in_app' });

  if (ab.templateId && ab.variant && ab.testId) {
    await recordAbResult(ab.testId, notificationId, job.userId, ab.variant, ab.templateId, template.version);
  }

  await createDelivery(notificationId, job.userId, 'in_app');
  await recordAnalytics(notificationId, job.userId, 'sent', 'in_app');

  const online = await isOnline(job.userId);
  if (online) {
    await deliverToChannel('in_app', {
      notificationId,
      userId: job.userId,
      channel: 'in_app',
      deliveryId: 0,
      title: resolved.title,
      body: resolved.body,
      renderedTitle: resolved.title,
      renderedBody: resolved.body,
      eventName,
      categorySlug: 'system',
    } as any);
  }
}

export async function handleProcessDeadLetter(job: ProcessDeadLetterJob): Promise<void> {
  await retryFromDeadLetter(job.deadLetterId);
  log.info({ deadLetterId: job.deadLetterId }, 'Retried from dead letter queue');
}

export async function handleRetryFailedDeliveries(_job: RetryFailedDeliveriesJob): Promise<void> {
  const failed = await getFailedDeliveries(100);
  for (const d of failed) {
    try {
      await createDelivery(d.notificationId, d.userId, d.channel, d.maxRetries + 1);
    } catch (err: any) {
      log.error({ err, deliveryId: d.id }, 'Failed to retry delivery');
    }
  }
}
