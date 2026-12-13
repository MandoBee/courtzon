import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR } from '../../../config/automated-paymob-outbound.js';

/**
 * Round 2.10M — saga compensation payment-safety guard.
 *
 * Behavioral tests for R2 (`handleSagaRepair`) and R3 (`runR3Reconciliation`).
 * The saga worker never cancels/refunds directly: it delegates to
 * `bookingService.compensateFailedBooking`, which owns the pre-cancel guard.
 * These tests prove the worker:
 *   - forwards the suppression option when the flag is enabled,
 *   - never counts a deferred compensation as reconciled/compensated,
 *   - logs the deferral reason,
 *   - keeps R1 local cleanup running regardless of the flag.
 */

const mocks = vi.hoisted(() => ({
  poolExecute: vi.fn(),
  redisSet: vi.fn(),
  redisEval: vi.fn(),
  compensate: vi.fn(),
  cancelCoachSession: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.poolExecute }),
}));

vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    info: mocks.info,
    warn: mocks.warn,
    error: mocks.error,
  }),
}));

vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ set: mocks.redisSet, eval: mocks.redisEval }),
}));

vi.mock('../../booking/application/booking.service.js', () => ({
  bookingService: { compensateFailedBooking: mocks.compensate },
}));

vi.mock('../../activities/infrastructure/repositories/activities.repository.js', () => ({
  activitiesRepository: { cancelCoachSession: mocks.cancelCoachSession },
}));

// Dependencies of the in-request saga compensation service (Round 2.10M).
vi.mock('../../financial/application/commission.service.js', () => ({ commissionService: {} }));
vi.mock('../../organisations/infrastructure/repositories/resource.repository.js', () => ({ resourceRepository: {} }));
vi.mock('../../booking/domain/pricing-engine.js', () => ({ pricingEngine: {}, PricingEngine: class {} }));
vi.mock('../../booking/infrastructure/redis/redis-lock.js', () => ({
  redisLock: { releaseCoach: vi.fn(), acquireCoach: vi.fn() },
  createLockOwner: vi.fn(() => 'test-owner'),
}));
vi.mock('../infrastructure/repositories/scheduling-booking-data.repository.js', () => ({
  schedulingBookingDataRepository: {},
}));

const { handleSagaRepair, runR3Reconciliation } = await import(
  '../infrastructure/saga-repair.worker.js'
);
const { schedulingBookingService } = await import(
  '../application/scheduling-booking.service.js'
);

const FLAG = AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR;

function setFlag(value?: string) {
  if (value === undefined) delete process.env[FLAG];
  else process.env[FLAG] = value;
}

function deferred(reason = 'automated_paymob_outbound_disabled') {
  return {
    cancelled: false,
    refunded: false,
    refundAmount: 0,
    deferred: true,
    deferredReason: reason,
  };
}

/** Route the three saga queries by their distinct SQL shapes. */
function scriptSagaQueries(input: {
  r1?: Array<{ id: number }>;
  r2?: Array<{ id: number }>;
  r3?: Array<{ session_id: number; booking_id: number }>;
}) {
  mocks.poolExecute.mockImplementation(async (sql: string) => {
    if (sql.includes('NOT EXISTS')) return [input.r2 ?? [], []];
    if (sql.includes("cs.status = 'cancelled'")) return [input.r3 ?? [], []];
    return [input.r1 ?? [], []];
  });
}

function runSummary() {
  const call = mocks.info.mock.calls.find((c) => String(c[1]).includes('Saga repair run complete'));
  return call?.[0] as Record<string, any> | undefined;
}

beforeEach(() => {
  vi.clearAllMocks();
  setFlag(undefined);
  mocks.redisSet.mockResolvedValue('OK');
  mocks.redisEval.mockResolvedValue(1);
  mocks.compensate.mockResolvedValue(undefined);
  mocks.cancelCoachSession.mockResolvedValue(undefined);
  scriptSagaQueries({});
});

afterEach(() => {
  setFlag(undefined);
});

describe('saga R3 — deferred compensation is not reconciled', () => {
  it('counts a deferred R3 compensation separately and logs the reason', async () => {
    setFlag('1');
    scriptSagaQueries({ r3: [{ session_id: 11, booking_id: 22 }] });
    mocks.compensate.mockResolvedValue(deferred('payment_method_ambiguous'));

    const result = await runR3Reconciliation(async () => true);

    expect(result).toEqual({
      reconciledBookings: 0,
      skippedStateChanged: 0,
      failedReconciliations: 0,
      deferredCompensations: 1,
    });
    expect(mocks.compensate).toHaveBeenCalledWith(
      22,
      'Saga repair: linked coach session cancelled',
      { suppressGatewayOutbound: true },
    );
    const deferredLog = mocks.info.mock.calls.find((c) => String(c[1]).includes('deferred'));
    expect(deferredLog?.[0]).toMatchObject({
      sessionId: 11,
      bookingId: 22,
      deferredReason: 'payment_method_ambiguous',
    });
  });

  it('still counts a non-deferred R3 compensation as reconciled', async () => {
    setFlag('1');
    scriptSagaQueries({ r3: [{ session_id: 12, booking_id: 23 }] });
    mocks.compensate.mockResolvedValue({ cancelled: true, refunded: false, refundAmount: 0 });

    const result = await runR3Reconciliation(async () => true);

    expect(result.reconciledBookings).toBe(1);
    expect(result.deferredCompensations).toBe(0);
  });

  it('forwards suppressGatewayOutbound=false when the flag is disabled', async () => {
    scriptSagaQueries({ r3: [{ session_id: 13, booking_id: 24 }] });
    mocks.compensate.mockResolvedValue({ cancelled: true, refunded: false, refundAmount: 0 });

    await runR3Reconciliation(async () => true);

    expect(mocks.compensate).toHaveBeenCalledWith(
      24,
      expect.any(String),
      { suppressGatewayOutbound: false },
    );
  });
});

describe('saga R1/R2 — flag scoping and counters', () => {
  it('R2 deferred compensation is not counted as compensated or reconciled', async () => {
    setFlag('1');
    scriptSagaQueries({ r2: [{ id: 55 }] });
    mocks.compensate.mockResolvedValue(deferred('automated_paymob_outbound_disabled'));

    await handleSagaRepair({ graceMinutes: 30 });

    expect(mocks.compensate).toHaveBeenCalledWith(
      55,
      'Saga repair: coach session missing',
      { suppressGatewayOutbound: true },
    );
    const summary = runSummary();
    expect(summary).toMatchObject({
      cancelledSessions: 0,
      compensatedBookings: 0,
      deferredCompensations: 1,
    });
    expect(mocks.redisEval).toHaveBeenCalled(); // run lock released
  });

  it('keeps R1 local-only session cleanup running while the flag is enabled', async () => {
    setFlag('1');
    scriptSagaQueries({ r1: [{ id: 9 }] });

    await handleSagaRepair({ graceMinutes: 30 });

    expect(mocks.cancelCoachSession).toHaveBeenCalledWith(9);
    expect(mocks.compensate).not.toHaveBeenCalled();
    expect(runSummary()).toMatchObject({ cancelledSessions: 1, deferredCompensations: 0 });
  });

  it('preserves R2 behaviour when the flag is disabled', async () => {
    setFlag('0');
    scriptSagaQueries({ r2: [{ id: 56 }] });
    mocks.compensate.mockResolvedValue({ cancelled: true, refunded: false, refundAmount: 0 });

    await handleSagaRepair({ graceMinutes: 30 });

    expect(mocks.compensate).toHaveBeenCalledWith(
      56,
      'Saga repair: coach session missing',
      { suppressGatewayOutbound: false },
    );
    expect(runSummary()).toMatchObject({ compensatedBookings: 1, deferredCompensations: 0 });
  });

  it('aggregates R2 and R3 deferrals in the run summary', async () => {
    setFlag('1');
    scriptSagaQueries({
      r2: [{ id: 57 }],
      r3: [{ session_id: 14, booking_id: 58 }],
    });
    mocks.compensate.mockResolvedValue(deferred());

    await handleSagaRepair({ graceMinutes: 30 });

    const summary = runSummary();
    expect(summary).toMatchObject({
      compensatedBookings: 0,
      deferredCompensations: 2,
      reconciledBookings: 0,
    });
  });
});

describe('in-request saga compensation — flag scoping (bypasses saga_repair)', () => {
  it('forwards suppressGatewayOutbound=true while the flag is enabled', async () => {
    setFlag('1');
    mocks.compensate.mockResolvedValue(deferred('automated_paymob_outbound_disabled'));

    const result = await (schedulingBookingService as any).compensateBooking(
      70,
      5,
      'Coach session creation failed',
    );

    expect(mocks.compensate).toHaveBeenCalledWith(
      70,
      'Coach session creation failed',
      { suppressGatewayOutbound: true },
    );
    expect(result.deferred).toBe(true);
  });

  it('forwards suppressGatewayOutbound=false when the flag is disabled', async () => {
    setFlag(undefined);
    mocks.compensate.mockResolvedValue({ cancelled: true, refunded: true, refundAmount: 100 });

    await (schedulingBookingService as any).compensateBooking(71, 5, 'Session-booking link failed');

    expect(mocks.compensate).toHaveBeenCalledWith(
      71,
      'Session-booking link failed',
      { suppressGatewayOutbound: false },
    );
  });
});
