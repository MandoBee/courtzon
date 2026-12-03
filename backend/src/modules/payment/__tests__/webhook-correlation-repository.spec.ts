import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R3-C — webhook correlation + unresolved queries (repository level, OFFLINE).
 * The real repository runs against a mocked MySQL pool; no database access.
 */

const state = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: state.execute, query: state.query }),
}));

import { paymentRepository } from '../infrastructure/repositories/payment.repository.js';

function respondWith({ exact = [] as any[], byKey = [] as any[], json = [] as any[] }) {
  state.execute.mockImplementation(async (sql: any) => {
    const text = String(sql);
    if (text.includes('gateway_response LIKE')) return [json, []];
    if (text.includes('idempotency_key = ?')) return [byKey, []];
    if (text.includes('gateway_reference = ?')) return [exact, []];
    return [[], []];
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.execute.mockReset().mockResolvedValue([[], []]);
  state.query.mockReset().mockResolvedValue([[], []]);
});

describe('B38-R3-C — unambiguous webhook correlation', () => {
  it('returns an exact gateway-reference match', async () => {
    respondWith({ exact: [{ id: 1, gateway_reference: '9001' }] });

    const result = await paymentRepository.findByWebhookCorrelation(['9001'], null);

    expect(result).toEqual({ match: { id: 1, gateway_reference: '9001' }, ambiguous: false, candidates: 1 });
  });

  it('returns an exact idempotency-key match when no reference matches', async () => {
    respondWith({ byKey: [{ id: 2, idempotency_key: 'bp_key' }] });

    const result = await paymentRepository.findByWebhookCorrelation(['bp_key'], null);

    expect(result.match).toMatchObject({ id: 2, idempotency_key: 'bp_key' });
    expect(result.ambiguous).toBe(false);
  });

  it('returns a single JSON/special-reference match', async () => {
    respondWith({ json: [{ id: 3, gateway_reference: '9003' }] });

    const result = await paymentRepository.findByWebhookCorrelation([], 'wallet_topup_key-1');

    expect(result).toEqual({ match: { id: 3, gateway_reference: '9003' }, ambiguous: false, candidates: 1 });
  });

  it('quarantines a multi-row JSON/special-reference match as ambiguous', async () => {
    respondWith({ json: [{ id: 4 }, { id: 5 }] });

    const result = await paymentRepository.findByWebhookCorrelation([], 'wallet_topup_shared');

    expect(result).toEqual({ match: null, ambiguous: true, candidates: 2 });
  });

  it('returns no match without guessing when nothing correlates', async () => {
    respondWith({});

    const result = await paymentRepository.findByWebhookCorrelation(['9999'], 'unknown_ref');

    expect(result).toEqual({ match: null, ambiguous: false, candidates: 0 });
  });

  it('queries at most two candidates (never the whole table)', async () => {
    respondWith({ json: [{ id: 4 }, { id: 5 }] });

    await paymentRepository.findByWebhookCorrelation([], 'wallet_topup_shared');

    const jsonSql = state.execute.mock.calls
      .map((call) => String(call[0]))
      .find((sql) => sql.includes('gateway_response LIKE'));
    expect(jsonSql).toContain('LIMIT 2');
  });

  it('legacy reference candidates are returned for ambiguity detection (LIMIT 2)', async () => {
    state.execute.mockResolvedValueOnce([[{ id: 6 }, { id: 7 }], []]);

    const rows = await paymentRepository.findByReferenceCandidates('wallet_topup', 9, 2);

    expect(rows).toHaveLength(2);
    const [sql, params] = state.execute.mock.calls[0];
    expect(String(sql)).toContain('reference_type = ?');
    expect(String(sql)).toContain('LIMIT 2');
    expect(params).toEqual(['wallet_topup', 9, 9, 9]);
  });
});

describe('B38-R3-C — no-reference visibility queries', () => {
  it('selects only non-terminal rows with no usable gateway reference', async () => {
    state.query.mockResolvedValueOnce([[], []]);

    await paymentRepository.findOpenPaymentsWithoutReference(9999);

    const [sql] = state.query.mock.calls[0];
    const text = String(sql).replace(/\s+/g, ' ');
    expect(text).toContain("payment_status IN ('created', 'pending', 'processing')");
    expect(text).toContain('gateway_reference IS NULL');
    expect(text).toContain("TRIM(gateway_reference) = ''");
    expect(text).not.toMatch(/payment_status IN \([^)]*'paid'/);
    expect(text).not.toMatch(/payment_status IN \([^)]*'failed'/);
    expect(text).toContain('LIMIT 500'); // clamped
  });

  it('selects read-only legacy failed candidates with a bounded window (both reference categories)', async () => {
    state.query.mockResolvedValueOnce([[], []]);

    await paymentRepository.findLegacyFailedCandidates(10, 7);

    const [sql] = state.query.mock.calls[0];
    const text = String(sql).replace(/\s+/g, ' ');
    expect(text).toContain("payment_status = 'failed'");
    // B38-F1-02 — ref-bearing failed rows are candidates too: the old
    // `gateway_reference IS NULL` predicate must not come back.
    expect(text).not.toContain('gateway_reference IS NULL');
    expect(text).not.toContain('TRIM(gateway_reference)');
    expect(text).toContain('INTERVAL 7 DAY');
    expect(text).toContain('LIMIT 10');
    expect(text.trim().startsWith('SELECT')).toBe(true);
  });
});
