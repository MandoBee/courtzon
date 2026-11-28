import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export const DOCS_AUTH_ERROR = {
  error: 'AUTHENTICATION_ERROR',
  message: 'Invalid or missing API docs token',
} as const;

export function isDocsProtectedPath(urlPath: string): boolean {
  return urlPath.startsWith('/docs') || urlPath === '/openapi.json';
}

export function hasDocsQueryToken(request: FastifyRequest): boolean {
  return typeof (request.query as any)?.token !== 'undefined';
}

export function getBearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers['authorization'];
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : undefined;
}

export function isValidDocsBearerToken(provided: string | undefined, expected: string): boolean {
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function docsAccessGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const urlPath = request.url.split('?')[0];
  if (!isDocsProtectedPath(urlPath)) return;
  const expected = process.env.API_DOCS_TOKEN?.trim() ?? '';
  const bearer = getBearerToken(request);
  if (hasDocsQueryToken(request)) {
    await reply.status(401).send(DOCS_AUTH_ERROR);
    return;
  }
  if (!isValidDocsBearerToken(bearer, expected)) {
    await reply.status(401).send(DOCS_AUTH_ERROR);
    return;
  }
}

export function registerDocsAccessHook(app: FastifyInstance): void {
  app.addHook('onRequest', docsAccessGuard);
}
