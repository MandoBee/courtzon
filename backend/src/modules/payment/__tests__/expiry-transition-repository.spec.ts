import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * F1-01 — repository affected-row contract for the conditional expiry UPDATE.
 *
 * The real repository method runs against a mocked connection; no DB access.
 */

const state = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: state.execute, query: state.execute }),
}));

import { paymentStatusRepository } from '../infrastructure/repositories/payment-status.repository.js';

function connWithAffectedRows(affectedRows: number) {
  return {
    execute: vi.fn().mockResolvedValue([{ affectedRows }, []]),
  } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('F1-01 — expireConfirmed affected-row result', () => {
  it('returns 0 when the guarded transition affects no rows (payment already final)', async () => {
    const conn = connWithAffectedRows(0);

    const result = await paymentStatusRepository.expireConfirmed(15, conn);

    expect(result).toBe(0);
    expect(conn.execute).toHaveBeenCalledTimes(1);
    const [sql, params] = conn.execute.mock.calls[0];
    expect(params).toEqual([15]);
    // The final-state predicate must NOT be weakened.
    expect(String(sql)).toContain("payment_status NOT IN ('paid', 'failed', 'cancelled', 'expired', 'refunded')");
    expect(String(sql)).toContain("payment_status = 'expired'");
  });

  it('returns 1 when the guarded transition affects one row', async () => {
    const conn = connWithAffectedRows(1);

    const result = await paymentStatusRepository.expireConfirmed(16, conn);

    expect(result).toBe(1);
    expect(conn.execute).toHaveBeenCalledTimes(1);
  });
});
