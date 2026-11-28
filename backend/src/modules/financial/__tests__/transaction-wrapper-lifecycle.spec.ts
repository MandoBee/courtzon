import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Transaction lifecycle regression guard for the shared financial and
 * year-close wrappers.
 *
 * SAFETY: `getPool` is mocked. No database, Docker, network or Live access.
 * The contract under test: the transaction phase ends at COMMIT/ROLLBACK and
 * releases the connection exactly once; all post-commit work (events,
 * notifications, audit) runs outside the rollback-guarded phase.
 */

const mocks = vi.hoisted(() => ({ getConnection: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ getConnection: mocks.getConnection }),
}));

import {
  committed,
  rolledBack,
  withFinancialTransaction,
} from '../infrastructure/repositories/financial-transaction.repository.js';
import { withYearCloseTransaction } from '../../accounting/infrastructure/repositories/year-close.repository.js';

function makeConn(order: string[]) {
  return {
    beginTransaction: vi.fn(async () => { order.push('begin'); }),
    commit: vi.fn(async () => { order.push('commit'); }),
    rollback: vi.fn(async () => { order.push('rollback'); }),
    release: vi.fn(() => { order.push('release'); }),
    execute: vi.fn(async () => [[]]),
  };
}

beforeEach(() => {
  mocks.getConnection.mockReset();
});

describe('withFinancialTransaction — transaction/post-commit separation', () => {
  it('commits once and releases once; after-commit runs strictly after COMMIT', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);

    const value = await withFinancialTransaction(
      async () => committed('posted'),
      async () => { order.push('after'); },
    );

    expect(value).toBe('posted');
    expect(order).toEqual(['begin', 'commit', 'release', 'after']);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back and releases once when work fails before COMMIT', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);
    const afterCommit = vi.fn();

    await expect(withFinancialTransaction(async () => {
      throw new Error('ledger write failed');
    }, afterCommit)).rejects.toThrow('ledger write failed');

    expect(order).toEqual(['begin', 'rollback', 'release']);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(afterCommit).not.toHaveBeenCalled();
  });

  it('honours an explicit rolledBack decision without running after-commit', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);
    const afterCommit = vi.fn();

    const value = await withFinancialTransaction(
      async () => rolledBack('duplicate'),
      afterCommit,
    );

    expect(value).toBe('duplicate');
    expect(order).toEqual(['begin', 'rollback', 'release']);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(afterCommit).not.toHaveBeenCalled();
  });

  it('does not double-release when COMMIT itself fails', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    conn.commit.mockRejectedValueOnce(new Error('commit failed'));
    mocks.getConnection.mockResolvedValue(conn);

    await expect(withFinancialTransaction(
      async () => committed('posted'),
    )).rejects.toThrow('commit failed');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('never rolls back a committed transaction when event/audit after-commit fails', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);

    await expect(withFinancialTransaction(
      async () => committed('posted'),
      async () => { order.push('after'); throw new Error('audit emit failed'); },
    )).rejects.toThrow('audit emit failed');

    expect(order).toEqual(['begin', 'commit', 'release', 'after']);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('withYearCloseTransaction — transaction/post-commit separation', () => {
  it('commits once and releases once; after-commit runs strictly after COMMIT', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);

    const value = await withYearCloseTransaction(
      async () => 'closed',
      async () => { order.push('after'); },
    );

    expect(value).toBe('closed');
    expect(order).toEqual(['begin', 'commit', 'release', 'after']);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back and releases once when work fails before COMMIT', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);

    await expect(withYearCloseTransaction(async () => {
      throw new Error('close failed');
    })).rejects.toThrow('close failed');

    expect(order).toEqual(['begin', 'rollback', 'release']);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('does not double-release when COMMIT itself fails', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    conn.commit.mockRejectedValueOnce(new Error('commit failed'));
    mocks.getConnection.mockResolvedValue(conn);

    await expect(withYearCloseTransaction(async () => 'closed'))
      .rejects.toThrow('commit failed');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('never rolls back a committed year-close when post-commit notification fails', async () => {
    const order: string[] = [];
    const conn = makeConn(order);
    mocks.getConnection.mockResolvedValue(conn);

    await expect(withYearCloseTransaction(
      async () => 'closed',
      async () => { order.push('after'); throw new Error('notification failed'); },
    )).rejects.toThrow('notification failed');

    expect(order).toEqual(['begin', 'commit', 'release', 'after']);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});
