// ============================================================================
// P7-03 Wave B — Module 16 (academy) recurring-schedule data.
//
// Branch/court lookups used by schedule creation, update, preview and session
// regeneration. Every SQL statement and bind array is owned here; timezone,
// operating-hours, tenant and lifecycle validation stay in the service.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type BindableId = number | string | null;

export class AcademyScheduleDataRepository {
  /** Branch with timezone/opening hours for the conflict context. */
  async getScheduleBranch(branchId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT id, timezone, opening_time, closing_time FROM branches WHERE id = ?', [branchId],
    );
    return rows;
  }

  /** Preferred court (including soft-deleted rows) for the conflict context. */
  async getPreferredResource(resourceId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT id, name, branch_id, is_active, deleted_at, opening_time, closing_time, sport_id FROM resources WHERE id = ? AND deleted_at IS NULL',
      [resourceId],
    );
    return rows;
  }

  /** All bookable courts of the schedule branch (alternatives source). */
  async listActiveBranchCourts(branchId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT id, name, branch_id, is_active, deleted_at, opening_time, closing_time, sport_id
       FROM resources WHERE branch_id = ? AND deleted_at IS NULL AND is_active = 1`,
      [branchId],
    );
    return rows;
  }

  /** Branch validation on schedule creation. */
  async getCreateBranch(branchId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT id, timezone, is_active FROM branches WHERE id = ?', [branchId],
    );
    return rows;
  }

  /** Active court validation (create and persisted update paths). */
  async getActiveCourt(courtId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      "SELECT id, branch_id, is_active, deleted_at FROM resources WHERE id = ? AND deleted_at IS NULL AND is_active = 1",
      [courtId],
    );
    return rows;
  }

  /** Court branch only (update path). */
  async getCourtBranch(courtId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      "SELECT id, branch_id FROM resources WHERE id = ? AND deleted_at IS NULL AND is_active = 1", [courtId],
    );
    return rows;
  }

  /** Full active court row for preview/apply of a changed preferred court. */
  async getFullActiveCourt(courtId: BindableId): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      "SELECT id, name, branch_id, is_active, deleted_at, opening_time, closing_time, sport_id FROM resources WHERE id = ? AND deleted_at IS NULL AND is_active = 1", [courtId],
    );
    return rows;
  }
}

export const academyScheduleDataRepository = new AcademyScheduleDataRepository();
