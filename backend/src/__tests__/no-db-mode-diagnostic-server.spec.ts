// ============================================================================
// CZ-022 — diagnostic HTTP surface (IN-PROCESS inject only; NO LISTEN, NO DB).
// ============================================================================
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDiagnosticApp, startDiagnosticServer } from '../diagnostic-server.js';

const KEY = 'COURTZON_NO_DB_MODE';
const saved = process.env[KEY];
let app: FastifyInstance | undefined;

beforeEach(() => {
  delete process.env[KEY];
});

afterEach(async () => {
  if (app) await app.close();
  app = undefined;
  if (saved === undefined) delete process.env[KEY];
  else process.env[KEY] = saved;
});

describe('diagnostic server — in-process health routes', () => {
  it('refuses to start unless the exact flag is present', () => {
    expect(() => createDiagnosticApp()).toThrow(/COURTZON_NO_DB_MODE=1/);
    process.env[KEY] = '0';
    expect(() => createDiagnosticApp()).toThrow(/COURTZON_NO_DB_MODE=1/);
  });

  it('/health identifies the diagnostic instance and does not claim readiness', async () => {
    process.env[KEY] = '1';
    app = createDiagnosticApp();

    const response = await app.inject({ method: 'GET', url: '/health' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.mode).toBe('no-database');
    expect(body.ready).toBe(false);
    expect(body.status).toBe('degraded');
    expect(body.service).toBe('courtzon-v2-backend-diagnostic');
    expect(body.checks.database.status).toBe('disabled');
  });

  it('/health/ready returns 503 and ready:false', async () => {
    process.env[KEY] = '1';
    app = createDiagnosticApp();

    const response = await app.inject({ method: 'GET', url: '/health/ready' });
    const body = response.json();

    expect(response.statusCode).toBe(503);
    expect(body.status).toBe('degraded');
    expect(body.mode).toBe('no-database');
    expect(body.ready).toBe(false);
  });

  it('/health/live and component routes are consistent', async () => {
    process.env[KEY] = '1';
    app = createDiagnosticApp();

    const live = await app.inject({ method: 'GET', url: '/health/live' });
    const db = await app.inject({ method: 'GET', url: '/health/database' });
    const redis = await app.inject({ method: 'GET', url: '/health/redis' });

    expect(live.statusCode).toBe(200);
    expect(live.json().mode).toBe('no-database');
    expect(live.json().ready).toBe(false);
    expect(db.json()).toMatchObject({ mode: 'no-database', status: 'disabled' });
    expect(redis.json()).toMatchObject({ mode: 'no-database', status: 'disabled' });
  });

  it('startDiagnosticServer can build the app without listening', async () => {
    process.env[KEY] = '1';
    const handle = await startDiagnosticServer({ listen: false });
    app = handle.app;

    const response = await handle.app.inject({ method: 'GET', url: '/health/ready' });
    expect(response.statusCode).toBe(503);
    await handle.close();
    app = undefined;
  });
});
