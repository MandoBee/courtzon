// ============================================================================
// P7-03 Wave B — Module 25 (tournaments) referee lookup.
//
// The service still decides whether/how to emit `referee:assigned`; this
// repository only resolves the active referee's user id using the original SQL.
// ============================================================================
import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

export const tournamentRefereeRepository = {
  /** Raw driver value is returned so emission truthiness is byte-identical. */
  async findActiveUserId(refereeId: number): Promise<unknown | null> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT user_id FROM referees WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [refereeId],
    );
    return (rows[0] as { user_id?: unknown } | undefined)?.user_id ?? null;
  },
};
