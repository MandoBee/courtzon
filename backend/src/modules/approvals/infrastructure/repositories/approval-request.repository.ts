import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { buildPagination, paginationClause } from '../../../../shared/utils/pagination.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface ApprovalRequestFilters {
  status?: string;
  type?: string;
  page: number;
  limit: number;
}

interface RequestFilterClause {
  clause: string;
  params: any[];
}

function buildRequestFilterClause(filters: Pick<ApprovalRequestFilters, 'status' | 'type'>): RequestFilterClause {
  const where: string[] = [];
  const params: any[] = [];

  if (filters.status && filters.status !== 'all') {
    where.push('r.status = ?');
    params.push(filters.status);
  }

  if (filters.type && filters.type !== 'all') {
    where.push('r.registration_type = ?');
    params.push(filters.type);
  }

  if (where.length === 0) where.push('1 = 1');

  return { clause: where.join(' AND '), params };
}

function resolveExecutor(executor?: Executor): Executor {
  return executor ?? getPool();
}

export const approvalRequestRepository = {
  async countRegistrationRequests(filters: ApprovalRequestFilters, executor?: Executor): Promise<number> {
    const { clause, params } = buildRequestFilterClause(filters);
    const db = resolveExecutor(executor);
    const [countRows] = await db.execute<RowData>(
      `SELECT COUNT(*) as total FROM organisation_upgrade_requests r WHERE ${clause}`,
      params,
    );
    return countRows[0]?.total || 0;
  },

  async findPendingRegistrationRequests(filters: ApprovalRequestFilters, executor?: Executor): Promise<RowData> {
    const { clause, params } = buildRequestFilterClause(filters);
    const pag = buildPagination(filters.page, filters.limit);
    const db = resolveExecutor(executor);
    const [rows] = await db.execute<RowData>(
      `SELECT r.*,
              o.name as org_name, o.slug as org_slug, o.org_type_id, o.phone as org_phone,
              ot.name as org_type_name, ot.slug as org_type_slug,
              u.full_name as requester_name, u.email as requester_email, u.phone_number as requester_phone,
              sp.plan_name, r.chosen_payment_method as payment_method
       FROM organisation_upgrade_requests r
       JOIN organisations o ON o.id = r.organisation_id
       LEFT JOIN organisation_types ot ON ot.id = o.org_type_id
       JOIN users u ON u.id = r.requested_by
       LEFT JOIN subscription_plans sp ON sp.id = r.requested_plan_id
       WHERE ${clause}
       ORDER BY r.created_at DESC${paginationClause(pag)}`,
      params,
    );
    return rows;
  },

  async findPendingRegistrationRequestById(requestId: number, executor?: Executor): Promise<RowData> {
    const db = resolveExecutor(executor);
    const [rows] = await db.execute<RowData>(
      `SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = 'pending'`,
      [requestId],
    );
    return rows;
  },

  async rejectRegistrationRequest(
    adminUserId: number,
    notes: string | null,
    requestId: number,
    executor?: Executor,
  ): Promise<void> {
    const db = resolveExecutor(executor);
    await db.execute(
      `UPDATE organisation_upgrade_requests SET status = 'rejected', approved_by = ?, approved_at = NOW(), notes = ? WHERE id = ?`,
      [adminUserId, notes, requestId],
    );
  },
};
