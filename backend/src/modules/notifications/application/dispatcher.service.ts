import { queueService } from '../../../infrastructure/queue/queue.service.js';
import { withTransaction } from '../../../database/database.transaction.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { getTemplate, resolveTemplate, type NotificationTemplate } from './template.service.js';
import { checkRateLimit, incrementRateLimit } from './rate-limiter.service.js';
import { accumulateDigest } from './digest.service.js';
import { isOnline, queueForReconnect } from './presence.service.js';
import { notificationRepository } from '../infrastructure/repositories/notification.repository.js';
import { dispatcherTargetRepository } from '../infrastructure/repositories/dispatcher-target.repository.js';
import { notificationPreferenceRepository } from '../infrastructure/repositories/notification-preference.repository.js';
import { isFeatureEnabled } from '../../../shared/utils/feature-flags.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { dispatchNotificationHandler, type DispatchNotificationPayload } from '../commands/dispatch-notification.command.js';
import type { Command } from '../../../shared/command/command-base.js';
import type { NotificationAction } from '@courtzon/shared';
import type { ProcessNotificationJob, SendNotificationBatchJob } from '../../../infrastructure/queue/queue.service.js';

const log = createModuleLogger('dispatcher');

const DEFAULT_CHANNELS = ['in_app'];

async function getChannelsForUser(userId: number, categorySlug: string): Promise<string[]> {
  try {
    const rows = await notificationPreferenceRepository.findUserChannels(userId, categorySlug);
    if (rows.length > 0) {
      const raw = (rows[0] as any).channels;
      const parsed: string[] = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return parsed.length > 0 ? parsed : DEFAULT_CHANNELS;
    }
  } catch { /* fall through to defaults */ }
  return DEFAULT_CHANNELS;
}

export interface DispatchOptions {
  userId: number;
  eventName: string;
  categorySlug: string;
  type?: string;
  priority?: string;
  locale?: string;
  data: Record<string, any>;
  organisationId?: number;
  branchId?: number;
  relatedEntityType?: string;
  relatedEntityId?: string;
  senderId?: number;
  imageUrls?: Record<string, string>;
  actions?: any[];
  action?: NotificationAction;
  digestable?: boolean;
  /**
   * G9-D5-B — recipient-specific rendered content override. When provided, the
   * resolved title/body are used verbatim instead of being re-substituted from
   * the event template. The template is still required (category/channel/type
   * resolution). Additive: absent for all existing callers.
   */
  renderedTitle?: string;
  renderedBody?: string;
}

export async function dispatchToUser(options: DispatchOptions): Promise<void> {
  if (isFeatureEnabled('NOTIFICATION_V2_DISPATCH')) {
    return dispatchToUserV2(options);
  }
  const { userId, eventName, categorySlug, data, locale } = options;

  // CZ-LIVE-11 — skip hard-deleted/orphan recipients before any work. The
  // notifications INSERT would otherwise fail against fk_notif_user and the
  // delivery would be lost without an intentional classification.
  const recipientExists = await notificationRepository.recipientExists(userId);
  if (!recipientExists) {
    log.warn({ userId, eventName, reason: 'recipient_missing' }, 'Notification recipient missing; skipping dispatch');
    return;
  }

  const rateCheck = await checkRateLimit(userId, categorySlug);
  if (!rateCheck.allowed) {
    log.warn({ userId, eventName, categorySlug }, 'Rate limited notification');
    return;
  }

  if (options.digestable === true) {
    const accumulated = await accumulateDigest(userId, categorySlug, eventName);
    if (accumulated) return;
  }

  const effectiveLocale = locale ?? 'en';
  const template = await getTemplate(eventName, effectiveLocale);
  if (!template) {
    log.warn({ eventName, locale: effectiveLocale }, 'No template found for event');
    return;
  }

  const effectivePriority = options.priority ?? template.priority ?? 'normal';
  // G9-D5-C — shared category-permission gate. Explicit `is_allowed = 0` on
  // `user_notification_preferences` suppresses delivery (default = ON). Critical
  // priority bypasses the preference (security/system integrity). Tournament-
  // specific services never check this themselves — it lives in the shared layer.
  if (effectivePriority !== 'critical') {
    const allowed = await notificationRepository.isCategoryAllowed(userId, categorySlug);
    if (!allowed) {
      log.debug({ userId, eventName, categorySlug }, 'Notification suppressed by category preference');
      return;
    }
  }

  const resolved = options.renderedTitle != null
    ? { title: options.renderedTitle, body: options.renderedBody ?? null }
    : resolveTemplate(template, data);

  const notificationId = await notificationRepository.create({
    userId,
    title: resolved.title,
    body: resolved.body ?? undefined,
    categorySlug,
    actionKey: options.action?.route ? undefined : template.actionKey ?? undefined,
    actionPayload: options.action ?? undefined,
    type: options.type ?? template.type ?? 'info',
    priority: effectivePriority,
    organisationId: options.organisationId,
    branchId: options.branchId,
    senderId: options.senderId,
    relatedEntityType: options.relatedEntityType,
    relatedEntityId: options.relatedEntityId,
    eventName,
    actions: (options.actions ?? template.actions) ?? undefined,
    imageUrls: options.imageUrls,
    templateId: template.id,
  });

  if (notificationId === null) {
    log.warn({ userId, eventName, reason: 'recipient_missing' }, 'Notification recipient missing; skipping dispatch');
    return;
  }

  await incrementRateLimit(userId, categorySlug, eventName);

  const online = await isOnline(userId);
  const channels = await getChannelsForUser(userId, categorySlug);

  for (const channel of channels) {
    const jobData: ProcessNotificationJob = {
      notificationId,
      userId,
      channel: channel as 'in_app' | 'push' | 'email' | 'sms',
      deliveryId: 0,
      templateId: template.id,
      locale: effectiveLocale,
      eventName,
      categorySlug,
      title: resolved.title,
      body: resolved.body ?? undefined,
      actionKey: options.action?.route ? undefined : template.actionKey ?? undefined,
      actionPayload: options.action ?? undefined,
      actions: (options.actions ?? template.actions) ?? undefined,
      imageUrls: options.imageUrls,
      priority: effectivePriority,
      organisationId: options.organisationId,
      branchId: options.branchId,
      relatedEntityType: options.relatedEntityType,
      relatedEntityId: options.relatedEntityId,
      senderId: options.senderId,
    };

    if (online) {
      await queueService.add('process_notification', jobData, { priority: 1, attempts: 3 });
    } else {
      await queueForReconnect(userId, [notificationId]);
      await queueService.add('process_notification', jobData, { delay: 0, priority: 5, attempts: 3 });
    }
  }
}

export async function dispatchBulk(
  userIds: number[],
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  if (!userIds.length) return;

  const userIdChunks: number[][] = [];
  for (let i = 0; i < userIds.length; i += 100) {
    userIdChunks.push(userIds.slice(i, i + 100));
  }

  for (const chunk of userIdChunks) {
    await dispatchBulkChunk(chunk, options);
  }
}

async function dispatchBulkChunk(
  userIds: number[],
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  const template = await getTemplate(options.eventName, options.locale ?? 'en');
  if (!template) {
    log.warn({ eventName: options.eventName }, 'No template for bulk dispatch');
    return;
  }

  const resolved = resolveTemplate(template, options.data);

  // G9-D5-C — shared category-permission gate for bulk recipients. Only users
  // with an explicit `is_allowed = 0` for the category are dropped (default ON).
  const effectivePriority = options.priority ?? template.priority ?? 'normal';
  const targetUserIds = effectivePriority === 'critical'
    ? userIds
    : await notificationRepository.filterAllowedUserIds(userIds, options.categorySlug);

  // CZ-001 — create the whole chunk in one transaction. A later unrelated
  // insertion failure rolls back every notification created by this chunk, so
  // no successful row can be stranded without a batch job. A missing recipient
  // returns null from the repository and is skipped without aborting the
  // transaction; its valid neighbours remain in the chunk.
  const created = await withTransaction(async (conn) => {
    const made: Array<{ userId: number; notificationId: number }> = [];
    for (const userId of targetUserIds) {
      const notificationId = await notificationRepository.create({
        userId,
        title: resolved.title,
        body: resolved.body ?? undefined,
        categorySlug: options.categorySlug,
        actionKey: options.action?.route ? undefined : template.actionKey ?? undefined,
        actionPayload: options.action ?? undefined,
        type: options.type ?? template.type ?? 'info',
        priority: effectivePriority,
        organisationId: options.organisationId,
        branchId: options.branchId,
        senderId: options.senderId,
        relatedEntityType: options.relatedEntityType,
        relatedEntityId: options.relatedEntityId,
        eventName: options.eventName,
        actions: (options.actions ?? template.actions) ?? undefined,
        imageUrls: options.imageUrls,
        templateId: template.id,
      }, conn);
      if (notificationId === null) {
        log.warn(
          { userId, eventName: options.eventName, reason: 'recipient_missing' },
          'Notification recipient missing; skipping bulk recipient',
        );
        continue;
      }
      made.push({ userId, notificationId });
    }
    return made;
  });

  if (!created.length) return;

  const notificationIds = created.map((item) => item.notificationId);
  const enqueuedJobIds: string[] = [];
  let untrackedEnqueue = false;
  let enqueueRejected = false;
  let currentChannel: string | null = null;

  try {
    const channels = await getChannelsForUser(created[0].userId, options.categorySlug);

    for (const channel of channels) {
      const batchItem: ProcessNotificationJob = {
        notificationId: 0,
        userId: 0,
        channel: channel as 'in_app' | 'push' | 'email' | 'sms',
        deliveryId: 0,
        templateId: template.id,
        locale: options.locale ?? 'en',
        eventName: options.eventName,
        categorySlug: options.categorySlug,
        title: resolved.title,
        body: resolved.body ?? undefined,
        actionKey: options.action?.route ? undefined : template.actionKey ?? undefined,
        actionPayload: options.action ?? undefined,
        actions: (options.actions ?? template.actions) ?? undefined,
        imageUrls: options.imageUrls,
        priority: options.priority ?? template.priority,
        organisationId: options.organisationId,
        branchId: options.branchId,
        relatedEntityType: options.relatedEntityType,
        relatedEntityId: options.relatedEntityId,
        senderId: options.senderId,
      };

      const batchJob: SendNotificationBatchJob = {
        items: created.map((item) => ({
          ...batchItem,
          userId: item.userId,
          notificationId: item.notificationId,
        })),
        channel: channel as 'in_app' | 'push' | 'email' | 'sms',
      };

      currentChannel = channel;
      try {
        const jobId = await queueService.add('send_notification_batch', batchJob, { priority: 5, attempts: 3 });
        if (jobId) enqueuedJobIds.push(jobId);
        else untrackedEnqueue = true;
      } catch (err) {
        // A rejected add may still have been accepted by Redis before the
        // client received the error. Treat it as an uncertain enqueue outcome:
        // it must never authorize notification-row deletion.
        enqueueRejected = true;
        throw err;
      }
    }
  } catch (enqueueError) {
    // CZ-001 — a DB commit and a Redis enqueue are not atomic. Compensation is
    // limited to the jobs and notification ids created by this chunk. Remove
    // jobs first and require BullMQ to confirm every removal (1). A 0 result,
    // an exception, an untracked job, or any rejected add means uncertainty,
    // so the rows are retained. Deletion is also delivery-aware in one atomic
    // statement: if any delivery exists for any id, the whole chunk is
    // retained. The original error is always re-thrown; a compensation failure
    // is logged separately.
    let compensationError: unknown = null;
    if (enqueueRejected) {
      compensationError = new Error(
        `enqueue outcome uncertain on channel ${currentChannel ?? 'unknown'}; notification rows retained`,
      );
    } else if (untrackedEnqueue) {
      compensationError = new Error('queue add succeeded without a job id; cannot safely compensate');
    }
    const removalErrors: unknown[] = [];
    for (const jobId of enqueuedJobIds) {
      try {
        const removed = await queueService.removeJob('send_notification_batch', jobId);
        if (removed !== 1) {
          const removalError = new Error(`job ${jobId} was not removed (result ${removed})`);
          removalErrors.push(removalError);
          compensationError ??= removalError;
        }
      } catch (err) {
        removalErrors.push(err);
        compensationError ??= err;
      }
    }
    if (!compensationError) {
      try {
        const deleted = await notificationRepository.hardDeleteByIdsIfNoDelivery(notificationIds);
        if (deleted !== notificationIds.length) {
          compensationError = new Error(
            `compensation deleted ${deleted} of ${notificationIds.length} notifications; delivery rows or concurrent deletion prevented full cleanup`,
          );
        }
      } catch (err) {
        compensationError = err;
      }
    }
    if (compensationError) {
      log.error(
        {
          err: enqueueError,
          compensationError,
          removalErrors,
          eventName: options.eventName,
          notificationIds,
          channel: currentChannel,
          enqueuedJobIds,
          enqueueUncertain: enqueueRejected || untrackedEnqueue,
        },
        'Bulk notification enqueue failed and compensation also failed',
      );
    } else {
      log.warn(
        {
          err: enqueueError,
          eventName: options.eventName,
          notificationIds,
          channel: currentChannel,
          enqueuedJobIds,
          enqueueUncertain: enqueueRejected || untrackedEnqueue,
        },
        'Bulk notification enqueue failed; created notifications rolled back',
      );
    }
    throw enqueueError;
  }
}

export async function dispatchByRole(
  roleSlug: string,
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  const rows = await dispatcherTargetRepository.findUserIdsByRole(roleSlug);
  const userIds = rows.map((r: any) => r.id);
  await dispatchBulk(userIds, options);
}

export async function dispatchByPermission(
  permissionKey: string,
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  const rows = await dispatcherTargetRepository.findUserIdsByPermission(permissionKey);
  const userIds = rows.map((r: any) => r.id);
  await dispatchBulk(userIds, options);
}

export async function dispatchByOrg(
  organisationId: number,
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  const rows = await dispatcherTargetRepository.findUserIdsByOrganisation(organisationId);
  const userIds = rows.map((r: any) => r.id);
  await dispatchBulk(userIds, options);
}

export async function dispatchByBranch(
  branchId: number,
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  const rows = await dispatcherTargetRepository.findUserIdsByBranch(branchId);
  const userIds = rows.map((r: any) => r.id);
  await dispatchBulk(userIds, options);
}

export async function dispatchToAll(
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  const batchSize = 500;
  let offset = 0;
  let hasMore = true;

  while (hasMore) {
    const rows = await dispatcherTargetRepository.listActiveUserIdsPage(batchSize, offset);
    const userIds = rows.map((r: any) => r.id);
    if (userIds.length) {
      await dispatchBulk(userIds, options);
      offset += batchSize;
    } else {
      hasMore = false;
    }
  }
}

export async function dispatchByUserIdsBulk(
  userIds: number[],
  options: Omit<DispatchOptions, 'userId'>,
): Promise<void> {
  await dispatchBulk(userIds, options);
}

async function dispatchToUserV2(options: DispatchOptions): Promise<void> {
  const command: Command = {
    commandId: `dispatch-notification-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    commandType: 'DispatchNotification',
    aggregateType: 'notification',
    aggregateId: String(options.userId),
    payload: {
      userId: options.userId,
      eventName: options.eventName,
      categorySlug: options.categorySlug,
      data: options.data,
      organisationId: options.organisationId,
      branchId: options.branchId,
      relatedEntityType: options.relatedEntityType,
      relatedEntityId: options.relatedEntityId,
      senderId: options.senderId,
      actionPayload: options.action ?? undefined,
      actions: options.actions,
      imageUrls: options.imageUrls,
      digestable: options.digestable,
      priority: options.priority,
      type: options.type,
      locale: options.locale,
      renderedTitle: options.renderedTitle,
      renderedBody: options.renderedBody,
    } satisfies DispatchNotificationPayload,
    correlationId: `ntf_${Date.now()}`,
  };

  const result = await commandPipeline.execute(command, {
    validate: async () => dispatchNotificationHandler.validate(command),
    execute: async (cmd, conn) => dispatchNotificationHandler.execute(cmd, conn),
    events: (cmd, res) => dispatchNotificationHandler.events!(cmd, res),
  });

  if (result.status === 'error') {
    log.error({ userId: options.userId, eventName: options.eventName, error: result.message }, 'DispatchNotification failed');
  }
}
