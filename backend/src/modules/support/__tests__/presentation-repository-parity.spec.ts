import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Wave A batch 8 — support ticket presentation/repository parity.
 * Mocked getPool only; no real DB or containers are used.
 */
const { executeMock, queryMock, auditMock } = vi.hoisted(() => ({
  executeMock: vi.fn(), queryMock: vi.fn(), auditMock: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: queryMock, getConnection: vi.fn() }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: auditMock }));

import { supportRepository } from '../infrastructure/repositories/support.repository.js';
import {
  listTicketsHandler, getTicketHandler, createTicketHandler, updateTicketHandler,
  assignTicketHandler, getTicketMessagesHandler, addTicketMessageHandler,
  getMyTicketsHandler, addMyTicketMessageHandler, getTicketStatsHandler,
} from '../presentation/support.controller.js';

const presentationFiles = [
  '../../rbac/presentation/rbac.controller.ts',
  '../../settlement/presentation/booking-settlement.controller.ts',
  '../../settlement/presentation/settlement.controller.ts',
  '../../sports-engine/presentation/sports-engine.controller.ts',
  '../../support/presentation/support.controller.ts',
  '../../upload/presentation/upload.routes.ts',
];

function makeRequest(overrides: any = {}) {
  return { id: 'req-1', userId: 7, ip: '127.0.0.1', headers: { 'user-agent': 'vitest' }, ...overrides } as any;
}

function makeReply() {
  return {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) { this.statusCode = code; return this; },
    send(body: any) { this.payload = body; return this; },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  executeMock.mockReset();
  queryMock.mockReset();
  executeMock.mockResolvedValue([[], []]);
  queryMock.mockResolvedValue([[], []]);
});

describe('zero direct database access in the six presentation files', () => {
  const forbidden = [
    'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
  ];

  it.each(presentationFiles)('%s contains no DB primitives and no raw SQL', (relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of forbidden) expect(source).not.toContain(token);
  });
});

describe('ticket list — dynamic WHERE, count and pagination', () => {
  it('keeps clause order and [status, category, priority, like, limit, offset] params', async () => {
    executeMock.mockResolvedValueOnce([[{ total: 2 }], []]);
    queryMock.mockResolvedValueOnce([[{ id: 1 }], []]);

    const reply = makeReply();
    await listTicketsHandler(makeRequest({
      query: { status: 'open', category: 'billing', priority: 'high', search: 'term', page: '3', limit: '20' },
    }), reply as any);

    const [countSql, countParams] = executeMock.mock.calls[0];
    expect(countSql).toContain('SELECT COUNT(*) as total FROM support_tickets st');
    expect(countSql).toContain('AND st.subject LIKE ?');
    expect(countParams).toEqual(['open', 'billing', 'high', '%term%']);

    const [listSql, listParams] = queryMock.mock.calls[0];
    expect(listSql).toContain('ORDER BY st.created_at DESC');
    expect(listSql).toContain('LIMIT ? OFFSET ?');
    expect(listParams).toEqual(['open', 'billing', 'high', '%term%', 20, 40]);

    expect(reply.payload.data).toEqual([{ id: 1 }]);
    expect(reply.payload.pagination).toEqual({ page: 3, limit: 20, total: 2 });
    expect(reply.payload.meta).toEqual(expect.objectContaining({ requestId: 'req-1' }));
  });

  it('preserves empty results and clamps pagination', async () => {
    executeMock.mockResolvedValueOnce([[{ total: 0 }], []]);
    const reply = makeReply();
    await listTicketsHandler(makeRequest({ query: { page: '0', limit: '500' } }), reply as any);

    expect(queryMock.mock.calls[0][1]).toEqual([100, 0]);
    expect(reply.payload.data).toEqual([]);
    expect(reply.payload.pagination).toEqual({ page: 1, limit: 100, total: 0 });
  });
});

describe('ticket detail and create', () => {
  it('404s an empty detail lookup', async () => {
    const reply = makeReply();
    await getTicketHandler(makeRequest({ params: { id: '404' } }), reply as any);

    expect(executeMock.mock.calls[0][1]).toEqual(['404']);
    expect(reply.statusCode).toBe(404);
    expect(reply.payload.error).toBe('NOT_FOUND');
  });

  it('creates with the original defaults and audits the returned insert id', async () => {
    executeMock.mockResolvedValueOnce([{ insertId: 11 }, []]);

    const reply = makeReply();
    await createTicketHandler(makeRequest({
      body: { organisationId: 4, subject: 'Help', description: 'Details' },
    }), reply as any);

    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toContain("VALUES (?, ?, ?, ?, ?, ?, 'open')");
    expect(params).toEqual([4, 7, 'Help', 'Details', 'general', 'normal']);
    expect(auditMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'SUPPORT_TICKET.CREATE', entityId: '11',
    }));
    expect(reply.statusCode).toBe(201);
    expect(reply.payload.data).toEqual({ id: 11 });
    expect(reply.payload.meta.code).toBe('CREATED');
  });

  it('propagates insert failures', async () => {
    executeMock.mockRejectedValueOnce(new Error('insert failed'));
    await expect(createTicketHandler(makeRequest({
      body: { subject: 'Help', description: 'Details' },
    }), makeReply() as any)).rejects.toThrow('insert failed');
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe('ticket update, assignment and messages', () => {
  it('builds dynamic SET clauses in status/priority/category order', async () => {
    const reply = makeReply();
    await updateTicketHandler(makeRequest({
      params: { id: '7' },
      body: { priority: 'high', status: 'resolved', category: 'billing' },
    }), reply as any);

    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toBe('UPDATE support_tickets SET status = ?, priority = ?, category = ? WHERE id = ?');
    expect(params).toEqual(['resolved', 'high', 'billing', '7']);
    expect(reply.payload.data).toEqual({ id: 7, priority: 'high', status: 'resolved', category: 'billing' });
    expect(auditMock).toHaveBeenCalledWith(expect.objectContaining({ action: 'SUPPORT_TICKET.UPDATE' }));
  });

  it('rejects an empty update before any query', async () => {
    const reply = makeReply();
    await updateTicketHandler(makeRequest({ params: { id: '7' }, body: {} }), reply as any);
    expect(reply.statusCode).toBe(400);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('assigns a ticket with the original parameter order', async () => {
    const reply = makeReply();
    await assignTicketHandler(makeRequest({ params: { id: '7' }, body: { assignedTo: 5 } }), reply as any);

    expect(executeMock.mock.calls[0][0]).toBe('UPDATE support_tickets SET assigned_to = ? WHERE id = ?');
    expect(executeMock.mock.calls[0][1]).toEqual([5, '7']);
    expect(reply.payload.data).toEqual({ id: 7, assignedTo: 5 });
  });

  it('lists messages and adds a message with internal flag coercion', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 3, message: 'hello' }], []])
      .mockResolvedValueOnce([{ insertId: 21 }, []]);

    const listReply = makeReply();
    await getTicketMessagesHandler(makeRequest({ params: { id: '7' } }), listReply as any);
    expect(executeMock.mock.calls[0][0]).toContain('ORDER BY stm.created_at ASC');
    expect(executeMock.mock.calls[0][1]).toEqual(['7']);
    expect(listReply.payload.data).toEqual([{ id: 3, message: 'hello' }]);

    const addReply = makeReply();
    await addTicketMessageHandler(makeRequest({
      params: { id: '7' }, body: { message: 'note', isInternal: true },
    }), addReply as any);
    expect(executeMock.mock.calls[1][1]).toEqual(['7', 7, 'note', 1]);
    expect(addReply.statusCode).toBe(201);
    expect(addReply.payload.data).toEqual({ id: 21 });
  });

  it('adds an internal message with the literal 0 flag', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 7 }], []])
      .mockResolvedValueOnce([{ insertId: 22 }, []]);

    const reply = makeReply();
    await addMyTicketMessageHandler(makeRequest({
      params: { id: '7' }, body: { message: 'from owner', isInternal: true },
    }), reply as any);

    expect(executeMock.mock.calls[1][1]).toEqual(['7', 7, 'from owner']);
    expect(executeMock.mock.calls[1][0]).toContain('VALUES (?, ?, ?, 0)');
    expect(reply.payload.data).toEqual({ id: 22 });
  });

  it('denies a message on someone else’s ticket without inserting', async () => {
    const reply = makeReply();
    await addMyTicketMessageHandler(makeRequest({
      params: { id: '8' }, body: { message: 'intrusion' },
    }), reply as any);

    expect(executeMock.mock.calls[0][1]).toEqual(['8', 7]);
    expect(reply.statusCode).toBe(403);
    expect(executeMock).toHaveBeenCalledTimes(1);
  });
});

describe('my tickets and stats', () => {
  it('keeps the owner count/list queries and response shape', async () => {
    executeMock.mockResolvedValueOnce([[{ total: 1 }], []]);
    queryMock.mockResolvedValueOnce([[{ id: 7 }], []]);

    const reply = makeReply();
    await getMyTicketsHandler(makeRequest({ query: { page: '2', limit: '10' } }), reply as any);

    expect(executeMock.mock.calls[0][0]).toBe('SELECT COUNT(*) as total FROM support_tickets WHERE user_id = ?');
    expect(executeMock.mock.calls[0][1]).toEqual([7]);
    expect(queryMock.mock.calls[0][1]).toEqual([7, 10, 10]);
    expect(reply.payload.data).toEqual([{ id: 7 }]);
    expect(reply.payload.pagination).toEqual({ page: 2, limit: 10, total: 1 });
  });

  it('groups and maps all three stat dimensions', async () => {
    executeMock
      .mockResolvedValueOnce([[{ status: 'open', count: 2 }], []])
      .mockResolvedValueOnce([[{ category: 'billing', count: 1 }], []])
      .mockResolvedValueOnce([[{ priority: 'urgent', count: 3 }], []]);

    const reply = makeReply();
    await getTicketStatsHandler(makeRequest(), reply as any);

    expect(executeMock.mock.calls[0][0]).toContain('GROUP BY status');
    expect(executeMock.mock.calls[1][0]).toContain('GROUP BY category');
    expect(executeMock.mock.calls[2][0]).toContain('GROUP BY priority');
    expect(reply.payload.data).toEqual({
      byStatus: { open: 2 }, byCategory: { billing: 1 }, byPriority: { urgent: 3 },
    });
    expect(reply.payload.meta).toEqual(expect.objectContaining({ requestId: 'req-1' }));
  });

  it('propagates stat query failures', async () => {
    executeMock.mockRejectedValueOnce(new Error('stats failed'));
    await expect(getTicketStatsHandler(makeRequest(), makeReply() as any)).rejects.toThrow('stats failed');
  });
});
