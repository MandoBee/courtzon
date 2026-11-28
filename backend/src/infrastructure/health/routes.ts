import type { FastifyInstance } from 'fastify';

import {
  getHealth,
  healthDatabase,
  healthRedis,
  healthStorage,
  isDiagnosticHealthStatus,
  type AppHealthStatus,
} from './health.service.js';
import { versionHealthHandler } from './version-health.js';

/**
 * CZ-015 / Phase 1F-6 — health-probe route registration.
 *
 * These handlers are public, so they serialize only stable error codes. The
 * health service still returns the original diagnostic details to authorized
 * admin routes; only this presentation boundary is sanitized.
 */

const DATABASE_UNAVAILABLE = 'DATABASE_UNAVAILABLE';
const REDIS_UNAVAILABLE = 'REDIS_UNAVAILABLE';
const STORAGE_UNAVAILABLE = 'STORAGE_UNAVAILABLE';
const NO_DB_MODE_ERROR = 'COURTZON_NO_DB_MODE=1';

function withStableError<T extends { status: string; error?: string }>(
  result: T,
  stableCode: string,
  preservedError?: string,
): T {
  if (result.error === undefined) return result;
  if (preservedError !== undefined && result.error === preservedError) return result;
  return { ...result, error: stableCode };
}

function sanitizePublicHealth(result: AppHealthStatus): AppHealthStatus {
  // No-DB mode already uses a separate fixed, safe response contract.
  if (isDiagnosticHealthStatus(result)) return result;

  return {
    ...result,
    checks: {
      ...result.checks,
      database: withStableError(result.checks.database, DATABASE_UNAVAILABLE, NO_DB_MODE_ERROR),
      redis: withStableError(result.checks.redis, REDIS_UNAVAILABLE, NO_DB_MODE_ERROR),
    },
  };
}

function sanitizePublicStorage(
  result: Awaited<ReturnType<typeof healthStorage>>,
): Omit<Awaited<ReturnType<typeof healthStorage>>, 'uploadDir'> {
  const publicResult: Record<string, unknown> = { ...result };
  delete publicResult.uploadDir;
  return withStableError(
    publicResult as Omit<Awaited<ReturnType<typeof healthStorage>>, 'uploadDir'>,
    STORAGE_UNAVAILABLE,
  );
}

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get('/health', async (_request, reply) => {
    const result = sanitizePublicHealth(await getHealth());
    const statusCode = result.status === 'down' ? 503 : result.status === 'degraded' ? 200 : 200;
    return reply.status(statusCode).send(result);
  });

  app.get('/health/live', async (_request, reply) => {
    return reply.send({ status: 'ok', uptime: process.uptime() });
  });

  app.get('/health/ready', async (_request, reply) => {
    const result = sanitizePublicHealth(await getHealth());
    const diagnostic = isDiagnosticHealthStatus(result);
    const ok = result.status !== 'down' && !diagnostic;
    return reply.status(ok ? 200 : 503).send({
      status: ok ? 'ok' : result.status,
      ...(diagnostic ? { mode: result.mode } : {}),
      ...(ok ? {} : { ready: false }),
      checks: result.checks,
    });
  });

  app.get('/health/database', async (_request, reply) => {
    const result = withStableError(await healthDatabase(), DATABASE_UNAVAILABLE, NO_DB_MODE_ERROR);
    return reply.status(result.status === 'down' ? 503 : 200).send(result);
  });

  app.get('/health/redis', async (_request, reply) => {
    const result = withStableError(await healthRedis(), REDIS_UNAVAILABLE, NO_DB_MODE_ERROR);
    return reply.status(result.status === 'down' ? 503 : 200).send(result);
  });

  app.get('/health/storage', async (_request, reply) => {
    const result = sanitizePublicStorage(await healthStorage());
    return reply.status(result.status === 'down' ? 503 : 200).send(result);
  });

  app.get('/health/socket', async (_request, reply) => {
    try {
      const { getIO } = await import('../../realtime/index.js');
      const io = getIO();
      const sockets = await io.fetchSockets();
      const rooms = new Set<string>();
      for (const s of sockets) { for (const r of s.rooms) rooms.add(r); }
      return reply.send({
        status: 'ok',
        connected: sockets.length,
        rooms: rooms.size,
      });
    } catch { return reply.send({ status: 'down', message: 'Socket.IO not initialized' }); }
  });

  app.get('/health/version', versionHealthHandler);
}
