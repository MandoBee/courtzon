import { paymentService } from '../../payment/application/payment.service.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { isAutomatedPaymobOutboundDisabled } from '../../../config/automated-paymob-outbound.js';
import type { SyncPendingPaymentsJob, ExpireStalePaymentsJob } from '../../../infrastructure/queue/queue.service.js';

const log = createModuleLogger('payment-cron');

export async function handleSyncPendingPayments(_data: SyncPendingPaymentsJob): Promise<void> {
  if (isAutomatedPaymobOutboundDisabled()) {
    log.info(
      { code: 'AUTOMATED_PAYMOB_OUTBOUND_DISABLED' },
      'Payment sync skipped — automated Paymob outbound is disabled',
    );
    return;
  }
  try {
    // Re-evaluated before EVERY provider request so a mid-batch flag change
    // stops the remaining batch instead of issuing further calls.
    const result = await paymentService.syncPendingPayments(
      () => !isAutomatedPaymobOutboundDisabled(),
    );
    log.info({ synced: result.synced, total: result.total }, 'Payment sync job completed');
  } catch (err) {
    log.error({ error: String(err) }, 'Payment sync job failed');
  }
}

export async function handleExpireStalePayments(data: ExpireStalePaymentsJob): Promise<void> {
  if (isAutomatedPaymobOutboundDisabled()) {
    log.info(
      { code: 'AUTOMATED_PAYMOB_OUTBOUND_DISABLED' },
      'Payment expiry skipped — automated Paymob outbound is disabled',
    );
    return;
  }
  try {
    const timeoutMinutes = data.timeoutMinutes || 15;
    const result = await paymentService.expireStalePayments(
      timeoutMinutes,
      () => !isAutomatedPaymobOutboundDisabled(),
    );
    log.info({ expired: result.expired, total: result.total, timeoutMinutes }, 'Payment expiry job completed');
  } catch (err) {
    log.error({ error: String(err), timeoutMinutes: data.timeoutMinutes }, 'Payment expiry job failed');
  }
}
