import type { FastifyRequest, FastifyReply } from 'fastify';
import { apiKeyRepository } from '../infrastructure/repositories/api-key.repository.js';
import { gatewayPresentationRepository } from '../infrastructure/repositories/gateway-presentation.repository.js';
import { recordAudit } from '../../audit-log/index.js';

function getUserId(request: FastifyRequest): number { return (request as any).userId; }
function getUserAgent(request: FastifyRequest): string | undefined {
  const ua = request.headers['user-agent'];
  return typeof ua === 'string' ? ua : undefined;
}

function gatewayPagination(request: FastifyRequest): { limit: number; offset: number } {
  const query = request.query as any;
  return {
    limit: query?.limit ? Math.min(Number(query.limit), 100) : 20,
    offset: query?.offset ? Number(query.offset) : 0,
  };
}

// ── API Key Management ──

export async function createApiKeyHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const body = request.body as any;
  const { id, plainKey } = await apiKeyRepository.create({
    user_id: userId, name: body.name, rate_limit: body.rate_limit, scopes: body.scopes,
  });
  recordAudit({
    actorId: userId, action: 'API_KEY.CREATE', entityType: 'api_key',
    entityId: id, afterState: { name: body.name }, ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(201).send({ id, name: body.name, api_key: plainKey, note: 'Save this key — it will not be shown again' });
}

export async function listApiKeysHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const keys = await apiKeyRepository.findByUser(userId);
  return reply.send(keys);
}

export async function revokeApiKeyHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { id } = request.params as any;
  await apiKeyRepository.revoke(Number(id), userId);
  recordAudit({
    actorId: userId, action: 'API_KEY.REVOKE', entityType: 'api_key',
    entityId: Number(id), ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── API Gateway Handlers ──
// These are thin proxies to business-data repository methods.
// They add no business logic — only API versioning, option parsing and auth.

export async function gatewayListBookingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { limit, offset } = gatewayPagination(request);
  const data = await gatewayPresentationRepository.listBookings(userId, limit, offset);
  return reply.send({ data, meta: { version: 'v1' } });
}

export async function gatewayGetBookingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = getUserId(request);
  const rows = await gatewayPresentationRepository.getBooking(Number(id), userId);
  if (!rows.length) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Booking not found' });
  return reply.send({ data: rows[0], meta: { version: 'v1' } });
}

export async function gatewayListOrganisationsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { limit, offset } = gatewayPagination(request);
  const data = await gatewayPresentationRepository.listOrganisations(limit, offset);
  return reply.send({ data, meta: { version: 'v1' } });
}

export async function gatewayListTournamentsHandler(request: FastifyRequest, reply: FastifyReply) {
  // The public contract exposes max_participants (the real schema column).
  const { limit, offset } = gatewayPagination(request);
  const data = await gatewayPresentationRepository.listTournaments(limit, offset);
  return reply.send({ data, meta: { version: 'v1' } });
}

export async function gatewayGetTournamentHandler(request: FastifyRequest, reply: FastifyReply) {
  // The repository owns an explicit guarded column list beginning
  // `SELECT id, name, format, status, start_date, end_date, max_participants, max_teams, ...`
  // with `FROM tournaments WHERE id = ?` and deleted_at IS NULL. Internal
  // ledger/financial columns are deliberately not part of that contract.
  const { id } = request.params as any;
  const rows = await gatewayPresentationRepository.getTournament(Number(id));
  if (!rows.length) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Tournament not found' });
  return reply.send({ data: rows[0], meta: { version: 'v1' } });
}

export async function gatewayListAcademyProgramsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { limit, offset } = gatewayPagination(request);
  const data = await gatewayPresentationRepository.listAcademyPrograms(limit, offset);
  return reply.send({ data, meta: { version: 'v1' } });
}

export async function gatewayListProductsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { limit, offset } = gatewayPagination(request);
  const data = await gatewayPresentationRepository.listProducts(limit, offset);
  return reply.send({ data, meta: { version: 'v1' } });
}

export async function gatewayListLeaguesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { limit, offset } = gatewayPagination(request);
  const data = await gatewayPresentationRepository.listLeagues(limit, offset);
  return reply.send({ data, meta: { version: 'v1' } });
}
