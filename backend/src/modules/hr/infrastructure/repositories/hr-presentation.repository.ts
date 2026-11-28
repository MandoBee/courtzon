import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';
import { AppError } from '../../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../../shared/errors/error-codes.js';

type RowData = RowDataPacket[];

// Filter/input contracts are deliberately value-agnostic: the presentation layer
// forwards raw request values and the repository owns every coercion (Number(id),
// ?? / || fallbacks) exactly as the original presentation SQL did.
export interface HrSimpleFilter {
  organisationId?: any;
  isActive?: any;
}
export interface DepartmentFilter extends HrSimpleFilter {}
export interface PositionFilter extends HrSimpleFilter {
  departmentId?: any;
}
export interface EmployeeFilter extends HrSimpleFilter {
  page: number;
  limit: number;
  department_id?: any;
  departmentId?: any;
  positionId?: any;
  status?: any;
  search?: any;
}
export interface ContractFilter {
  employeeId?: any;
  status?: any;
}
export interface LeaveRequestFilter {
  employeeId?: any;
  status?: any;
  organisationId?: any;
}
export interface LeaveBalanceFilter {
  employeeId?: any;
  year?: any;
  leaveTypeId?: any;
}
export interface AttendanceFilter {
  page: number;
  limit: number;
  employeeId?: any;
  from?: any;
  to?: any;
  status?: any;
}
export interface PayrollComponentFilter extends HrSimpleFilter {}
export interface PayrollRunFilter {
  organisationId?: any;
  status?: any;
}

export interface LeaveApprovalPolicy {
  validateTransition(request: any): void;
  decideBalance(request: any, balance: any[]): { newUsed: number; newPending: number } | null;
}
export interface PayrollTransactionResult {
  conflict: boolean;
}
export interface PayrollCalculationResult {
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  employeeCount: number;
}
export interface HrDashboardData {
  employeeCount: RowData;
  totalEmployees: RowData;
  activeEmployees: RowData;
  departmentCount: RowData;
  pendingLeaves: RowData;
  activePayroll: RowData;
  attendanceToday: RowData;
}

function buildWhere(conditions: string[]): string {
  return conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
}

async function resolveConceptAccounts(eventType: string, required: string[]): Promise<Map<string, number>> {
  const { accountingEngineService } = await import('../../../financial/application/accounting-engine.service.js');
  const mapping = await accountingEngineService.resolveMapping(eventType, null);
  const conceptToAccount = new Map<string, number>();
  for (const m of mapping) { conceptToAccount.set(m.concept, m.accountId); }
  if (required.some((concept) => !conceptToAccount.get(concept))) {
    const description = eventType === 'payroll_post' ? 'payroll_post' : 'payroll_paid';
    throw new AppError(
      `Missing payroll${eventType === 'payroll_paid' ? '-paid' : ''} account mapping — configure ${description} event mapping`,
      500,
      'CONFIG_ERROR'
    );
  }
  return conceptToAccount;
}

export const hrPresentationRepository = {
  // ─── Departments ───────────────────────────────────────────────────────────

  async listDepartments(filter: DepartmentFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('d.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.isActive !== undefined) { conditions.push('d.is_active = ?'); params.push(filter.isActive); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT d.*, p.name AS parent_name, e.employee_code AS head_code
       FROM departments d
       LEFT JOIN departments p ON p.id = d.parent_id
       LEFT JOIN employees e ON e.id = d.head_employee_id
       ${where}
       ORDER BY d.name`,
      params
    );
    return rows;
  },

  async getDepartment(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT d.*, p.name AS parent_name, e.employee_code AS head_code
       FROM departments d
       LEFT JOIN departments p ON p.id = d.parent_id
       LEFT JOIN employees e ON e.id = d.head_employee_id
       WHERE d.id = ?`,
      [id]
    );
    return rows;
  },

  async createDepartment(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO departments (organisation_id, name, parent_id, head_employee_id, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [body.organisationId, body.name, body.parentId || null, body.headEmployeeId || null, body.isActive ?? 1]
    );
    return (result as any).insertId;
  },

  async getDepartmentById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM departments WHERE id = ?`, [id]);
    return rows;
  },

  async updateDepartment(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE departments SET name = COALESCE(?, name), parent_id = COALESCE(?, parent_id), head_employee_id = COALESCE(?, head_employee_id), is_active = COALESCE(?, is_active) WHERE id = ?`,
      [body.name ?? null, body.parentId ?? null, body.headEmployeeId ?? null, body.isActive ?? null, id]
    );
  },

  async deactivateDepartment(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE departments SET is_active = 0 WHERE id = ?`, [id]);
  },

  // ─── Positions ─────────────────────────────────────────────────────────────

  async listPositions(filter: PositionFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('p.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.departmentId) { conditions.push('p.department_id = ?'); params.push(Number(filter.departmentId)); }
    if (filter.isActive !== undefined) { conditions.push('p.is_active = ?'); params.push(filter.isActive); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT p.*, d.name AS department_name
       FROM positions p
       LEFT JOIN departments d ON d.id = p.department_id
       ${where}
       ORDER BY p.title`,
      params
    );
    return rows;
  },

  async getPosition(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT p.*, d.name AS department_name
       FROM positions p
       LEFT JOIN departments d ON d.id = p.department_id
       WHERE p.id = ?`,
      [id]
    );
    return rows;
  },

  async createPosition(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO positions (organisation_id, department_id, title, description, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [body.organisationId, body.departmentId || null, body.title, body.description || null, body.isActive ?? 1]
    );
    return (result as any).insertId;
  },

  async getPositionById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM positions WHERE id = ?`, [id]);
    return rows;
  },

  async updatePosition(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE positions SET title = COALESCE(?, title), description = COALESCE(?, description), department_id = COALESCE(?, department_id), is_active = COALESCE(?, is_active) WHERE id = ?`,
      [body.title ?? null, body.description ?? null, body.departmentId ?? null, body.isActive ?? null, id]
    );
  },

  async deactivatePosition(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE positions SET is_active = 0 WHERE id = ?`, [id]);
  },

  // ─── Employees ─────────────────────────────────────────────────────────────

  async listEmployees(filter: EmployeeFilter): Promise<{ rows: RowData; total: number }> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    const offset = (filter.page - 1) * filter.limit;

    if (filter.organisationId) { conditions.push('e.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    const departmentId = filter.department_id ?? filter.departmentId;
    if (departmentId) { conditions.push('e.department_id = ?'); params.push(Number(departmentId)); }
    if (filter.positionId) { conditions.push('e.position_id = ?'); params.push(Number(filter.positionId)); }
    if (filter.status) { conditions.push('e.employment_status = ?'); params.push(filter.status); }
    if (filter.search) { conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR e.employee_code LIKE ?)'); params.push(`%${filter.search}%`, `%${filter.search}%`, `%${filter.search}%`); }

    const where = buildWhere(conditions);
    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM employees e JOIN users u ON u.id = e.user_id ${where}`,
      params
    );
    const total = Number((countRows as any)[0]?.total ?? 0);

    const [rows] = await pool.query<RowData>(
      `SELECT e.*, u.full_name, u.email, u.phone_number AS phone, d.name AS department_name,
              p.title AS position_title, p.title AS position, r.employee_code AS reports_to_code
       FROM employees e
       JOIN users u ON u.id = e.user_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN positions p ON p.id = e.position_id
       LEFT JOIN employees r ON r.id = e.reports_to
       ${where}
       ORDER BY u.full_name, e.id
       LIMIT ? OFFSET ?`,
      [...params, filter.limit, offset]
    );
    return { rows, total };
  },

  async getEmployee(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT e.*, u.full_name, u.email, u.phone_number AS phone, d.name AS department_name,
              p.title AS position_title, p.title AS position, r.employee_code AS reports_to_code
       FROM employees e
       JOIN users u ON u.id = e.user_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN positions p ON p.id = e.position_id
       LEFT JOIN employees r ON r.id = e.reports_to
       WHERE e.id = ?`,
      [id]
    );
    return rows;
  },

  async findEmployeeByUserAndOrg(userId: any, organisationId: any): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM employees WHERE user_id = ? AND organisation_id = ?`,
      [userId, organisationId]
    );
    return rows;
  },

  async createEmployee(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO employees (user_id, organisation_id, department_id, position_id, employee_code, employment_status, hire_date, reports_to)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [body.userId, body.organisationId, body.departmentId || null, body.positionId || null, body.employeeCode || null, body.employmentStatus || 'draft', body.hireDate || null, body.reportsTo || null]
    );
    return (result as any).insertId;
  },

  async getEmployeeById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM employees WHERE id = ?`, [id]);
    return rows;
  },

  async updateEmployee(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE employees SET department_id = COALESCE(?, department_id), position_id = COALESCE(?, position_id), employee_code = COALESCE(?, employee_code), hire_date = COALESCE(?, hire_date), reports_to = COALESCE(?, reports_to) WHERE id = ?`,
      [body.departmentId ?? null, body.positionId ?? null, body.employeeCode ?? null, body.hireDate ?? null, body.reportsTo ?? null, id]
    );
  },

  async updateEmployeeStatus(id: number, status: string, terminationDate: any, terminationReason: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE employees SET employment_status = ?, termination_date = ?, termination_reason = ? WHERE id = ?`,
      [status, terminationDate, terminationReason, id]
    );
  },

  // ─── Employment Contracts ──────────────────────────────────────────────────

  async listContracts(filter: ContractFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.employeeId) { conditions.push('c.employee_id = ?'); params.push(Number(filter.employeeId)); }
    if (filter.status) { conditions.push('c.status = ?'); params.push(filter.status); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT c.*, e.employee_code, u.full_name AS employee_name
       FROM employment_contracts c
       JOIN employees e ON e.id = c.employee_id
       JOIN users u ON u.id = e.user_id
       ${where}
       ORDER BY c.created_at DESC`,
      params
    );
    return rows;
  },

  async getContract(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT c.*, e.employee_code, u.full_name AS employee_name
       FROM employment_contracts c
       JOIN employees e ON e.id = c.employee_id
       JOIN users u ON u.id = e.user_id
       WHERE c.id = ?`,
      [id]
    );
    return rows;
  },

  async createContract(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO employment_contracts (employee_id, contract_type, start_date, end_date, salary_amount, currency, payment_frequency, status, document_url, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [body.employeeId, body.contractType || 'permanent', body.startDate, body.endDate || null, body.salaryAmount || 0, body.currency || 'USD', body.paymentFrequency || 'monthly', body.status || 'draft', body.documentUrl || null, body.notes || null]
    );
    return (result as any).insertId;
  },

  async getContractById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM employment_contracts WHERE id = ?`, [id]);
    return rows;
  },

  async updateContract(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE employment_contracts SET contract_type = COALESCE(?, contract_type), start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date), salary_amount = COALESCE(?, salary_amount), currency = COALESCE(?, currency), payment_frequency = COALESCE(?, payment_frequency), document_url = COALESCE(?, document_url), notes = COALESCE(?, notes) WHERE id = ?`,
      [body.contractType ?? null, body.startDate ?? null, body.endDate ?? null, body.salaryAmount ?? null, body.currency ?? null, body.paymentFrequency ?? null, body.documentUrl ?? null, body.notes ?? null, id]
    );
  },

  async updateContractStatus(id: number, status: string): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE employment_contracts SET status = ? WHERE id = ?`,
      [status, id]
    );
  },

  // ─── Leave Types ───────────────────────────────────────────────────────────

  async listLeaveTypes(filter: HrSimpleFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.isActive !== undefined) { conditions.push('is_active = ?'); params.push(filter.isActive); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(`SELECT * FROM leave_types ${where} ORDER BY name`, params);
    return rows;
  },

  async getLeaveType(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM leave_types WHERE id = ?`, [id]);
    return rows;
  },

  async createLeaveType(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO leave_types (organisation_id, name, default_days, is_paid, requires_approval, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [body.organisationId, body.name, body.defaultDays || 0, body.isPaid ?? 1, body.requiresApproval ?? 1, body.isActive ?? 1]
    );
    return (result as any).insertId;
  },

  async getLeaveTypeById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM leave_types WHERE id = ?`, [id]);
    return rows;
  },

  async updateLeaveType(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE leave_types SET name = COALESCE(?, name), default_days = COALESCE(?, default_days), is_paid = COALESCE(?, is_paid), requires_approval = COALESCE(?, requires_approval), is_active = COALESCE(?, is_active) WHERE id = ?`,
      [body.name ?? null, body.defaultDays ?? null, body.isPaid ?? null, body.requiresApproval ?? null, body.isActive ?? null, id]
    );
  },

  async deactivateLeaveType(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE leave_types SET is_active = 0 WHERE id = ?`, [id]);
  },

  // ─── Leave Requests ────────────────────────────────────────────────────────

  async listLeaveRequests(filter: LeaveRequestFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.employeeId) { conditions.push('lr.employee_id = ?'); params.push(Number(filter.employeeId)); }
    if (filter.status) { conditions.push('lr.status = ?'); params.push(filter.status); }
    if (filter.organisationId) {
      conditions.push('e.organisation_id = ?');
      params.push(Number(filter.organisationId));
    }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT lr.*, lt.name AS leave_type_name, lt.is_paid,
              u.full_name AS employee_name, e.employee_code,
              au.full_name AS approver_name, lr.duration_days AS days
       FROM leave_requests lr
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       JOIN employees e ON e.id = lr.employee_id
       JOIN users u ON u.id = e.user_id
       LEFT JOIN users au ON au.id = lr.approved_by
       ${where}
       ORDER BY lr.created_at DESC`,
      params
    );
    return rows;
  },

  async getLeaveRequest(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT lr.*, lt.name AS leave_type_name, lt.is_paid,
              u.full_name AS employee_name, e.employee_code, lr.duration_days AS days
       FROM leave_requests lr
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       JOIN employees e ON e.id = lr.employee_id
       JOIN users u ON u.id = e.user_id
       WHERE lr.id = ?`,
      [id]
    );
    return rows;
  },

  async createLeaveRequest(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, duration_days, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [body.employeeId, body.leaveTypeId, body.startDate, body.endDate, body.durationDays, body.reason || null, body.status || 'draft']
    );
    return (result as any).insertId;
  },

  async getLeaveRequestById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM leave_requests WHERE id = ?`, [id]);
    return rows;
  },

  async updateLeaveRequest(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE leave_requests SET start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date), duration_days = COALESCE(?, duration_days), reason = COALESCE(?, reason) WHERE id = ?`,
      [body.startDate ?? null, body.endDate ?? null, body.durationDays ?? null, body.reason ?? null, id]
    );
  },

  async submitLeaveRequest(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE leave_requests SET status = 'submitted' WHERE id = ?`, [id]);
  },

  /**
   * Owns the full approve-leave transaction: locked request read, locked balance
   * read, balance write and status write. The controller supplies only the
   * business decisions (state-machine validation and balance arithmetic guard),
   * so a thrown validation error still rolls the transaction back.
   */
  async approveLeaveRequestTransaction(id: number, approverUserId: any, policy: LeaveApprovalPolicy): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [existing] = await conn.execute<RowData>(`SELECT * FROM leave_requests WHERE id = ? FOR UPDATE`, [id]);
      policy.validateTransition(existing[0]);
      const [balance] = await conn.execute<RowData>(
        `SELECT total_days, used_days, pending_days FROM leave_balances
         WHERE employee_id = ? AND leave_type_id = ? AND year = YEAR(?)
         FOR UPDATE`,
        [existing[0].employee_id, existing[0].leave_type_id, existing[0].start_date]
      );
      const decision = policy.decideBalance(existing[0], balance);
      if (decision) {
        await conn.execute(
          `UPDATE leave_balances SET used_days = ?, pending_days = ? WHERE employee_id = ? AND leave_type_id = ? AND year = YEAR(?)`,
          [decision.newUsed, decision.newPending, existing[0].employee_id, existing[0].leave_type_id, existing[0].start_date]
        );
      }
      await conn.execute(
        `UPDATE leave_requests SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?`,
        [approverUserId, id]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async rejectLeaveRequest(id: number, approverUserId: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE leave_requests SET status = 'rejected', approved_by = ?, approved_at = NOW() WHERE id = ?`,
      [approverUserId, id]
    );
  },

  async cancelLeaveRequestTransaction(id: number, existing: any): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      if (existing.status === 'approved') {
        const [balance] = await conn.execute<RowData>(
          `SELECT used_days, pending_days FROM leave_balances
           WHERE employee_id = ? AND leave_type_id = ? AND year = YEAR(?)
           FOR UPDATE`,
          [existing.employee_id, existing.leave_type_id, existing.start_date]
        );
        if (balance.length) {
          const newUsed = Math.max(0, Number(balance[0].used_days) - Number(existing.duration_days));
          await conn.execute(
            `UPDATE leave_balances SET used_days = ? WHERE employee_id = ? AND leave_type_id = ? AND year = YEAR(?)`,
            [newUsed, existing.employee_id, existing.leave_type_id, existing.start_date]
          );
        }
      }
      await conn.execute(`UPDATE leave_requests SET status = 'cancelled' WHERE id = ?`, [id]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  // ─── Leave Balances ────────────────────────────────────────────────────────

  async listLeaveBalances(filter: LeaveBalanceFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.employeeId) { conditions.push('lb.employee_id = ?'); params.push(Number(filter.employeeId)); }
    if (filter.year) { conditions.push('lb.year = ?'); params.push(Number(filter.year)); }
    if (filter.leaveTypeId) { conditions.push('lb.leave_type_id = ?'); params.push(Number(filter.leaveTypeId)); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT lb.*, lt.name AS leave_type_name, lt.default_days, lt.is_paid
       FROM leave_balances lb
       JOIN leave_types lt ON lt.id = lb.leave_type_id
       ${where}
       ORDER BY lt.name`,
      params
    );
    return rows;
  },

  async adjustLeaveBalance(body: any, year: number): Promise<void> {
    const pool = getPool();
    const [existing] = await pool.execute<RowData>(
      `SELECT id FROM leave_balances WHERE employee_id = ? AND leave_type_id = ? AND year = ?`,
      [body.employeeId, body.leaveTypeId, year]
    );
    if (existing.length) {
      await pool.execute<RowData>(
        `UPDATE leave_balances SET total_days = COALESCE(?, total_days), used_days = COALESCE(?, used_days), pending_days = COALESCE(?, pending_days) WHERE id = ?`,
        [body.totalDays ?? null, body.usedDays ?? null, body.pendingDays ?? null, existing[0].id]
      );
    } else {
      await pool.execute<RowData>(
        `INSERT INTO leave_balances (employee_id, leave_type_id, total_days, used_days, pending_days, year)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [body.employeeId, body.leaveTypeId, body.totalDays || 0, body.usedDays || 0, body.pendingDays || 0, year]
      );
    }
  },

  // ─── Staff Attendance ──────────────────────────────────────────────────────

  async findAttendanceForDate(employeeId: any, date: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM staff_attendance WHERE employee_id = ? AND attendance_date = ?`,
      [employeeId, date]
    );
    return rows;
  },

  async insertClockIn(employeeId: any, date: string, now: string, notes: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `INSERT INTO staff_attendance (employee_id, attendance_date, clock_in, status, notes)
       VALUES (?, ?, ?, 'present', ?)`,
      [employeeId, date, now, notes || null]
    );
  },

  async findAttendanceForClockOut(employeeId: any, date: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, clock_in FROM staff_attendance WHERE employee_id = ? AND attendance_date = ?`,
      [employeeId, date]
    );
    return rows;
  },

  async updateClockOut(id: any, now: string): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE staff_attendance SET clock_out = ? WHERE id = ?`,
      [now, id]
    );
  },

  async findAttendanceByDate(employeeId: any, attendanceDate: any): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM staff_attendance WHERE employee_id = ? AND attendance_date = ?`,
      [employeeId, attendanceDate]
    );
    return rows;
  },

  async insertAttendanceLog(body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `INSERT INTO staff_attendance (employee_id, attendance_date, clock_in, clock_out, status, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [body.employeeId, body.attendanceDate, body.clockIn || null, body.clockOut || null, body.status || 'present', body.notes || null]
    );
  },

  async listAttendance(filter: AttendanceFilter): Promise<{ rows: RowData; total: number }> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    const offset = (filter.page - 1) * filter.limit;

    if (filter.employeeId) { conditions.push('sa.employee_id = ?'); params.push(Number(filter.employeeId)); }
    if (filter.from) { conditions.push('sa.attendance_date >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('sa.attendance_date <= ?'); params.push(filter.to); }
    if (filter.status) { conditions.push('sa.status = ?'); params.push(filter.status); }
    const where = buildWhere(conditions);

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM staff_attendance sa JOIN employees e ON e.id = sa.employee_id ${where}`,
      params
    );
    const total = Number((countRows as any)[0]?.total ?? 0);

    const [rows] = await pool.query<RowData>(
      `SELECT sa.*, sa.attendance_date AS date, e.employee_code, u.full_name AS employee_name
       FROM staff_attendance sa
       JOIN employees e ON e.id = sa.employee_id
       JOIN users u ON u.id = e.user_id
       ${where}
       ORDER BY sa.attendance_date DESC, sa.clock_in
       LIMIT ? OFFSET ?`,
      [...params, filter.limit, offset]
    );
    return { rows, total };
  },

  // ─── Payroll Components ────────────────────────────────────────────────────

  async listPayrollComponents(filter: PayrollComponentFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.isActive !== undefined) { conditions.push('is_active = ?'); params.push(filter.isActive); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(`SELECT * FROM payroll_components ${where} ORDER BY type, name`, params);
    return rows;
  },

  async createPayrollComponent(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO payroll_components (organisation_id, name, type, calculation_type, default_amount, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [body.organisationId, body.name, body.type, body.calculationType || 'fixed', body.defaultAmount || 0, body.isActive ?? 1]
    );
    return (result as any).insertId;
  },

  async getPayrollComponentById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM payroll_components WHERE id = ?`, [id]);
    return rows;
  },

  async updatePayrollComponent(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE payroll_components SET name = COALESCE(?, name), type = COALESCE(?, type), calculation_type = COALESCE(?, calculation_type), default_amount = COALESCE(?, default_amount), is_active = COALESCE(?, is_active) WHERE id = ?`,
      [body.name ?? null, body.type ?? null, body.calculationType ?? null, body.defaultAmount ?? null, body.isActive ?? null, id]
    );
  },

  async deactivatePayrollComponent(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE payroll_components SET is_active = 0 WHERE id = ?`, [id]);
  },

  // ─── Payroll Runs ──────────────────────────────────────────────────────────

  async listPayrollRuns(filter: PayrollRunFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('pr.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.status) { conditions.push('pr.status = ?'); params.push(filter.status); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT pr.*, u.full_name AS created_by_name
       FROM payroll_runs pr
       JOIN users u ON u.id = pr.created_by
       ${where}
       ORDER BY pr.created_at DESC`,
      params
    );
    return rows;
  },

  async getPayrollRun(id: number): Promise<RowData> {
    const pool = getPool();
    const [runs] = await pool.execute<RowData>(
      `SELECT pr.*, u.full_name AS created_by_name
       FROM payroll_runs pr
       JOIN users u ON u.id = pr.created_by
       WHERE pr.id = ?`,
      [id]
    );
    const [entries] = await pool.execute<RowData>(
      `SELECT pe.*, e.employee_code, u.full_name AS employee_name
       FROM payroll_entries pe
       JOIN employees e ON e.id = pe.employee_id
       JOIN users u ON u.id = e.user_id
       WHERE pe.payroll_run_id = ?`,
      [id]
    );
    return runs.length ? [{ ...runs[0], entries }] : [];
  },

  async getPayrollRunById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM payroll_runs WHERE id = ?`, [id]);
    return rows;
  },

  async getPayrollRunForUpdate(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM payroll_runs WHERE id = ? FOR UPDATE`, [id]);
    return rows;
  },

  async createPayrollRun(body: any, userId: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO payroll_runs (organisation_id, period_start, period_end, status, created_by)
       VALUES (?, ?, ?, 'draft', ?)`,
      [body.organisationId, body.periodStart, body.periodEnd, userId]
    );
    return (result as any).insertId;
  },

  async calculatePayrollRunTransaction(id: number, organisationId: any): Promise<PayrollCalculationResult> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [employees] = await conn.execute<RowData>(
        `SELECT e.id, e.employee_code, ec.salary_amount
         FROM employees e
         LEFT JOIN employment_contracts ec ON ec.employee_id = e.id AND ec.status = 'active'
         WHERE e.organisation_id = ? AND e.employment_status IN ('active', 'on_leave')`,
        [organisationId]
      );

      let totalGross = 0;
      let totalDeductions = 0;
      let totalNet = 0;

      await conn.execute(`DELETE FROM payroll_entries WHERE payroll_run_id = ?`, [id]);

      for (const emp of employees) {
        const baseSalary = Number((emp as any).salary_amount || 0);
        const [components] = await conn.execute<RowData>(
          `SELECT * FROM payroll_components WHERE organisation_id = ? AND is_active = 1`,
          [organisationId]
        );

        const breakdown: any[] = [];
        let earnings = 0;
        let deductions = 0;

        for (const comp of components) {
          const component = comp as any;
          let amount = 0;
          if (component.calculation_type === 'fixed') {
            amount = Number(component.default_amount);
          } else if (component.calculation_type === 'percentage') {
            amount = baseSalary * (Number(component.default_amount) / 100);
          } else {
            amount = Number(component.default_amount);
          }
          breakdown.push({ componentId: component.id, name: component.name, type: component.type, amount });
          if (component.type === 'earning') earnings += amount;
          else deductions += amount;
        }

        const netPay = baseSalary + earnings - deductions;
        totalGross += baseSalary + earnings;
        totalDeductions += deductions;
        totalNet += netPay;

        await conn.execute(
          `INSERT INTO payroll_entries (payroll_run_id, employee_id, base_salary, total_earnings, total_deductions, net_pay, component_breakdown)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, (emp as any).id, baseSalary, earnings, deductions, netPay, JSON.stringify(breakdown)]
        );
      }

      await conn.execute(
        `UPDATE payroll_runs SET status = 'calculated', total_gross = ?, total_deductions = ?, total_net = ? WHERE id = ?`,
        [totalGross, totalDeductions, totalNet, id]
      );
      await conn.commit();
      return { totalGross, totalDeductions, totalNet, employeeCount: employees.length };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async approvePayrollRun(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE payroll_runs SET status = 'approved' WHERE id = ?`, [id]);
  },

  async closePayrollRun(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE payroll_runs SET status = 'closed' WHERE id = ?`, [id]);
  },

  async postPayrollRunTransaction(id: number, userId: any, run: any, expectedStatus: string): Promise<PayrollTransactionResult> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [postRes] = await conn.execute<RowData>(
        `UPDATE payroll_runs SET status = 'posted', posted_at = NOW(), posted_by = ? WHERE id = ? AND status = ?`,
        [userId, id, expectedStatus]
      );
      if ((postRes as any).affectedRows === 0) {
        await conn.rollback();
        return { conflict: true };
      }

      const [entries] = await conn.execute<RowData>(
        `SELECT pe.*, e.user_id FROM payroll_entries pe JOIN employees e ON e.id = pe.employee_id WHERE pe.payroll_run_id = ?`,
        [id]
      );
      const [periods] = await conn.execute<RowData>(
        `SELECT id FROM accounting_periods WHERE ? BETWEEN start_date AND end_date AND status = 'open' LIMIT 1`,
        [run.period_end]
      );

      if (periods.length) {
        const periodId = (periods as any)[0].id;
        const conceptToAccount = await resolveConceptAccounts('payroll_post', ['salary_expense', 'salary_payable']);
        const salaryExpenseId = conceptToAccount.get('salary_expense')!;
        const salaryPayableId = conceptToAccount.get('salary_payable')!;
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
        for (const row of entries) {
          const entry = row as any;
          const amount = Number(entry.net_pay);
          const description = `Payroll ${run.period_start} to ${run.period_end} - Employee #${entry.employee_id}`;
          const [leDrResult] = await conn.execute<RowData>(
            `INSERT INTO ledger_entries (transaction_id, source_type, source_id, event_type, period_id, organisation_id, chart_account_id, account_type, side, amount, currency, description, reference_id, recorded_at)
             VALUES (?, 'journal', ?, 'payroll_post', ?, NULL, ?, NULL, 'debit', ?, 'EGP', ?, ?, ?)`,
            [`payroll_${run.id}_${entry.employee_id}_${Date.now()}`, Number(entry.id), periodId, salaryExpenseId, amount, description, String(entry.employee_id), now],
          );
          const leDrId = (leDrResult as any).insertId;
          await conn.execute(
            `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
             VALUES (?, NULL, ?, ?, ?, ?, ?, 0, 'payroll', ?, ?, ?)`,
            [leDrId, periodId, salaryExpenseId, run.period_end, amount, 0, id, description, userId]
          );

          const [leCrResult] = await conn.execute<RowData>(
            `INSERT INTO ledger_entries (transaction_id, source_type, source_id, event_type, period_id, organisation_id, chart_account_id, account_type, side, amount, currency, description, reference_id, recorded_at)
             VALUES (?, 'journal', ?, 'payroll_post', ?, NULL, ?, NULL, 'credit', ?, 'EGP', ?, ?, ?)`,
            [`payroll_${run.id}_${entry.employee_id}_${Date.now()}c`, Number(entry.id), periodId, salaryPayableId, amount, description, String(entry.employee_id), now],
          );
          const leCrId = (leCrResult as any).insertId;
          await conn.execute(
            `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
             VALUES (?, NULL, ?, ?, ?, ?, ?, 0, 'payroll', ?, ?, ?)`,
            [leCrId, periodId, salaryPayableId, run.period_end, 0, amount, id, description, userId]
          );
        }
      }

      await conn.commit();
      return { conflict: false };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async markPayrollPaidTransaction(id: number, userId: any, run: any, expectedStatus: string): Promise<PayrollTransactionResult> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [paidRes] = await conn.execute<RowData>(
        `UPDATE payroll_runs SET status = 'paid', paid_at = NOW() WHERE id = ? AND status = ?`,
        [id, expectedStatus]
      );
      if ((paidRes as any).affectedRows === 0) {
        await conn.rollback();
        return { conflict: true };
      }

      const [entries] = await conn.execute<RowData>(
        `SELECT pe.*, e.user_id FROM payroll_entries pe JOIN employees e ON e.id = pe.employee_id WHERE pe.payroll_run_id = ?`,
        [id]
      );
      const [periods] = await conn.execute<RowData>(
        `SELECT id FROM accounting_periods WHERE ? BETWEEN start_date AND end_date AND status = 'open' LIMIT 1`,
        [run.period_end]
      );

      if (periods.length) {
        const periodId = (periods as any)[0].id;
        const conceptToAccount = await resolveConceptAccounts('payroll_paid', ['salary_payable', 'cash_bank']);
        const salaryPayableId = conceptToAccount.get('salary_payable')!;
        const cashBankId = conceptToAccount.get('cash_bank')!;
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
        for (const row of entries) {
          const entry = row as any;
          const amount = Number(entry.net_pay);
          const description = `Payroll paid ${run.period_start} to ${run.period_end} - Employee #${entry.employee_id}`;
          const [leDrResult] = await conn.execute<RowData>(
            `INSERT INTO ledger_entries (transaction_id, source_type, source_id, event_type, period_id, organisation_id, chart_account_id, account_type, side, amount, currency, description, reference_id, recorded_at)
             VALUES (?, 'journal', ?, 'payroll_paid', ?, NULL, ?, NULL, 'debit', ?, 'EGP', ?, ?, ?)`,
            [`payroll_paid_${run.id}_${entry.employee_id}_${Date.now()}`, Number(entry.id), periodId, salaryPayableId, amount, description, String(entry.employee_id), now],
          );
          const leDrId = (leDrResult as any).insertId;
          await conn.execute(
            `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
             VALUES (?, NULL, ?, ?, ?, ?, ?, 0, 'payroll', ?, ?, ?)`,
            [leDrId, periodId, salaryPayableId, run.period_end, amount, 0, id, description, userId]
          );

          const [leCrResult] = await conn.execute<RowData>(
            `INSERT INTO ledger_entries (transaction_id, source_type, source_id, event_type, period_id, organisation_id, chart_account_id, account_type, side, amount, currency, description, reference_id, recorded_at)
             VALUES (?, 'journal', ?, 'payroll_paid', ?, NULL, ?, NULL, 'credit', ?, 'EGP', ?, ?, ?)`,
            [`payroll_paid_${run.id}_${entry.employee_id}_${Date.now()}c`, Number(entry.id), periodId, cashBankId, amount, description, String(entry.employee_id), now],
          );
          const leCrId = (leCrResult as any).insertId;
          await conn.execute(
            `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
             VALUES (?, NULL, ?, ?, ?, ?, ?, 0, 'payroll', ?, ?, ?)`,
            [leCrId, periodId, cashBankId, run.period_end, 0, amount, id, description, userId]
          );
        }
      }

      await conn.commit();
      return { conflict: false };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  // ─── HR Dashboard ──────────────────────────────────────────────────────────

  async getHrDashboard(orgId: number | null): Promise<HrDashboardData> {
    const pool = getPool();
    const orgFilter = orgId ? ' AND organisation_id = ?' : '';
    const orgWhere = orgId ? ' WHERE organisation_id = ?' : '';
    const params = orgId ? [orgId] : [];
    const scopedOrgFilter = orgId ? ' AND e.organisation_id = ?' : '';

    const [employeeCount] = await pool.execute<RowData>(
      `SELECT employment_status, COUNT(*) AS count FROM employees${orgWhere} GROUP BY employment_status`,
      params
    );
    const [totalEmployees] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS count FROM employees${orgWhere}`,
      params
    );
    const [activeEmployees] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS count FROM employees WHERE employment_status = 'active'${orgFilter}`,
      params
    );
    const [departmentCount] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS count FROM departments WHERE is_active = 1${orgFilter}`,
      params
    );
    const [pendingLeaves] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS count FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       WHERE lr.status = 'submitted'${scopedOrgFilter}`,
      params
    );
    const [activePayroll] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS count FROM payroll_runs WHERE status IN ('draft','calculated','approved')${orgFilter}`,
      params
    );
    const [attendanceToday] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS count FROM staff_attendance sa
       JOIN employees e ON e.id = sa.employee_id
       WHERE sa.attendance_date = CURDATE() AND sa.clock_in IS NOT NULL${scopedOrgFilter}`,
      params
    );

    return { employeeCount, totalEmployees, activeEmployees, departmentCount, pendingLeaves, activePayroll, attendanceToday };
  },
};
