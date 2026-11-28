// ============================================================================
// P7-03 Wave B — Module 16 (academy) confirmation data.
//
// All SQL for the G3 confirmation readiness/confirm flow lives here. The
// service owns the state machine, blockers, snapshot token, pricing and
// transaction boundaries; this repository only supplies the rows, including
// the optional FOR UPDATE variants used inside the confirmation transaction.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export class AcademyConfirmationDataRepository {
  /** Active (non-deleted) resource lookup for a set of courts. */
  async findActiveCourtRows(courtIds: number[]): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT id, branch_id, is_active, deleted_at FROM resources
       WHERE id IN (${courtIds.map(() => '?').join(',')})`,
      courtIds,
    );
    return rows;
  }

  /** Confirmed enrollments of a program; row-locked when called in a transaction. */
  async listConfirmedEnrollmentRows(programId: number, conn?: mysql.PoolConnection): Promise<RowData> {
    const db: Executor = conn ?? getPool();
    const [rows] = await db.query<RowData>(
      `SELECT e.*, u.full_name AS player_name
       FROM academy_enrollments e
       LEFT JOIN users u ON u.id = e.player_id
       WHERE e.program_id = ? AND e.status = 'confirmed'
       ORDER BY e.id ASC${conn ? ' FOR UPDATE' : ''}`,
      [programId],
    );
    return rows;
  }

  /** Non-archived groups of a program; row-locked when called in a transaction. */
  async listNonArchivedGroupRows(programId: number, conn?: mysql.PoolConnection): Promise<RowData> {
    const db: Executor = conn ?? getPool();
    const [rows] = await db.query<RowData>(
      `SELECT g.*, u.full_name AS coach_name
       FROM academy_groups g
       LEFT JOIN users u ON u.id = g.coach_id
       WHERE g.program_id = ? AND g.status != 'archived'
       ORDER BY g.id ASC${conn ? ' FOR UPDATE' : ''}`,
      [programId],
    );
    return rows;
  }
}

export const academyConfirmationDataRepository = new AcademyConfirmationDataRepository();
