import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getPool, poolExecute } = vi.hoisted(() => ({
  getPool: vi.fn(),
  poolExecute: vi.fn(),
}));

vi.mock('../../../../database/mysql.js', () => ({
  getPool,
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { countriesRepository } from './countries.repository.js';

const EXPECTED_SQL =
  'SELECT id, name, iso_code, iso_code_3, phone_code, flag_emoji, default_currency, currency_symbol FROM countries WHERE is_active = TRUE ORDER BY sort_order, name';

const NORMALIZED = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('countriesRepository.listPublic — Rule 12 Batch 1B-2b', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getPool.mockReturnValue({ execute: poolExecute } as any);
    poolExecute.mockResolvedValue([[]]);
  });

  it('calls getPool and execute exactly once with the exact public SQL and no parameters', async () => {
    await countriesRepository.listPublic();

    expect(getPool).toHaveBeenCalledTimes(1);
    expect(poolExecute).toHaveBeenCalledTimes(1);

    const call = poolExecute.mock.calls[0];
    expect(call).toHaveLength(1);
    expect(NORMALIZED(String(call[0]))).toBe(EXPECTED_SQL);
    expect(String(call[0])).not.toMatch(/SELECT\s+\*/i);
    expect(NORMALIZED(String(call[0]))).toContain('WHERE is_active = TRUE');
    expect(NORMALIZED(String(call[0]))).toContain('ORDER BY sort_order, name');
  });

  it('returns repository rows unchanged by identity', async () => {
    const rows = [
      {
        id: 1,
        name: 'Egypt',
        iso_code: 'EG',
        iso_code_3: 'EGY',
        phone_code: '+20',
        flag_emoji: '🇪🇬',
        default_currency: 'EGP',
        currency_symbol: 'E£',
      },
    ];
    poolExecute.mockResolvedValue([rows]);

    const result = await countriesRepository.listPublic();

    expect(result).toBe(rows);
  });

  it('preserves an empty result array', async () => {
    const rows: unknown[] = [];
    poolExecute.mockResolvedValue([rows]);

    const result = await countriesRepository.listPublic();

    expect(result).toBe(rows);
    expect(result).toEqual([]);
  });

  it('propagates execute rejection unchanged', async () => {
    const error = new Error('db down');
    poolExecute.mockRejectedValue(error);

    await expect(countriesRepository.listPublic()).rejects.toBe(error);

    expect(getPool).toHaveBeenCalledTimes(1);
    expect(poolExecute).toHaveBeenCalledTimes(1);
  });
});
