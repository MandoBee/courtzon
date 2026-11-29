import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * CZ-LIVE-04 regression: the BI client-errors reader must use the real
 * client_error_reports columns (stack_trace / created_at). The previous
 * error_stack / recorded_at references do not exist in the production
 * baseline and cause ER_BAD_FIELD_ERROR (errno 1054) -> HTTP 500.
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
}));

import { getClientErrorsHandler } from '../presentation/bi.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 1, ip: '127.0.0.1', headers: {}, ...overrides };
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

function baselineTable(sql: string, table: string): string {
  const start = sql.indexOf(`CREATE TABLE \`${table}\``);
  expect(start, `baseline table ${table}`).toBeGreaterThan(-1);
  const end = sql.indexOf(';', start);
  return sql.slice(start, end);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockResolvedValue([[]]);
});

describe('CZ-LIVE-04 client-errors schema compatibility', () => {
  it('baseline client_error_reports has stack_trace/created_at and no error_stack/recorded_at', () => {
    const baseline = readFileSync(
      fileURLToPath(new URL('../../../../../database/baseline/001_courtzon_v3.sql', import.meta.url)),
      'utf8',
    );
    const table = baselineTable(baseline, 'client_error_reports');
    expect(table).toContain('`stack_trace`');
    expect(table).toContain('`created_at`');
    expect(table).not.toContain('`error_stack`');
    expect(table).not.toContain('`recorded_at`');
  });

  it('repository source no longer references the drifted columns', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/bi-presentation.repository.ts', import.meta.url)),
      'utf8',
    );
    const getClientErrors = source.slice(
      source.indexOf('async getClientErrors('),
      source.indexOf('\n  },', source.indexOf('async getClientErrors(')),
    );
    expect(getClientErrors).not.toContain('error_stack');
    expect(getClientErrors).not.toContain('recorded_at');
    expect(getClientErrors).toContain('stack_trace');
    expect(getClientErrors).toContain('created_at');
  });

  it('limit=60 uses real columns and maps stack_trace to errorStack', async () => {
    mocks.query.mockResolvedValueOnce([[
      {
        error_message: 'TypeError: boom',
        stack_trace: 'at App (index.js:1)',
        error_type: 'runtime',
        frequency: 3,
        first_seen: '2026-11-29T00:00:00.000Z',
        last_seen: '2026-11-29T10:00:00.000Z',
      },
    ]]);

    const reply = res();
    await getClientErrorsHandler(req({ query: { limit: '60' } }), reply);

    const sql = String(mocks.query.mock.calls[0][0]);
    expect(sql).toContain('FROM client_error_reports');
    expect(sql).toContain('stack_trace');
    expect(sql).toContain('MIN(created_at) AS first_seen');
    expect(sql).toContain('MAX(created_at) AS last_seen');
    expect(sql).not.toContain('error_stack');
    expect(sql).not.toContain('recorded_at');
    expect(sql).toContain('LIMIT 60');
    expect(reply.out.sent).toEqual({
      data: [{
        errorMessage: 'TypeError: boom',
        errorStack: 'at App (index.js:1)',
        errorType: 'runtime',
        frequency: 3,
        firstSeen: '2026-11-29T00:00:00.000Z',
        lastSeen: '2026-11-29T10:00:00.000Z',
      }],
    });
  });

  it('date filters bind created_at values, not recorded_at', async () => {
    const reply = res();
    await getClientErrorsHandler(
      req({ query: { dateFrom: '2026-11-01', dateTo: '2026-11-29', limit: '60' } }),
      reply,
    );
    const sql = String(mocks.query.mock.calls[0][0]);
    expect(sql).toContain('created_at >= ?');
    expect(sql).toContain('created_at <= ?');
    expect(sql).not.toContain('recorded_at');
    expect(mocks.query.mock.calls[0][1]).toEqual(['2026-11-01', '2026-11-29']);
  });
});
