import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';
import type { FinancialExecutor } from './financial-transaction.repository.js';

type RowData = RowDataPacket[];

export interface GlLineInsert {
  ledgerEntryId: number;
  organisationId: number | null;
  periodId: number;
  chartAccountId: number | null;
  entryDate: string;
  debit: number;
  credit: number;
  referenceType: string;
  sourceId: number;
  description: string;
}

export const glProjectionRepository = {
  async findOrganisationPeriod(entryDate: string, organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, status FROM accounting_periods WHERE ? BETWEEN start_date AND end_date AND organisation_id = ? LIMIT 1`,
      [entryDate, organisationId],
    );
    return rows;
  },

  async findPlatformPeriod(entryDate: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, status FROM accounting_periods
       WHERE ? BETWEEN start_date AND end_date AND organisation_id IS NULL
       ORDER BY (status = 'open') DESC, id ASC LIMIT 1`,
      [entryDate],
    );
    return rows;
  },

  async findOpenPeriod(periodId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM accounting_periods WHERE id = ? AND status = 'open' LIMIT 1`,
      [periodId],
    );
    return rows;
  },

  async insertLine(line: GlLineInsert, conn?: FinancialExecutor): Promise<void> {
    const db = conn ?? getPool();
    await db.execute(
      `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1)`,
      [
        line.ledgerEntryId,
        line.organisationId ?? null,
        line.periodId,
        line.chartAccountId ?? 0,
        line.entryDate,
        line.debit,
        line.credit,
        line.referenceType,
        line.sourceId,
        line.description,
      ],
    );
  },
};
