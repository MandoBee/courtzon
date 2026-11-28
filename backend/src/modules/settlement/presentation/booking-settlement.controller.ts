import type { FastifyRequest, FastifyReply } from 'fastify';
import { bookingSettlementService } from '../../financial/application/booking-settlement.service.js';
import { BookingSettleSchema, BookingRecoveryCollectSchema } from './settlement.dto.js';
import { settlementPresentationRepository } from '../infrastructure/repositories/settlement-presentation.repository.js';
import { formatZodErrorDetails } from '../../../shared/validation/zod-error.util.js';

async function isSuperAdmin(userId: number): Promise<boolean> {
  return settlementPresentationRepository.isSuperAdmin(userId);
}

async function verifyOrgAccess(userId: number, orgId: number | null): Promise<boolean> {
  if (orgId == null) return false;
  return settlementPresentationRepository.verifyOrgAccess(userId, orgId);
}

export async function listEligibleBookingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);

  const admin = await isSuperAdmin(userId);
  if (!admin) {
    if (organisationId == null || !(await verifyOrgAccess(userId, organisationId))) {
      return reply.status(403).send({ error: 'FORBIDDEN', message: 'You do not have access to this organisation' });
    }
  }

  const result = await bookingSettlementService.listEligible(organisationId, page, limit);
  return reply.send(result);
}

export async function settleBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { bookingId } = request.params as any;
  const parsed = BookingSettleSchema.safeParse(request.body || {});
  if (!parsed.success) {
    return reply.status(400).send({ error: 'VALIDATION_ERROR', details: formatZodErrorDetails(parsed.error) });
  }
  const userId = (request as any).userId;

  const econ = await bookingSettlementService.getEconomics(Number(bookingId));
  if (!econ) {
    return reply.status(404).send({ error: 'NOT_FOUND', message: 'Booking not found' });
  }
  const admin = await isSuperAdmin(userId);
  if (!admin) {
    if (econ.organisationId == null || !(await verifyOrgAccess(userId, econ.organisationId))) {
      return reply.status(403).send({ error: 'FORBIDDEN', message: 'You do not have access to this booking' });
    }
  }
  if (econ.eligibility === 'NOT_ELIGIBLE') {
    return reply.status(409).send({ error: 'CONFLICT', message: `Booking not settlement-eligible: ${econ.eligibilityReason}` });
  }

  const result = await bookingSettlementService.settleBookingEconomics(
    Number(bookingId), parsed.data.coachAmount, parsed.data.orgAmount, userId,
  );
  return reply.send(result);
}

export async function collectBookingRecoveryHandler(request: FastifyRequest, reply: FastifyReply) {
  const { bookingId } = request.params as any;
  const parsed = BookingRecoveryCollectSchema.safeParse(request.body || {});
  if (!parsed.success) {
    return reply.status(400).send({ error: 'VALIDATION_ERROR', details: formatZodErrorDetails(parsed.error) });
  }
  const userId = (request as any).userId;

  const econ = await bookingSettlementService.getEconomics(Number(bookingId));
  if (!econ) {
    return reply.status(404).send({ error: 'NOT_FOUND', message: 'Booking not found' });
  }
  const admin = await isSuperAdmin(userId);
  if (!admin) {
    if (econ.organisationId == null || !(await verifyOrgAccess(userId, econ.organisationId))) {
      return reply.status(403).send({ error: 'FORBIDDEN', message: 'You do not have access to this booking' });
    }
  }

  const result = await bookingSettlementService.collectBookingRecovery(
    Number(bookingId), parsed.data.party, parsed.data.amount, userId,
  );
  return reply.send(result);
}
