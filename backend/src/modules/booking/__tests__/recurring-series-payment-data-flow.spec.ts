import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * WAVE B / MODULE 10 — recurring series payment flow with mocked getPool().
 * Verifies card/cash paths route user lookup and cash method updates through
 * BookingDataRepository while preserving series-scoped binds and semantics.
 */

const h = vi.hoisted(() => {
  const pool = {
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    getConnection: vi.fn(async () => ({}) as any),
  };
  return {
    pool,
    emit: vi.fn(),
    charge: vi.fn(),
    findByIdempotencyKey: vi.fn(),
    findByReference: vi.fn(),
    findSeriesById: vi.fn(),
    findBySeries: vi.fn(),
    commandExecute: vi.fn(),
    postSeriesCash: vi.fn(),
  };
});

vi.hoisted(() => { process.env.NODE_ENV = 'test'; });
vi.mock('../../../config/env.js', () => ({
  env: { NODE_ENV: 'test', DB_HOST: '127.0.0.1', DB_PORT: 3306, DB_USER: 'root', DB_PASSWORD: 'test', DB_NAME: 'courtzon_test' },
}));
vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: h.emit } }));
vi.mock('../../payment/infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findByIdempotencyKey: h.findByIdempotencyKey,
    findByReference: h.findByReference,
    create: vi.fn(),
  },
}));
vi.mock('../../payment/application/payment.service.js', () => ({
  paymentService: { charge: h.charge },
}));
vi.mock('../infrastructure/repositories/booking-series.repository.js', () => ({
  bookingSeriesRepository: { findById: h.findSeriesById },
}));
vi.mock('../infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: { findBySeries: h.findBySeries },
}));
vi.mock('../domain/pricing-engine.js', () => ({
  PricingEngine: {
    sumOccurrenceTotals: (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100,
  },
}));
vi.mock('../application/booking.service.js', () => ({
  bookingService: { canBypassPlayerBookingWindow: vi.fn(async () => true) },
}));
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: vi.fn(async () => true),
  canAccessBranch: vi.fn(async () => true),
}));
vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: h.commandExecute },
}));
vi.mock('../commands/confirm-booking.command.js', () => ({
  confirmBookingHandler: { validate: vi.fn(), execute: vi.fn(), events: vi.fn() },
}));
vi.mock('../commands/cancel-booking.command.js', () => ({
  cancelBookingHandler: { validate: vi.fn(), execute: vi.fn(), events: vi.fn() },
}));
vi.mock('../../financial/application/accounting-event.listener.js', () => ({
  postSeriesCashAccounting: h.postSeriesCash,
}));

import {
  loadSeriesPaymentContext,
  initiateSeriesCardPayment,
  confirmSeriesCash,
  seriesPaymentIdempotencyKey,
} from '../application/recurring-payment.service.js';

const OCCURRENCES = [
  {
    id: 501, user_id: 42, total_amount: 100, tax_amount: 0, currency_id: 2, branch_id: 7,
    organisation_id: 77, resource_id: 9, payment_method: 'cash', booking_status: 'pending', payment_status: 'pending',
  },
  {
    id: 502, user_id: 42, total_amount: 100, tax_amount: 0, currency_id: 2, branch_id: 7,
    organisation_id: 77, resource_id: 9, payment_method: 'cash', booking_status: 'pending', payment_status: 'pending',
  },
];

const SERIES = {
  id: 900, idempotency_key: 'wave-b-series', organisationId: 77, branchId: 7, status: 'active',
};

function defaultExecute(sql: string): any {
  const s = String(sql);
  if (s.includes('SELECT full_name, email, full_phone FROM users')) {
    return [[{ full_name: 'Player', full_phone: '0100000000', email: 'p@example.test' }], []];
  }
  return [[], []];
}

beforeEach(() => {
  vi.clearAllMocks();
  h.pool.execute.mockImplementation(async (sql: any) => defaultExecute(sql));
  h.findSeriesById.mockResolvedValue(SERIES);
  h.findBySeries.mockImplementation(async () => OCCURRENCES.map((o) => ({ ...o })));
  h.findByIdempotencyKey.mockResolvedValue(undefined);
  h.findByReference.mockResolvedValue(undefined);
  h.charge.mockResolvedValue({ success: true, paymentId: 321, status: 'pending' });
  h.commandExecute.mockResolvedValue({ status: 'processed', data: {} });
  h.postSeriesCash.mockResolvedValue(undefined);
});

describe('recurring payment service — repository-owned data access', () => {
  it('loads series context with the persisted player owner and canonical totals', async () => {
    const context = await loadSeriesPaymentContext(900);

    expect(context.playerUserId).toBe(42);
    expect(context.occurrenceCount).toBe(2);
    expect(context.seriesGross).toBe(200);
    expect(h.pool.execute).not.toHaveBeenCalled();
  });

  it('charges ONE card payment using the repository-loaded player details', async () => {
    const result = await initiateSeriesCardPayment(900, 42);

    expect(result.seriesId).toBe(900);
    expect(result.paymentId).toBe(321);
    expect(result.playerUserId).toBe(42);
    expect(result.referenceId).toBe(900);
    expect(result.idempotencyKey).toBe(seriesPaymentIdempotencyKey(900));
    expect(h.charge).toHaveBeenCalledTimes(1);
    expect(h.charge.mock.calls[0][1]).toMatchObject({
      referenceType: 'booking_series',
      referenceId: 900,
      amount: 200,
      customerName: 'Player',
      customerPhone: '0100000000',
      customerEmail: 'p@example.test',
    });
    const userCall = h.pool.execute.mock.calls.find(([sql]) =>
      String(sql).includes('SELECT full_name, email, full_phone FROM users'));
    expect(userCall?.[0]).toBe('SELECT full_name, email, full_phone FROM users WHERE id = ? LIMIT 1');
    expect(userCall?.[1]).toEqual([42]);
  });

  it('stamps cash on eligible occurrences through the repository IN-list, then posts once', async () => {
    const result = await confirmSeriesCash(900, 42);

    expect(result.confirmedOccurrenceIds).toEqual([501, 502]);
    expect(result.skippedOccurrenceIds).toEqual([]);
    const update = h.pool.execute.mock.calls.find(([sql]) =>
      String(sql).includes("UPDATE bookings SET payment_method = 'cash' WHERE id IN"));
    expect(update?.[0]).toBe("UPDATE bookings SET payment_method = 'cash' WHERE id IN (501,502)");
    expect(update?.[1]).toEqual([]);
    expect(h.commandExecute).toHaveBeenCalledTimes(2);
    expect(h.postSeriesCash).toHaveBeenCalledWith(900, 'EGP');
    expect(h.emit).toHaveBeenCalledTimes(2);
  });

  it('propagates card charge failure unchanged without issuing cash updates', async () => {
    const failure = new Error('gateway unavailable');
    h.charge.mockRejectedValueOnce(failure);

    await expect(initiateSeriesCardPayment(900, 42)).rejects.toBe(failure);
    expect(h.pool.execute.mock.calls.some(([sql]) =>
      String(sql).includes("UPDATE bookings SET payment_method = 'cash'"))).toBe(false);
  });
});
