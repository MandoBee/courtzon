import type { FastifyRequest, FastifyReply } from 'fastify';
import { MatchesQuerySchema, MatchParamsSchema, ApplicantParamsSchema, ApproveRejectBodySchema, CancelBodySchema, MonitorMatchesQuerySchema, OrgMatchesParamsSchema, OrgMatchParamsSchema, JoinBodySchema, ChangeSideBodySchema } from './match.dto.js';
import { matchService } from '../application/services/match.service.js';
import { joinRequestService } from '../application/services/join-request.service.js';
import { matchPresentationRepository } from '../infrastructure/repositories/match-presentation.repository.js';
import { ForbiddenError, NotFoundError } from '../../../shared/errors/app-error.js';
import { computeResultState } from '../../match-result/application/result-window.js';

/** Attach the server-computed result_state and drop the internal status column. */
function decorateResultState(row: any): void {
  row.result_state = computeResultState(row);
  delete row.result_status;
}

async function resolveMatchId(id: number): Promise<number> {
  const matchId = await matchPresentationRepository.resolveMatchId(id);
  if (matchId === null) throw new NotFoundError('Match');
  return matchId;
}

async function verifyCreator(matchId: number, userId: number): Promise<void> {
  const rows = await matchPresentationRepository.findMatchCreator(matchId);
  if (!rows.length) throw new NotFoundError('Match');
  if ((rows[0] as any).creator_id !== userId) throw new ForbiddenError('Only the match creator can perform this action');
}

export async function getMatchesHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  MatchesQuerySchema.parse(request.query);

  const rows = await matchPresentationRepository.listPublicUpcomingMatches(userId);

  for (const row of rows as any[]) decorateResultState(row);

  reply.send({ data: rows });
}

/**
 * Player-scoped match list — returns ALL matches the user has interacted with
 * (participant, join request, invitation) regardless of status or time. Feeds
 * the Applied / Joined / History tabs on the frontend. Unlike /matches, this
 * endpoint never excludes started/completed/cancelled matches so the Joined
 * tab entry point survives past the match start and the History tab can show
 * expired/rejected records.
 */
export async function getMyMatchesHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;

  const rows = await matchPresentationRepository.listMyMatches(userId);

  for (const row of rows as any[]) decorateResultState(row);

  reply.send({ data: rows });
}

/**
 * Platform-wide match monitoring — every status, joined to org/branch/resource.
 * Guards on the platform `matches.admin.view` permission; used by the Admin workbench.
 */
export async function getAdminMatchesHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const query = MonitorMatchesQuerySchema.parse(request.query);

  const rows = await matchPresentationRepository.listAdminMatches({
    status: query.status,
    limit: query.limit ?? 50,
    offset: query.offset ?? 0,
  });

  for (const row of rows as any[]) decorateResultState(row);

  reply.send({ data: rows });
}

/**
 * Organisation-scoped match monitoring — every match linked to a booking of the
 * given organisation, regardless of status. Tenant isolation is enforced twice:
 * the `requireOrgScopedPermission('org.matches.view')` route guard approves the
 * actor for the org, and this SQL filters on bookings.organisation_id so data can
 * never leak across tenants.
 */
export async function getOrgMatchesHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { orgId } = OrgMatchesParamsSchema.parse(request.params);
  const query = MonitorMatchesQuerySchema.parse(request.query);

  const rows = await matchPresentationRepository.listOrgMatches(orgId, {
    status: query.status,
    limit: query.limit ?? 50,
    offset: query.offset ?? 0,
  });

  for (const row of rows as any[]) decorateResultState(row);

  reply.send({ data: rows });
}

/** Single org-scoped match — resolves the match id then verifies tenant ownership. */
export async function getOrgMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { orgId, matchId } = OrgMatchParamsSchema.parse(request.params);

  const rows = await matchPresentationRepository.findOrgMatch(orgId, matchId);

  if (!rows.length) {
    reply.status(404).send({ error: 'MATCH_NOT_FOUND', message: 'Match not found in this organisation' });
    return;
  }

  const row = rows[0] as any;
  decorateResultState(row);
  reply.send({ data: row });
}

export async function getMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);

  const rows = await matchPresentationRepository.findMatchDetail(matchId, userId);

  if (!rows.length) {
    reply.status(404).send({ error: 'MATCH_NOT_FOUND', message: 'Match not found' });
    return;
  }

  const row = rows[0] as any;
  if (row.format_snapshot && typeof row.format_snapshot === 'string') {
    try { row.format_snapshot = JSON.parse(row.format_snapshot); } catch { row.format_snapshot = null; }
  }
  if (row.rule_snapshot && typeof row.rule_snapshot === 'string') {
    try { row.rule_snapshot = JSON.parse(row.rule_snapshot); } catch { row.rule_snapshot = null; }
  }
  decorateResultState(row);
  reply.send({ data: row });
}

export async function joinMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const body = JoinBodySchema.parse(request.body ?? {});
  const matchId = await resolveMatchId(id);
  const result = await joinRequestService.submit(matchId, userId, body?.requestedSide);
  reply.status(201).send({ data: result });
}

/**
 * Group 3 — a participant changes their OWN side while the Match is still
 * editable (open/full). The server validates capacity + format + lifecycle
 * authoritatively; the frontend never bypasses the backend.
 */
export async function changeMySideHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const { side } = ChangeSideBodySchema.parse(request.body);
  const matchId = await resolveMatchId(id);
  await joinRequestService.changeSide(matchId, userId, side);
  reply.send({ data: { success: true, side } });
}

export async function withdrawJoinHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);

  const rows = await matchPresentationRepository.findSubmittedJoinRequest(matchId, userId);
  if (!rows.length) throw new NotFoundError('Pending join request');

  await joinRequestService.withdraw((rows[0] as any).id, userId);
  reply.send({ success: true });
}

export async function getApplicantsHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  const { joinRequests, participants } = await matchPresentationRepository.listApplicants(matchId);

  reply.send({ data: { joinRequests, participants } });
}

export async function approveApplicantHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id, requestId } = ApplicantParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  await joinRequestService.approve(requestId, userId, matchId);
  reply.send({ success: true });
}

export async function rejectApplicantHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id, requestId } = ApplicantParamsSchema.parse(request.params);
  const body = ApproveRejectBodySchema.parse(request.body);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  await joinRequestService.reject(requestId, userId, matchId, body.reason);
  reply.send({ success: true });
}

export async function closeMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  await matchService.closeMatch(matchId);
  reply.send({ success: true });
}

export async function cancelMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const body = CancelBodySchema.parse(request.body);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  await matchService.cancelMatch(matchId, body.reason);
  reply.send({ success: true });
}

export async function startMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  await matchService.startMatch(matchId);
  reply.send({ success: true });
}

export async function completeMatchHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const userId = (request as any).userId;
  const { id } = MatchParamsSchema.parse(request.params);
  const matchId = await resolveMatchId(id);
  await verifyCreator(matchId, userId);

  await matchService.completeMatch(matchId);
  reply.send({ success: true });
}
