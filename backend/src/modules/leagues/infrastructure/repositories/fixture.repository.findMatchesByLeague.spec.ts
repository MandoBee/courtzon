import { describe, it, expect, vi, beforeEach } from 'vitest';

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));

vi.mock('../../../../database/mysql.js', () => ({
  getPool: () => ({ query: poolQuery }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { FixtureRepository } from './fixture.repository.js';

const NORMALIZED = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('FixtureRepository.findMatchesByLeague — Rule 12 Batch 1B-1', () => {
  beforeEach(() => {
    poolQuery.mockReset();
  });

  it('executes the exact league-scoped joined query with one bound id', async () => {
    poolQuery.mockResolvedValue([[]]);

    const rows = await new FixtureRepository().findMatchesByLeague(42);

    expect(poolQuery).toHaveBeenCalledTimes(1);
    const sql = NORMALIZED(String(poolQuery.mock.calls[0][0]));
    expect(sql).toBe(
      'SELECT lm.*, ht.team_name AS home_team_name, at.team_name AS away_team_name FROM league_matches lm JOIN league_teams ht ON ht.id = lm.home_team_id JOIN league_teams at ON at.id = lm.away_team_id JOIN league_divisions ld ON ld.id = lm.division_id WHERE ld.league_id = ? ORDER BY lm.round, lm.id',
    );
    expect(poolQuery.mock.calls[0][1]).toEqual([42]);
    expect(rows).toEqual([]);
  });

  it('returns joined rows unchanged, including both team-name aliases', async () => {
    const rows = [
      {
        id: 9,
        home_team_id: 1,
        away_team_id: 2,
        home_team_name: 'Home',
        away_team_name: 'Away',
      },
    ];
    poolQuery.mockResolvedValue([rows]);

    const result = await new FixtureRepository().findMatchesByLeague(42);

    expect(result).toBe(rows);
  });

  it('propagates query errors without wrapping them', async () => {
    const error = new Error('db down');
    poolQuery.mockRejectedValue(error);

    await expect(new FixtureRepository().findMatchesByLeague(42)).rejects.toBe(error);
  });
});
