import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3306';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';

/**
 * Architecture regression: the HR presentation layer must not own SQL or
 * connection lifecycles. These tests mock getPool and assert that the named
 * repository operations preserve the original SQL, parameter order, response
 * shape and transaction/concurrency semantics.
 */

const executeMock = vi.fn();
const queryMock = vi.fn();
const getConnectionMock = vi.fn();
const resolveMappingMock = vi.fn();

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: queryMock, getConnection: getConnectionMock }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn() }));
vi.mock('../../financial/application/accounting-engine.service.js', () => ({
  accountingEngineService: { resolveMapping: resolveMappingMock },
}));

const {
  listDepartmentsHandler,
  listEmployeesHandler,
  createDepartmentHandler,
  updateDepartmentHandler,
  getEmployeeHandler,
  createEmployeeHandler,
  postPayrollRunHandler,
  approveLeaveRequestHandler,
} = await import('../presentation/hr.controller.js');

function makeReply() {
  const sent: any = { body: null, code: null };
  return {
    send: (body: any) => { sent.body = body; return sent; },
    status: (code: number) => ({ send: (body: any) => { sent.body = body; sent.code = code; return sent; } }),
    __sent: sent,
  };
}

const makeRequest = (extra: any = {}) => ({
  query: {}, params: {}, body: {}, userId: 1, headers: {}, ip: '127.0.0.1', ...extra,
} as any);

let lastConn: any;
function setupConnection() {
  lastConn = {
    beginTransaction: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
    execute: executeMock,
  };
  getConnectionMock.mockResolvedValue(lastConn);
}

beforeEach(() => {
  vi.clearAllMocks();
  executeMock.mockReset();
  queryMock.mockReset();
  getConnectionMock.mockReset();
  resolveMappingMock.mockReset();
  setupConnection();
});

describe('HR presentation read operations — filter and pagination parity', () => {
  it('listDepartments builds the same ordered WHERE conditions and returns an empty data array', async () => {
    executeMock.mockResolvedValueOnce([[]]);
    const reply = makeReply();

    await listDepartmentsHandler(makeRequest({ query: { organisationId: '4', isActive: '1' } }), reply as any);

    const [sql, params] = executeMock.mock.calls[0];
    expect(String(sql)).toContain('d.organisation_id = ?');
    expect(String(sql)).toContain('d.is_active = ?');
    expect(String(sql).indexOf('d.organisation_id = ?')).toBeLessThan(String(sql).indexOf('d.is_active = ?'));
    expect(String(sql)).toContain('ORDER BY d.name');
    expect(params).toEqual([4, '1']);
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('listEmployees keeps count/main SQL order, search params, pagination and response shape', async () => {
    executeMock.mockResolvedValueOnce([[{ total: 12 }]]);
    queryMock.mockResolvedValueOnce([[]]);
    const reply = makeReply();

    await listEmployeesHandler(makeRequest({
      query: {
        organisationId: '2', department_id: '3', status: 'active', search: ' Sara ',
        page: '3', limit: '10',
      },
    }), reply as any);

    const [countSql, countParams] = executeMock.mock.calls[0];
    expect(String(countSql)).toContain('JOIN users u ON u.id = e.user_id');
    expect(String(countSql)).toContain('e.organisation_id = ?');
    expect(String(countSql)).toContain('e.department_id = ?');
    expect(String(countSql)).toContain('e.employment_status = ?');
    expect(String(countSql)).toContain('(u.full_name LIKE ? OR u.email LIKE ? OR e.employee_code LIKE ?)');
    expect(countParams).toEqual([2, 3, 'active', '% Sara %', '% Sara %', '% Sara %']);

    const [mainSql, mainParams] = queryMock.mock.calls[0];
    expect(String(mainSql)).toContain('LIMIT ? OFFSET ?');
    expect(mainParams).toEqual([2, 3, 'active', '% Sara %', '% Sara %', '% Sara %', 10, 20]);
    expect(reply.__sent.body).toEqual({ data: [], total: 12, page: 3, limit: 10 });
  });
});

describe('HR presentation mutation result handling', () => {
  it('createDepartment uses the repository insertId and returns 201 with the same body', async () => {
    executeMock.mockResolvedValueOnce([{ affectedRows: 1, insertId: 77 }]);
    const reply = makeReply();

    await createDepartmentHandler(makeRequest({
      body: { organisationId: 5, name: 'Rackets', isActive: undefined },
    }), reply as any);

    const [sql, params] = executeMock.mock.calls[0];
    expect(String(sql)).toContain('INSERT INTO departments');
    expect(params).toEqual([5, 'Rackets', null, null, 1]);
    expect(reply.__sent.code).toBe(201);
    expect(reply.__sent.body).toEqual({ data: { id: 77 } });
  });

  it('updateDepartment preserves COALESCE nulling and the existing-row audit payload', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 9, name: 'Old' }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const reply = makeReply();

    await updateDepartmentHandler(makeRequest({
      params: { id: '9' }, body: { name: 'New' },
    }), reply as any);

    expect(executeMock.mock.calls[0][1]).toEqual([9]);
    const [updateSql, updateParams] = executeMock.mock.calls[1];
    expect(String(updateSql)).toContain('UPDATE departments SET name = COALESCE(?, name)');
    expect(updateParams).toEqual(['New', null, null, null, 9]);
    expect(reply.__sent.body).toEqual({ data: { id: 9 } });
  });

  it('propagates not-found and conflict errors without issuing the follow-up write', async () => {
    executeMock.mockResolvedValueOnce([[]]);
    await expect(getEmployeeHandler(makeRequest({ params: { id: '404' } }), makeReply() as any))
      .rejects.toMatchObject({ statusCode: 404, message: 'Employee not found' });

    executeMock.mockResolvedValueOnce([[{ id: 8 }]]);
    await expect(createEmployeeHandler(makeRequest({
      body: { userId: 3, organisationId: 1 },
    }), makeReply() as any)).rejects.toMatchObject({ statusCode: 409, message: 'Employee already exists in this organisation' });
    expect(executeMock).toHaveBeenCalledTimes(2);
  });
});

describe('HR transactional concurrency guards', () => {
  it('postPayrollRun locks the run and rejects affectedRows===0 with rollback, no GL writes', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 50, status: 'approved', period_start: '2026-08-01', period_end: '2026-08-31', organisation_id: 5 }]])
      .mockResolvedValueOnce([{ affectedRows: 0 }]);

    const reply = makeReply();
    await expect(postPayrollRunHandler(makeRequest({ params: { id: '50' } }), reply as any))
      .rejects.toMatchObject({ statusCode: 400, code: 'PAYROLL_ALREADY_POSTED' });

    expect(String(executeMock.mock.calls[0][0])).toContain('SELECT * FROM payroll_runs WHERE id = ? FOR UPDATE');
    const [guardSql, guardParams] = executeMock.mock.calls[1];
    expect(String(guardSql)).toContain('UPDATE payroll_runs SET status = \'posted\', posted_at = NOW(), posted_by = ? WHERE id = ? AND status = ?');
    expect(guardParams).toEqual([1, 50, 'approved']);
    expect(executeMock.mock.calls.some((c: any) => String(c[0]).includes('INSERT INTO ledger_entries'))).toBe(false);
    expect(lastConn.beginTransaction).toHaveBeenCalled();
    expect(lastConn.commit).not.toHaveBeenCalled();
    expect(lastConn.rollback).toHaveBeenCalled();
    expect(lastConn.release).toHaveBeenCalled();
    expect(reply.__sent.body).toBeNull();
  });

  it('approveLeaveRequest validates inside the locked transaction and rolls back on balance overflow', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 7, status: 'submitted', employee_id: 3, leave_type_id: 2, start_date: '2026-09-01', duration_days: 9 }]])
      .mockResolvedValueOnce([[{ total_days: 5, used_days: 0, pending_days: 9 }]]);

    await expect(approveLeaveRequestHandler(makeRequest({ params: { id: '7' } }), makeReply() as any))
      .rejects.toMatchObject({ statusCode: 400, message: 'Leave balance exceeded', code: 'LEAVE_BALANCE_EXCEEDED' });

    expect(String(executeMock.mock.calls[0][0])).toContain('SELECT * FROM leave_requests WHERE id = ? FOR UPDATE');
    expect(String(executeMock.mock.calls[0][0])).toContain('FOR UPDATE');
    expect(executeMock.mock.calls[0][1]).toEqual([7]);
    expect(String(executeMock.mock.calls[1][0])).toContain('year = YEAR(?)');
    expect(executeMock.mock.calls[1][1]).toEqual([3, 2, '2026-09-01']);
    expect(executeMock.mock.calls.some((c: any) => String(c[0]).includes('UPDATE leave_requests SET status'))).toBe(false);
    expect(lastConn.rollback).toHaveBeenCalled();
    expect(lastConn.release).toHaveBeenCalled();
  });
});
