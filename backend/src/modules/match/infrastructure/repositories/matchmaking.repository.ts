import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface PublicMatchCriteriaRow {
  creator_id: number;
  min_age: number | null;
  max_age: number | null;
  target_gender: 'male' | 'female' | 'any';
  target_level_id: number | null;
  sport_id: number;
}

/** Read side of matchmaking: the public-match criteria snapshot. */
export class MatchmakingRepository {
  async findPublicMatchCriteria(matchId: number): Promise<PublicMatchCriteriaRow | undefined> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pmd.creator_id, pmd.min_age, pmd.max_age, pmd.target_gender,
              pmd.target_level_id, m.sport_id
       FROM public_match_details pmd
       JOIN matches m ON m.id = pmd.match_id
       WHERE pmd.match_id = ?`, [matchId]
    );
    return rows[0] as PublicMatchCriteriaRow | undefined;
  }
}

export const matchmakingRepository = new MatchmakingRepository();
