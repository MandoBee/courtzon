import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerMetrics } from '../metrics.js';

describe('SEC-001 metrics endpoint protection', () => {
  let app: FastifyInstance;
  const savedMetrics = process.env.METRICS_TOKEN;
  const savedDocs = process.env.API_DOCS_TOKEN;
  const savedNodeEnv = process.env.NODE_ENV;

  beforeEach(async () => {
    process.env.NODE_ENV = 'production';
    process.env.METRICS_TOKEN = 'test-metrics-token';
    process.env.API_DOCS_TOKEN = 'test-api-docs-token';
    app = Fastify({ logger: false });
    registerMetrics(app);
    await app.ready();
  });

  afterEach(async () => {
    if (savedMetrics === undefined) delete process.env.METRICS_TOKEN; else process.env.METRICS_TOKEN = savedMetrics;
    if (savedDocs === undefined) delete process.env.API_DOCS_TOKEN; else process.env.API_DOCS_TOKEN = savedDocs;
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = savedNodeEnv;
    await app.close();
  });

  it('rejects requests without Bearer token', async () => {
    const res = await app.inject({ method: 'GET', url: '/metrics' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
  });

  it('rejects invalid Bearer token', async () => {
    const res = await app.inject({ method: 'GET', url: '/metrics', headers: { authorization: 'Bearer wrong-token' } });
    expect(res.statusCode).toBe(401);
  });

  it('rejects API_DOCS_TOKEN on metrics endpoint', async () => {
    const res = await app.inject({ method: 'GET', url: '/metrics', headers: { authorization: 'Bearer test-api-docs-token' } });
    expect(res.statusCode).toBe(401);
  });

  it('rejects query-string token', async () => {
    const res = await app.inject({ method: 'GET', url: '/metrics?token=test-metrics-token' });
    expect(res.statusCode).toBe(401);
  });

  it('allows valid METRICS_TOKEN Bearer', async () => {
    const res = await app.inject({ method: 'GET', url: '/metrics', headers: { authorization: 'Bearer test-metrics-token' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toContain('courtzon_');
  });

  it('does not leak token value in error response', async () => {
    const res = await app.inject({ method: 'GET', url: '/metrics', headers: { authorization: 'Bearer test-api-docs-token' } });
    expect(res.body).not.toContain('test-api-docs-token');
    expect(res.body).not.toContain('test-metrics-token');
  });

  it('preserves non-production behavior when METRICS_TOKEN is intentionally unset', async () => {
    delete process.env.METRICS_TOKEN;
    process.env.NODE_ENV = 'development';
    const local = Fastify({ logger: false });
    registerMetrics(local);
    await local.ready();
    const res = await local.inject({ method: 'GET', url: '/metrics' });
    expect(res.statusCode).toBe(200);
    await local.close();
  });
});
