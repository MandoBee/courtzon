import Fastify, { type FastifyInstance } from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  registerDocsAccessHook,
  isValidDocsBearerToken,
} from '../shared/security/docs-access.js';

/**
 * SEC-002: Swagger/OpenAPI protection uses the actual shared production helper.
 * Fastify in-process inject only; no DB/Redis/network/fs writes.
 */
describe('SEC-002 Swagger/OpenAPI production protection (shared helper)', () => {
  let app: FastifyInstance | undefined;
  const savedNodeEnv = process.env.NODE_ENV;
  const savedApiDocsToken = process.env.API_DOCS_TOKEN;
  const savedMetricsToken = process.env.METRICS_TOKEN;

  async function discoverSwaggerAsset(instance: FastifyInstance): Promise<string> {
    const candidates = [
      '/docs/static/index.html',
      '/docs/static/swagger-ui.css',
      '/docs/static/swagger-ui-bundle.js',
      '/docs/static/swagger-initializer.js',
    ];
    for (const path of candidates) {
      const res = await instance.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer test-api-docs-token' } });
      if (res.statusCode === 200) return path;
    }
    const index = await instance.inject({ method: 'GET', url: '/docs/', headers: { authorization: 'Bearer test-api-docs-token' } });
    const match = index.body.match(/(?:src|href)="([^"]+\.(?:js|css|html))"/);
    if (match?.[1]) {
      const path = match[1].startsWith('/') ? match[1] : `/docs/${match[1].replace(/^\.\//, '')}`;
      const res = await instance.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer test-api-docs-token' } });
      if (res.statusCode === 200) return path;
    }
    throw new Error('No Swagger UI asset route discovered');
  }

  async function build(opts: { enableDocs: boolean; nodeEnv: string; docsToken?: string; metricsToken?: string }) {
    process.env.NODE_ENV = opts.nodeEnv;
    if (opts.docsToken === undefined) delete process.env.API_DOCS_TOKEN;
    else process.env.API_DOCS_TOKEN = opts.docsToken;
    if (opts.metricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = opts.metricsToken;

    const instance = Fastify({ logger: false });
    const isDev = process.env.NODE_ENV !== 'production';

    if (opts.enableDocs) {
      // SEC-002: register the hook BEFORE Swagger/Swagger UI so their encapsulated
      // plugin scopes inherit it (same relative order as production app.ts).
      if (!isDev) {
        registerDocsAccessHook(instance);
      }
      await instance.register(swagger, {
        openapi: { info: { title: 'test', version: '1.0.0' } },
      });
      await instance.register(swaggerUi, { routePrefix: '/docs' });
      instance.get('/openapi.json', async () => instance.swagger());
    }

    instance.get('/health', async () => ({ ok: true }));
    await instance.ready();
    app = instance;
    return instance;
  }

  beforeEach(() => {
    process.env.NODE_ENV = savedNodeEnv;
    if (savedApiDocsToken === undefined) delete process.env.API_DOCS_TOKEN;
    else process.env.API_DOCS_TOKEN = savedApiDocsToken;
    if (savedMetricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = savedMetricsToken;
  });

  afterEach(async () => {
    if (app) await app.close();
    app = undefined;
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    if (savedApiDocsToken === undefined) delete process.env.API_DOCS_TOKEN;
    else process.env.API_DOCS_TOKEN = savedApiDocsToken;
    if (savedMetricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = savedMetricsToken;
  });

  it('production: docs disabled by default/explicit false returns 404', async () => {
    const instance = await build({ enableDocs: false, nodeEnv: 'production', docsToken: 'test-api-docs-token-1234567890abcd', metricsToken: 'test-metrics-token-1234567890abcd' });
    expect((await instance.inject({ method: 'GET', url: '/docs' })).statusCode).toBe(404);
    expect((await instance.inject({ method: 'GET', url: '/docs/' })).statusCode).toBe(404);
    expect((await instance.inject({ method: 'GET', url: '/openapi.json' })).statusCode).toBe(404);
  });

  it('production: protects /docs, /docs/, /openapi.json and discovered swagger asset', async () => {
    const instance = await build({ enableDocs: true, nodeEnv: 'production', docsToken: 'test-api-docs-token', metricsToken: 'test-metrics-token' });
    const assetPath = await discoverSwaggerAsset(instance);
    expect(assetPath).toMatch(/^\/docs\//);

    const protectedUrls = Array.from(new Set([
      '/docs',
      '/docs/',
      '/docs/static/index.html',
      '/openapi.json',
      assetPath,
    ]));
    for (const url of protectedUrls) {
      const missing = await instance.inject({ method: 'GET', url });
      expect(missing.statusCode, `missing auth for ${url}`).toBe(401);
      expect(missing.json()).toEqual({ error: 'AUTHENTICATION_ERROR', message: 'Invalid or missing API docs token' });

      const invalid = await instance.inject({ method: 'GET', url, headers: { authorization: 'Bearer wrong-token' } });
      expect(invalid.statusCode, `invalid token for ${url}`).toBe(401);

      const metricsToken = await instance.inject({ method: 'GET', url, headers: { authorization: 'Bearer test-metrics-token' } });
      expect(metricsToken.statusCode, `metrics token rejected for ${url}`).toBe(401);

      const ok = await instance.inject({ method: 'GET', url, headers: { authorization: 'Bearer test-api-docs-token' } });
      // @fastify/static may redirect /docs/static/index.html; any non-error
      // response proves the valid docs token was accepted.
      expect(ok.statusCode, `valid docs token for ${url}`).toBeLessThan(400);
    }
  });

  it('production: rejects query-string token on docs and openapi', async () => {
    const instance = await build({ enableDocs: true, nodeEnv: 'production', docsToken: 'test-api-docs-token', metricsToken: 'test-metrics-token' });
    for (const url of [
      '/docs?token=test-api-docs-token',
      '/docs/?token=test-api-docs-token',
      '/docs/static/index.html?token=test-api-docs-token',
      '/openapi.json?token=test-api-docs-token',
    ]) {
      const res = await instance.inject({ method: 'GET', url, headers: { authorization: 'Bearer test-api-docs-token' } });
      expect(res.statusCode, url).toBe(401);
    }
  });

  it('development: docs remain available without docs token', async () => {
    const instance = await build({ enableDocs: true, nodeEnv: 'development', docsToken: undefined, metricsToken: undefined });
    expect((await instance.inject({ method: 'GET', url: '/docs/' })).statusCode).toBe(200);
    expect((await instance.inject({ method: 'GET', url: '/openapi.json' })).statusCode).toBe(200);
  });

  it('unrelated routes are unaffected by docs auth hook', async () => {
    const instance = await build({ enableDocs: true, nodeEnv: 'production', docsToken: 'test-api-docs-token', metricsToken: 'test-metrics-token' });
    const res = await instance.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('timing-safe comparison behavior is exercised through production helper', () => {
    expect(isValidDocsBearerToken('test-api-docs-token', 'test-api-docs-token')).toBe(true);
    expect(isValidDocsBearerToken('test-api-docs-token', 'test-api-docs-tokeX')).toBe(false);
    expect(isValidDocsBearerToken('short', 'much-longer-token')).toBe(false);
    expect(isValidDocsBearerToken(undefined, 'test-api-docs-token')).toBe(false);
    expect(isValidDocsBearerToken('test-api-docs-token', '')).toBe(false);
  });
});
