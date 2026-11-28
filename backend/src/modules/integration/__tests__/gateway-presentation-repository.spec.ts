import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Integration P7-03 Wave A batch 7 — gateway presentation/repository parity.
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import {
  gatewayListBookingsHandler,
  gatewayGetBookingHandler,
  gatewayListTournamentsHandler,
  gatewayGetTournamentHandler,
} from '../presentation/integration.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 7, ip: '127.0.0.1', headers: {}, ...overrides };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockResolvedValue([[]]);
});

describe('integration presentation has zero direct database access', () => {
  it('integration.controller.ts contains no pool/connection calls', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/integration.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'RowDataPacket', 'mysql2',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).not.toContain('async function gatewayQuery');
    expect(source).toContain('gatewayPresentationRepository');
  });

  it('the repository owns the guarded tournament column lists', () => {
    const repo = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/gateway-presentation.repository.ts', import.meta.url)), 'utf8',
    );
    expect(repo).toContain('max_participants');
    expect(repo).not.toContain('max_players');
    expect(repo).not.toContain('commission_rate');
    expect(repo).not.toContain('organisation_id');
  });
});

describe('gateway list operations', () => {
  it('caps limit at 100, binds user id + pagination and keeps the v1 envelope', async () => {
    mocks.query.mockResolvedValueOnce([[{ id: 1, booking_status: 'confirmed' }]]);
    const reply = res();

    await gatewayListBookingsHandler(req({ query: { limit: '250', offset: '5' } }), reply);

    expect(mocks.query.mock.calls[0][1]).toEqual([7, 100, 5]);
    expect(String(mocks.query.mock.calls[0][0])).toContain('WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?');
    expect(reply.out.sent).toEqual({ data: [{ id: 1, booking_status: 'confirmed' }], meta: { version: 'v1' } });
  });

  it('uses default pagination and the real tournament schema column', async () => {
    const reply = res();
    await gatewayListTournamentsHandler(req(), reply);
    const [sql, params] = mocks.query.mock.calls[0];
    expect(String(sql)).toContain('max_participants');
    expect(String(sql)).toContain('FROM tournaments WHERE deleted_at IS NULL ORDER BY start_date DESC LIMIT ? OFFSET ?');
    expect(params).toEqual([20, 0]);
    expect(reply.out.sent).toEqual({ data: [], meta: { version: 'v1' } });
  });

  it('propagates a database error without responding', async () => {
    const error = new Error('db down');
    mocks.query.mockRejectedValueOnce(error);
    const reply = res();
    await expect(gatewayListBookingsHandler(req(), reply)).rejects.toBe(error);
    expect(reply.out.sent).toBeUndefined();
  });
});

describe('gateway detail operations', () => {
  it('returns 404 for an empty booking lookup and the row for a hit', async () => {
    const missing = res();
    await gatewayGetBookingHandler(req({ params: { id: '3' } }), missing);
    expect(mocks.query.mock.calls[0][1]).toEqual([3, 7]);
    expect(missing.out.statusCode).toBe(404);
    expect(missing.out.sent).toEqual({ error: 'NOT_FOUND', message: 'Booking not found' });

    mocks.query.mockResolvedValueOnce([[{ id: 3, user_id: 7 }]]);
    const found = res();
    await gatewayGetBookingHandler(req({ params: { id: '3' } }), found);
    expect(found.out.sent).toEqual({ data: { id: 3, user_id: 7 }, meta: { version: 'v1' } });
  });

  it('keeps the explicit tournament contract without internal columns', async () => {
    mocks.query.mockResolvedValueOnce([[{ id: 9, name: 'Open', max_participants: 16 }]]);
    const reply = res();
    await gatewayGetTournamentHandler(req({ params: { id: '9' } }), reply);
    const [sql, params] = mocks.query.mock.calls[0];
    expect(String(sql)).not.toContain('SELECT *');
    expect(String(sql)).toContain('FROM tournaments WHERE id = ? AND deleted_at IS NULL');
    expect(params).toEqual([9]);
    expect(reply.out.sent).toEqual({
      data: { id: 9, name: 'Open', max_participants: 16 }, meta: { version: 'v1' },
    });
  });
});
