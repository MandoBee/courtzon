import { getPool } from '../../../database/mysql.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { expireBookingHandler } from '../commands/expire-booking.command.js';
import { isAutomatedPaymobOutboundDisabled } from '../../../config/automated-paymob-outbound.js';
import type { CancelExpiredBookingsJob } from '../../../infrastructure/queue/queue.service.js';
import type { Command } from '../../../shared/command/command-base.js';

const log = createModuleLogger('booking-expiry');

/**
 * The ONLY eligibility predicate of the automated booking-expiry worker.
 * Kept in one place so the deferral count and the expiry scan can never drift:
 * if a row is eligible for expiry, it is also counted as deferred while the
 * automated-outbound isolation flag is on.
 *
 * `booking_status = 'pending_payment'` is intentional and pre-existing: this
 * worker never expires `pending` (COD/cash) bookings. `idx_status`
 * (booking_status, payment_status) serves this predicate.
 */
const EXPIRED_PENDING_PAYMENT_WHERE = `
     WHERE booking_status = 'pending_payment'
       AND expires_at IS NOT NULL AND expires_at < NOW()`;

async function expireBooking(bookingId: number): Promise<void> {
  const command: Command = {
    commandId: `expire-booking-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    commandType: 'ExpireBooking',
    aggregateType: 'booking',
    aggregateId: String(bookingId),
    payload: { bookingId },
  };

  const result = await commandPipeline.execute(command, {
    validate: async () => {},
    execute: async (cmd, conn) => expireBookingHandler.execute(cmd, conn),
    events: (cmd, res) => expireBookingHandler.events!(cmd, res),
  });

  if (result.status === 'error') {
    throw new Error(`ExpireBooking failed: ${result.message}`);
  }
}

export async function handleCancelExpiredBookings(job: CancelExpiredBookingsJob): Promise<void> {
  const pool = getPool();

  // Round 2.10L — H1 safety (pending-payment expiry protection).
  //
  // While automated Paymob outbound is disabled, `expire_stale_payments` no
  // longer asks the provider whether a payment succeeded. Local age alone is
  // therefore NOT proof that no money was collected: a card payment can have
  // succeeded at Paymob while its webhook was lost and the local row still
  // reads `pending_payment`.
  //
  // Deferring is deliberately fail-safe: the booking keeps its status, its
  // `booking_slots` rows and therefore its court-slot hold (availability
  // excludes only cancelled/expired/no_show). Nothing is expired, cancelled,
  // refunded, posted to accounting, or emitted; no gateway call is made.
  //
  // This is a TARGETED exclusion at the worker boundary: `pending_payment` is
  // this worker's only eligible status (see the predicate above), so no other
  // booking lifecycle is affected. The job stays registered and the count is
  // aggregated into a single log line (no per-booking noise). When the flag is
  // removed the next run resumes normal expiry with no data change required.
  if (isAutomatedPaymobOutboundDisabled()) {
    const [deferredRows] = await pool.execute<any[]>(
      `SELECT COUNT(*) AS deferred FROM bookings${EXPIRED_PENDING_PAYMENT_WHERE}`,
    );
    const deferredPendingPayment = Number((deferredRows as any[])?.[0]?.deferred ?? 0);
    log.info(
      { code: 'PENDING_PAYMENT_EXPIRY_DEFERRED', deferredPendingPayment },
      'Automated Paymob outbound disabled — pending_payment expiry deferred (status and court slot retained)',
    );
    return;
  }

  const [pendingPaymentBookings] = await pool.execute<any[]>(
    `SELECT id, user_id FROM bookings${EXPIRED_PENDING_PAYMENT_WHERE}`,
  );

  for (const booking of pendingPaymentBookings) {
    try {
      await expireBooking(booking.id);
      log.info({ bookingId: booking.id }, `Expired pending_payment booking #${booking.id}`);
    } catch (err) {
      log.error({ err, bookingId: booking.id }, 'Failed to expire pending_payment booking');
    }
  }

  log.info({
    expiredPendingPayment: pendingPaymentBookings.length,
  }, `Cleanup complete: ${pendingPaymentBookings.length} pending_payment bookings expired`);
}
