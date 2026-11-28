import { timingSafeEqual } from 'node:crypto';
import client from 'prom-client';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';

/**
 * Prometheus metrics registry. Exposes default Node/process metrics plus
 * per-request HTTP metrics. Scraped by Prometheus at GET /metrics (see
 * monitoring/prometheus.yml job 'courtzon-backend').
 */
export const registry = new client.Registry();

registry.setDefaultLabels({ app: 'courtzon-backend' });
client.collectDefaultMetrics({ register: registry, prefix: 'courtzon_' });

export const httpRequestDuration = new client.Histogram({
  name: 'courtzon_http_request_duration_seconds',
  help: 'HTTP request duration in seconds, labelled by method/route/status.',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const httpRequestsTotal = new client.Counter({
  name: 'courtzon_http_requests_total',
  help: 'Total number of HTTP requests, labelled by method/route/status.',
  labelNames: ['method', 'route', 'status_code'] as const,
  registers: [registry],
});

export const aggregateVersionConflictsTotal = new client.Counter({
  name: 'courtzon_aggregate_version_conflicts_total',
  help: 'Total number of aggregate version conflicts',
  labelNames: ['aggregate_type'] as const,
  registers: [registry],
});

const METRICS_PATH = '/metrics';

function safeTokenEquals(provided: string | undefined, expected: string): boolean {
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Wires per-request instrumentation and the scrape endpoint into the app.
 * SEC-001: /metrics accepts ONLY `Authorization: Bearer <METRICS_TOKEN>`.
 * Query-string tokens are rejected. API_DOCS_TOKEN is never accepted.
 * In production, env validation requires METRICS_TOKEN at startup.
 */
export function registerMetrics(app: FastifyInstance): void {
  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    // Use the matched route template (not the raw URL) to avoid high-cardinality
    // labels from path params. Skip the scrape endpoint itself.
    const route = (request as any).routeOptions?.url ?? 'unknown';
    if (route === METRICS_PATH) return;
    const labels = {
      method: request.method,
      route,
      status_code: String(reply.statusCode),
    };
    const seconds = (reply.elapsedTime ?? 0) / 1000;
    httpRequestDuration.observe(labels, seconds);
    httpRequestsTotal.inc(labels);
  });

  app.get(METRICS_PATH, async (request: FastifyRequest, reply: FastifyReply) => {
    const expected = process.env.METRICS_TOKEN?.trim() ?? '';
    if (!expected) {
      if (process.env.NODE_ENV === 'production') {
        return reply.status(401).send({ error: 'AUTHENTICATION_ERROR', message: 'Invalid metrics token' });
      }
      // Non-production: preserve local/internal scrape behavior when token is intentionally unset.
      reply.header('Content-Type', registry.contentType);
      return reply.send(await registry.metrics());
    }

    const hasQueryToken = typeof (request.query as any)?.token !== 'undefined';
    if (hasQueryToken) {
      return reply.status(401).send({ error: 'AUTHENTICATION_ERROR', message: 'Invalid metrics token' });
    }

    const header = request.headers['authorization'];
    const bearer = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!safeTokenEquals(bearer, expected)) {
      return reply.status(401).send({ error: 'AUTHENTICATION_ERROR', message: 'Invalid metrics token' });
    }

    reply.header('Content-Type', registry.contentType);
    return reply.send(await registry.metrics());
  });
}
