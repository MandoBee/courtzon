// ============================================================================
// P7-03 Wave B — Module 16 (academy) ownership-scope data.
//
// SQL for program scope, organisation/branch/sport validation and coach
// status/agreement checks. Authorization decisions, non-revealing errors and
// scope filtering remain in academy-scope.ts.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export class AcademyScopeDataRepository {
  /** Stored program ownership is the authoritative tenant scope. */
  async findProgramScopeRows(programId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT id AS program_id, organisation_id, branch_id, sport_id, lifecycle_state
       FROM academy_programs WHERE id = ? LIMIT 1`,
      [programId],
    );
    return rows;
  }

  async findOrganisationRows(organisationId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>('SELECT id FROM organisations WHERE id = ?', [organisationId]);
    return rows;
  }

  async findBranchInOrganisationRows(branchId: number, organisationId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT id FROM branches WHERE id = ? AND organisation_id = ?', [branchId, organisationId],
    );
    return rows;
  }

  async findSportRows(sportId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>('SELECT id FROM sports WHERE id = ?', [sportId]);
    return rows;
  }

  async findApprovedCoachRows(userId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT 1 FROM coach_profiles WHERE user_id = ? AND status = 'approved' AND deleted_at IS NULL LIMIT 1`,
      [userId],
    );
    return rows;
  }

  async findCoachAgreementRows(userId: number, organisationId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT 1 FROM coach_org_agreements coa
       JOIN coach_profiles cp ON cp.id = coa.coach_id
       WHERE cp.user_id = ? AND coa.organisation_id = ? AND coa.status IN ('accepted','active')
       LIMIT 1`,
      [userId, organisationId],
    );
    return rows;
  }
}

export const academyScopeDataRepository = new AcademyScopeDataRepository();
