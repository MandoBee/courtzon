import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 7 — admin settings application SQL extraction.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed, or Live
 * environment is accessed. These specs exercise the real service while
 * pinning the SQL and bind contracts owned by systemSettingsRepository.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));

import { SystemSettingsService } from '../application/system-settings.service.js';

const service = new SystemSettingsService();

beforeEach(() => {
  vi.resetAllMocks();
});

describe('settings read path after repository extraction', () => {
  it('keeps dynamic filters, bind order, pagination and typed value parsing', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('COUNT(*)')) return [[{ total: 2 }], []];
      return [[
        { id: 1, key: 'num', value: '12', value_type: 'number', category: 'general' },
        { id: 2, key: 'bool', value: 'true', value_type: 'boolean', category: 'general' },
        { id: 3, key: 'json', value: '{"a":1}', value_type: 'json', category: 'general' },
      ], []];
    });

    const result = await service.list({ category: 'general', search: 'set', page: 2, limit: 5 });

    expect(result.pagination).toEqual({ page: 2, limit: 5, total: 2 });
    expect(result.data.map((row) => row.value)).toEqual([12, true, { a: 1 }]);
    const [countSql, countParams] = mocks.execute.mock.calls[0];
    expect(countSql).toContain('WHERE s.category = ? AND (s.key LIKE ? OR s.description LIKE ?)');
    expect(countParams).toEqual(['general', '%set%', '%set%']);
    const [listSql, listParams] = mocks.execute.mock.calls[1];
    expect(listSql).toContain('ORDER BY s.category, s.key LIMIT 5 OFFSET 5');
    expect(listParams).toEqual(['general', '%set%', '%set%']);
  });

  it('returns an empty page without attempting value parsing', async () => {
    mocks.execute.mockImplementation(async (sql: string) => (
      sql.includes('COUNT(*)') ? [[{ total: 0 }], []] : [[], []]
    ));

    const result = await service.list({});

    expect(result).toEqual({ data: [], pagination: { page: 1, limit: 20, total: 0 } });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.execute.mock.calls[1][0]).toContain('LIMIT 20 OFFSET 0');
  });

  it('returns null for an absent setting and keeps raw text on invalid JSON', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);
    await expect(service.getByKey('missing')).resolves.toBeNull();

    mocks.execute.mockResolvedValueOnce([[{ key: 'broken', value: '{bad', value_type: 'json' }], []]);
    const row = await service.getByKey('broken');
    expect(row?.value).toBe('{bad');
    expect(mocks.execute).toHaveBeenCalledWith(
      'SELECT * FROM system_settings WHERE `key` = ? LIMIT 1',
      ['broken'],
    );
  });

  it('applies defaults, floors valid numbers and rejects negative values in getInt', async () => {
    const values: Record<string, string | undefined> = {
      missing: undefined,
      fractional: '7.9',
      negative: '-2',
      invalid: 'abc',
    };
    mocks.execute.mockImplementation(async (_sql: string, params: any[]) => {
      const value = values[params[0]];
      return value === undefined ? [[], []] : [[{ key: params[0], value, value_type: 'number' }], []];
    });

    await expect(service.getInt('missing', 9)).resolves.toBe(9);
    await expect(service.getInt('fractional', 9)).resolves.toBe(7);
    await expect(service.getInt('negative', 9)).resolves.toBe(9);
    await expect(service.getInt('invalid', 9)).resolves.toBe(9);
  });
});

describe('settings update after repository extraction', () => {
  it('preserves read → write → history → event → re-read with actor scoping', async () => {
    const existing = { key: 'flag', value: '{"old":1}', value_type: 'json', updated_by: 7 };
    const updated = { key: 'flag', value: '{"new":2}', value_type: 'json', updated_by: 42 };
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT * FROM system_settings')) {
        return [[sql.includes('updated_by = 7') ? existing : updated], []];
      }
      if (sql.includes('UPDATE system_settings')) return [{ affectedRows: 1 }, []];
      if (sql.includes('INSERT INTO application_settings_history')) return [{ insertId: 3 }, []];
      return [[], []];
    });

    const result = await service.update('flag', { new: 2 }, 42);

    expect(result.value).toEqual({ new: 2 });
    const kinds = mocks.execute.mock.calls.map(([sql]: [string]) => (
      sql.includes('SELECT') ? 'read' : sql.includes('UPDATE') ? 'write' : 'history'
    ));
    expect(kinds).toEqual(['read', 'write', 'history', 'read']);
    expect(mocks.execute.mock.calls[1][1]).toEqual(['{"new":2}', 42, 'flag']);
    expect(mocks.execute.mock.calls[2][1]).toEqual(['flag', '[object Object]', '{"new":2}', 42]);
    expect(mocks.emit).toHaveBeenCalledWith('setting:updated', {
      key: 'flag',
      oldValue: '[object Object]',
      newValue: '{"new":2}',
      changedBy: 42,
    });
  });

  it('serializes booleans and nulls before delegating persistence', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT * FROM system_settings')) {
        return [[{ key: 'enabled', value: 'false', value_type: 'boolean' }], []];
      }
      return [{ affectedRows: 1 }, []];
    });

    await service.update('enabled', true, 5);

    expect(mocks.execute.mock.calls[1][1]).toEqual(['true', 5, 'enabled']);
    expect(mocks.execute.mock.calls[2][1]).toEqual(['enabled', 'false', 'true', 5]);
  });

  it('stops at not-found without a write, history row or invalidation event', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);

    await expect(service.update('missing', 1, 42)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Setting "missing" not found',
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates a repository failure unchanged', async () => {
    const failure = new Error('settings store unavailable');
    mocks.execute.mockRejectedValueOnce(failure);

    await expect(service.list({})).rejects.toBe(failure);
  });
});

describe('configuration profiles and history after repository extraction', () => {
  it('groups profile settings by profile id', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM configuration_profiles')) return [[{ id: 5, name: 'Gold' }], []];
      if (sql.includes('FROM configuration_profile_settings')) {
        return [[
          { profile_id: 5, setting_key: 'a', setting_value: '1' },
          { profile_id: 9, setting_key: 'b', setting_value: '2' },
        ], []];
      }
      return [[], []];
    });

    await expect(service.listProfiles()).resolves.toEqual([
      { id: 5, name: 'Gold', settings: [{ key: 'a', value: '1' }] },
    ]);
  });

  it('applies profile defaults and inserts settings in object-entry order', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO configuration_profiles')) return [{ insertId: 11 }, []];
      return [{ affectedRows: 1 }, []];
    });

    const result = await service.createProfile({
      name: 'Gold',
      settings: { a: '1', b: '2' },
      userId: 42,
    });

    expect(result).toEqual({ id: 11, name: 'Gold' });
    expect(mocks.execute.mock.calls[0][1]).toEqual(['Gold', null, 'general', 'global', 42]);
    expect(mocks.execute.mock.calls[1][1]).toEqual([11, 'a', '1']);
    expect(mocks.execute.mock.calls[2][1]).toEqual([11, 'b', '2']);
  });

  it('applies a profile with value, actor and key bound in the original order', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM configuration_profile_settings')) {
        return [[
          { setting_key: 'a', setting_value: '1' },
          { setting_key: 'b', setting_value: '2' },
        ], []];
      }
      return [{ affectedRows: 1 }, []];
    });

    await expect(service.applyProfile(11, 42)).resolves.toEqual({ applied: 2 });
    expect(mocks.execute.mock.calls[1][1]).toEqual(['1', 42, 'a']);
    expect(mocks.execute.mock.calls[2][1]).toEqual(['2', 42, 'b']);
  });

  it('archives and deletes profiles with the exact id binds', async () => {
    mocks.execute.mockResolvedValue([{ affectedRows: 1 }, []]);

    await service.archiveProfile(3);
    await service.deleteProfile(4);

    expect(mocks.execute.mock.calls[0][0]).toContain('is_archived = 1 WHERE id = ?');
    expect(mocks.execute.mock.calls[0][1]).toEqual([3]);
    expect(mocks.execute.mock.calls[1][0]).toContain('DELETE FROM configuration_profiles WHERE id = ?');
    expect(mocks.execute.mock.calls[1][1]).toEqual([4]);
  });

  it('keeps query-based history pagination with string binds and numeric total', async () => {
    mocks.execute.mockResolvedValue([[{ total: '7' }], []]);
    mocks.query.mockResolvedValue([[{ id: 1 }], []]);

    const result = await service.getHistory(3, 5);

    expect(mocks.execute.mock.calls[0][0]).toContain('COUNT(*) as total FROM application_settings_history');
    expect(mocks.query.mock.calls[0][0]).toContain('LEFT JOIN users u ON u.id = h.changed_by');
    expect(mocks.query.mock.calls[0][1]).toEqual(['5', '10']);
    expect(result).toEqual({ data: [{ id: 1 }], total: 7 });
  });
});

describe('public metadata after repository extraction', () => {
  it('maps categories, setting categories and typed values with the string fallback', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('COALESCE(category')) return [[{ cat: 'general' }], []];
      if (sql.includes('COALESCE(scope')) return [[{ sc: 'global' }], []];
      if (sql.includes('COALESCE(value_type')) return [[{ vt: 'number' }], []];
      if (sql.includes('ORDER BY COALESCE(sort_order')) {
        return [[
          { key: 'n', value: '4', value_type: 'number' },
          { key: 's', value: 'plain', value_type: null },
        ], []];
      }
      return [[], []];
    });

    const meta = await service.getMetadata();

    expect(meta.categories).toEqual(['general']);
    expect(meta.scopes).toEqual(['global']);
    expect(meta.valueTypes).toEqual(['number']);
    expect(meta.settings.map((row) => row.value)).toEqual([4, 'plain']);
  });

  it('parses only public settings into a key/value map', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('is_public = 1')) {
        return [[
          { key: 'n', value: '3', value_type: 'number' },
          { key: 'b', value: '0', value_type: 'boolean' },
        ], []];
      }
      if (sql.includes('DISTINCT category')) return [[{ category: 'general' }], []];
      return [[], []];
    });

    await expect(service.getPublic()).resolves.toEqual({ n: 3, b: false });
    await expect(service.getCategories()).resolves.toEqual(['general']);
  });
});

describe('Wave B guard rails', () => {
  it('keeps every database call out of the application service', () => {
    const source = readFileSync(
      new URL('../application/system-settings.service.ts', import.meta.url),
      'utf8',
    );
    expect(source).not.toContain('getPool(');
    expect(source).not.toMatch(/\bpool\s*\.\s*(?:execute|query)\s*(?:<[^<>()]*>)?\s*\(/);
    for (const fragment of ['SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket']) {
      expect(source, fragment).not.toContain(fragment);
    }
    expect(source).toContain('systemSettingsRepository');
  });

  it('relies on the existing admin permission guards for view and edit scope', () => {
    const routes = readFileSync(
      new URL('../presentation/admin.routes.ts', import.meta.url),
      'utf8',
    );
    expect(routes).toContain("app.get('/admin/settings', { preHandler: [requirePermission(['app-settings.view'])] }");
    expect(routes).toContain("app.put('/admin/settings/:key', { preHandler: [requirePermission(['app-settings.edit'])] }");
    expect(routes).toContain("app.post('/admin/settings/profiles/:id/apply', { preHandler: [requirePermission(['app-settings.edit'])] }");
  });
});
