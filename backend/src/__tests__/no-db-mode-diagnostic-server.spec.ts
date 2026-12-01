// ============================================================================
// CZ-022 — diagnostic HTTP surface (IN-PROCESS inject only; NO LISTEN, NO DB).
// ============================================================================
import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDiagnosticApp, startDiagnosticServer } from '../diagnostic-server.js';

const KEY = 'COURTZON_NO_DB_MODE';
const saved = process.env[KEY];
let app: FastifyInstance | undefined;

function createDiagnosticTestApp(): FastifyInstance {
  process.env[KEY] = '1';
  const instance = createDiagnosticApp();
  app = instance;
  return instance;
}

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

describe('diagnostic server — read-only API contracts and CORS', () => {
  const origin = 'http://127.0.0.1:5173';

  it('answers approved-origin OPTIONS preflight with CORS headers', async () => {
    const instance = createDiagnosticTestApp();

    const response = await instance.inject({
      method: 'OPTIONS',
      url: '/auth/refresh',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-device-fingerprint',
      },
    });

    expect([200, 204]).toContain(response.statusCode);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');

    const methods = String(response.headers['access-control-allow-methods'] ?? '');
    expect(methods).toContain('POST');
    expect(methods).toContain('DELETE');

    const allowedHeaders = String(response.headers['access-control-allow-headers'] ?? '').toLowerCase();
    expect(allowedHeaders).toContain('content-type');
    expect(allowedHeaders).toContain('x-device-fingerprint');
  });

  it('GET /auth/me returns the production logged-out contract', async () => {
    const instance = createDiagnosticTestApp();

    const response = await instance.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { origin },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ user: null });
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('POST /auth/refresh returns the production missing-token contract', async () => {
    const instance = createDiagnosticTestApp();

    const response = await instance.inject({
      method: 'POST',
      url: '/auth/refresh',
      headers: { origin },
      payload: {},
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: 'AUTHENTICATION_ERROR',
      message: 'Missing refresh token',
    });
  });

  it('GET /public/tournaments returns an empty public list', async () => {
    const instance = createDiagnosticTestApp();

    const response = await instance.inject({
      method: 'GET',
      url: '/public/tournaments',
      headers: { origin },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: [] });
  });

  it('GET /public/tournaments/999999999 returns the production 404 contract without echoing the id', async () => {
    const instance = createDiagnosticTestApp();

    const response = await instance.inject({
      method: 'GET',
      url: '/public/tournaments/999999999',
      headers: { origin },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: 'NOT_FOUND',
      code: 'TOURNAMENT_NOT_FOUND',
      message: 'Tournament not found',
    });
    expect(response.body).not.toContain('999999999');
  });

  it('keeps database and production-auth imports out of the diagnostic module graph', () => {
    const source = readFileSync(new URL('../diagnostic-server.ts', import.meta.url), 'utf8');
    const specs: string[] = [];
    const fromRe = /from\s+['"]([^'"]+)['"]/g;
    const bareRe = /import\s+['"]([^'"]+)['"]/g;
    let match: RegExpExecArray | null;

    while ((match = fromRe.exec(source))) specs.push(match[1]);
    while ((match = bareRe.exec(source))) specs.push(match[1]);

    const imports = specs.join('\n').toLowerCase();
    expect(imports).toContain('@fastify/cors');
    for (const forbidden of [
      'app.js',
      'database',
      'mysql',
      'getpool',
      'createpool',
      'modules/auth',
      'modules/rbac',
      'repositories',
      'normal-server',
    ]) {
      expect(imports, `forbidden diagnostic import: ${forbidden}`).not.toContain(forbidden);
    }

    expect(source).not.toContain('createPool(');
    expect(source).not.toContain('getPool(');
  });
});
