import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { requireIdentityVerificationTarget } from '../presentation/identity-verification.guard.js';

const ROUTE = '/admin/identity-verification/users/:userId';
const guard = requireIdentityVerificationTarget;

function makeRequest(
  params: unknown,
  query: Record<string, unknown> = {},
  body?: unknown,
  headers: Record<string, string> = {},
): any {
  return { params, query, body, headers, userId: 900 };
}

describe('C8-R2 identity verification route contract', () => {
  it('1. accepts only canonical allowlisted IDs', async () => {
    for (const id of ['176', '177', '179']) {
      await expect(guard(makeRequest({ userId: id }), {} as any)).resolves.toBeUndefined();
    }
  });

  it('2. rejects malformed IDs before any target lookup', async () => {
    for (const id of ['0176', '+176', 'abc', '0', '-1', '1e3', ' 176', '176 ']) {
      await expect(guard(makeRequest({ userId: id }), {} as any)).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid verification request',
      });
    }
  });

  it('3. rejects query parameters', async () => {
    await expect(
      guard(makeRequest({ userId: '176' }, { debug: 'true' }), {} as any),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'VALIDATION_ERROR' });
  });

  it('4. rejects request bodies', async () => {
    await expect(
      guard(makeRequest({ userId: '176' }, {}, { anything: true }), {} as any),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'VALIDATION_ERROR' });

    await expect(
      guard(makeRequest({ userId: '176' }, {}, '{}', { 'content-length': '2' }), {} as any),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: 'VALIDATION_ERROR' });
  });

  it('5. rejects unsupported IDs uniformly without querying target data', async () => {
    for (const id of ['175', '178', '180', '999999']) {
      await expect(guard(makeRequest({ userId: id }), {} as any)).rejects.toMatchObject({
        statusCode: 404,
        errorCode: 'NOT_FOUND',
        message: 'Verification target not available',
      });
    }

    const guardSource = readFileSync(
      new URL('../presentation/identity-verification.guard.ts', import.meta.url),
      'utf8',
    );
    expect(guardSource).not.toMatch(/rbacRepository|getIdentityVerificationUser|getPool/);
  });

  it('6. registers strict guard order, GET-only route, and bounded rate limit', () => {
    const routesSource = readFileSync(
      new URL('../presentation/rbac.routes.ts', import.meta.url),
      'utf8',
    );
    const routeIndex = routesSource.indexOf(ROUTE);
    expect(routeIndex).toBeGreaterThan(-1);
    const start = Math.max(0, routeIndex - 30);

    const handlerMarker = 'ctrl.getIdentityVerificationHandler,';
    const end = routesSource.indexOf(handlerMarker, start) + handlerMarker.length;
    const block = routesSource.slice(start, end);
    expect(block).toContain('app.get(');
    expect(block).toContain('requirePlatformAdmin(), requireIdentityVerificationTarget]');
    expect(block).toContain("max: 10, timeWindow: '15 minutes'");
    expect(block).not.toMatch(/adminGuard|superAdminGuard|requirePermission/);
  });
});
