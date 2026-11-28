import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B / Module 1 audit follow-up — rate limiter repository extraction.
 * getPool is mocked; no database is opened. The optional transactional executor
 * path and empty-result fallback are explicitly covered.
 */
const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));

import { checkRateLimit, incrementRateLimit } from '../application/rate-limiter.service.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-26T00:00:00.000Z'));
  db.execute.mockReset();
  db.query.mockReset();
  db.execute.mockResolvedValue([[]]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Rule 10 audit follow-up — rate-limiter.service', () => {
  it('allows under the limit and binds the pool window count', async () => {
    db.execute.mockResolvedValueOnce([[{ total: 8 }]]);

    await expect(checkRateLimit(42, 'bookings')).resolves.toEqual({ allowed: true, remaining: 2 });
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('COALESCE(SUM(count), 0) as total FROM notification_rate_limits'),
      [42, 'bookings', new Date('2026-11-25T23:59:00.000Z')],
    );
  });

  it('computes retryAfter from the earliest window row', async () => {
    db.execute
      .mockResolvedValueOnce([[{ total: 10 }]])
      .mockResolvedValueOnce([[{ window_start: new Date('2026-11-25T23:59:30.000Z') }]]);

    await expect(checkRateLimit(42, 'bookings')).resolves.toEqual({
      allowed: false,
      retryAfter: 30,
      remaining: 0,
    });
    expect(db.execute).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('ORDER BY window_start ASC LIMIT 1'),
      [42, 'bookings'],
    );
  });

  it('falls back to the full window when no earliest row exists', async () => {
    db.execute
      .mockResolvedValueOnce([[{ total: 3 }]])
      .mockResolvedValueOnce([[]]);

    await expect(checkRateLimit(42, 'security')).resolves.toEqual({
      allowed: false,
      retryAfter: 300,
      remaining: 0,
    });
  });

  it('uses the supplied transactional executor for reads and the increment', async () => {
    const tx = { execute: vi.fn() };
    tx.execute
      .mockResolvedValueOnce([[{ total: 3 }]])
      .mockResolvedValueOnce([[{ window_start: new Date('2026-11-25T23:55:50.000Z') }]])
      .mockResolvedValueOnce([{}]);

    await checkRateLimit(42, 'security', tx as any);
    await incrementRateLimit(42, 'security', 'booking:created', tx as any);

    expect(db.execute).not.toHaveBeenCalled();
    expect(tx.execute).toHaveBeenCalledTimes(3);
    expect(String(tx.execute.mock.calls[2][0])).toContain('ON DUPLICATE KEY UPDATE count = count + 1');
    expect(tx.execute.mock.calls[2][1]).toEqual([
      42,
      'security',
      'booking:created',
      new Date('2026-11-26T00:00:00.000Z'),
    ]);
  });

  it('increments through the pool when no executor is supplied', async () => {
    db.execute.mockResolvedValueOnce([{}]);

    await incrementRateLimit(7, 'system', 'system:test');
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notification_rate_limits'),
      [7, 'system', 'system:test', new Date('2026-11-26T00:00:00.000Z')],
    );
  });
});
