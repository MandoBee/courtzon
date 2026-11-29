import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-LIVE-08 regression: the invoice customer picker targets the registered
 * admin users endpoint, whose handler applies the actor's country scope.
 */
const mocks = vi.hoisted(() => ({
  listUsers: vi.fn(),
  getUserCountryScope: vi.fn(),
}));

vi.mock('../application/rbac.service.js', () => ({
  rbacService: {
    listUsers: (...args: unknown[]) => mocks.listUsers(...args),
  },
}));

vi.mock('../application/user-country-scope.js', () => ({
  getUserCountryScope: (...args: unknown[]) => mocks.getUserCountryScope(...args),
}));

vi.mock('../infrastructure/repositories/rbac-presentation.repository.js', () => ({
  rbacPresentationRepository: {},
}));

vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn() }));

import { listUsersHandler } from '../presentation/rbac.controller.js';

function makeReply() {
  return {
    payload: undefined as unknown,
    send(body: unknown) {
      this.payload = body;
      return this;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('invoice customer picker — admin users endpoint', () => {
  it('routes GET /admin/users through adminGuard and not a bare /users route', () => {
    const routesSource = readFileSync(
      fileURLToPath(new URL('../presentation/rbac.routes.ts', import.meta.url)),
      'utf8',
    );

    expect(routesSource).toContain("app.get('/admin/users', { preHandler: [adminGuard] }, ctrl.listUsersHandler)");
    expect(routesSource).not.toMatch(/app\.get\(['"]\/users['"]/);
  });

  it('passes the actor country scope and query params into listUsers, preserving the response envelope', async () => {
    mocks.getUserCountryScope.mockResolvedValue({ isSystem: false, countryId: 7 });
    const result = { data: [{ id: 10, full_name: 'Jane Doe' }], total: 1 };
    mocks.listUsers.mockResolvedValue(result);

    const reply = makeReply();
    await listUsersHandler(
      { userId: 42, query: { page: '1', limit: '200', search: 'Jane' } } as never,
      reply as never,
    );

    expect(mocks.getUserCountryScope).toHaveBeenCalledWith(42);
    expect(mocks.listUsers).toHaveBeenCalledWith(1, 200, {
      search: 'Jane',
      status: undefined,
      country: undefined,
      role: undefined,
      countryId: 7,
    });
    expect(reply.payload).toEqual(result);
  });

  it('leaves tenant scope unlimited for a system-scoped actor', async () => {
    mocks.getUserCountryScope.mockResolvedValue({ isSystem: true, countryId: null });
    mocks.listUsers.mockResolvedValue({ data: [], total: 0 });

    const reply = makeReply();
    await listUsersHandler({ userId: 1, query: { page: '1', limit: '100' } } as never, reply as never);

    expect(mocks.listUsers).toHaveBeenCalledWith(1, 100, {
      search: undefined,
      status: undefined,
      country: undefined,
      role: undefined,
      countryId: null,
    });
  });
});
