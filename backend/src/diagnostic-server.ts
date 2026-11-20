// ============================================================================
// CZ-022 — diagnostic-only Fastify server.
//
// Import graph is intentionally minimal: Fastify + pure config + pure health.
// It does NOT import app.ts, database/mysql.ts, config/env.ts, queue/worker,
// realtime, startup validator, feature flags, translation/template sync,
// OutboxPoller, BullMQ jobs or any business module.
// ============================================================================
import Fastify, { type FastifyInstance } from 'fastify';

import { isNoDbMode } from './config/no-db-mode.js';
import {
  getDiagnosticHealth,
  NO_DB_MODE_LABEL,
} from './infrastructure/health/diagnostic-health.service.js';

export interface DiagnosticServerHandle {
  app: FastifyInstance;
  close: () => Promise<void>;
}

export function assertDiagnosticMode(): void {
  if (!isNoDbMode()) {
    throw new Error(
      'The diagnostic server may only start when COURTZON_NO_DB_MODE=1.',
    );
  }
}

export function createDiagnosticApp(): FastifyInstance {
  assertDiagnosticMode();

  const app = Fastify({ logger: false });

  app.get('/health', async () => getDiagnosticHealth());

  app.get('/health/live', async () => ({
    status: 'ok',
    service: 'courtzon-v2-backend-diagnostic',
    mode: NO_DB_MODE_LABEL,
    ready: false,
    uptime: process.uptime(),
  }));

  app.get('/health/ready', async (_request, reply) => {
    // A diagnostic instance is never "ready" for production traffic. The 503
    // and ready:false body keep Docker/Coolify/monitoring from treating it as
    // a fully operational backend.
    return reply.code(503).send(getDiagnosticHealth());
  });

  app.get('/health/database', async () => ({
    mode: NO_DB_MODE_LABEL,
    ...getDiagnosticHealth().checks.database,
  }));

  app.get('/health/redis', async () => ({
    mode: NO_DB_MODE_LABEL,
    ...getDiagnosticHealth().checks.redis,
  }));

  return app;
}

export async function startDiagnosticServer(options: {
  listen?: boolean;
} = {}): Promise<DiagnosticServerHandle> {
  const app = createDiagnosticApp();

  let closing = false;
  const close = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    await app.close();
  };

  if (options.listen !== false) {
    const port = Number(process.env.PORT || 3000);
    await app.listen({ port, host: '0.0.0.0' });
    console.log(
      `[courtzon] diagnostic server listening on ${port} (COURTZON_NO_DB_MODE=1; database access disabled)`,
    );

    process.on('SIGTERM', () => { void close().then(() => process.exit(0)); });
    process.on('SIGINT', () => { void close().then(() => process.exit(0)); });
  }

  return { app, close };
}
