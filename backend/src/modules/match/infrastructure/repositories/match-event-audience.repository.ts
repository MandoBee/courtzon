import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface MatchAudienceRows {
  matchRows: RowData;
  participantRows: RowData;
}

/**
 * Audience source data for match domain events. The publisher still decides the
 * event payload and delivery; this repository owns the two source reads and
 * accepts a transaction executor so uncommitted rosters stay visible.
 */
export class MatchEventAudienceRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async load(matchId: number, executor?: Executor): Promise<MatchAudienceRows> {
    const db = this.resolve(executor);

    const [matchRows] = await db.execute<RowData>(
      `SELECT m.id AS match_id,
              m.booking_id,
              m.tournament_id,
              pmd.creator_id AS public_creator_id,
              pmd.visibility,
              b.user_id AS booking_user_id,
              b.organisation_id AS booking_organisation_id,
              b.branch_id AS booking_branch_id,
              t.creator_id AS tournament_creator_id,
              t.organisation_id AS tournament_organisation_id,
              t.branch_id AS tournament_branch_id
       FROM matches m
       LEFT JOIN public_match_details pmd ON pmd.match_id = m.id
       LEFT JOIN bookings b ON b.id = m.booking_id
       LEFT JOIN tournaments t ON t.id = COALESCE(
         m.tournament_id,
         (SELECT tm.tournament_id FROM tournament_matches tm WHERE tm.match_id = m.id ORDER BY tm.id LIMIT 1)
       )
       WHERE m.id = ?`,
      [matchId],
    );

    const [participantRows] = await db.execute<RowData>(
      'SELECT user_id FROM match_participants WHERE match_id = ?',
      [matchId],
    );

    return { matchRows, participantRows };
  }
}

export const matchEventAudienceRepository = new MatchEventAudienceRepository();
