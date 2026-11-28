import type { FastifyRequest, FastifyReply } from 'fastify';
import { bookingService } from '../application/booking.service.js';
import { CreateBookingSchema, ConfirmBookingSchema, PrepareBookingSchema, CancelBookingSchema, BookingsQuerySchema, StartMatchmakingSchema, RecurringPreviewSchema, RecurringCreateSchema, RecurringSeriesQuerySchema, RecurringPlayerSearchSchema, RecurringPaymentSchema, RecurringCashConfirmSchema, RecurringSeriesRefundSchema } from './booking.dto.js';
import { ForbiddenError } from '../../../shared/errors/app-error.js';
import { recordAudit } from '../../audit-log/index.js';

export async function createBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  if (body?.prepareId) {
    const validated = ConfirmBookingSchema.parse(body);
    const result = await bookingService.confirmBookingFromPrepare(validated, userId);
    recordAudit({
      actorId: userId ?? null,
      action: 'BOOKING.CREATE',
      entityType: 'booking',
      entityId: result.id,
      afterState: { prepareId: body.prepareId },
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return reply.status(201).send(result);
  }

  const validated = CreateBookingSchema.parse(body);
  const result = await bookingService.createBooking(validated, userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CREATE',
    entityType: 'booking',
    entityId: result.id,
    afterState: { resourceId: body.resourceId, date: body.date },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send(result);
}

export async function prepareBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = PrepareBookingSchema.parse(request.body);
  const userId = (request as any).userId;
  const result = await bookingService.prepareGatewayBooking(body, userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.PREPARE',
    entityType: 'booking_prepare',
    // audit_logs.entity_id is INT UNSIGNED. The prepare session key (prepareId)
    // is a UUID string and cannot be stored there (MySQL "Data truncated").
    // The numeric payment_transactions.id returned by the prepare flow is the
    // correct numeric identifier; the UUID session key is preserved in
    // after-state as metadata.
    entityId: result.paymentId,
    afterState: { resourceId: body.resourceId, prepareId: result.prepareId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

export async function cancelPrepareHandler(request: FastifyRequest, reply: FastifyReply) {
  const { prepareId } = request.params as any;
  const userId = (request as any).userId;
  await bookingService.cancelPrepare(prepareId, userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CANCEL_PREPARE',
    entityType: 'booking_prepare',
    entityId: Number(prepareId),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ success: true });
}

export async function getUserBookingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  const query = BookingsQuerySchema.parse(request.query);
  const result = await bookingService.getUserBookings(
    userId, query.status, query.from, query.to, query.page, query.limit,
    query.sortBy, query.lat, query.lng
  );
  return reply.send(result);
}

export async function getOrganisationBookingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const { date, status } = request.query as any;
  const bookings = await bookingService.getOrganisationBookings(Number(orgId), date, status);
  return reply.send({ data: bookings });
}

export async function getBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const booking = await bookingService.getBooking(Number(id));
  const isOwner = booking.user_id === userId;
  const isAcceptedParticipant = await bookingService.isAcceptedParticipant(Number(id), userId);
  if (!isOwner && !isAcceptedParticipant) throw new ForbiddenError('You can only view your own bookings');
  return reply.send(booking);
}

export async function cancelBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const body = CancelBookingSchema.parse(request.body);
  const booking = await bookingService.cancelBooking(Number(id), userId, body.reason);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CANCEL',
    entityType: 'booking',
    entityId: Number(id),
    afterState: { reason: body.reason },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(booking);
}

export async function getResourceSlotsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { resourceId } = request.params as any;
  const { date } = request.query as any;
  const userId = (request as any).userId;
  const [slots, bookingWindow] = await Promise.all([
    bookingService.getResourceSlots(Number(resourceId), date),
    bookingService.getResourceBookingWindow(Number(resourceId), userId),
  ]);
  // `data` remains the slot array (backward compatible); `bookingWindow` is the
  // authoritative player window ({ timezone, minDate, maxDate|null }) so the
  // frontend can cap the date picker using the branch timezone, not the browser.
  return reply.send({ data: slots, bookingWindow });
}

export async function previewRecurringSeriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = RecurringPreviewSchema.parse(request.body);
  const userId = (request as any).userId;
  const preview = await bookingService.previewRecurringSeries(body, userId);
  return reply.send(preview);
}

export async function createRecurringSeriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = RecurringCreateSchema.parse(request.body);
  const userId = (request as any).userId;
  const result = await bookingService.createRecurringSeries(body, userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CREATE',
    entityType: 'booking_series',
    entityId: result.seriesId,
    afterState: {
      operatorId: userId,          // ACTUAL OPERATOR (admin)
      playerId: body.playerUserId, // BOOKING OWNER / BENEFICIARY
      weekdays: body.weekdays,
      startDate: body.startDate,
      endDate: body.endDate,
      startTime: body.startTime,
      endTime: body.endTime,
      branchId: body.branchId,
      resourceId: body.resourceId,
      resolutions: body.resolutions || [],
      occurrenceCount: result.occurrenceCount,
      // R5-A — server-authoritative series total (sum of the per-occurrence
      // canonical prices). Recorded for auditability; the R5-B single payment
      // must consume this server-side value, never a client-supplied total.
      seriesTotal: result.seriesTotal,
    },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send(result);
}

export async function searchRecurringPlayersHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = RecurringPlayerSearchSchema.parse(request.query || {});
  const actorId = (request as any).userId;
  const result = await bookingService.searchRecurringPlayers(query.search, query.limit, actorId);
  return reply.send(result);
}

export async function listRecurringSeriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = RecurringSeriesQuerySchema.parse(request.query || {});
  const userId = (request as any).userId;
  const result = await bookingService.listRecurringSeries(query, userId);
  return reply.send(result);
}

export async function getRecurringSeriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const actorId = (request as any).userId;
  const result = await bookingService.describeRecurringSeries(Number(id), actorId);
  return reply.send(result);
}

/** R4 — Cancel a recurring series (future occurrences only, canonical path). */
export async function cancelRecurringSeriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const reason = ((request.body as any)?.reason as string | undefined) || 'recurring_series_cancelled';
  const result = await bookingService.cancelRecurringSeries(Number(id), userId, reason);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CANCEL',
    entityType: 'booking_series',
    entityId: result.seriesId,
    afterState: {
      operatorId: userId,                  // ACTUAL OPERATOR (admin)
      playerId: result.playerUserId,       // booking owner (player)
      affectedBookingIds: result.cancelledIds,
      skipped: result.skipped,
      action: 'cancel_series',
      reason,
    },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

/**
 * R5-B — Collect the ONE card payment for a recurring series.
 *
 * The request body carries NO amount, owner, currency or reference: every one of
 * those is resolved server-side from the persisted series + occurrence totals.
 * Retries for the same intended payment converge on the same
 * `payment_transactions` row (deterministic `series-card-<id>` key) and therefore
 * the same gateway transaction.
 */
export async function collectRecurringSeriesPaymentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const body = RecurringPaymentSchema.parse(request.body || {});
  // Lazy dynamic import: recurring-payment.service pulls the DB pool + env at
  // module load, which unit specs that mock the DB layer must never trigger.
  // Mirrors the existing lazy-import convention in booking.service.ts.
  const { initiateSeriesCardPayment } = await import('../application/recurring-payment.service.js');
  const result = await initiateSeriesCardPayment(Number(id), userId, body.returnUrl);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.PAY',
    entityType: 'booking_series',
    entityId: result.seriesId,
    afterState: {
      operatorId: userId,           // ACTUAL OPERATOR (admin) — recorded, never charged
      playerId: result.playerUserId, // PAYMENT OWNER = the player
      paymentId: result.paymentId,
      referenceType: result.referenceType,
      referenceId: result.referenceId,
      paymentMethod: result.paymentMethod,
      currency: result.currency,
      // Authoritative server-computed series economics — only ever the sum of
      // the per-occurrence canonical totals/tax snapshots. Never a
      // client-supplied value. The gateway is charged `seriesGross`.
      seriesTotal: result.seriesTotal,   // == seriesSubtotal (pre-tax, R5-A legacy)
      seriesSubtotal: result.seriesSubtotal,
      seriesTax: result.seriesTax,
      seriesGross: result.seriesGross,
      occurrenceCount: result.occurrenceCount,
      status: result.status,
      alreadyCharged: result.alreadyCharged,
      idempotencyKey: result.idempotencyKey,
      action: 'collect_series_card_payment',
    },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

/**
 * R5-C4 — ONE responsible-operator confirmation that the FULL series cash was
 * received. The body is a strict empty object (no amount/player/method); every
 * financial value is resolved server-side from the persisted occurrence
 * snapshots. No payment_transactions row is created — Cash lives outside the
 * Payment Service lifecycle, exactly like normal Cash.
 */
export async function collectRecurringSeriesCashHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  RecurringCashConfirmSchema.parse(request.body || {});
  // Lazy dynamic import (keeps the DB pool/env OUT of unit-spec module graphs).
  const { confirmSeriesCash } = await import('../application/recurring-payment.service.js');
  const result = await confirmSeriesCash(Number(id), userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.SERIES_CASH',
    entityType: 'booking_series',
    entityId: result.seriesId,
    afterState: {
      operatorId: userId,
      playerId: result.playerId,
      seriesId: result.seriesId,
      seriesSubtotal: result.seriesSubtotal,
      seriesTax: result.seriesTax,
      seriesGross: result.seriesGross,
      currency: result.currency,
      occurrenceCount: result.occurrenceCount,
      confirmedOccurrenceIds: result.confirmedOccurrenceIds,
      skippedOccurrenceIds: result.skippedOccurrenceIds,
      status: result.status,
      alreadyConfirmed: result.alreadyConfirmed,
    },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

/**
 * R5-D1 — FULL recurring-series CARD refund requested by a responsible
 * operator. The body is a strict empty object (no refund amount); the
 * authoritative seriesGross is resolved server-side and the existing
 * PaymentService.refund() owns the gateway/money lifecycle. The accounting
 * listener reverses the R5-C2 recognition via payment:refunded. One
 * BOOKING.SERIES_REFUND audit entry records the operator + authoritative
 * amount + before/after payment state.
 */
export async function refundRecurringSeriesCardHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  RecurringSeriesRefundSchema.parse(request.body || {});
  const { refundSeriesCard } = await import('../application/recurring-payment.service.js');
  const result = await refundSeriesCard(Number(id), userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.SERIES_REFUND',
    entityType: 'booking_series',
    entityId: result.seriesId,
    afterState: {
      operatorId: userId,
      playerId: result.playerId,
      seriesId: result.seriesId,
      paymentId: result.paymentId,
      seriesSubtotal: result.seriesSubtotal,
      seriesTax: result.seriesTax,
      seriesGross: result.seriesGross,
      currency: result.currency,
      occurrenceCount: result.occurrenceCount,
      affectedOccurrenceIds: result.affectedOccurrenceIds,
      refundStatus: result.refundStatus,
      alreadyRefunded: result.alreadyRefunded,
      beforePaymentState: 'paid',
      afterPaymentState: result.refundStatus,
    },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

export async function checkInHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const booking = await bookingService.checkIn(Number(id), userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CHECK_IN',
    entityType: 'booking',
    entityId: Number(id),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(booking);
}

export async function updateBookingStatusHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const { status } = request.body as any;
  const userId = (request as any).userId;
  await bookingService.updateBookingStatus(Number(id), status, userId);
  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.UPDATE_STATUS',
    entityType: 'booking',
    entityId: Number(id),
    afterState: { status },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ success: true });
}

export async function getAllBookingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  const { orgId, branchId, resourceId, resource, branch, orgName, date, status, paymentStatus, bookingType, page, limit } = request.query as any;
  const filters: any = {};
  if (branchId) filters.branchId = Number(branchId);
  if (resourceId) filters.resourceId = Number(resourceId);
  if (resource) filters.resource = resource;
  if (branch) filters.branch = branch;
  if (orgName) filters.orgName = orgName;
  if (date) filters.date = date;
  if (status) filters.status = status;
  if (paymentStatus) filters.paymentStatus = paymentStatus;
  if (bookingType) filters.bookingType = bookingType;
  if (page) filters.page = Number(page);
  if (limit) filters.limit = Number(limit);
  // Require orgId unless super_admin/super-admin. When orgId is supplied, the
  // caller must have access to that organisation (owner, super-admin, or an
  // org role-scope) — never trust a client-supplied orgId for cross-tenant reads.
  const { isPlatformAdmin } = await import('../../../shared/middleware/org-access.js');

  if (orgId) {
    filters.orgId = Number(orgId);
    if (!(await isPlatformAdmin(userId)) && !(await bookingService.canAccessOrganisation(userId, filters.orgId))) {
      throw new ForbiddenError('Access to this organisation denied');
    }
  } else {
    if (!(await isPlatformAdmin(userId))) {
      throw new ForbiddenError('Specify an orgId or use GET /organisations/:orgId/bookings');
    }
  }
  const { rows, total } = await bookingService.getAllBookings(filters);
  return reply.send({ data: rows, total, page: filters.page || 1, limit: filters.limit || 20 });
}

export async function updatePaymentStatusHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const { paymentStatus } = request.body as any;
  const userId = (request as any).userId;
  await bookingService.updatePaymentStatus(Number(id), paymentStatus, userId);
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'BOOKING.UPDATE_PAYMENT',
    entityType: 'booking',
    entityId: Number(id),
    afterState: { paymentStatus },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

export async function startMatchmakingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const body = StartMatchmakingSchema.parse(request.body);
  const result = await bookingService.startMatchmaking(Number(id), userId, body);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.START_MATCHMAKING',
    entityType: 'booking',
    entityId: Number(id),
    afterState: { criteria: body },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

export async function getMatchmakingCandidatesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const result = await bookingService.getMatchmakingCandidates(Number(id), userId);
  return reply.send(result);
}

export async function applyToBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const result = await bookingService.applyToBooking(Number(id), userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.APPLY',
    entityType: 'booking',
    entityId: Number(id),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

export async function cancelApplicationHandler(request: FastifyRequest, reply: FastifyReply) {
  const { invitationId } = request.params as any;
  const userId = (request as any).userId;
  await bookingService.cancelApplication(Number(invitationId), userId);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.CANCEL_APPLICATION',
    entityType: 'booking_invitation',
    entityId: Number(invitationId),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ success: true });
}

export async function respondToApplicantHandler(request: FastifyRequest, reply: FastifyReply) {
  const { invitationId } = request.params as any;
  const userId = (request as any).userId;
  const { action } = request.body as any;
  const result = await bookingService.respondToApplicant(Number(invitationId), userId, action);

  recordAudit({
    actorId: userId ?? null,
    action: 'BOOKING.RESPOND_APPLICANT',
    entityType: 'booking_invitation',
    entityId: Number(invitationId),
    afterState: { action },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send(result);
}

export async function getBookingApplicantsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const result = await bookingService.getBookingApplicants(Number(id), userId);
  return reply.send(result);
}
