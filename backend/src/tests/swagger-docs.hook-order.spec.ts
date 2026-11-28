import Fastify from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { afterEach, describe, expect, it } from 'vitest';
import { registerDocsAccessHook } from '../shared/security/docs-access.js';

/**
 * SEC-002 hook ordering: uses real Swagger/Swagger UI registration and the
 * actual shared production helper, registered in app.ts-equivalent position.
 */
describe('SEC-002 docs hook ordering (shared helper)', () => {
  const savedToken = process.env.API_DOCS_TOKEN;
  const savedMetrics = process.env.METRICS_TOKEN;
  const savedNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (savedToken === undefined) delete process.env.API_DOCS_TOKEN; else process.env.API_DOCS_TOKEN = savedToken;
    if (savedMetrics === undefined) delete process.env.METRICS_TOKEN; else process.env.METRICS_TOKEN = savedMetrics;
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = savedNodeEnv;
  });

  async function discoverSwaggerAsset(app: ReturnType<typeof Fastify>): Promise<string> {
    const candidates = [
      '/docs/static/index.html',
      '/docs/static/swagger-ui.css',
      '/docs/static/swagger-ui-bundle.js',
      '/docs/static/swagger-initializer.js',
    ];
    for (const path of candidates) {
      const res = await app.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer test-api-docs-token' } });
      if (res.statusCode === 200) return path;
    }
    const index = await app.inject({ method: 'GET', url: '/docs/', headers: { authorization: 'Bearer test-api-docs-token' } });
    const match = index.body.match(/(?:src|href)="([^"]+\.(?:js|css|html))"/);
    if (match?.[1]) {
      const path = match[1].startsWith('/') ? match[1] : `/docs/${match[1].replace(/^\.\//, '')}`;
      const res = await app.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer test-api-docs-token' } });
      if (res.statusCode === 200) return path;
    }
    throw new Error('No Swagger UI asset route discovered');
  }

  it('protects /docs, /docs/, discovered asset, and /openapi.json in production mode', async () => {
    process.env.NODE_ENV = 'production';
    process.env.API_DOCS_TOKEN = 'test-api-docs-token';
    process.env.METRICS_TOKEN = 'test-metrics-token';

    const app = Fastify({ logger: false });
    // Same relative position as app.ts: the SEC-002 hook is registered BEFORE
    // Swagger/Swagger UI so their encapsulated plugin scopes inherit the guard.
    registerDocsAccessHook(app);
    await app.register(swagger, { openapi: { info: { title: 'test', version: '1.0.0' } } });
    await app.register(swaggerUi, { routePrefix: '/docs' });
    app.get('/openapi.json', async () => app.swagger());
    app.addHook('onRequest', async (request, reply) => {
      if (request.url.startsWith('/docs')) {
        reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'");
      }
    });
    app.get('/health', async () => ({ ok: true }));
    await app.ready();

    try {
      const assetPath = await discoverSwaggerAsset(app);
      expect(assetPath).toMatch(/^\/docs\//);

      const protectedPaths = Array.from(new Set([
        '/docs',
        '/docs/',
        '/docs/static/index.html',
        assetPath,
        '/openapi.json',
      ]));
      for (const path of protectedPaths) {
        const noAuth = await app.inject({ method: 'GET', url: path });
        expect(noAuth.statusCode, path).toBe(401);

        const wrongToken = await app.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer wrong' } });
        expect(wrongToken.statusCode, path).toBe(401);

        const metricsToken = await app.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer test-metrics-token' } });
        expect(metricsToken.statusCode, path).toBe(401);

        const queryToken = await app.inject({ method: 'GET', url: `${path}${path.includes('?') ? '&' : '?'}token=test-api-docs-token` });
        expect(queryToken.statusCode, path).toBe(401);

        const ok = await app.inject({ method: 'GET', url: path, headers: { authorization: 'Bearer test-api-docs-token' } });
        // @fastify/static may redirect /docs/static/index.html; any non-error
        // response proves the valid docs token was accepted.
        expect(ok.statusCode, path).toBeLessThan(400);
      }

      const health = await app.inject({ method: 'GET', url: '/health' });
      expect(health.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
