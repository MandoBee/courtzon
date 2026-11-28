import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

export interface PaymentHealthData {
  pendingRows: RowData;
  staleRows: RowData;
  recentFailed: RowData;
  lastWebhook: RowData;
  successRate: RowData;
  migrationRows: RowData;
}

/**
 * Business-data operations backing payment presentation handlers.
 * Every method owns its SQL, parameter construction and ordering; the
 * controller keeps authorization, health/readiness rules and response shapes.
 */
export const paymentPresentationRepository = {
  async hasGlobalMasterAdminRole(userId: number): Promise<boolean> {
    const pool = getPool();
    const [roleRows] = await pool.execute<any[]>(
      `SELECT 1 FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = ? AND r.slug = 'master-admin' AND r.organisation_id IS NULL
          AND ur.is_active = TRUE AND r.deleted_at IS NULL
          AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
        LIMIT 1`,
      [userId],
    );
    return (roleRows as any[]).length > 0;
  },

  async getOrganisationCountries(organisationIds: number[]): Promise<RowData> {
    const pool = getPool();
    const placeholders = organisationIds.map(() => '?').join(',');
    const [orgRows] = await pool.execute<any[]>(
      `SELECT id, country_id FROM organisations WHERE id IN (${placeholders})`,
      organisationIds,
    );
    return orgRows as RowData;
  },

  async getHealthData(): Promise<PaymentHealthData> {
    const pool = getPool();

    const [pendingRows] = await pool.execute<any[]>(
      `SELECT payment_status, COUNT(*) as cnt
       FROM payment_transactions
       WHERE payment_status IN ('created','pending','processing')
       GROUP BY payment_status`,
    );
    const [staleRows] = await pool.execute<any[]>(
      `SELECT COUNT(*) as cnt FROM payment_transactions
       WHERE payment_status IN ('created','pending','processing')
         AND created_at < NOW() - INTERVAL 15 MINUTE`,
    );
    const [recentFailed] = await pool.execute<any[]>(
      `SELECT COUNT(*) as cnt FROM payment_transactions
       WHERE payment_status = 'failed' AND created_at > NOW() - INTERVAL 1 HOUR`,
    );
    const [lastWebhook] = await pool.execute<any[]>(
      `SELECT MAX(updated_at) as last_at FROM payment_transactions
       WHERE payment_status IN ('paid', 'failed', 'cancelled', 'refunded')`,
    );
    const [successRate] = await pool.execute<any[]>(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) as paid,
         SUM(CASE WHEN payment_status = 'failed' THEN 1 ELSE 0 END) as failed,
         SUM(CASE WHEN payment_status = 'refunded' THEN 1 ELSE 0 END) as refunded
       FROM payment_transactions
       WHERE created_at > NOW() - INTERVAL 7 DAY`,
    );
    const [migrationRows] = await pool.execute<any[]>(
      `SELECT filename FROM migration_history ORDER BY id DESC LIMIT 1`,
    );

    return {
      pendingRows: pendingRows as RowData,
      staleRows: staleRows as RowData,
      recentFailed: recentFailed as RowData,
      lastWebhook: lastWebhook as RowData,
      successRate: successRate as RowData,
      migrationRows: migrationRows as RowData,
    };
  },

  async getPaymentStatusColumnType(): Promise<string> {
    const pool = getPool();
    const [enumRow] = await pool.execute<any[]>(
      `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_transactions' AND COLUMN_NAME = 'payment_status'`,
    );
    return enumRow[0]?.COLUMN_TYPE || '';
  },

  async getLatestMigrationFilename(): Promise<string> {
    const pool = getPool();
    const [migRows] = await pool.execute<any[]>(
      'SELECT filename FROM migration_history ORDER BY id DESC LIMIT 1',
    );
    return migRows[0]?.filename || 'none';
  },
};
