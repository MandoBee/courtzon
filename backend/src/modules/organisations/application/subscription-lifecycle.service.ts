import { withTransaction } from '../../../database/database.transaction.js';
import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { recordAudit } from '../../audit-log/index.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { subscriptionLifecycleRepository } from '../infrastructure/repositories/subscription-lifecycle.repository.js';

const log = createModuleLogger('subscription-lifecycle');

const REMINDER_INTERVALS = [30, 14, 7, 5, 3, 1] as const;

/**
 * Daily job (runs BEFORE expireSubscriptions): promote scheduled renewals.
 *
 * A renewal approved/paid before the current period ends is stored as a
 * future-dated row with status 'pending' (chained to start on the day after
 * the previous period ends). When that start date arrives this job flips it
 * to 'active', closes the superseded periods, and announces it so screens
 * update without a manual refresh. There is NO automatic renewal anywhere —
 * this only activates periods an organisation explicitly paid for.
 */
export async function activateDueRenewals(): Promise<{ promoted: number }> {
  let promoted = 0;
  await withTransaction(async (conn) => {
    const rows = await subscriptionLifecycleRepository.findDueRenewals(conn);

    for (const sub of rows as any[]) {
      await subscriptionLifecycleRepository.activateRenewal(conn, sub.id);
      // Exactly one effective subscription: close every other live row this
      // promotion supersedes. Unconditional (not just end_date < start) so an
      // admin plan reassignment made inside the overlap window cannot survive
      // alongside the promoted renewal — never two simultaneous actives.
      await subscriptionLifecycleRepository.expireSupersededSubscriptions(conn, sub.organisation_id, sub.id);

      eventBusV2.emit('organisation:subscription-status-changed', {
        organisationId: sub.organisation_id,
        userId: sub.owner_id,
        subscriptionStatus: 'active',
      });

      recordAudit({
        actorId: 0,
        action: 'SUBSCRIPTION.RENEWAL.STARTED',
        entityType: 'organisation_subscription',
        entityId: sub.id,
        afterState: { organisationId: sub.organisation_id, planId: sub.plan_id, startDate: sub.start_date, endDate: sub.end_date },
      });

      promoted++;
      log.info({ subscriptionId: sub.id, organisationId: sub.organisation_id }, 'Scheduled renewal promoted to active');
    }

    if (promoted > 0) {
      const { clearSubscriptionCache } = await import('./current-subscription.service.js');
      clearSubscriptionCache();
    }
  });
  log.info({ promoted }, 'Due-renewal promotion completed');
  return { promoted };
}

/**
 * Daily job: expire active subscriptions where end_date < CURDATE()
 */
export async function expireSubscriptions(): Promise<{ expired: number }> {
  let expired = 0;
  await withTransaction(async (conn) => {
    const rows = await subscriptionLifecycleRepository.findExpiringSubscriptions(conn);

    for (const sub of rows as any[]) {
      await subscriptionLifecycleRepository.expireSubscription(conn, sub.id);

      eventBusV2.emit('organisation:subscription-expired', {
        organisationId: sub.organisation_id,
        planName: sub.plan_name,
      });

      recordAudit({
        actorId: 0,
        action: 'SUBSCRIPTION.EXPIRED',
        entityType: 'organisation_subscription',
        entityId: sub.id,
        afterState: { organisationId: sub.organisation_id, planId: sub.plan_id, endDate: sub.end_date },
      });

      expired++;
      log.info({ subscriptionId: sub.id, organisationId: sub.organisation_id }, 'Subscription expired');
    }

    // Clear resolver cache so stale data is not served
    const { clearSubscriptionCache } = await import('./current-subscription.service.js');
    clearSubscriptionCache();
  });
  log.info({ expired }, 'Subscription expiry job completed');
  return { expired };
}

/**
 * Daily job: send expiration reminders at specific intervals before end_date.
 * Uses withTransaction + FOR UPDATE to prevent race conditions.
 * Uses atomic CONCAT NOT LIKE guard to prevent duplicate sends.
 */
export async function sendExpirationReminders(): Promise<{ notified: number }> {
  let notified = 0;
  const today = new Date();

  await withTransaction(async (conn) => {
    const rows = await subscriptionLifecycleRepository.findExpiringSubscriptionReminders(conn);

    for (const sub of rows as any[]) {
      const daysLeft = Math.ceil(
        (new Date(sub.end_date).getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
      );

      for (const interval of REMINDER_INTERVALS) {
        if (daysLeft !== interval) continue;

        // Atomic UPDATE: only marks interval as sent if not already marked
        // Prevents duplicate notifications even if two workers run concurrently
        const likePattern = `%${interval}%`;
        const result = await subscriptionLifecycleRepository.markExpiryReminder(
          conn,
          interval,
          sub.id,
          likePattern,
        );

        if (result.affectedRows === 0) continue; // Already sent — skip

        eventBusV2.emit('organisation:subscription-expiring', {
          organisationId: sub.organisation_id,
          daysLeft: interval,
          planName: sub.plan_name,
        });

        notified++;
        log.info({ subscriptionId: sub.id, organisationId: sub.organisation_id, daysLeft: interval }, 'Expiration reminder sent');
      }
    }
  });

  log.info({ notified }, 'Expiration reminders sent');
  return { notified };
}
