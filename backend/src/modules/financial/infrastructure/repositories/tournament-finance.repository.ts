import { getPool } from '../../../../database/mysql.js';

type RowData = any[];

export const tournamentFinanceRepository = {
  async findActiveTournaments(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, currency_code FROM tournaments
       WHERE organisation_id = ? AND deleted_at IS NULL AND status NOT IN ('cancelled','archived')
       ORDER BY id`,
      [orgId],
    );
    return rows;
  },

  async findPaymentIds(tournamentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id FROM payment_transactions pt
       JOIN tournament_registrations r ON r.id = pt.reference_id
       WHERE pt.reference_type = 'tournament' AND r.tournament_id = ?`, [tournamentId],
    );
    return rows;
  },

  async findAwardIds(tournamentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM tournament_prize_awards WHERE tournament_id = ?`, [tournamentId],
    );
    return rows;
  },

  async findTournamentLedgerEntries(sourceIds: number[]): Promise<RowData> {
    const pool = getPool();
    const inIds = sourceIds.map(() => '?').join(',');
    const [rows] = await pool.execute<RowData>(
      `SELECT le.event_type, le.side, le.amount, le.organisation_id, c.code AS account_code
       FROM ledger_entries le
       JOIN chart_of_accounts c ON c.id = le.chart_account_id
       WHERE le.source_type = 'tournament' AND le.source_id IN (${inIds})`,
      sourceIds,
    );
    return rows;
  },

  async countPaidRegistrations(tournamentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS v FROM payment_transactions pt
       JOIN tournament_registrations r ON r.id = pt.reference_id
       WHERE pt.reference_type = 'tournament' AND r.tournament_id = ? AND pt.payment_status = 'paid'`,
      [tournamentId],
    );
    return rows;
  },

  async findSponsorCounts(tournamentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT
         SUM(support_type='cash') AS cashCount,
         SUM(support_type='inkind') AS inkindCount
       FROM tournament_sponsors WHERE tournament_id = ?`, [tournamentId],
    );
    return rows;
  },

  async countCreditedPrizes(tournamentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS v FROM tournament_prize_awards WHERE tournament_id = ? AND status = 'credited'`, [tournamentId],
    );
    return rows;
  },

  async countInKindPrizes(tournamentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS v FROM tournament_prizes WHERE tournament_id = ? AND prize_type <> 'cash'`, [tournamentId],
    );
    return rows;
  },
};
