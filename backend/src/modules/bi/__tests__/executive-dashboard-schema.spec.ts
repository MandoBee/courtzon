import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-LIVE-02 regression: the executive BI dashboard must query the production
 * payment schema (payment_transactions.payment_status = 'paid') and derive
 * organisation revenue through bookings, not a non-existent org column.
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
}));

import { getExecutiveDashboardHandler } from '../presentation/bi.controller.js';

function req(): any {
  return { query: {}, params: {}, body: {}, userId: 1, ip: '127.0.0.1', headers: {} };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined, headers: {} };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    header(key: string, value: string) { out.headers[key] = value; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

function sqlCalls(): string[] {
  return mocks.query.mock.calls.map((call) => String(call[0]));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockResolvedValue([[]]);
});

describe('CZ-LIVE-02 executive dashboard schema compatibility', () => {
  it('uses payment_status = paid for every revenue aggregate', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: '1200.50' }]])
      .mockResolvedValueOnce([[{ total: '300.25' }]])
      .mockResolvedValueOnce([[{ total: '40' }]])
      .mockResolvedValueOnce([[{ total: '90' }]])
      .mockResolvedValueOnce([[{ total: '20' }]])
      .mockResolvedValueOnce([[{ total: '3' }]])
      .mockResolvedValueOnce([[{ total: '5' }]])
      .mockResolvedValueOnce([[{ total: '2' }]])
      .mockResolvedValueOnce([[{ month: '2026-11', total: '900' }]])
      .mockResolvedValueOnce([[{ date: '2026-11-28', total: '3' }]])
      .mockResolvedValueOnce([[{ id: 7, organisation_name: 'Club', revenue: '500' }]])
      .mockResolvedValueOnce([[{ month: '2026-11', total: '5' }]]);
    const reply = res();

    await getExecutiveDashboardHandler(req(), reply);

    const calls = sqlCalls();
    expect(calls).toHaveLength(12);
    for (const index of [0, 1, 2, 8]) {
      expect(calls[index], `query ${index}`).toContain("payment_status = 'paid'");
      expect(calls[index], `query ${index}`).not.toContain("status = 'completed'");
    }
    expect(calls.some((sql) => /WHERE status\s*=/.test(sql))).toBe(false);
    expect(calls.some((sql) => sql.includes("status = 'completed'"))).toBe(false);
    expect(reply.out.sent.data.revenue).toEqual({ last30d: 1200.5, last7d: 300.25, today: 40 });
  });

  it('derives top-organisation revenue through bookings', async () => {
    mocks.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('organisation_name')) {
        return [[{ id: 7, organisation_name: 'Club', revenue: '500.50' }]];
      }
      return [[]];
    });
    const reply = res();

    await getExecutiveDashboardHandler(req(), reply);

    const topOrgsSql = sqlCalls().find((sql) => sql.includes('organisation_name'));
    expect(topOrgsSql).toBeDefined();
    expect(topOrgsSql).toContain('LEFT JOIN bookings b ON b.organisation_id = o.id');
    expect(topOrgsSql).toContain("pt.booking_id = b.id AND pt.payment_status = 'paid'");
    expect(topOrgsSql).not.toContain('pt.organisation_id');
    expect(reply.out.sent.data.topOrgs).toEqual([
      { id: 7, organisationName: 'Club', revenue: 500.5 },
    ]);
  });

  it('keeps zero defaults and empty arrays for empty aggregates', async () => {
    const reply = res();

    await getExecutiveDashboardHandler(req(), reply);

    expect(reply.out.sent.data).toEqual({
      revenue: { last30d: 0, last7d: 0, today: 0 },
      bookings: { last30d: 0, last7d: 0, today: 0 },
      activeUsers: 0,
      activeOrganisations: 0,
      revenueTrend: [],
      bookingTrend: [],
      topOrgs: [],
      userGrowth: [],
    });
  });

  it('propagates database failures without sending a successful empty response', async () => {
    const error = new Error('Unknown column status in where clause');
    mocks.query.mockRejectedValueOnce(error);
    const reply = res();

    await expect(getExecutiveDashboardHandler(req(), reply)).rejects.toBe(error);
    expect(reply.out.sent).toBeUndefined();
  });
});
