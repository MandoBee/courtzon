import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

/**
 * P7-03 Wave B / Module 1 audit follow-up.
 * Owns recipient-resolution SQL for tournament notifications. The service keeps
 * all audience rules, coercion, dedup semantics, logging and error handling.
 */
export class TournamentRecipientsRepository {
  async findRefereeUserId(refereeId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT user_id FROM referees WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [refereeId],
    );
    return rows;
  }

  async findOrgStaffUserIds(organisationId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT DISTINCT u.id FROM users u
       JOIN user_organisations uo ON u.id = uo.user_id
       WHERE uo.organisation_id = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [organisationId],
    );
    return rows;
  }

  async findPermissionUserIds(permissionKey: string): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT DISTINCT u.id FROM users u
       JOIN user_roles ur ON u.id = ur.user_id AND ur.is_active = TRUE
       JOIN role_permissions rp ON ur.role_id = rp.role_id
       JOIN permissions p ON rp.permission_id = p.id
       WHERE p.permission_key = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [permissionKey],
    );
    return rows;
  }

  async findWithdrawalAdvancedSlots(
    tournamentId: number,
    withdrawnParticipantId: number,
  ): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT tm.id, tm.participant1_id, tm.participant2_id
       FROM tournament_matches tm
       LEFT JOIN matches m ON m.id = tm.match_id
       WHERE tm.tournament_id = ?
         AND (tm.participant1_id = ? OR tm.participant2_id = ?)
         AND tm.status = 'completed'
         AND tm.progression_state = 'completed'
         AND tm.winner_id IS NOT NULL
         AND (tm.match_id IS NULL OR m.status = 'cancelled')`,
      [tournamentId, withdrawnParticipantId, withdrawnParticipantId],
    );
    return rows;
  }
}

export const tournamentRecipientsRepository = new TournamentRecipientsRepository();
