// ============================================================================
// P7-03 Wave B — Module 25 (tournaments) eligibility source data.
//
// Exact batched reads moved out of TournamentEligibilityService. The service
// keeps the authoritative YEAR-only age formula, gender/level rules and
// snapshot construction; the repository only returns authoritative rows and
// honours an optional transactional executor.
// ============================================================================
import type { Pool, PoolConnection } from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type Executor = Pool | PoolConnection;
export type EligibilityExecutor = Executor;
type RowData = import('mysql2').RowDataPacket[];

export type EligibilityUserRow = {
  id: unknown;
  gender: unknown;
  birth_date: unknown;
};

export type EligibilityProfileRow = {
  user_id: unknown;
  main_level_id: unknown;
};

export const tournamentEligibilityRepository = {
  async findUsers(userIds: number[], conn?: Executor): Promise<EligibilityUserRow[]> {
    const db = conn ?? getPool();
    const [rows] = await db.query<RowData>(
      'SELECT id, gender, birth_date FROM users WHERE id IN (?) AND deleted_at IS NULL',
      [userIds],
    );
    return rows as EligibilityUserRow[];
  },

  async findPlayerProfiles(userIds: number[], conn?: Executor): Promise<EligibilityProfileRow[]> {
    const db = conn ?? getPool();
    const [rows] = await db.query<RowData>(
      'SELECT user_id, main_level_id FROM player_profiles WHERE user_id IN (?)',
      [userIds],
    );
    return rows as EligibilityProfileRow[];
  },
};
