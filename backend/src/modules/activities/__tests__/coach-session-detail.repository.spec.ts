import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

/** Env keys overridden at module-load time; restored verbatim after the suite. */
const { savedEnv } = vi.hoisted(() => {
  const keys = [
    'NODE_ENV', 'DB_HOST', 'DB_PORT', 'DB_USER',
    'DB_PASSWORD', 'DB_NAME', 'REDIS_HOST', 'REDIS_PORT',
  ];
  const savedEnv: Record<string, string | undefined> = {};
  for (const key of keys) savedEnv[key] = process.env[key];

  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'test-not-a-real-password';
  process.env.DB_NAME = 'test_not_a_real_database';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';

  return { savedEnv };
});

afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const { poolExecute, poolQuery } = vi.hoisted(() => ({
  poolExecute: vi.fn(),
  poolQuery: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: poolExecute, query: poolQuery }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { activitiesRepository } from '../infrastructure/repositories/activities.repository.js';

const NORMALIZED = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('activitiesRepository.findCoachSessionDetailById — Rule 12 Batch 1C', () => {
  beforeEach(() => {
    poolExecute.mockReset();
    poolQuery.mockReset();
  });

  it('executes the exact detail query with one bound session id', async () => {
    poolExecute.mockResolvedValue([[]]);

    const rows = await activitiesRepository.findCoachSessionDetailById(42);

    expect(poolExecute).toHaveBeenCalledTimes(1);
    const sql = NORMALIZED(String(poolExecute.mock.calls[0][0]));
    expect(sql).toBe(
      'SELECT cs.*, cu.full_name as coach_name, u.full_name as player_name FROM coach_sessions cs LEFT JOIN coach_profiles cp ON cp.id = cs.coach_id LEFT JOIN users cu ON cu.id = cp.user_id LEFT JOIN users u ON u.id = cs.player_id WHERE cs.id = ?',
    );
    expect(poolExecute.mock.calls[0][1]).toEqual([42]);
    expect(poolQuery).not.toHaveBeenCalled();
    expect(rows).toEqual([]);
  });

  it('passes returned rows through unchanged', async () => {
    const rows = [
      { id: 1, coach_id: 7, player_id: 9, status: 'completed', coach_name: 'Coach A', player_name: 'Player B' },
    ];
    poolExecute.mockResolvedValue([rows]);

    const result = await activitiesRepository.findCoachSessionDetailById(1);

    expect(result).toBe(rows);
  });

  it('returns an empty array when no session matches', async () => {
    poolExecute.mockResolvedValue([[]]);

    const result = await activitiesRepository.findCoachSessionDetailById(999);

    expect(result).toEqual([]);
  });

  it('propagates database errors without wrapping them', async () => {
    const error = new Error('db down');
    poolExecute.mockRejectedValue(error);

    await expect(activitiesRepository.findCoachSessionDetailById(1)).rejects.toBe(error);
    expect(poolQuery).not.toHaveBeenCalled();
  });
});
