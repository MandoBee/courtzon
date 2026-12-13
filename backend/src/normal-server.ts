// CZ-022 — fail before any DB-dependent import is evaluated when the explicit
// diagnostic no-database mode is active. This module is the NORMAL runtime only.
import "./config/no-db-mode-app-guard.js";

import { app } from "./app.js";

import { env } from "./config/env.js";
import { registerHandler, startWorker, closeWorker } from "./infrastructure/queue/worker.js";
import { NOTIFICATION_QUEUE_NAME } from "./infrastructure/queue/queue.service.js";
import { setupRealtime } from "./realtime/index.js";
import { attachSocketPublisher } from "./modules/realtime/index.js";
import { notificationEngine } from "./modules/notifications/application/notification-engine.js";
import { sendEmail } from "./shared/services/mailer.service.js";
import { handleCancelExpiredBookings } from "./modules/booking/infrastructure/booking-expiry.worker.js";
import { handleExpireAcademyHolds } from "./modules/academy/infrastructure/academy-hold-expiry.worker.js";
import { handleSagaRepair } from "./modules/scheduling/infrastructure/saga-repair.worker.js";
import { handleCancelAbandonedOrders } from "./modules/marketplace/infrastructure/marketplace-cleanup.worker.js";
import { handleExpireSubscriptions, handleSendExpirationReminders } from "./modules/organisations/infrastructure/subscription-lifecycle.worker.js";
import { handleExpireMemberships, handleSendExpiringReminders } from "./modules/membership/infrastructure/membership-expiry.worker.js";

import { handleAutoCompleteBookings } from "./modules/booking/infrastructure/booking-auto-complete.worker.js";
import { handleBookingSettlementEligibility } from "./modules/booking/infrastructure/booking-settlement-eligibility.worker.js";
import { handleActivateEntitlements } from "./modules/financial/infrastructure/financial-entitlement.worker.js";
import { handleComplaintPeriodActivation } from "./modules/financial/infrastructure/marketplace-complaint-period.worker.js";
import { handleTournamentEntitlementActivation } from "./modules/financial/infrastructure/tournament-entitlement-activation.worker.js";
import { processMatchResultDeadlines, scheduleMatchResultDeadlines } from "./modules/match-result/index.js";
import { processMatchLifecycle, scheduleMatchLifecycle } from "./modules/match/infrastructure/match-lifecycle.worker.js";
import { handleComplaintReceiptTimeout, handleComplaintCollectionEscalation } from "./modules/marketplace/infrastructure/marketplace-complaint.worker.js";
import { handleSyncPendingPayments, handleExpireStalePayments } from "./modules/payment/infrastructure/payment-cron.worker.js";
import { isAutomatedPaymobOutboundDisabled } from "./config/automated-paymob-outbound.js";
import { handleMembershipSubscriptionExpiry, handleMembershipInstallmentOverdue, handleMembershipSubscriptionReminders } from "./modules/membership/infrastructure/membership-subscription-lifecycle.worker.js";
import { runDatabaseBackup } from "./infrastructure/backup/backup.service.js";
import {
  handleProcessNotification, handleSendNotificationBatch,
  handleProcessNotificationDigest, handleSendScheduledNotification,
  handleProcessDeadLetter,
} from "./modules/notifications/infrastructure/notification.worker.js";
import { processDueDigests } from "./modules/notifications/application/digest.service.js";
import { handleHourlyDigest, handleDailyDigest, handleWeeklyDigest } from "./modules/notifications/application/digest-scheduler.service.js";
import { runCleanupPolicies } from "./modules/notifications/application/cleanup.service.js";
import { loadFeatureFlags } from "./modules/notifications/application/feature-flags.service.js";
import { queueService } from "./infrastructure/queue/queue.service.js";
import { registerProvider } from "./modules/notifications/infrastructure/providers/provider.interface.js";
import { InAppProvider } from "./modules/notifications/infrastructure/providers/in-app.provider.js";
import { PushProvider } from "./modules/notifications/infrastructure/providers/push.provider.js";
import { EmailProvider } from "./modules/notifications/infrastructure/providers/email.provider.js";
import { SMSProvider } from "./modules/notifications/infrastructure/providers/sms.provider.js";
import { WhatsAppProvider } from "./modules/notifications/infrastructure/providers/whatsapp.provider.js";
import { WebhookProvider } from "./modules/notifications/infrastructure/providers/webhook.provider.js";
import { bookingRepository } from "./modules/booking/infrastructure/repositories/booking.repository.js";
import { paymentRepository } from "./modules/payment/infrastructure/repositories/payment.repository.js";
import { OutboxPoller } from "./shared/event-bus/outbox-poller.js";
import {
  eventBusV2,
  handleOutboxRetry,
  handleOutboxRetryDlqSweep,
  OUTBOX_RETRY_DLQ_SWEEP_JOB,
  OUTBOX_RETRY_JOB,
} from "./shared/event-bus/event-bus.v2.js";
import {
  handleSubscriberDlqSweep,
  SUBSCRIBER_DLQ_SWEEP_JOB,
} from "./shared/event-bus/subscriber.worker.js";

import { registerCommandHandler } from "./shared/workflow/command-handler-registry.js";
import { workflowRegistry } from "./shared/workflow/workflow-registry.js";
import { confirmBookingHandler } from "./modules/booking/commands/confirm-booking.command.js";
import { cancelBookingHandler } from "./modules/booking/commands/cancel-booking.command.js";
import { expireBookingHandler } from "./modules/booking/commands/expire-booking.command.js";
import { completeBookingHandler } from "./modules/booking/commands/complete-booking.command.js";
import { processPaymentHandler } from "./modules/payment/commands/process-payment.command.js";
import { depositWalletHandler } from "./modules/wallet/commands/deposit-wallet.command.js";
import { withdrawWalletHandler } from "./modules/wallet/commands/withdraw-wallet.command.js";
import { bookingWorkflows } from "./modules/booking/infrastructure/booking-workflow.js";
import { paymentWorkflows } from "./modules/payment/infrastructure/payment-workflow.js";
import { closePool } from "./database/mysql.js";
import { closeRedisClient } from "./infrastructure/redis/redis.client.js";
import { validateDatabaseSchema } from "./infrastructure/startup/startup-validator.js";
import { isStartupDbSyncSkipped } from "./config/startup-db-sync.js";

let worker: any;
let notificationWorker: any;

async function shutdown(signal: string) {
  app.log.info(`${signal} received, shutting down...`);
  if (worker) await closeWorker(worker);
  if (notificationWorker) await closeWorker(notificationWorker);
  await queueService.close();
  await closeRedisClient();
  await closePool();
  try { const { getIO } = await import("./realtime/index.js"); getIO().close(); } catch {}
  await app.close();
  process.exit(0);
}

export async function startNormalServer(): Promise<void> {
  try {
    registerHandler('send_email', sendEmail);
    registerHandler('cancel_expired_bookings', handleCancelExpiredBookings);
    registerHandler('saga_repair', handleSagaRepair);
    registerHandler('database_backup', runDatabaseBackup);

    registerHandler('auto_complete_bookings', handleAutoCompleteBookings);
    registerHandler('booking_settlement_eligibility', handleBookingSettlementEligibility);
    registerHandler('sync_pending_payments', handleSyncPendingPayments);
    registerHandler('expire_stale_payments', handleExpireStalePayments);
    registerHandler('cancel_abandoned_orders', handleCancelAbandonedOrders);
    registerHandler('expire_subscriptions', handleExpireSubscriptions);
    registerHandler('send_subscription_reminders', handleSendExpirationReminders);
    registerHandler('expire_memberships', handleExpireMemberships);
    registerHandler('send_membership_reminders', handleSendExpiringReminders);
    // G11.22 P2 — membership_SUBSCRIPTION lifecycle (separate from the legacy
    // user_memberships worker above).
    registerHandler('membership_subscription_expiry', handleMembershipSubscriptionExpiry);
    registerHandler('membership_installment_overdue', handleMembershipInstallmentOverdue);
    registerHandler('membership_subscription_reminders', handleMembershipSubscriptionReminders);

    registerHandler('process_notification', handleProcessNotification);
    registerHandler('send_notification_batch', handleSendNotificationBatch);
    registerHandler('process_notification_digest', handleProcessNotificationDigest);
    registerHandler('send_scheduled_notification', handleSendScheduledNotification);
    registerHandler('process_dead_letter', handleProcessDeadLetter);
    // Outbox durability: restore published_events rows whose INSERT failed
    // after the originating business transaction committed.
    registerHandler(OUTBOX_RETRY_JOB, handleOutboxRetry);
    registerHandler(OUTBOX_RETRY_DLQ_SWEEP_JOB, handleOutboxRetryDlqSweep);
    registerHandler(SUBSCRIBER_DLQ_SWEEP_JOB, handleSubscriberDlqSweep);
    registerHandler('trigger_digest_processing', processDueDigests);
    registerHandler('hourly_digest' as any, handleHourlyDigest as any);
    registerHandler('daily_digest' as any, handleDailyDigest as any);
    registerHandler('weekly_digest' as any, handleWeeklyDigest as any);
    registerHandler('run_cleanup', async (_data: Record<string, never>) => {
      await runCleanupPolicies();
    });
    registerHandler('activate_entitlements', handleActivateEntitlements);
    registerHandler('complaint_period_activation', handleComplaintPeriodActivation);
    // G11.4 — tournament entitlement activation (CARD after gateway settlement,
    // CASH after the current draw is locked). The generic activation worker
    // deliberately skips source_type='tournament'.
    registerHandler('tournament_entitlement_activation', handleTournamentEntitlementActivation);
    registerHandler('complaint_receipt_timeout', handleComplaintReceiptTimeout);
    registerHandler('complaint_collection_escalation', handleComplaintCollectionEscalation);
    registerHandler('match_result_deadlines', processMatchResultDeadlines);
    registerHandler('match_lifecycle', processMatchLifecycle);
    registerHandler('expire_academy_holds', handleExpireAcademyHolds);

    registerCommandHandler('ConfirmBooking', confirmBookingHandler as any);
    registerCommandHandler('CancelBooking', cancelBookingHandler as any);
    registerCommandHandler('ExpireBooking', expireBookingHandler as any);
    registerCommandHandler('CompleteBooking', completeBookingHandler as any);
    registerCommandHandler('ProcessPayment', processPaymentHandler as any);
    registerCommandHandler('DepositWallet', depositWalletHandler as any);
    registerCommandHandler('WithdrawWallet', withdrawWalletHandler as any);

    for (const wf of bookingWorkflows) {
      await workflowRegistry.register(wf).catch((err: any) => app.log.warn({ err, type: wf.workflowType }, 'workflow.register_failed'));
    }
    for (const wf of paymentWorkflows) {
      await workflowRegistry.register(wf).catch((err: any) => app.log.warn({ err, type: wf.workflowType }, 'workflow.register_failed'));
    }

    registerProvider(new InAppProvider());
    registerProvider(new PushProvider());
    registerProvider(new EmailProvider());
    registerProvider(new SMSProvider());
    registerProvider(new WhatsAppProvider());
    registerProvider(new WebhookProvider());

    await loadFeatureFlags();

    const validation = await validateDatabaseSchema();
    if (!validation.ok) {
      app.log.error(
        `Startup validation — missing critical tables: ${validation.missing.join(', ')}. ` +
        'Some endpoints may not work until schema is imported. ' +
        'Import database/baseline/001_courtzon_v3.sql then run scripts/seed.sh'
      );
    } else if (validation.missing.length > 0) {
      app.log.warn(
        `Startup validation — non-critical tables missing: ${validation.missing.join(', ')}`
      );
    }

    // Optional: skip every startup database sync. Default (unset/0) preserves
    // the standard behaviour, including production. Setting it to 1 is for
    // verification/consolidation runs that must not write to the database.
    const skipStartupDbSync = isStartupDbSyncSkipped();

    if (skipStartupDbSync) {
      app.log.info('Startup DB sync skipped (COURTZON_SKIP_STARTUP_DB_SYNC=1).');
    } else {
      // Smart translation registry sync (hash-based — skips if unchanged)
      try {
        const { translationsService } = await import('./modules/translations/application/translations.service.js');
        const syncResult = await translationsService.syncKeysFromRegistry();
        if (syncResult.skipped) {
          app.log.info(`Translations registry up-to-date (hash match).`);
        } else {
          app.log.info(
            `Translations registry synced: ${syncResult.inserted} inserted, ` +
            `${syncResult.skipped} skipped ` +
            `(total: ${syncResult.total} keys)`
          );
        }
      } catch (err: any) {
        app.log.warn(`Translation registry sync skipped: ${err.message}`);
      }
    }

    worker = startWorker('default');
    notificationWorker = startWorker(NOTIFICATION_QUEUE_NAME);

    await app.listen({
      port: env.PORT,
      host: "0.0.0.0",
    });

    app.log.info(`Server running on port ${env.PORT}`);

    const io = setupRealtime(app);
    app.log.info('Socket.IO initialized');

    attachSocketPublisher(io);
    app.log.info('Socket.IO publisher attached');

    if (skipStartupDbSync) {
      app.log.info('Notification template seeding skipped (COURTZON_SKIP_STARTUP_DB_SYNC=1).');
    } else {
      try {
        const { seedTemplates } = await import("./modules/notifications/application/template.service.js");
        await seedTemplates();
        app.log.info('Notification templates seeded');
      } catch (err: any) {
        app.log.warn(`Template seeding skipped: ${err.message}`);
      }
    }

    notificationEngine.start();
    app.log.info('Notification engine started');

    const { startMatchModule } = await import('./modules/match/infrastructure/match.module.js');
    startMatchModule();
    app.log.info('Match module event handlers registered');

    const { registerMarketplacePaymentListeners } = await import('./modules/marketplace/application/marketplace-payment.listener.js');
    registerMarketplacePaymentListeners();

    const { registerBookingPaymentListeners } = await import('./modules/booking/application/booking-payment.listener.js');
    registerBookingPaymentListeners();

    const { registerAcademyPaymentListeners } = await import('./modules/academy/application/academy-payment.listener.js');
    registerAcademyPaymentListeners();

    const { registerWalletPaymentListeners } = await import('./modules/wallet/application/wallet-payment.listener.js');
    registerWalletPaymentListeners();

    const { registerRegistrationPaymentListeners } = await import('./modules/approvals/application/registration-payment.listener.js');
    registerRegistrationPaymentListeners();
    app.log.info('Registration payment listeners registered');

    const { registerTournamentPaymentListeners } = await import('./modules/tournaments/application/tournament-payment.listener.js');
    registerTournamentPaymentListeners();
    app.log.info('Tournament payment listeners registered');

    const { registerTournamentPrizeListeners } = await import('./modules/tournaments/application/tournament-prize-award.listener.js');
    registerTournamentPrizeListeners();
    app.log.info('Tournament prize payout listeners registered');

    const { registerAccountingEventListeners, registerAccountingReplaySubscribers, createAccountingReplayWorkers } = await import('./modules/financial/application/accounting-event.listener.js');
    registerAccountingEventListeners();
    const { registerRefundAccountingListeners } = await import('./modules/financial/application/refund-accounting.listener.js');
    registerRefundAccountingListeners();
    registerAccountingReplaySubscribers();
    await createAccountingReplayWorkers();
    app.log.info('Accounting event listeners + durable replay subscribers/workers registered');

    const { registerEntitlementBookingSubscribers, createEntitlementBookingWorkers } = await import('./modules/financial/application/entitlement-booking.listener.js');
    registerEntitlementBookingSubscribers();
    createEntitlementBookingWorkers();
    app.log.info('Entitlement booking subscribers + workers registered');

    const { registerEntitlementAcademySubscribers, createEntitlementAcademyWorkers } = await import('./modules/financial/application/entitlement-academy.listener.js');
    registerEntitlementAcademySubscribers();
    createEntitlementAcademyWorkers();
    app.log.info('Entitlement academy subscribers + workers registered');

    const { registerEntitlementMarketplaceSubscribers, createEntitlementMarketplaceWorkers } = await import('./modules/financial/application/entitlement-marketplace.listener.js');
    registerEntitlementMarketplaceSubscribers();
    createEntitlementMarketplaceWorkers();
    app.log.info('Entitlement marketplace subscribers + workers registered');

    // G11.4 — tournament entitlement subscribers (registration paid → entitlement,
  // refund → cancel). Durable BullMQ subscribers, registered beside the booking /
  // academy / marketplace entitlement subscribers.
  const { registerEntitlementTournamentSubscribers, createEntitlementTournamentWorkers } = await import('./modules/financial/application/entitlement-tournament.listener.js');
  registerEntitlementTournamentSubscribers();
  createEntitlementTournamentWorkers();
  app.log.info('Entitlement tournament subscribers + workers registered');

  // G11.22 P3 — membership entitlement subscribers (paid installment →
  // entitlement, refund → cancel). Durable BullMQ subscribers reusing the
  // unified settlement engine (no new model).
  const { registerEntitlementMembershipSubscribers, createEntitlementMembershipWorkers } = await import('./modules/financial/application/entitlement-membership.listener.js');
  registerEntitlementMembershipSubscribers();
  createEntitlementMembershipWorkers();
  app.log.info('Entitlement membership subscribers + workers registered');

    // G11.22 P1 — finalise membership subscriptions when their full payment
    // succeeds (reference_type = membership_subscription).
    const { registerMembershipP1Lifecycle } = await import('./modules/membership/application/membership-p1.listeners.js');
    registerMembershipP1Lifecycle();
    app.log.info('Membership P1 lifecycle listeners registered');

    const { registerTournamentProgressionSubscribers, createTournamentProgressionWorkers } = await import('./modules/tournaments/application/tournament-progression.listener.js');
    registerTournamentProgressionSubscribers();
    createTournamentProgressionWorkers();
    app.log.info('Tournament progression subscribers + worker registered');

    // B39 — durable replay for TERMINAL payment events (payment:failed-event,
    // payment:cancelled-event, payment:expired-event, payment:completed). Their
    // in-memory handlers run only after commit, so a crash between COMMIT and
    // handler execution used to lose the booking cancellation / wallet / socket /
    // notification effects. payment:succeeded and payment:refunded keep their
    // existing accounting-replay path (unchanged). Registered BEFORE the poller
    // starts so the first poll already sees this subscriber's cursor row.
    const { registerPaymentTerminalReplaySubscribers, createPaymentTerminalReplayWorkers } = await import('./modules/payment/application/payment-terminal-replay.listener.js');
    registerPaymentTerminalReplaySubscribers();
    await createPaymentTerminalReplayWorkers();
    app.log.info('Terminal payment replay subscriber + worker registered');

    const outboxPoller = new OutboxPoller(
      () => eventBusV2.getAllSubscriberIds(),
      (subscriberId, eventName) => {
        const subs = eventBusV2.getSubscribersFor(eventName);
        return subs.some(s => s.queueName === subscriberId);
      },
    );
    outboxPoller.start();
    app.log.info('Outbox poller started');

    // Durable fallback for outbox INSERT failures whose BullMQ retry job was
    // lost during a Redis outage. Idempotent by published_events.event_id.
    await queueService.add(OUTBOX_RETRY_DLQ_SWEEP_JOB, {}, {
      repeat: { every: 60_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Subscriber deliveries that exhausted BullMQ retries are persisted in the
    // DLQ; replay them on a cadence instead of losing them to a log line.
    await queueService.add(SUBSCRIBER_DLQ_SWEEP_JOB, {}, {
      repeat: { every: 60_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    await queueService.add('cancel_expired_bookings', { cutoffMinutes: 5 }, {
      repeat: { every: 120_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Saga repair (orphaned coach bookings/sessions) — conservative 5-minute cadence.
    await queueService.add('saga_repair', { graceMinutes: 30 }, {
      repeat: { every: 300_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    await queueService.add('database_backup', {}, {
      repeat: { pattern: '0 0 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    await queueService.add('auto_complete_bookings', {}, {
      repeat: { every: 300_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Payment sync/expiry — automated Paymob outbound. When isolation is
    // enabled, do not register NEW repeat schedules. Existing BullMQ repeat
    // jobs may remain in Redis; the execution-time guards in
    // payment-cron.worker.ts stop them before any provider request.
    if (isAutomatedPaymobOutboundDisabled()) {
      app.log.info('Automated Paymob outbound disabled — sync/expire repeat schedules not registered');
    } else {
      // Payment sync — every 5 minutes
      await queueService.add('sync_pending_payments', {}, {
        repeat: { every: 300_000 },
        removeOnComplete: true,
        removeOnFail: { age: 86400 },
      });

      // Payment expiry — every 2 minutes
      await queueService.add('expire_stale_payments', { timeoutMinutes: 5 }, {
        repeat: { every: 120_000 },
        removeOnComplete: true,
        removeOnFail: { age: 86400 },
      });
    }

    // Abandoned marketplace orders — every 5 minutes
    await queueService.add('cancel_abandoned_orders', { timeoutMinutes: 30 }, {
      repeat: { every: 300_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Subscription expiry — daily at 00:15 UTC
    // NOTE (BE-6): all cron patterns below are explicitly UTC by design. The
    // platform business timezone (Africa/Cairo) differs by +2/+3h (DST), so a
    // "start-of-Cairo-day" intent would need DST-aware cron (unsupported by
    // BullMQ fixed patterns) AND would break repeatable-job identity in Redis
    // (pattern changes accumulate duplicate repeatable jobs). These jobs sweep
    // by comparing stored UTC timestamps, so a fixed UTC firing time is correct
    // regardless of DST — only the delivery/sweep hour shifts. Do not convert
    // them to business-local without adding DST-aware scheduling + repeat-key
    // migration.
    await queueService.add('expire_subscriptions', {}, {
      repeat: { pattern: '15 0 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    // Subscription expiration reminders — daily at 08:00 UTC
    await queueService.add('send_subscription_reminders', {}, {
      repeat: { pattern: '0 8 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    // Digest processing — every 2 minutes
    await queueService.add('trigger_digest_processing', {}, {
      repeat: { every: 60_000 },
      removeOnComplete: true,
      removeOnFail: { age: 3600 },
    });

    await queueService.add('hourly_digest' as any, {} as any, {
      repeat: { every: 3_600_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    } as any);

    await queueService.add('daily_digest' as any, {} as any, {
      repeat: { pattern: '0 8 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    } as any);

    await queueService.add('weekly_digest' as any, {} as any, {
      repeat: { pattern: '0 9 * * 1' },
      removeOnComplete: true,
      removeOnFail: { age: 2592000 },
    } as any);

    // Membership expiry — daily at 00:30 UTC
    await queueService.add('expire_memberships', {}, {
      repeat: { pattern: '30 0 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    // Membership expiration reminders — daily at 08:30 UTC
    await queueService.add('send_membership_reminders', {}, {
      repeat: { pattern: '30 8 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    // G11.22 P2 — membership subscription lifecycle sweeps.
    // Expiry/grace — daily at 00:40 UTC.
    await queueService.add('membership_subscription_expiry', {}, {
      repeat: { pattern: '40 0 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });
    // Installment overdue — daily at 00:45 UTC.
    await queueService.add('membership_installment_overdue', {}, {
      repeat: { pattern: '45 0 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });
    // Renewal / grace-ending / installment-due reminders — daily at 08:45 UTC.
    await queueService.add('membership_subscription_reminders', {}, {
      repeat: { pattern: '45 8 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    // Cleanup policies — daily at 04:00 UTC
    await queueService.add('run_cleanup', {}, {
      repeat: { pattern: '0 4 * * *' },
      removeOnComplete: true,
      removeOnFail: { age: 604800 },
    });

    // Entitlement activation — every 5 minutes
    await queueService.add('activate_entitlements', {}, {
      repeat: { every: 300_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Marketplace complaint-period activation — every 5 minutes
    await queueService.add('complaint_period_activation', {}, {
      repeat: { every: 300_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // G11.4 — Tournament entitlement activation — every 5 minutes
    // (CARD after the gateway settlement is received, CASH after the draw is locked)
    await queueService.add('tournament_entitlement_activation', {}, {
      repeat: { every: 300_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Marketplace complaint receipt-confirmation timeout — every 10 minutes
    await queueService.add('complaint_receipt_timeout', {}, {
      repeat: { every: 600_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Marketplace complaint collection-deadline escalation — every 15 minutes
    await queueService.add('complaint_collection_escalation', {}, {
      repeat: { every: 900_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

    // Academy pending-hold expiry — conservative 2-minute cadence (never
    // auto-cancels/extends; only marks pending_expired for admin decision).
    await queueService.add('expire_academy_holds', {}, {
      repeat: { every: 120_000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400 },
    });

// Match result deadlines (auto-approval + no-result expiry) — hourly
    await scheduleMatchResultDeadlines();

    // Match lifecycle (deadline close + auto-start) — every 5 minutes
    await scheduleMatchLifecycle();

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    app.log.error(error);

    process.exit(1);
  }
}