import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 7 — admin feature-flag application SQL extraction.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed, or Live
 * environment is accessed. These specs exercise the real service while
 * pinning the SQL, bind order, audit and admin-scope contracts now owned by
 * featureFlagRepository. The scoped service exposes CRUD/toggle only;
 * evaluation/targeting code outside this file is untouched.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import { FeatureFlagService } from '../application/feature-flag.service.js';

const service = new FeatureFlagService();

const existingFlag = {
  id: 3,
  flag_key: 'old-key',
  label: 'Old label',
  description: null,
  module: 'general',
  is_enabled: 0,
  is_system: 0,
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('feature-flag reads after repository extraction', () => {
  it('keeps count/list SQL, bind shape and pagination', async () => {
    mocks.execute.mockImplementation(async (sql: string) => (
      sql.includes('COUNT(*)')
        ? [[{ total: 4 }], []]
        : [[existingFlag], []]
    ));

    const result = await service.list({ page: 2, limit: 5 });

    expect(result.pagination).toEqual({ page: 2, limit: 5, total: 4 });
    expect(result.data).toEqual([existingFlag]);
    expect(mocks.execute.mock.calls[0][0]).toBe('SELECT COUNT(*) as total FROM feature_flags');
    expect(mocks.execute.mock.calls[0][1]).toBeUndefined();
    expect(mocks.execute.mock.calls[1][0]).toBe(
      'SELECT * FROM feature_flags ORDER BY module, flag_key LIMIT 5 OFFSET 5',
    );
    expect(mocks.execute.mock.calls[1][1]).toBeUndefined();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('returns an empty page when there are no flags', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ total: 0 }], []])
      .mockResolvedValueOnce([[], []]);

    await expect(service.list({})).resolves.toEqual({
      data: [],
      pagination: { page: 1, limit: 20, total: 0 },
    });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.execute.mock.calls[1][0]).toContain('LIMIT 20 OFFSET 0');
  });

  it('propagates a repository failure unchanged', async () => {
    const failure = new Error('feature flag store unavailable');
    mocks.execute.mockRejectedValueOnce(failure);

    await expect(service.list({})).rejects.toBe(failure);
  });
});

describe('feature-flag toggle after repository extraction', () => {
  it('throws 404 before writing or auditing when the flag is missing', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);

    await expect(service.toggle(99, true, 42)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Feature flag not found',
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('keeps read → update → audit → re-read with boolean bind coercion', async () => {
    mocks.execute
      .mockResolvedValueOnce([[existingFlag], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([[{ ...existingFlag, is_enabled: 1 }], []]);

    const result = await service.toggle(3, true, 42);

    expect(result.is_enabled).toBe(1);
    expect(mocks.execute.mock.calls[1][0]).toBe('UPDATE feature_flags SET is_enabled = ? WHERE id = ?');
    expect(mocks.execute.mock.calls[1][1]).toEqual([1, 3]);
    expect(mocks.recordAudit).toHaveBeenCalledWith({
      actorId: 42,
      action: 'FEATURE_FLAG.TOGGLE',
      entityType: 'feature_flag',
      entityId: 3,
      beforeState: { is_enabled: false },
      afterState: { is_enabled: true },
    });
    expect(mocks.execute.mock.calls[2][1]).toEqual([3]);
  });
});

describe('feature-flag create after repository extraction', () => {
  it('applies description/module/enabled defaults and audits the actor', async () => {
    mocks.execute
      .mockResolvedValueOnce([{ insertId: 12 }, []])
      .mockResolvedValueOnce([[{ ...existingFlag, id: 12 }], []]);

    const result = await service.create({ flagKey: 'new-key', label: 'New label' }, 42);

    expect(result.id).toBe(12);
    expect(mocks.execute.mock.calls[0][0]).toContain(
      'INSERT INTO feature_flags (flag_key, label, description, module, is_enabled)',
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual(['new-key', 'New label', null, 'general', 0]);
    expect(mocks.recordAudit).toHaveBeenCalledWith({
      actorId: 42,
      action: 'FEATURE_FLAG.CREATE',
      entityType: 'feature_flag',
      entityId: 12,
      afterState: { flag_key: 'new-key', label: 'New label', module: 'general' },
    });
    expect(mocks.execute.mock.calls[1][1]).toEqual([12]);
  });

  it('preserves explicit values instead of defaults', async () => {
    mocks.execute
      .mockResolvedValueOnce([{ insertId: 13 }, []])
      .mockResolvedValueOnce([[{ ...existingFlag, id: 13 }], []]);

    await service.create({
      flagKey: 'explicit',
      label: 'Explicit',
      description: 'desc',
      module: 'booking',
      isEnabled: true,
    }, 7);

    expect(mocks.execute.mock.calls[0][1]).toEqual(['explicit', 'Explicit', 'desc', 'booking', 1]);
  });
});

describe('feature-flag update after repository extraction', () => {
  it('builds ordered dynamic assignments and coerces isEnabled', async () => {
    mocks.execute
      .mockResolvedValueOnce([[existingFlag], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([[{ ...existingFlag, flag_key: 'new-key', label: 'New', is_enabled: 1 }], []]);

    const result = await service.update(3, {
      flagKey: 'new-key',
      label: 'New',
      isEnabled: true,
    }, 42);

    expect(result.flag_key).toBe('new-key');
    expect(mocks.execute.mock.calls[1][0]).toBe(
      'UPDATE feature_flags SET flag_key = ?, label = ?, is_enabled = ? WHERE id = ?',
    );
    expect(mocks.execute.mock.calls[1][1]).toEqual(['new-key', 'New', 1, 3]);
    expect(mocks.recordAudit).toHaveBeenCalledWith({
      actorId: 42,
      action: 'FEATURE_FLAG.UPDATE',
      entityType: 'feature_flag',
      entityId: 3,
      beforeState: existingFlag,
      afterState: { flagKey: 'new-key', label: 'New', isEnabled: true },
    });
  });

  it('skips UPDATE but still audits and re-reads when no fields are supplied', async () => {
    mocks.execute
      .mockResolvedValueOnce([[existingFlag], []])
      .mockResolvedValueOnce([[existingFlag], []]);

    await expect(service.update(3, {}, 42)).resolves.toEqual(existingFlag);

    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.execute.mock.calls.map(([sql]: [string]) => sql)).toEqual([
      'SELECT * FROM feature_flags WHERE id = ?',
      'SELECT * FROM feature_flags WHERE id = ?',
    ]);
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'FEATURE_FLAG.UPDATE',
      actorId: 42,
    }));
  });

  it('throws 404 before writing or auditing when the flag is missing', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);

    await expect(service.update(99, { label: 'X' }, 42)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Feature flag not found',
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('feature-flag delete after repository extraction', () => {
  it('deletes the exact id and records the actor with the prior state', async () => {
    mocks.execute
      .mockResolvedValueOnce([[existingFlag], []])
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]);

    await expect(service.delete(3, 42)).resolves.toBeUndefined();

    expect(mocks.execute.mock.calls[1][0]).toBe('DELETE FROM feature_flags WHERE id = ?');
    expect(mocks.execute.mock.calls[1][1]).toEqual([3]);
    expect(mocks.recordAudit).toHaveBeenCalledWith({
      actorId: 42,
      action: 'FEATURE_FLAG.DELETE',
      entityType: 'feature_flag',
      entityId: 3,
      beforeState: existingFlag,
    });
  });

  it('throws 404 before deleting or auditing when the flag is missing', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);

    await expect(service.delete(99, 42)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Feature flag not found',
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('Wave B guard rails', () => {
  it('keeps every database call out of the application service', () => {
    const source = readFileSync(
      new URL('../application/feature-flag.service.ts', import.meta.url),
      'utf8',
    );
    expect(source).not.toContain('getPool(');
    expect(source).not.toMatch(/\bpool\s*\.\s*(?:execute|query)\s*(?:<[^<>()]*>)?\s*\(/);
    for (const fragment of ['SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket']) {
      expect(source, fragment).not.toContain(fragment);
    }
    expect(source).toContain('featureFlagRepository');
    expect(source).toContain("action: 'FEATURE_FLAG.TOGGLE'");
    expect(source).toContain("action: 'FEATURE_FLAG.UPDATE'");
  });

  it('relies on the existing admin permission guards for view and manage scope', () => {
    const routes = readFileSync(
      new URL('../presentation/admin.routes.ts', import.meta.url),
      'utf8',
    );
    expect(routes).toContain("app.get('/admin/feature-flags', { preHandler: [requirePermission(['feature-flags.view'])] }");
    expect(routes).toContain("app.post('/admin/feature-flags', { preHandler: [requirePermission(['feature-flags.manage'])] }");
    expect(routes).toContain("app.put('/admin/feature-flags/:id', { preHandler: [requirePermission(['feature-flags.manage'])] }");
    expect(routes).toContain("app.post('/admin/feature-flags/:id/toggle', { preHandler: [requirePermission(['feature-flags.manage'])] }");
    expect(routes).toContain("app.delete('/admin/feature-flags/:id', { preHandler: [requirePermission(['feature-flags.manage'])] }");
  });
});
