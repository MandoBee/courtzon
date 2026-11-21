import { describe, it, expect, vi, beforeEach } from 'vitest';

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));

vi.mock('../../../../database/mysql.js', () => ({
  getPool: () => ({ query: poolQuery }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { DivisionRepository } from './division.repository.js';

const NORMALIZED = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('DivisionRepository.findTeamsByLeague — Rule 12 Batch 1B-1', () => {
  beforeEach(() => {
    poolQuery.mockReset();
  });

  it('executes the exact league-scoped teams query with one bound id', async () => {
    poolQuery.mockResolvedValue([[]]);

    const rows = await new DivisionRepository().findTeamsByLeague(42);

    expect(poolQuery).toHaveBeenCalledTimes(1);
    const sql = NORMALIZED(String(poolQuery.mock.calls[0][0]));
    expect(sql).toBe(
      'SELECT lt.*, ld.name AS division_name FROM league_teams lt JOIN league_divisions ld ON ld.id = lt.division_id WHERE ld.league_id = ? ORDER BY lt.status, lt.seed',
    );
    expect(poolQuery.mock.calls[0][1]).toEqual([42]);
    expect(rows).toEqual([]);
  });

  it('returns rows unchanged, including every status and division_name', async () => {
    const rows = [
      { id: 1, division_id: 3, status: 'pending', seed: 2, division_name: 'A' },
      { id: 2, division_id: 3, status: 'cancelled', seed: null, division_name: 'A' },
    ];
    poolQuery.mockResolvedValue([rows]);

    const result = await new DivisionRepository().findTeamsByLeague(42);

    expect(result).toBe(rows);
  });

  it('propagates query errors without wrapping them', async () => {
    const error = new Error('db down');
    poolQuery.mockRejectedValue(error);

    await expect(new DivisionRepository().findTeamsByLeague(42)).rejects.toBe(error);
  });
});
