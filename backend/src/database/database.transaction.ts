import { AsyncLocalStorage } from 'async_hooks';
import { PoolConnection } from 'mysql2/promise';

import { acquireConnection } from './mysql.js';
import { createModuleLogger } from '../shared/utils/logger.js';

const log = createModuleLogger('database-transaction');

/**
 * Per-async-context transaction state. Hooks MUST live in the ALS store, never in
 * a module-global array: with overlapping transactions (two requests), a global
 * array let one transaction's commit flush - and publish - another transaction's
 * buffered events, including events from a transaction that later rolled back.
 */
interface TransactionContext {
  inTransaction: boolean;
  hooks: Array<() => Promise<void>>;
  /** The connection owned by this transaction, used to bind outbox inserts. */
  connection: PoolConnection | null;
}

const transactionAls = new AsyncLocalStorage<TransactionContext>();

export interface TransactionContextHandle {
  inTransaction: true;
  hooks: Array<() => Promise<void>>;
  connection: PoolConnection;
}

export function isInTransaction(): boolean {
  return transactionAls.getStore()?.inTransaction === true;
}

/** Connection of the current transaction, if any. Never falls back to the pool. */
export function getTransactionConnection(): PoolConnection | null {
  return transactionAls.getStore()?.connection ?? null;
}

/**
 * Register a hook to run after the current transaction commits.
 *
 * - inside a transaction: buffered in that transaction's own ALS context and
 *   discarded on rollback;
 * - outside a transaction: executed immediately (there is nothing to wait for,
 *   and a global deferred queue would never be flushed).
 */
export function onAfterCommit(hook: () => Promise<void>): void {
  const store = transactionAls.getStore();
  if (store?.inTransaction) {
    store.hooks.push(hook);
    return;
  }
  void hook().catch((err) => {
    console.error('after-commit hook failed (no transaction)', err);
  });
}

async function runHooks(hooks: Array<() => Promise<void>>, label: string): Promise<void> {
  for (const hook of hooks) {
    await hook().catch((err) => {
      console.error(`after-commit hook failed (${label})`, err);
    });
  }
}

/** Legacy helper. Outside a transaction there is nothing to flush. */
export async function flushAfterCommitHooks(): Promise<void> {
  const store = transactionAls.getStore();
  if (!store?.hooks.length) return;
  const hooks = store.hooks.splice(0);
  await runHooks(hooks, 'flush');
}

/**
 * Explicit context handle for transaction owners that manage begin/commit/
 * rollback themselves (e.g. withFinancialTransaction). The owner is responsible
 * for flushing hooks only after COMMIT and discarding them on ROLLBACK/error.
 */
export function createTransactionContext(connection: PoolConnection): TransactionContextHandle {
  return { inTransaction: true, hooks: [], connection };
}

export function runWithTransactionContext<T>(
  handle: TransactionContextHandle,
  callback: () => Promise<T>,
): Promise<T> {
  return transactionAls.run(handle, callback);
}

export async function flushTransactionHooks(
  handle: TransactionContextHandle,
  label: string,
): Promise<void> {
  const hooks = handle.hooks.splice(0);
  await runHooks(hooks, label);
}

export function discardTransactionHooks(handle: TransactionContextHandle): void {
  handle.hooks.length = 0;
}

export async function withTransaction<T>(
  callback: (
    connection: PoolConnection,
  ) => Promise<T>,
): Promise<T> {
  const connection = await acquireConnection();
  const context = createTransactionContext(connection);

  try {
    await connection.beginTransaction();

    const result = await runWithTransactionContext(context, () =>
      callback(connection),
    );

    await connection.commit();

    await flushTransactionHooks(context, 'withTransaction');

    return result;
  } catch (error) {
    // A failed transaction must NEVER publish its buffered domain events.
    discardTransactionHooks(context);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      log.error({ err: rollbackError, originalError: error }, 'transaction.rollback_failed');
    }

    throw error;
  } finally {
    try {
      connection.release();
    } catch (releaseError) {
      log.error({ err: releaseError }, 'transaction.release_failed');
    }
  }
}

/**
 * Group 6 - transaction-safe publishing for MANUALLY acquired connections.
 *
 * Runs the callback inside the transaction ALS context, commits the provided
 * connection, then flushes ONLY the hooks registered by this transaction. On
 * rollback the hooks are discarded, so nothing is ever delivered for a failed
 * transaction. Connection lifecycle (acquire/release) remains the caller's.
 */
export async function runProvidedTransaction<T>(
  connection: PoolConnection,
  callback: () => Promise<T>,
): Promise<T> {
  await connection.beginTransaction();
  const context = createTransactionContext(connection);

  try {
    const result = await runWithTransactionContext(context, () =>
      callback(),
    );

    await connection.commit();

    await flushTransactionHooks(context, 'runProvidedTransaction');

    return result;
  } catch (error) {
    // A failed transaction must NEVER publish its buffered domain events.
    discardTransactionHooks(context);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      log.error({ err: rollbackError, originalError: error }, 'provided_transaction.rollback_failed');
    }

    throw error;
  }
}
