import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Financial P7-03 Wave A batch 6 — presentation/repository parity.
 *
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getRevenue: vi.fn(),
  findByDateRange: vi.fn(),
  findBySource: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../application/ledger.service.js', () => ({
  ledgerService: { getRevenue: mocks.getRevenue },
}));
vi.mock('../infrastructure/repositories/ledger.repository.js', () => ({
  ledgerRepository: { findByDateRange: mocks.findByDateRange, findBySource: mocks.findBySource },
}));

import { getWalletSummaryHandler } from '../presentation/ledger.controller.js';

function req(): any {
  return { query: {}, params: {}, body: {}, userId: 9, ip: '127.0.0.1', headers: {} };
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
  mocks.execute.mockResolvedValue([[]]);
  mocks.query.mockResolvedValue([[]]);
});

describe('financial presentation has zero direct database access', () => {
  it('ledger.controller.ts contains no pool/connection calls or SQL statement strings', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/ledger.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('ledgerPresentationRepository');
  });
});

describe('wallet summary', () => {
  it('forwards the canonical aggregate SQL with no parameters and preserves the response shape', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total_balance: '1250', total_wallets: '7' }]]);
    const reply = res();

    await getWalletSummaryHandler(req(), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.execute.mock.calls[0] as any[];
    expect(sql).toBe('SELECT COALESCE(SUM(balance), 0) AS total_balance, COUNT(*) AS total_wallets FROM user_wallets');
    expect(params).toBeUndefined();
    expect(reply.out.sent).toEqual({
      data: { totalBalance: 1250, totalWallets: 7, currencyCode: 'EGP' },
    });
  });

  it('keeps zero/empty aggregate coercion unchanged', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total_balance: null, total_wallets: 0 }]]);
    const reply = res();

    await getWalletSummaryHandler(req(), reply);

    expect(reply.out.sent).toEqual({
      data: { totalBalance: 0, totalWallets: 0, currencyCode: 'EGP' },
    });
  });

  it('propagates a database error without sending a response', async () => {
    const error = new Error('db down');
    mocks.execute.mockRejectedValueOnce(error);
    const reply = res();

    await expect(getWalletSummaryHandler(req(), reply)).rejects.toBe(error);
    expect(reply.out.sent).toBeUndefined();
  });
});
