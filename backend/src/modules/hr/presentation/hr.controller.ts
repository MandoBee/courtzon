import type { FastifyRequest, FastifyReply } from 'fastify';
import { hrPresentationRepository } from '../infrastructure/repositories/hr-presentation.repository.js';
import { recordAudit } from '../../audit-log/index.js';
import { AppError, NotFoundError, ConflictError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';

const VALID_EMPLOYMENT_STATUSES = ['draft','onboarding','active','on_leave','suspended','terminated','archived'] as const;
const VALID_LEAVE_STATUSES = ['draft','submitted','approved','rejected','cancelled','completed'] as const;
const VALID_PAYROLL_STATUSES = ['draft','calculated','approved','posted','paid','closed'] as const;

function assertValidTransition(current: string, next: string, validTransitions: Record<string, string[]>): void {
  const allowed = validTransitions[current];
  if (!allowed || !allowed.includes(next)) {
    throw new AppError(`Invalid state transition from '${current}' to '${next}'`, 400, 'VALIDATION_ERROR');
  }
}

// ─── Departments ─────────────────────────────────────────────────────────────

export async function listDepartmentsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listDepartments({
    organisationId: query.organisationId,
    isActive: query.isActive,
  });
  return reply.send({ data: rows });
}

export async function getDepartmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getDepartment(Number(id));
  if (!rows.length) throw new NotFoundError('Department', ErrorCodes.DEPARTMENT_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createDepartmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createDepartment(body);

  recordAudit({
    actorId: userId,
    action: 'HR.DEPARTMENT.CREATE',
    entityType: 'departments',
    entityId: insertId,
    afterState: { name: body.name, organisationId: body.organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateDepartmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getDepartmentById(Number(id));
  if (!existing.length) throw new NotFoundError('Department', ErrorCodes.DEPARTMENT_NOT_FOUND);

  await hrPresentationRepository.updateDepartment(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'HR.DEPARTMENT.UPDATE',
    entityType: 'departments',
    entityId: Number(id),
    beforeState: { name: existing[0].name },
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function deleteDepartmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getDepartmentById(Number(id));
  if (!existing.length) throw new NotFoundError('Department', ErrorCodes.DEPARTMENT_NOT_FOUND);

  await hrPresentationRepository.deactivateDepartment(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.DEPARTMENT.DELETE',
    entityType: 'departments',
    entityId: Number(id),
    afterState: { isActive: 0 },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), isActive: 0 } });
}

// ─── Positions ───────────────────────────────────────────────────────────────

export async function listPositionsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listPositions({
    organisationId: query.organisationId,
    departmentId: query.departmentId,
    isActive: query.isActive,
  });
  return reply.send({ data: rows });
}

export async function getPositionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getPosition(Number(id));
  if (!rows.length) throw new NotFoundError('Position', ErrorCodes.POSITION_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createPositionHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createPosition(body);

  recordAudit({
    actorId: userId,
    action: 'HR.POSITION.CREATE',
    entityType: 'positions',
    entityId: insertId,
    afterState: { title: body.title, organisationId: body.organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updatePositionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPositionById(Number(id));
  if (!existing.length) throw new NotFoundError('Position', ErrorCodes.POSITION_NOT_FOUND);

  await hrPresentationRepository.updatePosition(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'HR.POSITION.UPDATE',
    entityType: 'positions',
    entityId: Number(id),
    beforeState: { title: existing[0].title },
    afterState: { title: body.title },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function deletePositionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPositionById(Number(id));
  if (!existing.length) throw new NotFoundError('Position', ErrorCodes.POSITION_NOT_FOUND);

  await hrPresentationRepository.deactivatePosition(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.POSITION.DELETE',
    entityType: 'positions',
    entityId: Number(id),
    afterState: { isActive: 0 },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), isActive: 0 } });
}

// ─── Employees ───────────────────────────────────────────────────────────────

const EMPLOYEE_TRANSITIONS: Record<string, string[]> = {
  draft: ['onboarding', 'active', 'terminated', 'archived'],
  onboarding: ['active', 'terminated', 'suspended', 'archived'],
  active: ['on_leave', 'suspended', 'terminated', 'archived', 'onboarding'],
  on_leave: ['active', 'terminated', 'suspended', 'archived'],
  suspended: ['active', 'terminated', 'archived', 'on_leave'],
  terminated: ['archived'],
  archived: [],
};

export async function listEmployeesHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));

  const { rows, total } = await hrPresentationRepository.listEmployees({
    page,
    limit,
    organisationId: query.organisationId,
    department_id: query.department_id,
    departmentId: query.departmentId,
    positionId: query.positionId,
    status: query.status,
    search: query.search,
  });

  return reply.send({ data: rows, total, page, limit });
}

export async function getEmployeeHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getEmployee(Number(id));
  if (!rows.length) throw new NotFoundError('Employee', ErrorCodes.EMPLOYEE_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createEmployeeHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.findEmployeeByUserAndOrg(body.userId, body.organisationId);
  if (existing.length) {
    throw new ConflictError('Employee already exists in this organisation', ErrorCodes.USER_ALREADY_EXISTS);
  }

  const insertId = await hrPresentationRepository.createEmployee(body);

  recordAudit({
    actorId: userId,
    action: 'HR.EMPLOYEE.CREATE',
    entityType: 'employees',
    entityId: insertId,
    afterState: { userId: body.userId, organisationId: body.organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateEmployeeHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getEmployeeById(Number(id));
  if (!existing.length) throw new NotFoundError('Employee', ErrorCodes.EMPLOYEE_NOT_FOUND);

  await hrPresentationRepository.updateEmployee(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'HR.EMPLOYEE.UPDATE',
    entityType: 'employees',
    entityId: Number(id),
    beforeState: { employeeCode: existing[0].employee_code },
    afterState: { employeeCode: body.employeeCode },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function changeEmployeeStatusHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;
  const newStatus: string = body.status;

  if (!newStatus || !VALID_EMPLOYMENT_STATUSES.includes(newStatus as any)) {
    throw new AppError(`Invalid status '${newStatus}'`, 400, 'VALIDATION_ERROR');
  }

  const existing = await hrPresentationRepository.getEmployeeById(Number(id));
  if (!existing.length) throw new NotFoundError('Employee', ErrorCodes.EMPLOYEE_NOT_FOUND);

  assertValidTransition(existing[0].employment_status, newStatus, EMPLOYEE_TRANSITIONS);

  await hrPresentationRepository.updateEmployeeStatus(
    Number(id),
    newStatus,
    newStatus === 'terminated' ? (body.terminationDate || new Date().toISOString().slice(0,10)) : null,
    newStatus === 'terminated' ? (body.terminationReason || null) : null
  );

  recordAudit({
    actorId: userId,
    action: 'HR.EMPLOYEE.STATUS_CHANGE',
    entityType: 'employees',
    entityId: Number(id),
    beforeState: { status: existing[0].employment_status },
    afterState: { status: newStatus },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: newStatus } });
}

// ─── Employment Contracts ────────────────────────────────────────────────────

const CONTRACT_TRANSITIONS: Record<string, string[]> = {
  draft: ['active', 'terminated'],
  active: ['expired', 'terminated'],
  expired: [],
  terminated: [],
};

export async function listContractsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listContracts({
    employeeId: query.employeeId ?? (request.params as any).id,
    status: query.status,
  });
  return reply.send({ data: rows });
}

export async function getContractHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getContract(Number(id));
  if (!rows.length) throw new NotFoundError('Contract', ErrorCodes.CONTRACT_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createContractHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createContract(body);

  recordAudit({
    actorId: userId,
    action: 'HR.CONTRACT.CREATE',
    entityType: 'employment_contracts',
    entityId: insertId,
    afterState: { employeeId: body.employeeId, contractType: body.contractType },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateContractHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getContractById(Number(id));
  if (!existing.length) throw new NotFoundError('Contract', ErrorCodes.CONTRACT_NOT_FOUND);

  await hrPresentationRepository.updateContract(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'HR.CONTRACT.UPDATE',
    entityType: 'employment_contracts',
    entityId: Number(id),
    afterState: { salaryAmount: body.salaryAmount },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function changeContractStatusHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;
  const newStatus: string = body.status;

  const existing = await hrPresentationRepository.getContractById(Number(id));
  if (!existing.length) throw new NotFoundError('Contract', ErrorCodes.CONTRACT_NOT_FOUND);

  assertValidTransition(existing[0].status, newStatus, CONTRACT_TRANSITIONS);

  await hrPresentationRepository.updateContractStatus(Number(id), newStatus);

  recordAudit({
    actorId: userId,
    action: 'HR.CONTRACT.STATUS_CHANGE',
    entityType: 'employment_contracts',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: newStatus },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: newStatus } });
}

// ─── Leave Types ─────────────────────────────────────────────────────────────

export async function listLeaveTypesHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listLeaveTypes({
    organisationId: query.organisationId,
    isActive: query.isActive,
  });
  return reply.send({ data: rows });
}

export async function getLeaveTypeHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getLeaveType(Number(id));
  if (!rows.length) throw new NotFoundError('Leave type', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createLeaveTypeHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createLeaveType(body);

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_TYPE.CREATE',
    entityType: 'leave_types',
    entityId: insertId,
    afterState: { name: body.name, organisationId: body.organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateLeaveTypeHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getLeaveTypeById(Number(id));
  if (!existing.length) throw new NotFoundError('Leave type', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);

  await hrPresentationRepository.updateLeaveType(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_TYPE.UPDATE',
    entityType: 'leave_types',
    entityId: Number(id),
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function deleteLeaveTypeHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getLeaveTypeById(Number(id));
  if (!existing.length) throw new NotFoundError('Leave type', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);

  await hrPresentationRepository.deactivateLeaveType(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_TYPE.DELETE',
    entityType: 'leave_types',
    entityId: Number(id),
    afterState: { isActive: 0 },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), isActive: 0 } });
}

// ─── Leave Requests ──────────────────────────────────────────────────────────

const LEAVE_TRANSITIONS: Record<string, string[]> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['approved', 'rejected', 'cancelled'],
  approved: ['completed', 'cancelled'],
  rejected: ['submitted'],
  cancelled: ['submitted'],
  completed: [],
};

export async function listLeaveRequestsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listLeaveRequests({
    employeeId: query.employeeId ?? (request.params as any).id,
    status: query.status,
    organisationId: query.organisationId,
  });
  return reply.send({ data: rows });
}

export async function getLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getLeaveRequest(Number(id));
  if (!rows.length) throw new NotFoundError('Leave request', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createLeaveRequest(body);

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_REQUEST.CREATE',
    entityType: 'leave_requests',
    entityId: insertId,
    afterState: { employeeId: body.employeeId, leaveTypeId: body.leaveTypeId, durationDays: body.durationDays },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;

  const existing = await hrPresentationRepository.getLeaveRequestById(Number(id));
  if (!existing.length) throw new NotFoundError('Leave request', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);
  if (existing[0].status !== 'draft') {
    throw new AppError('Only draft leave requests can be edited', 400, 'VALIDATION_ERROR');
  }

  await hrPresentationRepository.updateLeaveRequest(Number(id), body);

  return reply.send({ data: { id: Number(id) } });
}

export async function submitLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getLeaveRequestById(Number(id));
  if (!existing.length) throw new NotFoundError('Leave request', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);
  assertValidTransition(existing[0].status, 'submitted', LEAVE_TRANSITIONS);

  await hrPresentationRepository.submitLeaveRequest(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_REQUEST.SUBMIT',
    entityType: 'leave_requests',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'submitted' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'submitted' } });
}

export async function approveLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  await hrPresentationRepository.approveLeaveRequestTransaction(Number(id), userId, {
    validateTransition: (leaveRequest) => {
      assertValidTransition(leaveRequest.status, 'approved', LEAVE_TRANSITIONS);
    },
    decideBalance: (leaveRequest, balance) => {
      if (!balance.length) return null;
      const newPending = Number(balance[0].pending_days) - Number(leaveRequest.duration_days);
      const newUsed = Number(balance[0].used_days) + Number(leaveRequest.duration_days);
      if (newUsed > Number(balance[0].total_days)) {
        throw new AppError('Leave balance exceeded', 400, 'VALIDATION_ERROR', { code: ErrorCodes.LEAVE_BALANCE_EXCEEDED });
      }
      return { newUsed, newPending: Math.max(0, newPending) };
    },
  });

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_REQUEST.APPROVE',
    entityType: 'leave_requests',
    entityId: Number(id),
    afterState: { status: 'approved' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'approved' } });
}

export async function rejectLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getLeaveRequestById(Number(id));
  if (!existing.length) throw new NotFoundError('Leave request', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);
  assertValidTransition(existing[0].status, 'rejected', LEAVE_TRANSITIONS);

  await hrPresentationRepository.rejectLeaveRequest(Number(id), userId);

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_REQUEST.REJECT',
    entityType: 'leave_requests',
    entityId: Number(id),
    afterState: { status: 'rejected', reason: body.reason },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'rejected' } });
}

export async function cancelLeaveRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getLeaveRequestById(Number(id));
  if (!existing.length) throw new NotFoundError('Leave request', ErrorCodes.LEAVE_REQUEST_NOT_FOUND);
  assertValidTransition(existing[0].status, 'cancelled', LEAVE_TRANSITIONS);

  await hrPresentationRepository.cancelLeaveRequestTransaction(Number(id), existing[0]);

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_REQUEST.CANCEL',
    entityType: 'leave_requests',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'cancelled' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'cancelled' } });
}

// ─── Leave Balances ──────────────────────────────────────────────────────────

export async function getLeaveBalanceHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listLeaveBalances({
    employeeId: query.employeeId,
    year: query.year,
    leaveTypeId: query.leaveTypeId,
  });
  return reply.send({ data: rows });
}

export async function adjustLeaveBalanceHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const year = body.year || new Date().getFullYear();

  await hrPresentationRepository.adjustLeaveBalance(body, year);

  recordAudit({
    actorId: userId,
    action: 'HR.LEAVE_BALANCE.ADJUST',
    entityType: 'leave_balances',
    entityId: 0,
    afterState: { employeeId: body.employeeId, leaveTypeId: body.leaveTypeId, year },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { adjusted: true } });
}

// ─── Staff Attendance ────────────────────────────────────────────────────────

export async function clockInHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toTimeString().slice(0, 8);

  const existing = await hrPresentationRepository.findAttendanceForDate(body.employeeId, today);
  if (existing.length) {
    throw new ConflictError('Attendance already recorded for today', ErrorCodes.ATTENDANCE_ALREADY_RECORDED);
  }

  await hrPresentationRepository.insertClockIn(body.employeeId, today, now, body.notes);

  recordAudit({
    actorId: userId,
    action: 'HR.ATTENDANCE.CLOCK_IN',
    entityType: 'staff_attendance',
    entityId: 0,
    afterState: { employeeId: body.employeeId, date: today, clockIn: now },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { date: today, clockIn: now } });
}

export async function clockOutHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toTimeString().slice(0, 8);

  const existing = await hrPresentationRepository.findAttendanceForClockOut(body.employeeId, today);
  if (!existing.length) {
    throw new NotFoundError('Attendance record', ErrorCodes.ATTENDANCE_ALREADY_RECORDED);
  }
  if (existing[0].clock_out) {
    throw new AppError('Already clocked out today', 400, 'VALIDATION_ERROR');
  }

  await hrPresentationRepository.updateClockOut(existing[0].id, now);

  recordAudit({
    actorId: userId,
    action: 'HR.ATTENDANCE.CLOCK_OUT',
    entityType: 'staff_attendance',
    entityId: existing[0].id,
    afterState: { employeeId: body.employeeId, date: today, clockOut: now },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { date: today, clockIn: existing[0].clock_in, clockOut: now } });
}

export async function logAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.findAttendanceByDate(body.employeeId, body.attendanceDate);
  if (existing.length) {
    throw new ConflictError('Attendance already recorded for this date', ErrorCodes.ATTENDANCE_ALREADY_RECORDED);
  }

  await hrPresentationRepository.insertAttendanceLog(body);

  recordAudit({
    actorId: userId,
    action: 'HR.ATTENDANCE.LOG',
    entityType: 'staff_attendance',
    entityId: 0,
    afterState: { employeeId: body.employeeId, date: body.attendanceDate, status: body.status },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { date: body.attendanceDate, status: body.status } });
}

export async function listAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));

  // Frontend sends employee_id/date_from/date_to; keep camelCase variants for backward compatibility.
  const employeeId = query.employee_id ?? query.employeeId ?? (request.params as any).id;
  const from = query.date_from ?? query.from;
  const to = query.date_to ?? query.to;

  const { rows, total } = await hrPresentationRepository.listAttendance({
    page,
    limit,
    employeeId,
    from,
    to,
    status: query.status,
  });

  return reply.send({ data: rows, total, page, limit });
}

// ─── Payroll Components ──────────────────────────────────────────────────────

export async function listPayrollComponentsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listPayrollComponents({
    organisationId: query.organisationId,
    isActive: query.isActive,
  });
  return reply.send({ data: rows });
}

export async function createPayrollComponentHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createPayrollComponent(body);

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_COMPONENT.CREATE',
    entityType: 'payroll_components',
    entityId: insertId,
    afterState: { name: body.name, type: body.type },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updatePayrollComponentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollComponentById(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll component', ErrorCodes.PAYROLL_RUN_NOT_FOUND);

  await hrPresentationRepository.updatePayrollComponent(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_COMPONENT.UPDATE',
    entityType: 'payroll_components',
    entityId: Number(id),
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function deletePayrollComponentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollComponentById(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll component', ErrorCodes.PAYROLL_RUN_NOT_FOUND);

  await hrPresentationRepository.deactivatePayrollComponent(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_COMPONENT.DELETE',
    entityType: 'payroll_components',
    entityId: Number(id),
    afterState: { isActive: 0 },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), isActive: 0 } });
}

// ─── Payroll Runs ────────────────────────────────────────────────────────────

const PAYROLL_TRANSITIONS: Record<string, string[]> = {
  draft: ['calculated'],
  calculated: ['approved', 'draft'],
  approved: ['posted'],
  posted: ['paid'],
  paid: ['closed'],
  closed: [],
};

export async function listPayrollRunsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await hrPresentationRepository.listPayrollRuns({
    organisationId: query.organisationId,
    status: query.status,
  });
  return reply.send({ data: rows });
}

export async function getPayrollRunHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const rows = await hrPresentationRepository.getPayrollRun(Number(id));
  if (!rows.length) throw new NotFoundError('Payroll run', ErrorCodes.PAYROLL_RUN_NOT_FOUND);
  return reply.send({ data: rows[0] });
}

export async function createPayrollRunHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await hrPresentationRepository.createPayrollRun(body, userId);

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_RUN.CREATE',
    entityType: 'payroll_runs',
    entityId: insertId,
    afterState: { organisationId: body.organisationId, periodStart: body.periodStart, periodEnd: body.periodEnd },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function calculatePayrollRunHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollRunById(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll run', ErrorCodes.PAYROLL_RUN_NOT_FOUND);
  assertValidTransition(existing[0].status, 'calculated', PAYROLL_TRANSITIONS);

  const result = await hrPresentationRepository.calculatePayrollRunTransaction(Number(id), existing[0].organisation_id);

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_RUN.CALCULATE',
    entityType: 'payroll_runs',
    entityId: Number(id),
    afterState: { status: 'calculated', employeeCount: result.employeeCount },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({
    data: {
      id: Number(id),
      status: 'calculated',
      totalGross: result.totalGross,
      totalDeductions: result.totalDeductions,
      totalNet: result.totalNet,
      employeeCount: result.employeeCount,
    },
  });
}

export async function approvePayrollRunHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollRunById(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll run', ErrorCodes.PAYROLL_RUN_NOT_FOUND);
  assertValidTransition(existing[0].status, 'approved', PAYROLL_TRANSITIONS);

  await hrPresentationRepository.approvePayrollRun(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_RUN.APPROVE',
    entityType: 'payroll_runs',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'approved' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'approved' } });
}

export async function postPayrollRunHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollRunForUpdate(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll run', ErrorCodes.PAYROLL_RUN_NOT_FOUND);
  assertValidTransition(existing[0].status, 'posted', PAYROLL_TRANSITIONS);
  if (existing[0].status === 'posted') {
    throw new AppError('Payroll is already posted', 400, 'VALIDATION_ERROR', { code: ErrorCodes.PAYROLL_ALREADY_POSTED });
  }

  const result = await hrPresentationRepository.postPayrollRunTransaction(Number(id), userId, existing[0], existing[0].status);
  if (result.conflict) {
    throw new AppError('Payroll is already posted', 400, 'VALIDATION_ERROR', { code: ErrorCodes.PAYROLL_ALREADY_POSTED });
  }

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_RUN.POST',
    entityType: 'payroll_runs',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'posted' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'posted' } });
}

export async function markPayrollPaidHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollRunForUpdate(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll run', ErrorCodes.PAYROLL_RUN_NOT_FOUND);
  if (existing[0].status === 'paid') {
    throw new AppError('Payroll is already paid', 400, 'VALIDATION_ERROR', { code: ErrorCodes.PAYROLL_ALREADY_PAID });
  }
  assertValidTransition(existing[0].status, 'paid', PAYROLL_TRANSITIONS);

  const result = await hrPresentationRepository.markPayrollPaidTransaction(Number(id), userId, existing[0], existing[0].status);
  if (result.conflict) {
    throw new AppError('Payroll is already paid', 400, 'VALIDATION_ERROR', { code: ErrorCodes.PAYROLL_ALREADY_PAID });
  }

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_RUN.MARK_PAID',
    entityType: 'payroll_runs',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'paid' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'paid' } });
}

export async function closePayrollRunHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await hrPresentationRepository.getPayrollRunById(Number(id));
  if (!existing.length) throw new NotFoundError('Payroll run', ErrorCodes.PAYROLL_RUN_NOT_FOUND);
  assertValidTransition(existing[0].status, 'closed', PAYROLL_TRANSITIONS);

  await hrPresentationRepository.closePayrollRun(Number(id));

  recordAudit({
    actorId: userId,
    action: 'HR.PAYROLL_RUN.CLOSE',
    entityType: 'payroll_runs',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'closed' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'closed' } });
}

// ─── HR Dashboard ────────────────────────────────────────────────────────────

export async function hrDashboardHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const orgId = query.organisationId ? Number(query.organisationId) : null;
  const data = await hrPresentationRepository.getHrDashboard(orgId);

  return reply.send({
    data: {
      // Frontend (HRDashboardPage) contract
      totalEmployees: data.totalEmployees[0]?.count || 0,
      activeEmployees: data.activeEmployees[0]?.count || 0,
      pendingLeave: data.pendingLeaves[0]?.count || 0,
      departments: data.departmentCount[0]?.count || 0,
      openPayroll: data.activePayroll[0]?.count || 0,
      // Preserved existing fields (backward compatibility)
      employeesByStatus: data.employeeCount,
      totalDepartments: data.departmentCount[0]?.count || 0,
      pendingLeaveRequests: data.pendingLeaves[0]?.count || 0,
      activePayrollRuns: data.activePayroll[0]?.count || 0,
      attendanceToday: data.attendanceToday[0]?.count || 0,
    },
  });
}

// ─── Frontend-compatibility adapters ─────────────────────────────────────────
// These adapters map the admin SPA's nested paths/payloads onto the existing
// canonical handlers. They introduce no new business rules: lifecycle actions
// reuse the existing status-transition handler, sub-resources delegate to the
// existing list handlers, and clock-in/out delegate to the existing handlers.

const EMPLOYEE_ACTION_STATUS: Record<string, string> = {
  activate: 'active',
  suspend: 'suspended',
  terminate: 'terminated',
  archive: 'archived',
};

export async function changeEmployeeStatusByActionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { action } = request.params as any;
  const status = EMPLOYEE_ACTION_STATUS[action];
  if (!status) {
    throw new AppError(`Unsupported employee action '${action}'`, 400, 'VALIDATION_ERROR');
  }
  (request as any).body = { ...((request as any).body || {}), status };
  return changeEmployeeStatusHandler(request, reply);
}

export async function clockByTypeHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body as any) || {};
  const employeeId = body.employee_id ?? body.employeeId;
  if (!employeeId) {
    throw new AppError('employee_id is required', 400, 'VALIDATION_ERROR');
  }
  if (body.type === 'in') {
    (request as any).body = { employeeId: Number(employeeId), notes: body.notes };
    return clockInHandler(request, reply);
  }
  if (body.type === 'out') {
    (request as any).body = { employeeId: Number(employeeId) };
    return clockOutHandler(request, reply);
  }
  throw new AppError(`Unsupported clock type '${body.type}'`, 400, 'VALIDATION_ERROR');
}
