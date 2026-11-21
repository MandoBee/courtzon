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

import { SessionRepository } from '../infrastructure/repositories/session.repository.js';

const NORMALIZED = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('SessionRepository.findActiveSessionByRefreshTokenHash — Rule 12 Batch 1D', () => {
  beforeEach(() => {
    poolExecute.mockReset();
    poolQuery.mockReset();
  });

  it('executes the exact active refresh-session probe with one bound hash', async () => {
    poolExecute.mockResolvedValue([[]]);

    const rows = await new SessionRepository().findActiveSessionByRefreshTokenHash('hash-42');

    expect(poolExecute).toHaveBeenCalledTimes(1);
    const sql = NORMALIZED(String(poolExecute.mock.calls[0][0]));
    expect(sql).toBe(
      "SELECT us.user_id FROM user_sessions us JOIN users u ON u.id = us.user_id AND u.deleted_at IS NULL AND u.account_status = 'active' WHERE us.refresh_token_hash = ? AND us.is_revoked = FALSE AND us.refresh_token_expires_at > NOW() LIMIT 1",
    );
    expect(poolExecute.mock.calls[0][1]).toEqual(['hash-42']);
    expect(poolQuery).not.toHaveBeenCalled();
    expect(rows).toEqual([]);
  });

  it('returns query rows unchanged by identity', async () => {
    const rows = [{ user_id: 7 }] as any;
    poolExecute.mockResolvedValue([rows]);

    const result = await new SessionRepository().findActiveSessionByRefreshTokenHash('hash-7');

    expect(result).toBe(rows);
  });

  it('returns an empty array unchanged when no active session matches', async () => {
    const rows: any[] = [];
    poolExecute.mockResolvedValue([rows]);

    const result = await new SessionRepository().findActiveSessionByRefreshTokenHash('missing');

    expect(result).toBe(rows);
    expect(result).toEqual([]);
  });

  it('propagates database errors unchanged', async () => {
    const error = new Error('db down');
    poolExecute.mockRejectedValue(error);

    await expect(
      new SessionRepository().findActiveSessionByRefreshTokenHash('hash-1'),
    ).rejects.toBe(error);
    expect(poolQuery).not.toHaveBeenCalled();
  });
});
