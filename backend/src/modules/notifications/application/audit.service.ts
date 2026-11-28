import { executeAuditWrite } from '../../audit-log/infrastructure/audit-failure.observability.js';
import { notificationAuditRepository } from '../infrastructure/repositories/notification-audit.repository.js';

export type LifecycleEvent =
  | 'created'
  | 'template_resolved'
  | 'channel_selected'
  | 'queued'
  | 'processing'
  | 'delivered'
  | 'delivery_failed'
  | 'opened'
  | 'clicked'
  | 'action_taken'
  | 'read'
  | 'archived'
  | 'deleted'
  | 'expired'
  | 'retried'
  | 'dead_letter'
  | 'provider_failover'
  | 'quiet_hours_deferred'
  | 'ab_variant_selected'
  | 'replayed';

export async function recordAuditEvent(
  notificationId: number,
  userId: number,
  lifecycleEvent: LifecycleEvent,
  options?: {
    channel?: string;
    providerSlug?: string;
    attempt?: number;
    metadata?: Record<string, any>;
    ipAddress?: string;
    userAgent?: string;
  },
): Promise<void> {
  // Notification lifecycle audit is best-effort: delivery must not fail
  // because a trace row could not be persisted (CZ-023B).
  await executeAuditWrite(
    async () => {
      await notificationAuditRepository.insertLifecycleEvent(
        notificationId,
        userId,
        lifecycleEvent,
        options,
      );
    },
    {
      source: 'notification_audit_trail',
      action: lifecycleEvent,
      entityType: 'notification',
      entityId: notificationId,
    },
  );
}

export async function getAuditTrail(
  notificationId: number,
): Promise<any[]> {
  return await notificationAuditRepository.listByNotification(notificationId);
}

export async function getUserAuditTrail(
  userId: number,
  limit: number = 50,
  offset: number = 0,
): Promise<any[]> {
  return await notificationAuditRepository.listByUser(userId, limit, offset);
}
