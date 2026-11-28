import type { FastifyRequest, FastifyReply } from 'fastify';
import { recordAudit } from '../../audit-log/index.js';
import { NotFoundError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { refereeRepository } from '../infrastructure/repositories/referee.repository.js';
import { coachPresentationRepository } from '../infrastructure/repositories/coach-presentation.repository.js';
import { isProfessionalProfileKey } from '../../profiles/infrastructure/repositories/professional-profile.repository.js';
import type { ProfessionalProfileInput } from '../../profiles/infrastructure/repositories/professional-profile.repository.js';

function getUserId(request: FastifyRequest): number { return (request as any).userId; }
function getUserAgent(request: FastifyRequest): string | undefined {
  const ua = request.headers['user-agent'];
  return typeof ua === 'string' ? ua : undefined;
}

/**
 * Resolve the referee identity for the authenticated user.
 * The Referee is an independent actor — identity lives in the `referees`
 * table and never depends on `coach_profiles` (or any other actor table).
 */
async function getRefereeId(request: FastifyRequest): Promise<number> {
  const userId = getUserId(request);
  const refereeId = await refereeRepository.getRefereeIdByUserId(userId);
  if (!refereeId) throw new NotFoundError(ErrorCodes.REFEREE_NOT_FOUND);
  return refereeId;
}

// ── Referee Dashboard ──

export async function getRefereeDashboardHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const profile = await refereeRepository.getRefereeProfile(userId);
  const matches = await refereeRepository.countMatches(refereeId);
  const averageRating = profile ? Number(profile.rating_avg || 0) : 0;
  return reply.send({
    upcomingMatches: matches.upcomingMatches,
    completedMatches: matches.completedMatches,
    totalAssignments: matches.upcomingMatches + matches.completedMatches,
    averageRating,
  });
}

// ── Referee Profile ──

export async function getRefereeProfileHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  await getRefereeId(request);
  const profile = await refereeRepository.getRefereeProfile(userId);
  if (!profile) throw new NotFoundError(ErrorCodes.REFEREE_NOT_FOUND);
  return reply.send(profile);
}

export async function updateRefereeProfileHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const body = request.body as any;
  const shared: ProfessionalProfileInput = {};
  for (const [key, val] of Object.entries(body)) {
    if (val === undefined) continue;
    if (isProfessionalProfileKey(key)) (shared as any)[key] = val;
  }
  if (Object.keys(shared).length) {
    await refereeRepository.upsertProfile(userId, shared);
  }
  recordAudit({
    actorId: userId, action: 'REFEREE_PROFILE.UPDATE', entityType: 'referee',
    entityId: refereeId, afterState: body,
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── Referee Availability ──

export async function getRefereeAvailabilityHandler(request: FastifyRequest, reply: FastifyReply) {
  const refereeId = await getRefereeId(request);
  const availability = await refereeRepository.listAvailability(refereeId);
  const blackouts = await refereeRepository.listBlackouts(refereeId);
  return reply.send({ availability, blackouts });
}

export async function updateRefereeAvailabilityHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const body = request.body as any;
  const slots: { dayOfWeek: number; startTime: string; endTime: string }[] = body.slots || [];
  await refereeRepository.replaceAvailability(refereeId, slots);
  recordAudit({
    actorId: userId, action: 'REFEREE_AVAILABILITY.UPDATE', entityType: 'referee',
    entityId: refereeId,
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

export async function addBlackoutHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const body = request.body as any;
  const blackoutId = await refereeRepository.addBlackout(refereeId, body.blackoutDate, body.reason);
  recordAudit({
    actorId: userId, action: 'REFEREE_BLACKOUT.CREATE', entityType: 'referee_availability_blackout',
    entityId: blackoutId,
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(201).send({ id: blackoutId });
}

export async function removeBlackoutHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const { id } = request.params as any;
  await refereeRepository.removeBlackout(Number(id), refereeId);
  recordAudit({
    actorId: userId, action: 'REFEREE_BLACKOUT.DELETE', entityType: 'referee_availability_blackout',
    entityId: Number(id),
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(204).send();
}

// ── Referee Assignments ──

export async function getRefereeAssignmentsHandler(request: FastifyRequest, reply: FastifyReply) {
  const refereeId = await getRefereeId(request);
  const assignments = await refereeRepository.listAssignments(refereeId);
  return reply.send(assignments);
}

export async function acceptAssignmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const { id } = request.params as any;
  recordAudit({
    actorId: userId, action: 'REFEREE_ASSIGNMENT.ACCEPT', entityType: 'referee',
    entityId: refereeId, afterState: { matchId: Number(id) },
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

export async function declineAssignmentHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const { id } = request.params as any;
  recordAudit({
    actorId: userId, action: 'REFEREE_ASSIGNMENT.DECLINE', entityType: 'referee',
    entityId: refereeId, afterState: { matchId: Number(id) },
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── Referee Match History ──

export async function getRefereeMatchHistoryHandler(request: FastifyRequest, reply: FastifyReply) {
  const refereeId = await getRefereeId(request);
  const history = await refereeRepository.listMatchHistory(refereeId);
  return reply.send(history);
}

// ── Referee Statistics ──

export async function getRefereeStatisticsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const refereeId = await getRefereeId(request);
  const matches = await refereeRepository.countMatches(refereeId);
  const profile = await refereeRepository.getRefereeProfile(userId);
  return reply.send({
    totalMatches: matches.totalMatches,
    tournamentMatches: matches.tournamentMatches,
    leagueMatches: matches.leagueMatches,
    averageRating: profile ? Number(profile.rating_avg || 0) : 0,
  });
}

// ── Coach Revenue ──

export async function getCoachRevenueHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const sessions = await coachPresentationRepository.getSessions(userId);
  if (!sessions) throw new NotFoundError(ErrorCodes.COACH_NOT_FOUND);
  return reply.send({ data: sessions });
}

export async function getCoachRevenueSummaryHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const summary = await coachPresentationRepository.getRevenueSummary(userId);
  if (!summary) throw new NotFoundError(ErrorCodes.COACH_NOT_FOUND);
  return reply.send({ summary: summary.totals, byMonth: summary.byMonth });
}

// ── Coach Attendance ──

export async function getCoachAttendanceHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const stats = await coachPresentationRepository.getAttendance(userId);
  if (!stats) throw new NotFoundError(ErrorCodes.COACH_NOT_FOUND);
  return reply.send(stats);
}

// ── Coach Statistics ──

export async function getCoachStatisticsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const data = await coachPresentationRepository.getStatistics(userId);
  if (!data) throw new NotFoundError(ErrorCodes.COACH_NOT_FOUND);
  const ratingAvg = Number(data.profile[0].rating_avg || 0);
  const stats = data.stats!;
  const totalSessions = Number(stats.total_sessions);
  const completionRate = totalSessions > 0 ? Math.round((Number(stats.completed_sessions) / totalSessions) * 100) : 0;
  return reply.send({
    totalSessions,
    totalPlayers: Number(stats.total_players),
    totalHours: Number(stats.total_hours),
    averageRating: ratingAvg,
    completionRate,
  });
}
