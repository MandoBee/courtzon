import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';
import { getPool } from '../../../../database/mysql.js';

type RowData = RowDataPacket[];

/**
 * Raw transaction plumbing for the shared court-reservation capability.
 *
 * The reservation business rules stay in CourtReservationService; this
 * repository owns the physical connection lifecycle and the `matches` row lock
 * that serialises reserve / reschedule / release for one match.
 */
export class CourtReservationDataRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  getConnection(): Promise<mysql.PoolConnection> {
    return this.pool.getConnection();
  }

  async beginTransaction(conn: mysql.PoolConnection): Promise<void> {
    await conn.beginTransaction();
  }

  async lockMatchForReservation(conn: mysql.PoolConnection, matchId: number): Promise<void> {
    await conn.query<RowData>('SELECT id FROM matches WHERE id = ? FOR UPDATE', [matchId]);
  }

  async commit(conn: mysql.PoolConnection): Promise<void> {
    await conn.commit();
  }

  async rollback(conn: mysql.PoolConnection): Promise<void> {
    await conn.rollback();
  }

  release(conn: mysql.PoolConnection): void {
    conn.release();
  }
}

export const courtReservationDataRepository = new CourtReservationDataRepository();
