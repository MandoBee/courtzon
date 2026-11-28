import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { hashToken } from '../../../../shared/utils/token.js';

type RowData = mysql.RowDataPacket[];

interface SessionRow {
  id: number;
  user_id: number;
  device_id: number | null;
  session_token_hash: string;
  refresh_token_hash: string;
  expires_at: string;
  refresh_token_expires_at: string | null;
  is_revoked: boolean;
}

export class SessionRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async create(data: {
    userId: number;
    deviceId: number | null;
    sessionTokenHash: string;
    refreshTokenHash: string;
    ipAddress: string;
    userAgent: string | null;
    expiresAt: Date;
    refreshTokenExpiresAt?: Date;
  }): Promise<boolean> {
    // P4-02 / B5 — the active-user predicate lives INSIDE the INSERT statement.
    // A suspension landing between the service-level status check and this write
    // therefore cannot produce a session row: the SELECT returns no source row
    // and affectedRows is 0. No transaction or schema change is required.
    const [result] = await this.pool.execute<mysql.ResultSetHeader>(
      `INSERT INTO user_sessions (user_id, device_id, session_token_hash, refresh_token_hash,
        ip_address, user_agent, expires_at, refresh_token_expires_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?
       FROM users
       WHERE id = ? AND account_status = 'active' AND deleted_at IS NULL
       LIMIT 1`,
      [data.userId, data.deviceId, data.sessionTokenHash, data.refreshTokenHash,
       data.ipAddress, data.userAgent, data.expiresAt, data.refreshTokenExpiresAt || null,
       data.userId],
    );
    return Number((result as any)?.affectedRows ?? 0) === 1;
  }

  async findBySessionTokenHash(sessionTokenHash: string): Promise<SessionRow | null> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT user_id, id, expires_at, is_revoked FROM user_sessions
       WHERE session_token_hash = ? AND is_revoked = FALSE AND expires_at > NOW()
       LIMIT 1`,
      [sessionTokenHash],
    );
    return rows.length ? (rows[0] as unknown as SessionRow) : null;
  }

  async findByRefreshTokenHash(refreshTokenHash: string): Promise<SessionRow | null> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM user_sessions WHERE refresh_token_hash = ? AND is_revoked = FALSE LIMIT 1`,
      [refreshTokenHash],
    );
    return rows.length ? (rows[0] as unknown as SessionRow) : null;
  }

  async findActiveSessionByRefreshTokenHash(refreshTokenHash: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT us.user_id FROM user_sessions us
       JOIN users u ON u.id = us.user_id AND u.deleted_at IS NULL AND u.account_status = 'active'
       WHERE us.refresh_token_hash = ? AND us.is_revoked = FALSE AND us.refresh_token_expires_at > NOW()
       LIMIT 1`,
      [refreshTokenHash],
    );
    return rows;
  }

  async revoke(id: number): Promise<void> {
    await this.pool.execute(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE id = ?`,
      [id],
    );
  }

  async revokeAllForUser(userId: number): Promise<void> {
    await this.pool.execute(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = ? AND is_revoked = FALSE`,
      [userId],
    );
  }

  async revokeAllForUserExcept(userId: number, exceptSessionId: number): Promise<void> {
    await this.pool.execute(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = ? AND is_revoked = FALSE AND id != ?`,
      [userId, exceptSessionId],
    );
  }

  async countActiveForUser(userId: number): Promise<number> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT COUNT(*) as cnt FROM user_sessions WHERE user_id = ? AND is_revoked = FALSE AND expires_at > NOW()`,
      [userId],
    );
    return (rows[0] as any)?.cnt || 0;
  }

  async revokeOldestForUser(userId: number, keepCount: number): Promise<void> {
    const keepCountSafe = Math.max(0, Math.floor(Number(keepCount) || 0));
    const [rows] = await this.pool.query<RowData>(
      `SELECT id FROM user_sessions
       WHERE user_id = ? AND is_revoked = FALSE AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, keepCountSafe],
    );
    const keepIds = rows.map((r: any) => r.id);
    if (keepIds.length === 0) {
      return;
    }
    const placeholders = keepIds.map(() => '?').join(',');
    await this.pool.execute(
      `UPDATE user_sessions SET is_revoked = TRUE
       WHERE user_id = ? AND is_revoked = FALSE AND expires_at > NOW()
       AND id NOT IN (${placeholders})`,
      [userId, ...keepIds],
    );
  }

  async cleanupExpired(): Promise<void> {
    await this.pool.execute(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE expires_at < NOW() AND is_revoked = FALSE`,
    );
  }
}

export const sessionRepository = new SessionRepository();
