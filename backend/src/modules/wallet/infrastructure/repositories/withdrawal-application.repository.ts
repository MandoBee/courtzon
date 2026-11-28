import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface WithdrawalListFilters {
  status?: string;
  assignedTo?: number;
  unassigned?: boolean;
  overdue?: boolean;
  dueToday?: boolean;
  search?: string;
  page: number;
  limit: number;
  offset: number;
}

export interface WithdrawalTransitionFields {
  requestId: number;
  status: string;
  reviewedBy?: number;
  notesAppend?: string;
  executedBy?: number;
  executionMethod?: string;
  referenceNumber?: string;
}

export interface WithdrawalAggregates {
  pending: any;
  completed: any;
  rate: any;
  overdue: any;
  dueToday: any;
  avgTime: any;
  fastest: any;
  longest: any;
  total: any;
}

/**
 * P7-03 Wave B — withdrawal application data access.
 *
 * Owns the SQL previously embedded in withdrawal.service.ts. All business
 * rules (state machine, balances, fee/SLA setting interpretation, events and
 * audit calls) remain in the application service; this repository only holds
 * statements, bind order and executor selection.
 */
export class WithdrawalApplicationRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  /** Acquires a transactional executor; transaction control stays in the service. */
  async acquireConnection(): Promise<mysql.PoolConnection> {
    return getPool().getConnection();
  }

  async findSettingValue(key: string): Promise<string | number | null | undefined> {
    const db = this.resolve();
    const [rows] = await db.execute<RowData>(
      'SELECT value FROM system_settings WHERE `key` = ? LIMIT 1', [key]
    );
    return (rows[0] as any)?.value;
  }

  async lockWalletForWithdrawal(userId: number, executor: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT id, balance, reserved_balance FROM user_wallets WHERE user_id = ? FOR UPDATE', [userId]
    );
    return rows;
  }

  async reserveBalance(walletId: number, amount: number, executor: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      'UPDATE user_wallets SET reserved_balance = reserved_balance + ? WHERE id = ?',
      [amount, walletId]
    );
  }

  async createRequest(input: {
    userId: number;
    walletId: number;
    amount: number;
    reason: string;
    playerNotes?: string;
    method: string;
    slaHours: number;
  }, executor: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO withdrawal_requests (user_id, wallet_id, amount, reason, player_notes, method, status, submitted_at, sla_due_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', NOW(), DATE_ADD(NOW(), INTERVAL ${input.slaHours} HOUR))`,
      [input.userId, input.walletId, input.amount, input.reason, input.playerNotes || null, input.method]
    );
    return result.insertId;
  }

  async lockRequest(requestId: number, executor: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT * FROM withdrawal_requests WHERE id = ? FOR UPDATE', [requestId]
    );
    return rows;
  }

  async debitReservedBalance(userId: number, amount: number, executor: Executor): Promise<mysql.ResultSetHeader> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      'UPDATE user_wallets SET balance = balance - ?, reserved_balance = reserved_balance - ? WHERE user_id = ? AND reserved_balance >= ?',
      [amount, amount, userId, amount]
    );
    return result;
  }

  async releaseReservedBalance(userId: number, amount: number, executor: Executor): Promise<mysql.ResultSetHeader> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      'UPDATE user_wallets SET reserved_balance = reserved_balance - ? WHERE user_id = ? AND reserved_balance >= ?',
      [amount, userId, amount]
    );
    return result;
  }

  async applyTransition(fields: WithdrawalTransitionFields, executor: Executor): Promise<void> {
    const db = this.resolve(executor);
    const updates: string[] = ['status = ?'];
    const params: any[] = [fields.status];

    if (fields.reviewedBy !== undefined) {
      updates.push('reviewed_by = ?', 'reviewed_at = NOW()');
      params.push(fields.reviewedBy);
    }
    if (fields.notesAppend) {
      updates.push("resolution_notes = COALESCE(resolution_notes, '') || ?");
      params.push(fields.notesAppend);
    }
    if (fields.executedBy !== undefined) {
      updates.push('executed_by = ?', 'executed_at = NOW()');
      params.push(fields.executedBy);
      if (fields.executionMethod) {
        updates.push('execution_method = ?');
        params.push(fields.executionMethod);
      }
      if (fields.referenceNumber) {
        updates.push('reference_number = ?');
        params.push(fields.referenceNumber);
      }
    }

    params.push(fields.requestId);
    await db.execute(`UPDATE withdrawal_requests SET ${updates.join(', ')} WHERE id = ?`, params);
  }

  async findAdminList(filters: WithdrawalListFilters): Promise<{ rows: RowData; total: number }> {
    const db = this.resolve();
    let where = 'WHERE 1=1';
    const params: any[] = [];
    if (filters.status) { where += ' AND wr.status = ?'; params.push(filters.status); }
    if (filters.assignedTo) { where += ' AND wr.assigned_to = ?'; params.push(filters.assignedTo); }
    if (filters.unassigned) { where += ' AND wr.assigned_to IS NULL'; }
    if (filters.overdue) { where += " AND wr.sla_due_at < NOW() AND wr.status NOT IN ('completed','rejected','cancelled')"; }
    if (filters.dueToday) { where += " AND DATE(wr.sla_due_at) = CURDATE() AND wr.status NOT IN ('completed','rejected','cancelled')"; }
    if (filters.search) {
      where += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)';
      params.push('%' + filters.search + '%', '%' + filters.search + '%', '%' + filters.search + '%');
    }

    const from = `FROM withdrawal_requests wr
       JOIN users u ON u.id = wr.user_id
       JOIN user_wallets uw ON uw.user_id = wr.user_id
       LEFT JOIN users assigned ON assigned.id = wr.assigned_to`;

    const [count] = await db.execute<RowData>(`SELECT COUNT(*) as total ${from} ${where}`, params) as any;
    const [rows] = await db.query<RowData>(
      `SELECT wr.*, u.full_name, u.email, u.phone_number, uw.balance AS wallet_balance, uw.reserved_balance,
               assigned.full_name AS assigned_name
        ${from}
        ${where}
       ORDER BY FIELD(wr.status, 'pending','under_review','approved','processing') ASC, wr.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, filters.limit, filters.offset],
    );
    return { rows, total: Number(count[0].total) };
  }

  async findDetailById(requestId: number): Promise<RowData> {
    const db = this.resolve();
    const [rows] = await db.execute<RowData>(
      `SELECT wr.*, u.full_name, u.email, u.phone_number, uw.balance AS wallet_balance, uw.reserved_balance FROM withdrawal_requests wr JOIN users u ON u.id = wr.user_id JOIN user_wallets uw ON uw.user_id = wr.user_id WHERE wr.id = ?`,
      [requestId]
    );
    return rows;
  }

  async assign(requestId: number, assignedTo: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      'UPDATE withdrawal_requests SET assigned_to = ?, assigned_at = NOW() WHERE id = ?',
      [assignedTo, requestId]
    );
  }

  async listByUser(userId: number): Promise<RowData> {
    const db = this.resolve();
    const [rows] = await db.execute<RowData>(
      'SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [userId]
    );
    return rows;
  }

  async aggregateStats(): Promise<WithdrawalAggregates> {
    const db = this.resolve();
    const [[pending]] = await db.execute<RowData>(
      "SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM withdrawal_requests WHERE status IN ('pending','under_review')"
    ) as any;
    const [[completed]] = await db.execute<RowData>(
      "SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM withdrawal_requests WHERE status = 'completed' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)"
    ) as any;
    const [[rate]] = await db.execute<RowData>(
      "SELECT ROUND(100 * SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) / GREATEST(SUM(CASE WHEN status IN ('completed','rejected') THEN 1 ELSE 0 END), 1), 1) AS pct FROM withdrawal_requests"
    ) as any;
    const [[overdue]] = await db.execute<RowData>(
      "SELECT COUNT(*) as cnt FROM withdrawal_requests WHERE sla_due_at < NOW() AND status NOT IN ('completed','rejected','cancelled')"
    ) as any;
    const [[dueToday]] = await db.execute<RowData>(
      "SELECT COUNT(*) as cnt FROM withdrawal_requests WHERE DATE(sla_due_at) = CURDATE() AND status NOT IN ('completed','rejected','cancelled')"
    ) as any;
    const [[avgTime]] = await db.execute<RowData>(
      "SELECT ROUND(AVG(TIMESTAMPDIFF(MINUTE, submitted_at, COALESCE(executed_at, reviewed_at, NOW()))), 0) AS avg_minutes FROM withdrawal_requests WHERE status = 'completed' AND executed_at IS NOT NULL"
    ) as any;
    const [[fastest]] = await db.execute<RowData>(
      "SELECT MIN(TIMESTAMPDIFF(MINUTE, submitted_at, executed_at)) AS fastest FROM withdrawal_requests WHERE status = 'completed' AND executed_at IS NOT NULL"
    ) as any;
    const [[longest]] = await db.execute<RowData>(
      "SELECT MAX(TIMESTAMPDIFF(MINUTE, submitted_at, executed_at)) AS longest FROM withdrawal_requests WHERE status = 'completed' AND executed_at IS NOT NULL"
    ) as any;
    const [[total]] = await db.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM withdrawal_requests'
    ) as any;
    return { pending, completed, rate, overdue, dueToday, avgTime, fastest, longest, total };
  }

  async findAssignableAdmins(): Promise<RowData> {
    const db = this.resolve();
    const [rows] = await db.execute<RowData>(
      `SELECT DISTINCT u.id, u.full_name FROM users u
       JOIN user_roles ur ON u.id = ur.user_id AND ur.is_active = TRUE
       JOIN role_permissions rp ON ur.role_id = rp.role_id
       JOIN permissions p ON rp.permission_id = p.id
       WHERE p.permission_key = 'financial.reconcile'
       AND u.account_status = 'active' AND u.deleted_at IS NULL
       ORDER BY u.full_name`
    );
    return rows;
  }
}

export const withdrawalApplicationRepository = new WithdrawalApplicationRepository();
