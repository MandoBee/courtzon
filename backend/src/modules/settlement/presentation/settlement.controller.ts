import type { FastifyRequest, FastifyReply } from 'fastify';
import { settlementService } from '../application/settlement.service.js';
import { settlementPresentationRepository } from '../infrastructure/repositories/settlement-presentation.repository.js';

async function verifyOrgOwnership(userId: number, orgId: number): Promise<boolean> {
  return settlementPresentationRepository.verifyOrgOwnership(userId, orgId);
}

async function isSuperAdmin(userId: number): Promise<boolean> {
  return settlementPresentationRepository.isSuperAdmin(userId);
}

export async function getSettlementsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const admin = await isSuperAdmin(userId);

  const result = await settlementService.getSettlements({
    status: query.status,
    orgId: query.orgId ? Number(query.orgId) : undefined,
    branchId: query.branchId ? Number(query.branchId) : undefined,
    from: query.from,
    to: query.to,
    page: Number(query.page || 1),
    limit: Number(query.limit || 20),
  });

  if (!admin) {
    const filtered = { ...result, data: [] as any[] };
    for (const s of result.data as any[]) {
      const owns = await verifyOrgOwnership(userId, s.organisation_id);
      if (owns) filtered.data.push(s);
    }
    filtered.total = filtered.data.length;
    return reply.send(filtered);
  }
  return reply.send(result);
}