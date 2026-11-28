// ============================================================================
// P7-03 Wave B — Module 25 (tournaments) transaction boundary.
//
// Application services own business decisions; this repository owns pool
// acquisition, the canonical tournament-row lock SQL, transaction lifecycle and
// connection release. No raw SQL is exposed to callers and no business logic is
// duplicated here. Callbacks receive only the transactional executor plus
// explicit commit/rollback controls where the original service committed early.
// ============================================================================
import type { PoolConnection } from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { runProvidedTransaction } from '../../../../database/database.transaction.js';

type RowData = import('mysql2').RowDataPacket[];

/** Canonical business lock: serialize all mutating flows on the tournament row. */
const LOCK_TOURNAMENT_SQL = 'SELECT id FROM tournaments WHERE id = ? FOR UPDATE';

export interface TournamentTransactionControl {
  /** Explicit commit at the service's original commit point. */
  commit(): Promise<void>;
  /** Explicit early rollback (used by the waitlist flow when there is no head). */
  rollback(): Promise<void>;
}

interface InternalControl extends TournamentTransactionControl {
  commitIfPending(): Promise<void>;
  /** True once the connection's transaction has ended (commit or early rollback). */
  isFinalized(): boolean;
}

export class TournamentTransactionRepository {
  private async acquire(): Promise<PoolConnection> {
    return getPool().getConnection();
  }

  private createControl(conn: PoolConnection): InternalControl {
    let committed = false;
    let rolledBack = false;
    return {
      commit: async (): Promise<void> => {
        if (committed || rolledBack) return;
        await conn.commit();
        committed = true;
      },
      rollback: async (): Promise<void> => {
        if (committed || rolledBack) return;
        await conn.rollback();
        rolledBack = true;
      },
      commitIfPending: async (): Promise<void> => {
        if (!committed && !rolledBack) {
          await conn.commit();
          committed = true;
        }
      },
      isFinalized: (): boolean => committed || rolledBack,
    };
  }

  /** Manual commit/rollback/release lifecycle for work WITHOUT a tournament lock. */
  async runInTransaction<T>(
    work: (conn: PoolConnection, tx: TournamentTransactionControl) => Promise<T>,
  ): Promise<T> {
    const conn = await this.acquire();
    const control = this.createControl(conn);
    try {
      await conn.beginTransaction();
      const result = await work(conn, control);
      await control.commitIfPending();
      return result;
    } catch (err) {
      // A callback may commit explicitly and then throw. The transaction is
      // already finished: never roll back (or re-roll back) that connection.
      if (!control.isFinalized()) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  /** Acquire the canonical tournament-row lock at the caller's exact point. */
  async lockRow(tournamentId: number, conn: PoolConnection): Promise<void> {
    await conn.query<RowData>(LOCK_TOURNAMENT_SQL, [tournamentId]);
  }

  /** Shared `runProvidedTransaction` lifecycle WITHOUT a tournament lock. */
  async runInProvidedTransaction<T>(work: (conn: PoolConnection) => Promise<T>): Promise<T> {
    const conn = await this.acquire();
    try {
      return await runProvidedTransaction(conn, () => work(conn));
    } finally {
      conn.release();
    }
  }

  /**
   * Manual lifecycle with the tournament row locked before the callback.
   * The callback may call `tx.rollback()` and return normally; in that case the
   * repository does NOT commit, exactly matching the original service flow.
   */
  async runWithTournamentLock<T>(
    tournamentId: number,
    work: (conn: PoolConnection, tx: TournamentTransactionControl) => Promise<T>,
  ): Promise<T> {
    const conn = await this.acquire();
    const control = this.createControl(conn);
    try {
      await conn.beginTransaction();
      await this.lockRow(tournamentId, conn);
      const result = await work(conn, control);
      await control.commitIfPending();
      return result;
    } catch (err) {
      if (!control.isFinalized()) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  /** `runProvidedTransaction` lifecycle with the tournament row locked first. */
  async runInProvidedTransactionWithTournamentLock<T>(
    tournamentId: number,
    work: (conn: PoolConnection) => Promise<T>,
  ): Promise<T> {
    const conn = await this.acquire();
    try {
      return await runProvidedTransaction(conn, async () => {
        await this.lockRow(tournamentId, conn);
        return work(conn);
      });
    } finally {
      conn.release();
    }
  }
}

export const tournamentTransactionRepository = new TournamentTransactionRepository();
