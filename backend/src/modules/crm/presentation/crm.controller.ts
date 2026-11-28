import type { FastifyRequest, FastifyReply } from 'fastify';
import { recordAudit } from '../../audit-log/index.js';
import { AppError, NotFoundError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { crmPresentationRepository } from '../infrastructure/repositories/crm-presentation.repository.js';

export async function listCustomersHandler(request: FastifyRequest, reply: FastifyReply) {
  const { rows, page, limit, total } = await crmPresentationRepository.listCustomers(request.query as any);
  return reply.send({ data: rows, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function getCustomerHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = Number(id);

  const users = await crmPresentationRepository.getCustomerUser(userId);
  if (!users.length) throw new NotFoundError('User', ErrorCodes.USER_NOT_FOUND);

  const { bookings, orders, wallet, enrollments, tournaments, leagueTeams, lastActivity } =
    await crmPresentationRepository.getCustomerMetrics(userId);

  return reply.send({
    data: {
      ...users[0],
      total_bookings: bookings[0].total,
      total_orders: orders[0].total,
      wallet_balance: wallet[0].wallet_balance,
      total_enrollments: enrollments[0].total,
      bookings: bookings[0],
      orders: orders[0],
      wallet: wallet[0],
      enrollments: enrollments[0],
      tournaments: tournaments[0],
      leagueTeams: leagueTeams[0],
      lastActivity: lastActivity[0].last_activity,
    },
  });
}

export async function getCustomerTimelineHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = Number(id);
  const rows = await crmPresentationRepository.getCustomerTimeline(userId, request.query as any);
  return reply.send({ data: rows });
}

export async function listSegmentsHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await crmPresentationRepository.listSegments();
  return reply.send({ data: rows });
}

export async function createSegmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await crmPresentationRepository.createSegment(body, userId);

  recordAudit({
    actorId: userId,
    action: 'CRM.SEGMENT.CREATE',
    entityType: 'customer_segments',
    entityId: insertId,
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateSegmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getSegment(Number(id));
  if (!existing.length) throw new NotFoundError('Segment', ErrorCodes.SEGMENT_NOT_FOUND);

  await crmPresentationRepository.updateSegment(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'CRM.SEGMENT.UPDATE',
    entityType: 'customer_segments',
    entityId: Number(id),
    beforeState: { name: existing[0].name },
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function refreshSegmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const { existing, memberIds } = await crmPresentationRepository.refreshSegment(Number(id));
  if (!existing.length) throw new NotFoundError('Segment', ErrorCodes.SEGMENT_NOT_FOUND);

  recordAudit({
    actorId: userId,
    action: 'CRM.SEGMENT.REFRESH',
    entityType: 'customer_segments',
    entityId: Number(id),
    afterState: { memberCount: memberIds.length },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), memberCount: memberIds.length } });
}

export async function deleteSegmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.segmentExists(Number(id));
  if (!existing.length) throw new NotFoundError('Segment', ErrorCodes.SEGMENT_NOT_FOUND);

  await crmPresentationRepository.deleteSegment(Number(id));

  recordAudit({
    actorId: userId,
    action: 'CRM.SEGMENT.DELETE',
    entityType: 'customer_segments',
    entityId: Number(id),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), deleted: true } });
}

export async function listLeadsHandler(request: FastifyRequest, reply: FastifyReply) {
  const rows = await crmPresentationRepository.listLeads(request.query as any);
  return reply.send({ data: rows });
}

export async function createLeadHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await crmPresentationRepository.createLead(body, userId);

  recordAudit({
    actorId: userId,
    action: 'CRM.LEAD.CREATE',
    entityType: 'leads',
    entityId: insertId,
    afterState: { fullName: body.fullName, source: body.source },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateLeadHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getLead(Number(id));
  if (!existing.length) throw new NotFoundError('Lead', ErrorCodes.LEAD_NOT_FOUND);

  await crmPresentationRepository.updateLead(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'CRM.LEAD.UPDATE',
    entityType: 'leads',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: body.status },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function convertLeadHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getLead(Number(id));
  if (!existing.length) throw new NotFoundError('Lead', ErrorCodes.LEAD_NOT_FOUND);

  if (existing[0].status === 'converted') {
    throw new AppError('Lead is already converted', 400, 'VALIDATION_ERROR');
  }

  let convertedUserId = existing[0].converted_user_id;
  if (body.userId) {
    convertedUserId = Number(body.userId);
  } else if (existing[0].email) {
    const userMatch = await crmPresentationRepository.findUserIdByEmail(existing[0].email);
    if (userMatch.length) convertedUserId = userMatch[0].id;
  }

  await crmPresentationRepository.updateLeadConversion(Number(id), convertedUserId);

  recordAudit({
    actorId: userId,
    action: 'CRM.LEAD.CONVERT',
    entityType: 'leads',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'converted', convertedUserId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'converted', convertedUserId } });
}

export async function listCampaignsHandler(request: FastifyRequest, reply: FastifyReply) {
  const rows = await crmPresentationRepository.listCampaigns(request.query as any);
  return reply.send({ data: rows });
}

export async function createCampaignHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const insertId = await crmPresentationRepository.createCampaign(body, userId);

  recordAudit({
    actorId: userId,
    action: 'CRM.CAMPAIGN.CREATE',
    entityType: 'marketing_campaigns',
    entityId: insertId,
    afterState: { name: body.name, type: body.type },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateCampaignHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getCampaign(Number(id));
  if (!existing.length) throw new NotFoundError('Campaign', ErrorCodes.CAMPAIGN_NOT_FOUND);

  await crmPresentationRepository.updateCampaign(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'CRM.CAMPAIGN.UPDATE',
    entityType: 'marketing_campaigns',
    entityId: Number(id),
    beforeState: { name: existing[0].name, status: existing[0].status },
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function launchCampaignHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getCampaign(Number(id));
  if (!existing.length) throw new NotFoundError('Campaign', ErrorCodes.CAMPAIGN_NOT_FOUND);

  const campaign = existing[0];
  if (campaign.status !== 'draft' && campaign.status !== 'paused') {
    throw new AppError('Campaign can only be launched from draft or paused status', 400, 'VALIDATION_ERROR');
  }

  await crmPresentationRepository.launchCampaign(Number(id));

  recordAudit({
    actorId: userId,
    action: 'CRM.CAMPAIGN.LAUNCH',
    entityType: 'marketing_campaigns',
    entityId: Number(id),
    beforeState: { status: campaign.status },
    afterState: { status: 'active' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'active' } });
}

export async function pauseCampaignHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getCampaign(Number(id));
  if (!existing.length) throw new NotFoundError('Campaign', ErrorCodes.CAMPAIGN_NOT_FOUND);

  if (existing[0].status !== 'active') {
    throw new AppError('Only active campaigns can be paused', 400, 'VALIDATION_ERROR');
  }

  await crmPresentationRepository.pauseCampaign(Number(id));

  recordAudit({
    actorId: userId,
    action: 'CRM.CAMPAIGN.PAUSE',
    entityType: 'marketing_campaigns',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'paused' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'paused' } });
}

export async function completeCampaignHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await crmPresentationRepository.getCampaign(Number(id));
  if (!existing.length) throw new NotFoundError('Campaign', ErrorCodes.CAMPAIGN_NOT_FOUND);

  if (existing[0].status === 'completed' || existing[0].status === 'cancelled') {
    throw new AppError('Campaign is already completed or cancelled', 400, 'VALIDATION_ERROR');
  }

  await crmPresentationRepository.completeCampaign(Number(id));

  recordAudit({
    actorId: userId,
    action: 'CRM.CAMPAIGN.COMPLETE',
    entityType: 'marketing_campaigns',
    entityId: Number(id),
    beforeState: { status: existing[0].status },
    afterState: { status: 'completed' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'completed' } });
}

export async function listCommunicationsHandler(request: FastifyRequest, reply: FastifyReply) {
  const rows = await crmPresentationRepository.listCommunications(request.query as any);
  return reply.send({ data: rows });
}

export async function getCRMDashboardHandler(_request: FastifyRequest, reply: FastifyReply) {
  const { customerCount, leadStats, activeCampaigns, segmentCount, recentLeads } =
    await crmPresentationRepository.getDashboard();

  const leadsByStatus: Record<'new' | 'qualified' | 'converted' | 'lost', number> = {
    new: 0, qualified: 0, converted: 0, lost: 0,
  };
  for (const row of leadStats as Array<{ status: string; count: number }>) {
    if (row.status === 'new' || row.status === 'qualified' || row.status === 'converted' || row.status === 'lost') {
      leadsByStatus[row.status] = Number(row.count);
    }
  }

  return reply.send({
    data: {
      totalCustomers: customerCount[0].total,
      leadsByStatus,
      leadStats: leadStats,
      activeCampaigns: activeCampaigns[0].total,
      activeSegments: segmentCount[0].total,
      recentLeads,
    },
  });
}
