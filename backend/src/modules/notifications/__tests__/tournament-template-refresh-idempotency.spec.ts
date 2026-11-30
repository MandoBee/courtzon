import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-LIVE-12 — startup refresh of system-managed tournament templates must be
 * genuinely idempotent: identical stored content must not issue an UPDATE or
 * advance `updated_at`; genuinely changed content must still be refreshed.
 *
 * No database is contacted: `getPool` is mocked and every query is asserted
 * from the recorded calls only.
 */

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute }),
}));

import {
  templateManagementRepository,
  type SeedTemplate,
} from '../infrastructure/repositories/template-management.repository.js';

const tpl: SeedTemplate = {
  eventName: 'tournament:created',
  locale: 'en',
  categorySlug: 'tournament',
  type: 'info',
  priority: 'normal',
  titleTemplate: 'Tournament Created',
  bodyTemplate: 'Tournament {{tournamentId}} was created.',
  actionKey: 'view_tournament',
  routePattern: '/tournaments/{{tournamentId}}',
};

function storedRow(overrides: Record<string, unknown> = {}) {
  return {
    title_template: tpl.titleTemplate,
    body_template: tpl.bodyTemplate,
    category_slug: tpl.categorySlug,
    type: tpl.type,
    priority: tpl.priority,
    action_key: tpl.actionKey,
    route_pattern: tpl.routePattern,
    is_active: 1,
    // Operational metadata must not participate in the equivalence decision.
    id: 481,
    version: 3,
    updated_at: '2026-10-30T22:35:53Z',
    ...overrides,
  };
}

function updateCalls() {
  return execute.mock.calls.filter(([sql]) => String(sql).trim().startsWith('UPDATE'));
}

function selectCalls() {
  return execute.mock.calls.filter(([sql]) => String(sql).trim().startsWith('SELECT'));
}

beforeEach(() => {
  execute.mockReset();
});

describe('CZ-LIVE-12 — tournament template startup refresh idempotency', () => {
  it('identical stored content → no UPDATE, updated_at untouched, false returned', async () => {
    execute.mockResolvedValue([[storedRow()]]);

    const updated = await templateManagementRepository.refreshTournamentTemplate(tpl);

    expect(updated).toBe(false);
    expect(selectCalls()).toHaveLength(1);
    expect(updateCalls()).toHaveLength(0);
  });

  it('changed body copy → UPDATE issued with the intended content, true returned', async () => {
    execute
      .mockResolvedValueOnce([[storedRow({ body_template: 'Old copy' })]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const updated = await templateManagementRepository.refreshTournamentTemplate(tpl);

    expect(updated).toBe(true);
    expect(updateCalls()).toHaveLength(1);
    const [sql, params] = updateCalls()[0];
    expect(sql).toContain('updated_at = NOW()');
    expect(sql).toContain('WHERE event_name = ? AND locale = ?');
    expect(params).toEqual([
      tpl.titleTemplate,
      tpl.bodyTemplate,
      tpl.categorySlug,
      tpl.type,
      tpl.priority,
      tpl.actionKey,
      tpl.routePattern,
      tpl.eventName,
      tpl.locale,
    ]);
  });

  it('repeated refresh after a genuine change → second call is a no-op', async () => {
    // First pass: stored copy is stale, so an UPDATE is issued.
    execute
      .mockResolvedValueOnce([[storedRow({ title_template: 'Old title' })]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(true);
    expect(updateCalls()).toHaveLength(1);

    execute.mockClear();

    // Second pass: the stored copy now matches; no further write is allowed.
    execute.mockResolvedValue([[storedRow()]]);
    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(false);
    expect(updateCalls()).toHaveLength(0);
  });

  it('consecutive unchanged refreshes → both skip writes', async () => {
    execute.mockResolvedValue([[storedRow()]]);

    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(false);
    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(false);
    expect(selectCalls()).toHaveLength(2);
    expect(updateCalls()).toHaveLength(0);
  });

  it('operational metadata differences alone do not trigger an UPDATE', async () => {
    execute.mockResolvedValue([[
      storedRow({ id: 999, version: 17, updated_at: '2020-01-01 00:00:00' }),
    ]]);

    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(false);
    expect(updateCalls()).toHaveLength(0);
  });

  it('inactive stored template is still re-activated', async () => {
    execute
      .mockResolvedValueOnce([[storedRow({ is_active: 0 })]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(true);
    expect(updateCalls()).toHaveLength(1);
  });

  it('all stored rows for the (event, locale) must match before skipping', async () => {
    execute
      .mockResolvedValueOnce([[storedRow(), storedRow({ type: 'warning' })]])
      .mockResolvedValueOnce([{ affectedRows: 2 }]);

    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(true);
    expect(updateCalls()).toHaveLength(1);
    expect((selectCalls()[0][1] as unknown[])).toEqual([tpl.eventName, tpl.locale]);
  });

  it('all matching rows skip together', async () => {
    execute.mockResolvedValue([[storedRow(), storedRow({ id: 482 })]]);

    expect(await templateManagementRepository.refreshTournamentTemplate(tpl)).toBe(false);
    expect(updateCalls()).toHaveLength(0);
  });
});
