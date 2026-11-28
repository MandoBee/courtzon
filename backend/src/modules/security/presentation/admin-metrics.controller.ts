import type { FastifyReply } from 'fastify';
import { getAdminMetricsSummary } from '../../../infrastructure/metrics/admin-metrics.js';

/**
 * JSON summary for the admin System Health page. Same `{ data }` envelope as
 * the neighbouring security handlers. The METRICS_TOKEN bearer scrape endpoint
 * (/metrics) is untouched: no token is accepted, read or returned here.
 */
export async function getAdminMetricsHandler(_request: unknown, reply: FastifyReply) {
  const metrics = await getAdminMetricsSummary();
  return reply.send({ data: { metrics } });
}
