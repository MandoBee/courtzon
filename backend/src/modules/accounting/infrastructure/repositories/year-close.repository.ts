import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

/** Opaque transactional handle. Only repository methods execute through it. */
export type YearCloseExecutor = mysql.PoolConnection;

export interface YearCloseWrite {
  readonly executor: YearCloseExecutor;
  findExistingYearClose(fiscalYear: number, organisationId: number | null): Promise<RowData>;
  updateExistingYearClose(netIncome: number, yearCloseId: number): Promise<void>;
  insertYearClose(
    organisationId: number | null,
    fiscalYear: number,
    netIncome: number,
    retainedEarningsAccountId: number,
    userId: number,
  ): Promise<number>;
  findMaxCycleNumber(yearCloseId: number): Promise<RowData>;
  insertCloseCycle(
    yearCloseId: number,
    cycleNumber: number,
    netIncome: number,
    entryCount: number,
  ): Promise<number>;
  insertReversalCycle(yearCloseId: number, cycleNumber: number, entryCount: number): Promise<number>;
  lockAllPeriods(fiscalYear: number, organisationId: number | null): Promise<void>;
  openPeriod12(fiscalYear: number, organisationId: number | null): Promise<void>;
  completeYearClose(yearCloseId: number): Promise<void>;
  completeCycle(entryCount: number, cycleId: number): Promise<void>;
  markCycleReversed(cycleId: number): Promise<void>;
  markYearCloseReopened(
    userId: number,
    reason: string,
    entryCount: number,
    yearCloseId: number,
  ): Promise<void>;
}

/**
 * Owns connection acquisition, transaction boundaries and release for the
 * year-close and reopen workflows. The work callback receives only named
 * repository writes plus an opaque executor for the already-repository-owned
 * ledger/GL writers.
 */
export async function withYearCloseTransaction<T>(
  work: (db: YearCloseWrite) => Promise<T>,
  afterCommit?: (value: T) => void | Promise<void>,
): Promise<T> {
  const pool = getPool();
  const conn = await pool.getConnection();
  let value!: T;
  let committed = false;

  try {
    await conn.beginTransaction();
    value = await work(createWriteHandle(conn));
    await conn.commit();
    committed = true;
  } catch (err) {
    // Only a still-open transaction may be rolled back. Once COMMIT succeeded,
    // this connection is finished and must be released exactly once.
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

  // Notifications, audit and realtime signals are post-commit effects; their
  // failure must never turn into ROLLBACK on a completed year-close transaction.
  if (afterCommit) await afterCommit(value);
  return value;
}

function createWriteHandle(conn: YearCloseExecutor): YearCloseWrite {
  return {
    executor: conn,

    async findExistingYearClose(fiscalYear: number, organisationId: number | null): Promise<RowData> {
      const [rows] = await conn.execute<RowData>(
        `SELECT id FROM year_closings WHERE fiscal_year = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
        [fiscalYear, organisationId, organisationId],
      );
      return rows;
    },

    async updateExistingYearClose(netIncome: number, yearCloseId: number): Promise<void> {
      await conn.execute(`UPDATE year_closings SET status = 'pending', net_income = ? WHERE id = ?`, [netIncome, yearCloseId]);
    },

    async insertYearClose(
      organisationId: number | null,
      fiscalYear: number,
      netIncome: number,
      retainedEarningsAccountId: number,
      userId: number,
    ): Promise<number> {
      const [result] = await conn.execute(
        `INSERT INTO year_closings (organisation_id, fiscal_year, net_income, retained_earnings_account_id, status, created_by)
           VALUES (?, ?, ?, ?, 'pending', ?)`,
        [organisationId, fiscalYear, netIncome, retainedEarningsAccountId, userId],
      );
      return (result as any).insertId;
    },

    async findMaxCycleNumber(yearCloseId: number): Promise<RowData> {
      const [rows] = await conn.execute<RowData>(
        `SELECT COALESCE(MAX(cycle_number), 0) AS max_cycle FROM year_close_cycles WHERE year_closings_id = ?`,
        [yearCloseId],
      );
      return rows;
    },

    async insertCloseCycle(
      yearCloseId: number,
      cycleNumber: number,
      netIncome: number,
      entryCount: number,
    ): Promise<number> {
      const [result] = await conn.execute(
        `INSERT INTO year_close_cycles (year_closings_id, cycle_number, net_income, entry_count, status)
         VALUES (?, ?, ?, ?, 'pending')`,
        [yearCloseId, cycleNumber, netIncome, entryCount],
      );
      return (result as any).insertId;
    },

    async insertReversalCycle(yearCloseId: number, cycleNumber: number, entryCount: number): Promise<number> {
      const [result] = await conn.execute(
        `INSERT INTO year_close_cycles (year_closings_id, cycle_number, net_income, entry_count, status)
         VALUES (?, ?, 0, ?, 'pending')`,
        [yearCloseId, cycleNumber, entryCount],
      );
      return (result as any).insertId;
    },

    async lockAllPeriods(fiscalYear: number, organisationId: number | null): Promise<void> {
      await conn.execute(
        `UPDATE accounting_periods SET status = 'locked' WHERE fiscal_year = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
        [fiscalYear, organisationId, organisationId],
      );
    },

    async openPeriod12(fiscalYear: number, organisationId: number | null): Promise<void> {
      await conn.execute(
        `UPDATE accounting_periods SET status = 'open', closed_at = NULL, closed_by = NULL WHERE fiscal_year = ? AND period_number = 12 AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
        [fiscalYear, organisationId, organisationId],
      );
    },

    async completeYearClose(yearCloseId: number): Promise<void> {
      await conn.execute(
        `UPDATE year_closings SET status = 'completed', close_count = close_count + 1 WHERE id = ?`,
        [yearCloseId],
      );
    },

    async completeCycle(entryCount: number, cycleId: number): Promise<void> {
      await conn.execute(
        `UPDATE year_close_cycles SET status = 'completed', entry_count = ? WHERE id = ?`,
        [entryCount, cycleId],
      );
    },

    async markCycleReversed(cycleId: number): Promise<void> {
      await conn.execute(
        `UPDATE year_close_cycles SET status = 'reversed' WHERE id = ?`, [cycleId],
      );
    },

    async markYearCloseReopened(
      userId: number,
      reason: string,
      entryCount: number,
      yearCloseId: number,
    ): Promise<void> {
      await conn.execute(
        `UPDATE year_closings SET status = 'reopened', reopened_at = NOW(), reopened_by = ?, reopen_reason = ?, reversal_entry_count = ? WHERE id = ?`,
        [userId, reason, entryCount, yearCloseId],
      );
    },
  };
}

export const yearCloseRepository = {
  async fetchFiscalYearBalances(fiscalYear: number, organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const fyStart = `${fiscalYear}-01-01`;
    const fyEnd = `${fiscalYear}-12-31`;

    const coaWhere = organisationId != null
      ? '(coa.organisation_id IS NULL OR coa.organisation_id = ?)'
      : 'coa.organisation_id IS NULL';

    const params: any[] = [fyStart, fyEnd];
    if (organisationId != null) {
      params.push(organisationId);   // for gl.organisation_id = ?
      params.push(organisationId);   // for coa.organisation_id = ?
    }

    const [rows] = await pool.execute<RowData>(
      `SELECT coa.id AS accountId, coa.code, coa.name, coa.type, coa.normal_side AS normalSide,
            COALESCE(SUM(gl.debit), 0) AS totalDebits, COALESCE(SUM(gl.credit), 0) AS totalCredits
     FROM chart_of_accounts coa
     LEFT JOIN general_ledger gl ON gl.account_id = coa.id
       AND gl.entry_date >= ? AND gl.entry_date <= ?
       ${organisationId != null ? 'AND gl.organisation_id = ?' : ''}
     WHERE coa.type IN ('revenue','contra_revenue','expense','contra_expense')
       AND coa.is_active = 1
       AND ${coaWhere}
     GROUP BY coa.id, coa.code, coa.name, coa.type, coa.normal_side
     ORDER BY coa.type, coa.code`,
      params,
    );
    return rows;
  },

  async findPeriods(fiscalYear: number, organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const orgWhere = organisationId != null ? 'organisation_id = ?' : 'organisation_id IS NULL';
    const params: any[] = [fiscalYear];
    if (organisationId != null) params.push(organisationId);

    const [rows] = await pool.execute<RowData>(
      `SELECT period_number, status FROM accounting_periods WHERE fiscal_year = ? AND ${orgWhere} ORDER BY period_number`,
      params,
    );
    return rows;
  },

  async findPeriod12(fiscalYear: number, organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const orgWhere = organisationId != null ? 'organisation_id = ?' : 'organisation_id IS NULL';
    const params: any[] = [fiscalYear];
    if (organisationId != null) params.push(organisationId);

    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM accounting_periods WHERE fiscal_year = ? AND period_number = 12 AND ${orgWhere}`,
      params,
    );
    return rows;
  },

  async findAccount(accountId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, code, name, type, normal_side FROM chart_of_accounts WHERE id = ? LIMIT 1`,
      [accountId],
    );
    return rows;
  },

  async findCompletedYearClose(fiscalYear: number, organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM year_closings WHERE fiscal_year = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL)) AND status = 'completed'`,
      [fiscalYear, organisationId, organisationId],
    );
    return rows;
  },

  async findLastCompletedCycle(yearCloseId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM year_close_cycles WHERE year_closings_id = ? AND status = 'completed' ORDER BY cycle_number DESC LIMIT 1`,
      [yearCloseId],
    );
    return rows;
  },

  async findClosingEntries(cycleId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT le.* FROM ledger_entries le
       WHERE le.source_type = 'year_close' AND le.source_id = ? AND le.event_type = 'year_close'
       ORDER BY le.id`,
      [cycleId],
    );
    return rows;
  },

  async getHistory(organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const where = organisationId != null ? 'yc.organisation_id = ?' : 'yc.organisation_id IS NULL';
    const params: any[] = organisationId != null ? [organisationId] : [];
    const [rows] = await pool.execute<RowData>(
      `SELECT yc.*, (SELECT COUNT(*) FROM year_close_cycles WHERE year_closings_id = yc.id) AS cycle_count
       FROM year_closings yc WHERE ${where} ORDER BY yc.fiscal_year DESC`,
      params,
    );
    return rows;
  },
};
