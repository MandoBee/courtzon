import type { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { supportRepository } from '../infrastructure/repositories/support.repository.js';
import { recordAudit } from '../../audit-log/index.js';

const CreateTicketSchema = z.object({
  organisationId: z.number().int().positive().optional(),
  subject: z.string().min(1).max(255),
  description: z.string().min(1),
  category: z.enum(['general', 'billing', 'technical', 'account', 'feature_request', 'other']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
});

const UpdateTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  category: z.enum(['general', 'billing', 'technical', 'account', 'feature_request', 'other']).optional(),
});

const AssignTicketSchema = z.object({
  assignedTo: z.number().int().positive(),
});

const AddMessageSchema = z.object({
  message: z.string().min(1),
  isInternal: z.boolean().optional(),
});

function buildMeta(request: FastifyRequest) {
  return { requestId: request.id, timestamp: new Date().toISOString() };
}

function getUserId(request: FastifyRequest): number {
  return (request as any).userId;
}

export async function listTicketsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { status, category, priority, search, page = '1', limit = '20' } = request.query as Record<string, string>;
  const pageNum = Math.max(1, Number(page));
  const limitNum = Math.min(100, Math.max(1, Number(limit)));
  const offset = (pageNum - 1) * limitNum;

  const { rows, total } = await supportRepository.listTickets({
    status, category, priority, search, limit: limitNum, offset,
  });

  return reply.send({
    data: rows,
    meta: buildMeta(request),
    pagination: { page: pageNum, limit: limitNum, total },
  });
}

export async function getTicketHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as { id: string };
  const rows = await supportRepository.getTicket(id);
  if (!rows.length) {
    return reply.status(404).send({ error: 'NOT_FOUND', message: 'Ticket not found', meta: buildMeta(request) });
  }
  return reply.send({ data: rows[0], meta: buildMeta(request) });
}

export async function createTicketHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const body = CreateTicketSchema.parse(request.body);

  const ticketId = await supportRepository.createTicket({ ...body, userId });

  recordAudit({
    actorId: userId,
    action: 'SUPPORT_TICKET.CREATE',
    entityType: 'support_ticket',
    entityId: String(ticketId),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] as string,
    afterState: { subject: body.subject, category: body.category, priority: body.priority },
  });

  return reply.status(201).send({
    data: { id: ticketId },
    meta: { ...buildMeta(request), code: 'CREATED' },
  });
}

export async function updateTicketHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { id } = request.params as { id: string };
  const body = UpdateTicketSchema.parse(request.body);

  if (!body.status && !body.priority && !body.category) {
    return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'No fields to update', meta: buildMeta(request) });
  }

  await supportRepository.updateTicket(id, body);

  recordAudit({
    actorId: userId,
    action: 'SUPPORT_TICKET.UPDATE',
    entityType: 'support_ticket',
    entityId: id,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] as string,
    afterState: body,
  });

  return reply.send({ data: { id: Number(id), ...body }, meta: buildMeta(request) });
}

export async function assignTicketHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { id } = request.params as { id: string };
  const body = AssignTicketSchema.parse(request.body);

  await supportRepository.assignTicket(id, body.assignedTo);

  recordAudit({
    actorId: userId,
    action: 'SUPPORT_TICKET.ASSIGN',
    entityType: 'support_ticket',
    entityId: id,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] as string,
    afterState: { assignedTo: body.assignedTo },
  });

  return reply.send({ data: { id: Number(id), assignedTo: body.assignedTo }, meta: buildMeta(request) });
}

export async function getTicketMessagesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as { id: string };
  const rows = await supportRepository.getTicketMessages(id);
  return reply.send({ data: rows, meta: buildMeta(request) });
}

export async function addTicketMessageHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { id } = request.params as { id: string };
  const body = AddMessageSchema.parse(request.body);

  const messageId = await supportRepository.addTicketMessage(id, userId, body.message, body.isInternal);

  recordAudit({
    actorId: userId,
    action: 'SUPPORT_TICKET.ADD_MESSAGE',
    entityType: 'support_ticket_message',
    entityId: String(messageId),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] as string,
    afterState: { ticketId: Number(id), isInternal: body.isInternal },
  });

  return reply.status(201).send({
    data: { id: messageId },
    meta: { ...buildMeta(request), code: 'CREATED' },
  });
}

export async function getMyTicketsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { page = '1', limit = '20' } = request.query as Record<string, string>;
  const pageNum = Math.max(1, Number(page));
  const limitNum = Math.min(100, Math.max(1, Number(limit)));
  const offset = (pageNum - 1) * limitNum;

  const { rows, total } = await supportRepository.listMyTickets(userId, limitNum, offset);

  return reply.send({
    data: rows,
    meta: buildMeta(request),
    pagination: { page: pageNum, limit: limitNum, total },
  });
}

export async function addMyTicketMessageHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { id } = request.params as { id: string };

  if (!(await supportRepository.isOwnTicket(id, userId))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Not your ticket', meta: buildMeta(request) });
  }

  const body = AddMessageSchema.parse(request.body);
  const messageId = await supportRepository.addOwnTicketMessage(id, userId, body.message);

  return reply.status(201).send({
    data: { id: messageId },
    meta: { ...buildMeta(request), code: 'CREATED' },
  });
}

export async function getTicketStatsHandler(_request: FastifyRequest, reply: FastifyReply) {
  const { statusCounts, categoryCounts, priorityCounts } = await supportRepository.getTicketStats();

  const toMap = (rows: any[]) => Object.fromEntries(rows.map((r: any) => [r.status || r.category || r.priority, r.count]));

  return reply.send({
    data: {
      byStatus: toMap(statusCounts),
      byCategory: toMap(categoryCounts),
      byPriority: toMap(priorityCounts),
    },
    meta: buildMeta(_request),
  });
}
