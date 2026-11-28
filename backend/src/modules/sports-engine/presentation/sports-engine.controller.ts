import type { FastifyRequest, FastifyReply } from 'fastify';
import { rankingService } from '../application/ranking.service.js';
import { sportsEnginePresentationRepository } from '../infrastructure/repositories/sports-engine-presentation.repository.js';
import { recordAudit } from '../../audit-log/index.js';

function getUserId(request: FastifyRequest): number { return (request as any).userId; }
function getUserAgent(request: FastifyRequest): string | undefined {
  const ua = request.headers['user-agent'];
  return typeof ua === 'string' ? ua : undefined;
}

export async function getRankingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rankings = await rankingService.getRankings({
    type: query.type, sportId: query.sportId ? Number(query.sportId) : undefined,
    orgId: query.orgId ? Number(query.orgId) : undefined, limit: query.limit ? Number(query.limit) : 100,
  });
  return reply.send(rankings);
}

export async function calculateEloHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const body = request.body as any;
  const result = await rankingService.calculateElo(body.match_id, body.winner_id, body.loser_id, body.sport_id);
  recordAudit({
    actorId: userId, action: 'SPORTS_ENGINE.ELO_CALCULATE', entityType: 'elo_ratings',
    entityId: body.match_id, afterState: { winner_id: body.winner_id, ...result },
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send(result);
}

export async function getOptimizedScheduleHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const limit = query.limit ? Number(query.limit) : 10;

  const resources = await sportsEnginePresentationRepository.getOptimizedResources(limit);

  return reply.send(resources.map((r: any) => ({
    resource_id: r.id, resource_name: r.name, branch_name: r.branch_name,
    sport_id: r.sport_id, hourly_price: r.hourly_price,
    opening_time: r.opening_time, closing_time: r.closing_time,
    availability_score: Math.max(0, 100 - (r.booking_count || 0) * 10),
    reasons: ['Low booking volume', 'Available this week'],
  })));
}

export async function getPlayerAnalyticsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = Number(id);

  const user = await sportsEnginePresentationRepository.findUser(userId);
  if (!user) return reply.status(404).send({ error: 'Player not found' });

  const matchStats = await sportsEnginePresentationRepository.getPlayerMatchStats(userId);
  const sportBreakdown = await sportsEnginePresentationRepository.getPlayerSportBreakdown(userId);

  return reply.send({
    user_id: user.id, full_name: user.full_name,
    total_matches: matchStats.total, wins: matchStats.wins, losses: matchStats.losses,
    win_rate: matchStats.total > 0 ? Math.round((matchStats.wins / matchStats.total) * 100) : 0,
    sport_breakdown: sportBreakdown,
  });
}

export async function getMatchQualityHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await sportsEnginePresentationRepository.getMatchQualityRows();

  return reply.send(rows.map((r: any) => ({
    match_id: r.match_id, has_winner: !!r.has_winner,
    quality_score: r.rating_gap < 100 ? 95 : r.rating_gap < 200 ? 80 : r.rating_gap < 400 ? 60 : 40,
    skill_balance: Math.max(0, 100 - r.rating_gap / 10),
  })));
}

export async function getSportsTrendsHandler(request: FastifyRequest, reply: FastifyReply) {
  const months = 6;

  const { bookings, tournaments, academy } = await sportsEnginePresentationRepository.getSportsTrends(months);

  return reply.send({ bookings, tournaments, academy_enrollments: academy });
}

export async function getPartnerRecommendationsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const limit = (request.query as any).limit ? Number((request.query as any).limit) : 10;

  const elo = await sportsEnginePresentationRepository.getEloRatings(userId);
  const sportId = elo.length ? elo[0].sport_id : 1;
  const userRating = elo.length ? elo[0].rating : 1200;

  const candidates = await sportsEnginePresentationRepository.findPartnerCandidates(userId, sportId, userRating, limit);

  return reply.send(candidates.map((c: any) => ({
    user_id: c.user_id, full_name: c.full_name, avatar_url: c.avatar_url,
    compatibility_score: Math.max(0, 100 - Math.abs(c.rating - userRating) / 10),
    skill_gap: Math.abs(c.rating - userRating), common_sports: [], mutual_friends: 0,
  })));
}

export async function getCoachRecommendationsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const limit = (request.query as any).limit ? Number((request.query as any).limit) : 10;

  const coaches = await sportsEnginePresentationRepository.findCoachCandidates(limit);

  return reply.send(coaches.map((c: any) => ({
    user_id: c.user_id, full_name: c.full_name, avatar_url: c.avatar_url,
    hourly_rate: c.hourly_rate, rating_avg: c.rating_avg,
    experience_years: c.experience_years, compatibility_score: 80,
  })));
}
