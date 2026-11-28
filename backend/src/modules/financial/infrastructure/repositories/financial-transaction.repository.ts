import { getPool } from '../../../../database/mysql.js';
import {
  createTransactionContext,
  discardTransactionHooks,
  flushTransactionHooks,
  runWithTransactionContext,
} from '../../../../database/database.transaction.js';
import type mysql from 'mysql2/promise';

/**
 * Opaque transactional handle. It is passed ONLY between named repository
 * methods — application services never execute SQL through it directly.
 */
export type FinancialExecutor = mysql.PoolConnection;

export type TransactionResult<T> = {
  outcome: 'commit' | 'rollback';
  value: T;
};

export function committed<T>(value: T): TransactionResult<T> {
  return { outcome: 'commit', value };
}

export function rolledBack<T>(value: T): TransactionResult<T> {
  return { outcome: 'rollback', value };
}

/**
 * Owns connection acquisition, transaction boundaries and release. The callback
 * returns an explicit commit/rollback decision so application-layer early
 * returns keep their original "rollback and return" semantics.
 */
export async function withFinancialTransaction<T>(
  work: (executor: FinancialExecutor) => Promise<TransactionResult<T>>,
  afterCommit?: () => void | Promise<void>,
): Promise<T> {
  const pool = getPool();
  const conn = await pool.getConnection();
  const context = createTransactionContext(conn);
  let result!: TransactionResult<T>;
  let committed = false;

  try {
    await conn.beginTransaction();
    // EventBus.emit() sees this ALS context: outbox inserts bind to `conn` and
    // delivery hooks are buffered until COMMIT (discarded on ROLLBACK).
    result = await runWithTransactionContext(context, () => work(conn));
    if (result.outcome === 'rollback') {
      discardTransactionHooks(context);
      await conn.rollback();
    } else {
      await conn.commit();
      committed = true;
      await flushTransactionHooks(context, 'withFinancialTransaction');
    }
  } catch (err) {
    // A commit failure still owns a live transaction; an already committed
    // connection must never receive ROLLBACK or be released twice.
    discardTransactionHooks(context);
    if (!committed) {
      try {
        await conn.rollback();
      } catch {
        // Preserve the original error; failed rollback must not mask it.
      }
    }
    throw err;
  } finally {
    conn.release();
  }

  // Post-commit work runs OUTSIDE the rollback-guarded phase. Event/audit or
  // notification failures must not invalidate a durable ledger transaction.
  if (result.outcome === 'commit' && afterCommit) await afterCommit();
  return result.value;
}
