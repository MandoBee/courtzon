import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader } from 'mysql2';

/**
 * Business-data access for client telemetry endpoints. The controller keeps
 * actor resolution and the response envelope; this repository owns the insert
 * statements, JSON coercion and the per-metric validation/loop semantics.
 */

export interface ClientErrorReportData {
  userId: any;
  userAgent: any;
  body: any;
}

export const notificationMonitoringRepository = {
  async recordClientError(data: ClientErrorReportData): Promise<void> {
    const pool = getPool();
    const body = data.body;
    await pool.execute<ResultSetHeader>(
      `INSERT INTO client_error_reports
       (user_id, error_type, error_message, stack_trace, component_stack, page_url, user_agent, viewport_size, platform, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.userId,
        body.errorType || 'unknown',
        body.errorMessage || '',
        body.stackTrace || null,
        body.componentStack || null,
        body.pageUrl || null,
        data.userAgent || null,
        body.viewportSize || null,
        body.platform || null,
        body.metadata ? JSON.stringify(body.metadata) : null,
      ],
    );
  },

  async recordWebVitals(userId: any, body: any): Promise<void> {
    const pool = getPool();
    const metrics: any[] = body.metrics || [];
    for (const m of metrics) {
      if (!m.name || m.value == null) continue;
      await pool.execute<ResultSetHeader>(
        `INSERT INTO web_vitals_metrics (metric_name, metric_value, metric_rating, page_url, user_id)
         VALUES (?, ?, ?, ?, ?)`,
        [m.name, m.value, m.rating || null, body.pageUrl || null, userId],
      );
    }
  },
};
