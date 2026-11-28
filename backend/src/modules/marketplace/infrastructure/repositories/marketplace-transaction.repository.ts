import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

/**
 * Opaque transactional handle for marketplace application services.
 *
 * The application layer passes this handle only to named repository methods;
 * it never executes SQL through it. Connection acquisition, transaction
 * boundaries and release are owned here so commit/rollback ordering stays
 * identical to the former in-service implementations.
 */
export type MarketplaceConnection = mysql.PoolConnection;

export async function withMarketplaceTransaction<T, R = T>(
  work: (conn: MarketplaceConnection) => Promise<T>,
  afterCommit?: (result: T) => R | Promise<R>,
): Promise<R> {
  const pool = getPool();
  const conn = await pool.getConnection();
  let result!: T;
  let settled = false;
  let released = false;

  try {
    await conn.beginTransaction();
    result = await work(conn);
    await conn.commit();
    settled = true;
  } catch (err) {
    // A commit or an earlier transaction error owns the original failure.
    // Never issue ROLLBACK on a connection that is already settled/released.
    if (!settled) {
      try {
        await conn.rollback();
      } catch {
        // Preserve the original error; a failed rollback must not mask it.
      }
    }
    throw err;
  } finally {
    if (!released) {
      released = true;
      conn.release();
    }
  }

  // Post-commit work runs OUTSIDE the rollback-guarded block. A failing read
  // or event after a successful commit must never roll back (or release twice)
  // a pooled connection that may already serve another request.
  return afterCommit ? await afterCommit(result) : result as unknown as R;
}
