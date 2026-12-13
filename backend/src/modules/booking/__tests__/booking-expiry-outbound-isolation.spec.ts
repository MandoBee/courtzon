import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Command } from '../../../shared/command/command-base.js';
import { AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR } from '../../../config/automated-paymob-outbound.js';

/**
 * Round 2.10L — H1 pending-payment expiry protection.
 *
 * Behavioral tests at the automated-worker boundary. The worker's ONLY write
 * path is `commandPipeline.execute` (which runs the canonical `ExpireBooking`
 * command → persistTransition → `booking:expired` → accounting/notification
 * listeners), so "pipeline not called" is a complete proof that no status
 * transition, no slot release, no refund and no domain event happened.
 */

const mocks = vi.hoisted(() => ({
  poolExecute: vi.fn(),
  pipelineExecute: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  findById: vi.fn(),
  persistTransition: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.poolExecute }),
}));

vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    info: mocks.info,
    error: mocks.error,
    warn: mocks.warn,
  }),
}));

vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: mocks.pipelineExecute },
}));

vi.mock('../infrastructure/repositories/booking.repository.js', () => ({
  BookingRepository: vi.fn(),
  bookingRepository: {
    findById: mocks.findById,
    persistTransition: mocks.persistTransition,
  },
}));

const { handleCancelExpiredBookings } = await import(
  '../infrastructure/booking-expiry.worker.js'
);
const { expireBookingHandler } = await import('../commands/expire-booking.command.js');

function setFlag(value?: string) {
  if (value === undefined) delete process.env[AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR];
  else process.env[AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR] = value;
}

/** Route the worker's two possible SELECTs by shape. */
function scriptQueries(rows: Array<{ id: number; user_id: number }>, deferred = rows.length) {
  mocks.poolExecute.mockImplementation(async (sql: string) => {
    if (sql.includes('COUNT(*)')) return [[{ deferred }], []];
    return [rows, []];
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setFlag(undefined);
  mocks.pipelineExecute.mockResolvedValue({ status: 'ok' });
  mocks.persistTransition.mockResolvedValue(undefined);
  mocks.findById.mockResolvedValue(null);
  scriptQueries([]);
});

afterEach(() => {
  setFlag(undefined);
});

describe('cancel_expired_bookings — normal behaviour is preserved', () => {
  it('expires every selected pending_payment booking when the flag is absent', async () => {
    scriptQueries([
      { id: 11, user_id: 1 },
      { id: 12, user_id: 2 },
    ]);

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    expect(mocks.pipelineExecute).toHaveBeenCalledTimes(2);
    const commands = mocks.pipelineExecute.mock.calls.map((c) => c[0] as Command);
    expect(commands.map((c) => c.commandType)).toEqual(['ExpireBooking', 'ExpireBooking']);
    expect(commands.map((c) => (c.payload as any).bookingId)).toEqual([11, 12]);
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it.each(['0', 'true', '01', '', 'yes', 'TRUE'])(
    'preserves expiry behaviour for the non-literal value %j',
    async (value) => {
      setFlag(value);
      scriptQueries([{ id: 21, user_id: 3 }]);

      await handleCancelExpiredBookings({ cutoffMinutes: 5 });

      expect(mocks.pipelineExecute).toHaveBeenCalledTimes(1);
      expect((mocks.pipelineExecute.mock.calls[0][0] as Command).payload).toEqual({ bookingId: 21 });
    },
  );

  it('keeps the pre-existing single-status eligibility predicate (no new status filter)', async () => {
    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    const sql = mocks.poolExecute.mock.calls[0][0] as string;
    expect(sql).toContain("booking_status = 'pending_payment'");
    expect(sql).toContain('expires_at IS NOT NULL AND expires_at < NOW()');
    // The worker never widens expiry to other booking statuses.
    expect(sql).not.toContain('<>');
  });

  it('a failing expiry is isolated and does not abort the remaining batch', async () => {
    scriptQueries([
      { id: 31, user_id: 1 },
      { id: 32, user_id: 2 },
    ]);
    mocks.pipelineExecute
      .mockResolvedValueOnce({ status: 'error', message: 'concurrent transition' })
      .mockResolvedValueOnce({ status: 'ok' });

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    expect(mocks.pipelineExecute).toHaveBeenCalledTimes(2);
    expect(mocks.error).toHaveBeenCalledTimes(1);
  });
});

describe('cancel_expired_bookings — H1 deferral when automated Paymob outbound is disabled', () => {
  it('defers pending_payment bookings without calling ExpireBooking', async () => {
    setFlag('1');
    scriptQueries(
      [
        { id: 41, user_id: 1 },
        { id: 42, user_id: 2 },
      ],
      3,
    );

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.persistTransition).not.toHaveBeenCalled();
  });

  it('does not change status, release the court slot, or emit any event', async () => {
    setFlag('1');
    scriptQueries([{ id: 51, user_id: 9 }]);

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    // No write path of any kind: the worker only ever issued a read.
    const sqls = mocks.poolExecute.mock.calls.map((c) => String(c[0]).trim().toUpperCase());
    expect(sqls).toHaveLength(1);
    expect(sqls[0].startsWith('SELECT COUNT(*)')).toBe(true);
    for (const sql of sqls) {
      expect(sql).not.toMatch(/^(UPDATE|DELETE|INSERT)/);
    }
    // ExpireBooking is the sole emitter of `booking:expired` and the sole
    // trigger for cancellation/accounting/notification listeners.
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
  });

  it('logs one bounded aggregate line with a stable code and safe fields only', async () => {
    setFlag('1');
    scriptQueries(
      [
        { id: 61, user_id: 1 },
        { id: 62, user_id: 2 },
        { id: 63, user_id: 3 },
      ],
      3,
    );

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    expect(mocks.info).toHaveBeenCalledTimes(1);
    const [payload, message] = mocks.info.mock.calls[0];
    expect(payload).toEqual({
      code: 'PENDING_PAYMENT_EXPIRY_DEFERRED',
      deferredPendingPayment: 3,
    });
    expect(String(message)).toMatch(/deferred/i);
    // No per-booking log noise while deferring.
    expect(mocks.info.mock.calls.filter((c) => c[0]?.bookingId !== undefined)).toHaveLength(0);
  });

  it('does not starve or serialise unrelated work for a large deferred set', async () => {
    setFlag('1');
    scriptQueries([], 10_000);

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    // One aggregate read, zero per-row work regardless of the backlog size.
    expect(mocks.poolExecute).toHaveBeenCalledTimes(1);
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.info.mock.calls[0][0].deferredPendingPayment).toBe(10_000);
  });

  it('does not query the expiry candidates at all while deferring', async () => {
    setFlag('1');
    scriptQueries([{ id: 71, user_id: 1 }]);

    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    const sqls = mocks.poolExecute.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => /SELECT id, user_id FROM bookings/.test(s))).toBe(false);
  });
});

describe('cancel_expired_bookings — recovery after the flag is disabled', () => {
  it('defers while disabled, then expires the same booking normally with no data change', async () => {
    const booking = { id: 81, user_id: 4, booking_status: 'pending_payment' };
    mocks.poolExecute.mockImplementation(async (sql: string) => {
      if (sql.includes('COUNT(*)')) return [[{ deferred: 1 }], []];
      if (/SELECT id, user_id FROM bookings/.test(sql)) return [[booking], []];
      return [[], []];
    });

    setFlag('1');
    await handleCancelExpiredBookings({ cutoffMinutes: 5 });
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();

    // Recovery requires NO manual database intervention — only the env change.
    setFlag(undefined);
    await handleCancelExpiredBookings({ cutoffMinutes: 5 });

    expect(mocks.pipelineExecute).toHaveBeenCalledTimes(1);
    expect((mocks.pipelineExecute.mock.calls[0][0] as Command).payload).toEqual({ bookingId: 81 });
  });
});

describe('cancel_expired_bookings — manual/command paths remain unchanged', () => {
  it('the canonical ExpireBooking command is not flag-aware', async () => {
    setFlag('1');
    const conn = {} as any;
    mocks.findById.mockResolvedValue({
      id: 91,
      booking_status: 'pending_payment',
      expires_at: new Date('2020-01-01T00:00:00Z'),
      aggregate_version: 3,
    });

    const command: Command = {
      commandId: 'manual-expire-1',
      commandType: 'ExpireBooking',
      aggregateType: 'booking',
      aggregateId: '91',
      payload: { bookingId: 91 },
    };
    const result = await expireBookingHandler.execute(command, conn);

    expect(result.bookingId).toBe(91);
    expect(result.aggregateVersion).toBe(4);
    expect(mocks.persistTransition).toHaveBeenCalledWith(91, 'expired', undefined, 3, conn);
  });
});
