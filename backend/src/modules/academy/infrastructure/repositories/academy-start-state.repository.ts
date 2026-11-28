// ============================================================================
// P7-03 Wave B — Module 16 (academy) group/program start state.
//
// The aggregate queries are owned here. Date/status interpretation and the
// promotion/enrollment gates remain in academy-start.ts; an optional connection
// lets the same query join an existing transaction without changing semantics.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export class AcademyStartStateRepository {
  async getGroupStartAggregate(groupId: number, conn?: mysql.PoolConnection): Promise<RowData> {
    const db: Executor = conn ?? getPool();
    const [rows] = await db.query<RowData>(
      `SELECT
         MAX(status IN ('in_progress','completed')) AS any_started,
         MIN(start_at_utc) AS earliest_utc,
         MIN(session_date) AS earliest_date
       FROM academy_group_sessions
       WHERE group_id = ? AND status != 'cancelled'`,
      [groupId],
    );
    return rows;
  }

  async getProgramStartAggregate(programId: number, conn?: mysql.PoolConnection): Promise<RowData> {
    const db: Executor = conn ?? getPool();
    const [rows] = await db.query<RowData>(
      `SELECT
         MAX(gs.status IN ('in_progress','completed')) AS any_started,
         MIN(gs.start_at_utc) AS earliest_utc,
         MIN(gs.session_date) AS earliest_date
       FROM academy_group_sessions gs
       JOIN academy_groups g ON g.id = gs.group_id
       WHERE g.program_id = ? AND gs.status != 'cancelled'`,
      [programId],
    );
    return rows;
  }
}

export const academyStartStateRepository = new AcademyStartStateRepository();
