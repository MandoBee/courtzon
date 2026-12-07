import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * BI P7-03 Wave A batch 7 — presentation/repository parity.
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
}));

import {
  getExecutiveDashboardHandler,
  getOrgDashboardHandler,
  getKPISnapshotsHandler,
  exportReportHandler,
  getWebVitalsHandler,
  getClientErrorsHandler,
} from '../presentation/bi.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 9, ip: '127.0.0.1', headers: {}, ...overrides };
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

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockResolvedValue([[]]);
});

describe('BI presentation has zero direct database access', () => {
  it('bi.controller.ts contains no pool/connection calls or row types', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/bi.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'RowDataPacket', 'mysql2', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('biPresentationRepository');
  });
});

describe('executive dashboard', () => {
  it('preserves the 12 aggregate queries, coercion and response shape', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: '1000' }]])   // revenue30d
      .mockResolvedValueOnce([[{ total: '200' }]])    // revenue7d
      .mockResolvedValueOnce([[{ total: '30' }]])     // revenueToday
      .mockResolvedValueOnce([[{ total: '90' }]])     // bookings30d
      .mockResolvedValueOnce([[{ total: '20' }]])     // bookings7d
      .mockResolvedValueOnce([[{ total: '3' }]])      // bookingsToday
      .mockResolvedValueOnce([[{ total: '5' }]])      // activeUsers
      .mockResolvedValueOnce([[{ total: '2' }]])      // activeOrgs
      .mockResolvedValueOnce([[{ month: '2026-11', total: '1000' }]])
      .mockResolvedValueOnce([[{ date: '2026-11-25', total: '3' }]])
      .mockResolvedValueOnce([[{ id: 4, organisation_name: 'Club', revenue: '500.50' }]])
      .mockResolvedValueOnce([[{ month: '2026-11', total: '5' }]]);
    const reply = res();

    await getExecutiveDashboardHandler(req(), reply);

    expect(mocks.query).toHaveBeenCalledTimes(12);
    expect(mocks.query.mock.calls[0][0]).toContain('INTERVAL 30 DAY');
    expect(mocks.query.mock.calls[0][1]).toBeUndefined();
    expect(mocks.query.mock.calls[11][1]).toBeUndefined();
    expect(reply.out.sent).toEqual({
      data: {
        revenue: { last30d: 1000, last7d: 200, today: 30 },
        bookings: { last30d: 90, last7d: 20, today: 3 },
        activeUsers: 5,
        activeOrganisations: 2,
        revenueTrend: [{ month: '2026-11', total: 1000 }],
        bookingTrend: [{ date: '2026-11-25', total: 3 }],
        topOrgs: [{ id: 4, organisationName: 'Club', revenue: 500.5 }],
        userGrowth: [{ month: '2026-11', total: 5 }],
      },
    });
  });

  it('keeps zero defaults for empty aggregates', async () => {
    const reply = res();
    await getExecutiveDashboardHandler(req(), reply);
    expect(reply.out.sent.data.revenue).toEqual({ last30d: 0, last7d: 0, today: 0 });
    expect(reply.out.sent.data.activeUsers).toBe(0);
  });

  it('propagates a database failure without sending a response', async () => {
    const error = new Error('db down');
    mocks.query.mockRejectedValueOnce(error);
    const reply = res();
    await expect(getExecutiveDashboardHandler(req(), reply)).rejects.toBe(error);
    expect(reply.out.sent).toBeUndefined();
  });
});

describe('organisation dashboard, KPI, report and diagnostics', () => {
  it('binds the raw org id to every scoped query and maps snake_case rows', async () => {
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes('AS revenue\n       FROM branches')) return [[{ id: 1, name: 'Court A', total_bookings: '4', revenue: '80' }]];
      if (sql.includes('AS coach_name')) return [[{ id: 2, coach_name: 'Coach X', total_sessions: '7', available_days: '30' }]];
      if (sql.includes('available_slots')) return [[{ id: 3, name: 'Court B', total_bookings: '6', available_slots: '12' }]];
      return [[]];
    });
    const reply = res();

    await getOrgDashboardHandler(req({ params: { orgId: '42' } }), reply);

    expect(mocks.query).toHaveBeenCalledTimes(12);
    for (const [, params] of mocks.query.mock.calls) {
      expect(params).toEqual(['42']);
    }
    expect(reply.out.sent.data.branches).toEqual([{ id: 1, name: 'Court A', totalBookings: 4, revenue: 80 }]);
    expect(reply.out.sent.data.coachUtilization).toEqual([{ id: 2, coachName: 'Coach X', totalSessions: 7, availableDays: 30 }]);
    expect(reply.out.sent.data.courtUtilization).toEqual([{ id: 3, name: 'Court B', totalBookings: 6, availableSlots: 12 }]);
  });

  it('builds KPI filters, interpolated pagination and the total count', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ kpi_key: 'revenue' }]])
      .mockResolvedValueOnce([[{ total: '7' }]]);
    const reply = res();

    await getKPISnapshotsHandler(req({ query: {
      kpiKey: 'revenue', dateFrom: '2026-11-01', dateTo: '2026-11-30',
      organisationId: '4', branchId: '6', limit: '5', offset: '2',
    } }), reply);

    const [rowsSql, rowsParams] = mocks.query.mock.calls[0];
    expect(String(rowsSql)).toContain('WHERE kpi_key = ? AND period_start >= ? AND period_end <= ? AND organisation_id = ? AND branch_id = ?');
    expect(String(rowsSql)).toContain('ORDER BY recorded_at DESC LIMIT 5 OFFSET 2');
    expect(rowsParams).toEqual(['revenue', '2026-11-01', '2026-11-30', 4, 6]);
    expect(String(mocks.query.mock.calls[1][0])).toContain('SELECT COUNT(*) AS total FROM kpi_snapshots WHERE');
    expect(mocks.query.mock.calls[1][1]).toEqual(rowsParams);
    expect(reply.out.sent).toEqual({ data: [{ kpi_key: 'revenue' }], total: 7 });
  });

  it('emits an escaped CSV with canonical headers and rejects unknown report types', async () => {
    mocks.query.mockResolvedValueOnce([[{ date: '2026-11-25', revenue: '1,200.50' }]]);
    const reply = res();

    await exportReportHandler(req({ params: { reportType: 'revenue' }, query: { dateFrom: '2026-11-01' } }), reply);

    const [sql, params] = mocks.query.mock.calls[0];
    expect(String(sql)).toContain("WHERE payment_status = 'paid' AND created_at >= ?");
    expect(params).toEqual(['2026-11-01']);
    expect(reply.out.headers['Content-Type']).toBe('text/csv; charset=utf-8');
    expect(reply.out.headers['Content-Disposition']).toBe('attachment; filename="revenue-report.csv"');
    expect(reply.out.sent).toBe('Date,Revenue\r\n2026-11-25,"1,200.50"');

    const bad = res();
    await exportReportHandler(req({ params: { reportType: 'unknown' } }), bad);
    expect(bad.out.statusCode).toBe(400);
    expect(bad.out.sent).toEqual({ error: 'INVALID_REPORT_TYPE', message: 'Unknown report type: unknown' });
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });

  it('pivots web vitals and client errors with empty-result defaults', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ date: '2026-11-25', avg_lcp: '1.2', avg_cls: '0.1', avg_fcp: '0.9', sample_count: '4' }]])
      .mockResolvedValueOnce([[]]);
    const reply = res();

    await getWebVitalsHandler(req({ query: { dateFrom: '2026-11-01', limit: '10' } }), reply);
    expect(String(mocks.query.mock.calls[0][0])).toContain('AVG(CASE WHEN metric_name = \'lcp\' THEN metric_value END)');
    expect(String(mocks.query.mock.calls[0][0])).toContain('LIMIT 10');
    expect(mocks.query.mock.calls[0][1]).toEqual(['2026-11-01']);
    expect(reply.out.sent).toEqual({ data: [{ date: '2026-11-25', avgLcp: 1.2, avgCls: 0.1, avgFcp: 0.9, sampleCount: 4 }] });

    const errorsReply = res();
    await getClientErrorsHandler(req(), errorsReply);
    expect(String(mocks.query.mock.calls[1][0])).toContain('FROM client_error_reports');
    expect(errorsReply.out.sent).toEqual({ data: [] });
  });
});
