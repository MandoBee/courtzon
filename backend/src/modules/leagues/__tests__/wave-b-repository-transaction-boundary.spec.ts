import { describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 6 — repository transaction-boundary support.
 * SAFETY: getPool is mocked and deliberately fails if used. The fake connection
 * proves named repository methods can participate in an external transaction
 * without owning commit/rollback or bypassing the application service.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(async () => { throw new Error('pool must not be used inside a transaction'); }),
  execute: vi.fn(async () => { throw new Error('pool must not be used inside a transaction'); }),
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3011';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { leagueTeamRepository } from '../infrastructure/repositories/league-team.repository.js';

const norm = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();

function makeConnection(queryImpl: (...args: any[]) => Promise<unknown>) {
  return {
    query: vi.fn(queryImpl),
    execute: vi.fn(),
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(),
  };
}

describe('Wave B — repositories support external transaction boundaries', () => {
  it('uses the supplied connection and commits without touching getPool', async () => {
    const conn = makeConnection(async () => [{ insertId: 77 }] as any);

    await conn.beginTransaction();
    const teamId = await leagueTeamRepository.insert({
      division_id: 3, team_name: 'Falcons', captain_id: null, player_ids: null,
      status: 'pending', waiting_order: null, seed: 1,
    }, conn as any);
    await conn.commit();

    expect(teamId).toBe(77);
    expect(conn.query).toHaveBeenCalledTimes(1);
    expect(norm(String(conn.query.mock.calls[0][0]))).toBe(
      'INSERT INTO league_teams (division_id, team_name, captain_id, player_ids, status, waiting_order, seed) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    expect(conn.query.mock.calls[0][1]).toEqual([3, 'Falcons', null, null, 'pending', null, 1]);
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rolls back on repository failure and never commits', async () => {
    const error = new Error('insert rejected');
    const conn = makeConnection(async () => { throw error; });

    await conn.beginTransaction();
    await expect(leagueTeamRepository.insert({
      division_id: 3, team_name: 'Falcons', status: 'pending', seed: 1,
    }, conn as any)).rejects.toBe(error);
    await conn.rollback();

    expect(conn.query).toHaveBeenCalledTimes(1);
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
