import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * B38-F1-02 — legacy failed-candidate query boundary (OFFLINE).
 *
 * The MySQL pool is mocked. These tests pin the read-only SQL shape:
 *   - failed rows are selected regardless of gateway_reference;
 *   - one bounded window + one limit (no UNION, no duplicates);
 *   - the clamp behaviour is preserved;
 *   - nothing mutates state.
 */

const state = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: state.query, execute: state.execute }),
  acquireConnection: vi.fn(),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { paymentRepository } from '../infrastructure/repositories/payment.repository.js';

beforeEach(() => {
  vi.clearAllMocks();
  state.query.mockResolvedValue([[], []]);
  state.execute.mockResolvedValue([[], []]);
});

function lastSql(): string {
  return String(state.query.mock.calls[0][0]);
}

describe('B38-F1-02 — findLegacyFailedCandidates SQL', () => {
  it('selects failed rows with AND without a gateway reference in one query', async () => {
    await paymentRepository.findLegacyFailedCandidates(100, 30);

    const sql = lastSql();
    expect(sql).toMatch(/^\s*SELECT\b/i);
    expect(sql).toContain("payment_status = 'failed'");
    // The old reference predicate must be gone: ref-bearing rows are candidates.
    expect(sql).not.toContain('gateway_reference IS NULL');
    expect(sql).not.toContain('TRIM(gateway_reference)');
    expect(sql).not.toContain('UNION');
    // One bounded window and one limit for both categories.
    expect(sql).toContain('created_at >= NOW() - INTERVAL 30 DAY');
    expect(sql).toContain('ORDER BY created_at DESC');
    expect(sql).toContain('LIMIT 100');
    // Safe evidence columns only.
    expect(sql).toContain('gateway_provider');
    expect(sql).toContain('updated_at');
    expect(sql).toContain('age_minutes');
  });

  it('clamps the limit and lookback to the existing bounds', async () => {
    await paymentRepository.findLegacyFailedCandidates(9_999, 1_000);
    expect(lastSql()).toContain('LIMIT 500');
    expect(lastSql()).toContain('INTERVAL 365 DAY');

    state.query.mockClear();
    await paymentRepository.findLegacyFailedCandidates(0, 0);
    expect(lastSql()).toContain('LIMIT 100');
    expect(lastSql()).toContain('INTERVAL 30 DAY');
  });

  it('is SELECT-only and never uses the execute/mutation path', async () => {
    await paymentRepository.findLegacyFailedCandidates();

    const sql = lastSql();
    expect(sql.trim().startsWith('SELECT')).toBe(true);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP)\b/i);
    expect(state.execute).not.toHaveBeenCalled();
    expect(state.query).toHaveBeenCalledTimes(1);
  });

  it('returns the database rows unchanged (no synthetic duplicates)', async () => {
    const rows = [
      { id: 1, gateway_reference: null, payment_status: 'failed' },
      { id: 2, gateway_reference: '900123', payment_status: 'failed' },
    ];
    state.query.mockResolvedValueOnce([rows, []]);

    const result = await paymentRepository.findLegacyFailedCandidates();

    expect(result).toHaveLength(2);
    expect(new Set((result as any[]).map((r) => r.id)).size).toBe(2);
    expect(result).toEqual(rows);
  });
});
