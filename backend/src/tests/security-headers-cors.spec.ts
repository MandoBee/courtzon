import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import { describe, it, expect } from 'vitest';
import { resolveTrustProxy, toFastifyTrustProxy } from '../config/trust-proxy.js';

/**
 * CZ-034 Phase 2 — security headers and CORS (actual response headers).
 *
 * The harness below reproduces the registration options from
 * `backend/src/app.ts:104-120, 144-173, 214-227` verbatim. The full app is
 * deliberately NOT imported: app.ts initializes the MySQL pool, Redis and
 * background workers at import time. Consequently this suite verifies the
 * plugin registration contract and emitted headers, not app.ts module wiring.
 */

const ALLOWED_ORIGINS = [
  'https://courtzon.com',
  'https://www.courtzon.com',
  'https://admin.courtzon.com',
  'https://media.courtzon.com',
  'https://courtzon.cloud',
  'https://www.courtzon.cloud',
  'https://admin.courtzon.cloud',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
];

type HarnessOptions = { isDev?: boolean; isDockerLocal?: boolean };

async function buildHarness({ isDev = false, isDockerLocal = false }: HarnessOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: toFastifyTrustProxy(resolveTrustProxy(process.env)) }); // mirrors app.ts

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'blob:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'],
        connectSrc: ["'self'", ...ALLOWED_ORIGINS, 'https://*.checkout.paymob.com'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        manifestSrc: ["'self'", 'blob:'],
        baseUri: ["'self'"],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
    xFrameOptions: { action: 'deny' },
    xXssProtection: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Permissions-Policy', 'payment=(self "https://accept.paymob.com" "https://accept.paymobsandbox.com" "https://accept.paymobsolutions.com" "https://*.checkout.paymob.com" "https://pay.google.com" "https://checkout.google.com")');
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        cb(null, true);
      } else if (isDev || isDockerLocal) {
        cb(null, true);
      } else {
        cb(new Error('Not allowed by CORS'), false);
      }
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Fingerprint', 'X-Request-Id'],
  });

  app.get('/probe', async () => ({ ok: true }));
  await app.ready();
  return app;
}

describe('CZ-034 headers/CORS — production behaviour', () => {
  it('allows a configured origin and echoes it with credentials', async () => {
    const app = await buildHarness();
    const res = await app.inject({ method: 'GET', url: '/probe', headers: { origin: 'https://courtzon.com' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('https://courtzon.com');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    await app.close();
  });

  it('does not echo a rejected origin in production', async () => {
    const app = await buildHarness();
    const res = await app.inject({ method: 'GET', url: '/probe', headers: { origin: 'https://evil.example' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.statusCode).not.toBe(200);
    await app.close();
  });

  it('answers an allowed OPTIONS preflight with real CORS headers', async () => {
    const app = await buildHarness();
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/probe',
      headers: {
        origin: 'https://admin.courtzon.com',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,authorization',
      },
    });
    expect([200, 204]).toContain(res.statusCode);
    expect(res.headers['access-control-allow-origin']).toBe('https://admin.courtzon.com');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const methods = String(res.headers['access-control-allow-methods'] ?? '');
    expect(methods).toContain('POST');
    expect(methods).toContain('DELETE');
    expect(methods).not.toContain('TRACE');
    const headers = String(res.headers['access-control-allow-headers'] ?? '').toLowerCase();
    expect(headers).toContain('content-type');
    expect(headers).toContain('authorization');
    expect(headers).not.toContain('x-evil');
    await app.close();
  });

  it('emits the configured security headers on real responses', async () => {
    const app = await buildHarness();
    const res = await app.inject({
      method: 'GET',
      url: '/probe',
      headers: { 'x-forwarded-proto': 'https' },
    });

    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('courtzon.com');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(String(res.headers['permissions-policy'] ?? '')).toContain('payment=');
    expect(String(res.headers['strict-transport-security'] ?? '')).toContain('max-age=31536000');
    await app.close();
  });
});

describe('CZ-034 headers/CORS — development and docker-local relaxation', () => {
  it('allows an unknown origin when NODE_ENV is not production', async () => {
    const app = await buildHarness({ isDev: true });
    const res = await app.inject({ method: 'GET', url: '/probe', headers: { origin: 'https://unknown.example' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('https://unknown.example');
    await app.close();
  });

  it('allows an unknown origin when the docker-local relaxation flag is set in production', async () => {
    const app = await buildHarness({ isDev: false, isDockerLocal: true });
    const res = await app.inject({ method: 'GET', url: '/probe', headers: { origin: 'https://unknown.example' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('https://unknown.example');
    await app.close();
  });
});
