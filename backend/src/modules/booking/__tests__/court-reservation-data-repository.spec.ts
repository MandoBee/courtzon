import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * WAVE B / MODULE 10 — court-reservation row-lock contract.
 * `getPool()` is mocked; no MySQL connection is opened.
 */

const h = vi.hoisted(() => {
  const makeConn = () => ({
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(() => undefined),
  });
  const first = makeConn();
  const second = makeConn();
  const pool = {
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    getConnection: vi.fn(async () => first),
  };
  return { makeConn, first, second, pool };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));

import { CourtReservationDataRepository } from '../infrastructure/repositories/court-reservation-data.repository.js';

const repo = new CourtReservationDataRepository();

beforeEach(() => {
  vi.clearAllMocks();
  h.pool.getConnection.mockResolvedValue(h.first);
  for (const conn of [h.first, h.second]) {
    conn.execute.mockResolvedValue([[], []]);
    conn.query.mockResolvedValue([[], []]);
  }
});

describe('CourtReservationDataRepository — transaction plumbing', () => {
  it('returns the physical connection and delegates lifecycle calls to it', async () => {
    await expect(repo.getConnection()).resolves.toBe(h.first);
    expect(h.pool.getConnection).toHaveBeenCalledTimes(1);

    await repo.beginTransaction(h.first as any);
    await repo.commit(h.first as any);
    await repo.rollback(h.first as any);
    repo.release(h.first as any);

    expect(h.first.beginTransaction).toHaveBeenCalledTimes(1);
    expect(h.first.commit).toHaveBeenCalledTimes(1);
    expect(h.first.rollback).toHaveBeenCalledTimes(1);
    expect(h.first.release).toHaveBeenCalledTimes(1);
  });

  it('locks the match with FOR UPDATE on the supplied connection only', async () => {
    await expect(repo.lockMatchForReservation(h.first as any, 88)).resolves.toBeUndefined();

    expect(h.first.query).toHaveBeenCalledTimes(1);
    expect(h.first.query.mock.calls[0][0]).toBe('SELECT id FROM matches WHERE id = ? FOR UPDATE');
    expect(h.first.query.mock.calls[0][1]).toEqual([88]);
    expect(h.first.execute).not.toHaveBeenCalled();
    expect(h.pool.query).not.toHaveBeenCalled();
  });

  it('propagates lock errors and resolves normally on an empty row set', async () => {
    const failure = new Error('lock wait timeout');
    h.first.query.mockRejectedValueOnce(failure);
    await expect(repo.lockMatchForReservation(h.first as any, 88)).rejects.toBe(failure);

    await expect(repo.lockMatchForReservation(h.first as any, 88)).resolves.toBeUndefined();
  });
});

describe('CourtReservationDataRepository — concurrent match serialization', () => {
  it('issues the same FOR UPDATE lock for both concurrent operations', async () => {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGate = resolve; });
    const queryCalls: Array<{ conn: typeof h.first; sql: string; binds: unknown[] }> = [];

    for (const conn of [h.first, h.second]) {
      conn.query.mockImplementation(async (sql: string, binds: unknown[]) => {
        queryCalls.push({ conn, sql, binds });
        await gate;
        return [[], []] as any;
      });
    }

    const first = repo.lockMatchForReservation(h.first as any, 88);
    const second = repo.lockMatchForReservation(h.second as any, 88);

    // Neither operation may proceed past its row lock before the gate opens.
    expect(queryCalls).toHaveLength(2);
    expect(queryCalls.every((c) => c.sql === 'SELECT id FROM matches WHERE id = ? FOR UPDATE')).toBe(true);
    expect(queryCalls.every((c) => c.binds[0] === 88)).toBe(true);

    releaseGate();
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
  });
});
