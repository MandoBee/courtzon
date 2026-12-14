import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * WAVE B / MODULE 10 — business-data repository contract.
 *
 * These tests mock `getPool()` at the mysql boundary (never a real DB) and
 * assert that the named repository methods preserve the SQL text, bind order,
 * executor choice (pool versus supplied transaction connection), dynamic IN
 * construction, FOR UPDATE behaviour and error semantics that the booking
 * application services used to own directly.
 */

const h = vi.hoisted(() => {
  const execute = vi.fn(async () => [[], []] as any);
  const getConnection = vi.fn(async () => ({}) as any);
  const conn = {
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(() => undefined),
  };
  const pool = { execute, query: vi.fn(async () => [[], []] as any), getConnection };
  const withTransaction = vi.fn(async (fn: any) => fn(conn));
  const runProvidedTransaction = vi.fn(async (_conn: any, fn: any) => fn());
  return { execute, getConnection, conn, pool, withTransaction, runProvidedTransaction };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));
vi.mock('../../../database/database.transaction.js', () => ({
  withTransaction: h.withTransaction,
  runProvidedTransaction: h.runProvidedTransaction,
}));

import { BookingDataRepository } from '../infrastructure/repositories/booking-data.repository.js';

const repo = new BookingDataRepository();

const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

beforeEach(() => {
  vi.clearAllMocks();
  h.execute.mockResolvedValue([[], []]);
  h.pool.query.mockResolvedValue([[], []]);
  h.conn.execute.mockResolvedValue([[], []]);
  h.conn.query.mockResolvedValue([[], []]);
  h.getConnection.mockResolvedValue(h.conn);
  h.withTransaction.mockImplementation(async (fn: any) => fn(h.conn));
  h.runProvidedTransaction.mockImplementation(async (_conn: any, fn: any) => fn());
});

describe('BookingDataRepository — pool reads and tenant scope', () => {
  it('reads branch details from the pool with the branch id as the only bind', async () => {
    h.execute.mockResolvedValueOnce([[{ id: 7, organisation_id: 77, timezone: 'Africa/Cairo' }], []]);

    const rows = await repo.findBranchDetails(7);

    expect(rows).toHaveLength(1);
    expect(normalise(h.execute.mock.calls[0][0] as string)).toBe(
      'SELECT id, organisation_id, timezone, opening_time, closing_time FROM branches WHERE id = ?',
    );
    expect(h.execute.mock.calls[0][1]).toEqual([7]);
  });

  it('returns an empty array when the tenant-scoped lookup finds nothing', async () => {
    await expect(repo.findActivePlayerById(404)).resolves.toEqual([]);
    expect(normalise(h.execute.mock.calls[0][0] as string)).toBe(
      'SELECT id FROM users WHERE id = ? AND deleted_at IS NULL',
    );
    expect(h.execute.mock.calls[0][1]).toEqual([404]);
  });

  it('propagates pool failures unchanged to the application layer', async () => {
    const failure = new Error('pool unavailable');
    h.execute.mockRejectedValueOnce(failure);
    await expect(repo.findBranchTimezone(7)).rejects.toBe(failure);
  });

  it('keeps the dynamic cancellation-policy column server-derived', async () => {
    await repo.findMaxCancellationWindow('branch_id', 66);
    const [sql, binds] = h.execute.mock.calls[0] as [string, unknown[]];
    expect(normalise(sql)).toContain('WHERE branch_id = ? AND is_active = 1');
    expect(binds).toEqual([66]);

    h.execute.mockClear();
    await repo.findCancellationPolicies('organisation_id', 77);
    const [sql2, binds2] = h.execute.mock.calls[0] as [string, unknown[]];
    expect(normalise(sql2)).toContain('WHERE organisation_id = ? AND is_active = 1');
    expect(binds2).toEqual([77]);
  });

  it('reads the authoritative paid amount with the historical status set', async () => {
    h.execute.mockResolvedValueOnce([[{ paid: 120 }], []]);
    await expect(repo.sumCapturedPaymentsForBooking(42)).resolves.toEqual([{ paid: 120 }]);
    const [sql, binds] = h.execute.mock.calls[0] as [string, unknown[]];
    expect(normalise(sql)).toContain("payment_status IN ('paid', 'refunded')");
    expect(binds).toEqual([42]);
  });
});

describe('BookingDataRepository — supplied connection writes and binds', () => {
  it('writes booking slots on the supplied connection, in order, with FALSE availability', async () => {
    await repo.insertBookingSlots(h.conn as any, 100, 9, '2030-01-07', [
      { start: '10:00', end: '10:30' },
      { start: '10:30', end: '11:00' },
    ]);

    expect(h.conn.execute).toHaveBeenCalledTimes(2);
    expect(h.conn.execute.mock.calls[0][1]).toEqual([100, 9, '2030-01-07', '10:00', '10:30']);
    expect(h.conn.execute.mock.calls[1][1]).toEqual([100, 9, '2030-01-07', '10:30', '11:00']);
    for (const [sql] of h.conn.execute.mock.calls) {
      expect(normalise(sql as string)).toContain('VALUES (?, ?, ?, ?, ?, FALSE)');
    }
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('coerces blank participant phones to NULL exactly as before', async () => {
    await repo.insertBookingParticipants(h.conn as any, 100, ['0100000000', '', null, undefined]);

    expect(h.conn.execute.mock.calls.map((c) => c[1])).toEqual([
      [100, null, null, '0100000000'],
      [100, null, null, null],
      [100, null, null, null],
      [100, null, null, null],
    ]);
  });

  it('returns the COD insert header and preserves the double-entry bind order', async () => {
    h.conn.execute.mockResolvedValueOnce([{ insertId: 555 }, []] as any);
    const header = await repo.insertCodBookingPayment(h.conn as any, 100, 75.5);
    expect(header.insertId).toBe(555);
    expect(h.conn.execute.mock.calls[0][1]).toEqual([100, 75.5]);

    await repo.insertCodBookingPaymentEntries(h.conn as any, 555, 42, 75.5, 7, 77, 100);
    expect(h.conn.execute.mock.calls[1][1]).toEqual([
      555, 42, 75.5, 7, 77, 'COD booking #100',
      555, 7, 75.5, 7, 77, 'COD booking #100',
    ]);
  });

  it('preserves the COD transaction literal SQL and caller-supplied type', async () => {
    h.execute.mockResolvedValueOnce([{ insertId: 900 }, []] as any);
    const header = await repo.insertCODTransaction(100, 2, 30, 'booking_cod_refund');
    expect(header.insertId).toBe(900);
    const [sql, binds] = h.execute.mock.calls[0] as [string, unknown[]];
    expect(normalise(sql)).toBe(
      "INSERT INTO transactions (type, source_type, source_id, currency_id, total_amount, status) VALUES (?, 'booking', ?, ?, ?, 'completed')",
    );
    expect(binds).toEqual(['booking_cod_refund', 100, 2, 30]);
  });
});

describe('BookingDataRepository — prepare linkage and refund semantics', () => {
  it('links a cached prepare payment and reads back its status on the pool', async () => {
    h.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }, []] as any)
      .mockResolvedValueOnce([[{ id: 321, payment_status: 'paid' }], []]);

    const link = await repo.linkPreparePaymentByCachedId(100, 321);
    expect((link as any).affectedRows).toBe(1);
    expect(normalise(h.execute.mock.calls[0][0] as string)).toContain('reference_id = ?');
    expect(h.execute.mock.calls[0][1]).toEqual([100, 100, 321]);

    const status = await repo.findPaymentStatusById(321);
    expect(status).toEqual([{ id: 321, payment_status: 'paid' }]);
    expect(normalise(h.execute.mock.calls[1][0] as string)).toContain('WHERE id = ? LIMIT 1');
  });

  it('falls back to the newest unlinked prepare payment for the same user', async () => {
    await repo.linkPreparePaymentByUser(100, 42);
    const [sql, binds] = h.execute.mock.calls[0] as [string, unknown[]];
    expect(normalise(sql)).toContain('reference_id = ?');
    expect(normalise(sql)).toContain(
      'WHERE user_id = ? AND reference_type = \'booking_prepare\' AND booking_id IS NULL ORDER BY id DESC LIMIT 1',
    );
    expect(binds).toEqual([100, 100, 42]);
  });

  it('adds FOR UPDATE only when a transaction connection is supplied', async () => {
    await repo.findBookingRefundAmount(undefined, 100);
    expect(normalise(h.execute.mock.calls[0][0] as string)).toBe(
      'SELECT COALESCE(refunded_amount, 0) AS refunded_amount FROM bookings WHERE id = ?',
    );

    h.execute.mockClear();
    await repo.findBookingRefundAmount(h.conn as any, 100);
    expect(normalise(h.conn.execute.mock.calls[0][0] as string)).toBe(
      'SELECT COALESCE(refunded_amount, 0) AS refunded_amount FROM bookings WHERE id = ? FOR UPDATE',
    );
    expect(h.execute).not.toHaveBeenCalled();

    await repo.incrementBookingRefundedAmount(h.conn as any, 12.5, 100);
    expect(h.conn.execute.mock.calls[1][1]).toEqual([12.5, 100]);
  });

  it('reads the locked booking and latest payment inside the refund transaction', async () => {
    await repo.findBookingForRefundUpdate(h.conn as any, 100);
    expect(normalise(h.conn.execute.mock.calls[0][0] as string)).toContain('FROM bookings WHERE id = ? FOR UPDATE');
    expect(h.conn.execute.mock.calls[0][1]).toEqual([100]);

    await repo.findLatestPaymentTransactionId(h.conn as any, 100);
    expect(normalise(h.conn.execute.mock.calls[1][0] as string)).toBe(
      'SELECT id FROM payment_transactions WHERE booking_id = ? ORDER BY id DESC LIMIT 1',
    );
  });

  it('propagates a locked-row failure to the caller', async () => {
    const failure = new Error('deadlock');
    h.conn.execute.mockRejectedValueOnce(failure);
    await expect(repo.findBookingForRefundUpdate(h.conn as any, 100)).rejects.toBe(failure);
  });
});

describe('BookingDataRepository — recurring series and transaction plumbing', () => {
  it('checks occurrence idempotency on the supplied connection only', async () => {
    await repo.findSeriesOccurrenceId(h.conn as any, 900, '2030-01-07', '10:00');
    expect(normalise(h.conn.execute.mock.calls[0][0] as string)).toBe(
      'SELECT id FROM bookings WHERE series_id = ? AND booking_date = ? AND start_time = ? LIMIT 1',
    );
    expect(h.conn.execute.mock.calls[0][1]).toEqual([900, '2030-01-07', '10:00']);
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('keeps the cash payment IN-list literal with an empty bind array', async () => {
    await repo.markOccurrencePaymentMethodsCash([11, 12, 13]);
    const [sql, binds] = h.execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toBe("UPDATE bookings SET payment_method = 'cash' WHERE id IN (11,12,13)");
    expect(binds).toEqual([]);

    await repo.markOccurrencePaymentMethodsCash([]);
    expect(h.execute.mock.calls[1][0]).toBe("UPDATE bookings SET payment_method = 'cash' WHERE id IN ()");
  });

  it('delegates connection lifecycle and ALS transaction wrappers unchanged', async () => {
    await expect(repo.getConnection()).resolves.toBe(h.conn);
    expect(h.getConnection).toHaveBeenCalledTimes(1);

    await repo.beginTransaction(h.conn as any);
    await repo.commit(h.conn as any);
    await repo.rollback(h.conn as any);
    repo.release(h.conn as any);
    expect(h.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.release).toHaveBeenCalledTimes(1);

    const callback = vi.fn(async () => 'ok');
    await expect(repo.withTransaction(callback)).resolves.toBe('ok');
    expect(h.withTransaction).toHaveBeenCalledWith(callback);

    await expect(repo.runProvidedTransaction(h.conn as any, callback)).resolves.toBe('ok');
    expect(h.runProvidedTransaction).toHaveBeenCalledWith(h.conn, callback);
  });
});
