import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { MatchFormatSnapshot } from '../../domain/match.types.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface BookingMatchmakingRow {
  min_age: number | null;
  max_age: number | null;
  target_gender: string | null;
  target_level_id: number | null;
  max_players: number | null;
  deadline: string | null;
  auto_apply: number | null;
}

/** Match creation and lifecycle status writes (transaction-aware). */
export class MatchLifecycleRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findMatchIdByBooking(bookingId: number, executor?: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT id FROM matches WHERE booking_id = ?', [bookingId]
    );
    return rows;
  }

  async findBookingForMatch(bookingId: number, executor?: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      `SELECT b.id, b.user_id, b.resource_id, r.sport_id,
              b.booking_date, b.start_time, b.end_time
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       WHERE b.id = ?`, [bookingId]
    );
    return rows;
  }

  async insertPublicMatch(
    bookingId: number,
    sportId: number,
    formatId: number | null,
    formatSnapshot: string | null,
    ruleSetId: number | null,
    ruleSnapshot: string | null,
    executor?: Executor,
  ): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO matches (type, status, booking_id, sport_id, format_id, format_snapshot, rule_set_id, rule_snapshot)
       VALUES ('public', 'open', ?, ?, ?, ?, ?, ?)`,
      [bookingId, sportId, formatId, formatSnapshot, ruleSetId, ruleSnapshot]
    );
    return result.insertId;
  }

  async findBookingMatchmakingRequest(bookingId: number, executor?: Executor): Promise<BookingMatchmakingRow | undefined> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      `SELECT min_age, max_age, target_gender, target_level_id,
              max_players, deadline, auto_apply
       FROM booking_matchmaking_requests WHERE booking_id = ?`, [bookingId]
    );
    return (rows as any[])[0];
  }

  async insertPublicDetails(
    matchId: number,
    creatorId: number,
    autoApply: number,
    totalMaxPlayers: number,
    minAge: number | null,
    maxAge: number | null,
    targetGender: string,
    targetLevelId: number | null,
    deadline: string | null,
    executor?: Executor,
  ): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      `INSERT INTO public_match_details
       (match_id, creator_id, visibility, auto_accept, max_players,
        min_age, max_age, target_gender, target_level_id, deadline)
       VALUES (?, ?, 'public', ?, ?, ?, ?, ?, ?, ?)`,
      [matchId, creatorId, autoApply, totalMaxPlayers,
       minAge, maxAge, targetGender, targetLevelId, deadline]
    );
  }

  async insertTournamentMatch(input: {
    sportId: number;
    tournamentId: number;
    formatId: number;
    formatSnapshot: MatchFormatSnapshot;
    ruleSetId: number;
    ruleSnapshot: Record<string, unknown>;
  }, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO matches (type, status, booking_id, sport_id, tournament_id, format_id, format_snapshot, rule_set_id, rule_snapshot)
       VALUES ('public', 'closed', NULL, ?, ?, ?, ?, ?, ?)`,
      [input.sportId, input.tournamentId, input.formatId,
       JSON.stringify(input.formatSnapshot), input.ruleSetId, JSON.stringify(input.ruleSnapshot)],
    );
    return result.insertId;
  }

  async markCancelled(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE matches SET status = 'cancelled', updated_at = NOW() WHERE id = ?",
      [matchId]
    );
  }

  async markClosed(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE matches SET status = 'closed', updated_at = NOW() WHERE id = ?",
      [matchId]
    );
  }

  async markFullIfOpen(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE matches SET status = 'full' WHERE id = ? AND status = 'open'",
      [matchId]
    );
  }

  async reopenIfFull(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE matches SET status = 'open' WHERE id = ? AND status = 'full'",
      [matchId]
    );
  }
}

export const matchLifecycleRepository = new MatchLifecycleRepository();
