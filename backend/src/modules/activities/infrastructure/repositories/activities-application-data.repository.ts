// P7-03 Wave B — Module 19 (activities) application data.
//
// Every SQL statement previously executed by activitiesService lives here.
// The service keeps the business rules (plan-limit enforcement, branch
// validation, agreement ownership, event payload fallbacks and error types);
// this repository owns the SQL text, bind order and row-to-value coercion.
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export class ActivitiesApplicationDataRepository {
  /** Active academies owned by one organisation (plan-limit check input). */
  async countActiveAcademiesForOrganisation(organisationId: number): Promise<number> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM academies WHERE organisation_id = ? AND deleted_at IS NULL',
      [organisationId],
    );
    return Number((rows[0] as any)?.cnt ?? 0);
  }

  /** Active branch rows used to validate a coach's service-location selection. */
  async findActiveBranchRows(branchId: number): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT id FROM branches WHERE id = ? AND deleted_at IS NULL',
      [branchId],
    );
    return rows;
  }

  /** Display name of a user, without a business fallback (service owns that). */
  async findUserFullName(userId: number): Promise<string | undefined> {
    const [rows] = await getPool().execute<RowData>(
      `SELECT full_name FROM users WHERE id = ?`,
      [userId],
    );
    return (rows[0] as any)?.full_name;
  }

  /** Agreement row(s) resolved after a coach responds to an org invitation. */
  async findAgreementOrganisationRows(agreementId: number): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      `SELECT organisation_id FROM coach_org_agreements WHERE id = ?`,
      [agreementId],
    );
    return rows;
  }
}

export const activitiesApplicationDataRepository = new ActivitiesApplicationDataRepository();
