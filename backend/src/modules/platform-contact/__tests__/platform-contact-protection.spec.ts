import { describe, it, expect, vi, beforeEach } from 'vitest';

const executeMock = vi.hoisted(() => vi.fn());
vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: executeMock, getConnection: vi.fn() }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: vi.fn(), on: vi.fn() },
}));
const recordAuditMock = vi.hoisted(() => vi.fn());
vi.mock('../../audit-log/index.js', () => ({ recordAudit: recordAuditMock }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: vi.fn(() => ({})),
  closeRedisClient: vi.fn(),
}));

import Fastify from 'fastify';
import {
  parseSettingValue,
  serializeSettingValue,
  SystemSettingsService,
} from '../../admin/application/system-settings.service.js';
import { systemSettingsRepository } from '../../admin/infrastructure/repositories/system-settings.repository.js';
import { adminRoutes } from '../../admin/presentation/admin.routes.js';
import { initAuthMiddleware } from '../../../shared/middleware/auth.middleware.js';

const execute = executeMock;

beforeEach(() => {
  vi.clearAllMocks();
  execute.mockReset();
});

describe('system_settings serialization regression', () => {
  it('serializes string-like values as valid JSON strings and round-trips them', () => {
    const cases: Array<[string, string, string]> = [
      ['support@example.com', 'string', '"support@example.com"'],
      ['', 'string', '""'],
      ['Some address', 'text', '"Some address"'],
      ['Y-m-d', 'select', '"Y-m-d"'],
      ['active', 'enum', '"active"'],
    ];
    for (const [value, type, encoded] of cases) {
      const serialized = serializeSettingValue(value, type);
      expect(serialized).toBe(encoded);
      expect(() => JSON.parse(serialized)).not.toThrow();
      expect(parseSettingValue(serialized, type)).toBe(value);
    }
    expect(serializeSettingValue(null, 'string')).toBe('""');
  });

  it('preserves numeric, boolean and JSON serialization/parsing behavior', () => {
    expect(serializeSettingValue(12, 'number')).toBe('12');
    expect(serializeSettingValue('7.5', 'decimal')).toBe('7.5');
    expect(serializeSettingValue(true, 'boolean')).toBe('true');
    expect(serializeSettingValue(false, 'boolean')).toBe('false');
    expect(serializeSettingValue({ a: 1 }, 'json')).toBe('{"a":1}');
    expect(serializeSettingValue(null, 'number')).toBe('null');

    expect(parseSettingValue('12', 'number')).toBe(12);
    expect(parseSettingValue('"12"', 'number')).toBe(12);
    expect(parseSettingValue('7.5', 'decimal')).toBe(7.5);
    expect(parseSettingValue('true', 'boolean')).toBe(true);
    expect(parseSettingValue('0', 'boolean')).toBe(false);
    expect(parseSettingValue('{"a":1}', 'json')).toEqual({ a: 1 });
  });

  it('keeps backward compatibility with legacy raw unquoted string rows', () => {
    expect(parseSettingValue('support@example.com', 'string')).toBe('support@example.com');
    expect(parseSettingValue('Legacy Name', 'string')).toBe('Legacy Name');
    expect(parseSettingValue('{bad json', 'json')).toBe('{bad json');
    expect(parseSettingValue(null, 'string')).toBeNull();
  });

  it('persists string updates as JSON-encoded values while keeping history/event behavior', async () => {
    const service = new SystemSettingsService();
    const before = { key: 'some.text', value: '[object Object]', value_type: 'string' };
    let selectCalls = 0;
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT * FROM system_settings')) {
        selectCalls += 1;
        return [[selectCalls === 1 ? before : { ...before, value: '"new value"' }], []];
      }
      return [{ affectedRows: 1 }, []];
    });
    // Simulate legacy raw storage: parsed before value should be the raw text.
    const result = await service.update('some.text', 'new value', 9);

    expect(result.value).toBe('new value');
    expect(execute.mock.calls[1][0]).toContain('UPDATE system_settings SET value = ?');
    expect(execute.mock.calls[1][1]).toEqual(['"new value"', 9, 'some.text']);
    expect(execute.mock.calls[2][0]).toContain('INSERT INTO application_settings_history');
    expect(execute.mock.calls[2][1]).toEqual(['some.text', '[object Object]', '"new value"', 9]);
    expect(() => JSON.parse(execute.mock.calls[1][1][0])).not.toThrow();
  });
});

describe('generic settings mutation protection', () => {
  it('systemSettingsService.update rejects every protected key before any DB call', async () => {
    const service = new SystemSettingsService();
    const protectedKeys = [
      'app.support_email',
      'app.support_phone',
      'app.contact_address',
      'app.map_latitude',
      'app.map_longitude',
      'app.map_url',
    ];
    for (const key of protectedKeys) {
      await expect(service.update(key, 'evil@example.com', 1)).rejects.toMatchObject({
        statusCode: 403,
        errorCode: 'PLATFORM_CONTACT_PROTECTED',
        code: 'PLATFORM_CONTACT_PROTECTED',
      });
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it('repository generic writers reject protected keys without touching the pool', async () => {
    await expect(
      systemSettingsRepository.updateSettingValue('"evil@example.com"', 1, 'app.support_email'),
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'PLATFORM_CONTACT_PROTECTED' });
    await expect(
      systemSettingsRepository.insertProfileSetting(1, 'app.support_email', '"evil@example.com"'),
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'PLATFORM_CONTACT_PROTECTED' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('repository dedicated writer accepts only platform-contact keys', async () => {
    await expect(
      systemSettingsRepository.updatePlatformContactSettingValue('"x"', 1, 'app.name'),
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'PLATFORM_CONTACT_KEY_INVALID' });
    expect(execute).not.toHaveBeenCalled();

    execute.mockResolvedValueOnce([{ affectedRows: 1 }, []]);
    await systemSettingsRepository.updatePlatformContactSettingValue('"support@example.com"', 1, 'app.support_email');
    expect(execute).toHaveBeenCalledWith(
      'UPDATE system_settings SET value = ?, updated_by = ? WHERE `key` = ?',
      ['"support@example.com"', 1, 'app.support_email'],
    );
  });

  it('dedicated writer and history can use a caller-supplied transaction connection', async () => {
    const txExecute = vi.fn()
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([{ insertId: 1 }, []]);
    const txConnection = { execute: txExecute } as any;

    await systemSettingsRepository.updatePlatformContactSettingValue('"support@example.com"', 7, 'app.support_email', txConnection);
    await systemSettingsRepository.insertHistory('app.support_email', '"old"', '"support@example.com"', 7, txConnection);

    expect(txExecute).toHaveBeenNthCalledWith(
      1,
      'UPDATE system_settings SET value = ?, updated_by = ? WHERE `key` = ?',
      ['"support@example.com"', 7, 'app.support_email'],
    );
    expect(txExecute).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO application_settings_history'),
      ['app.support_email', '"old"', '"support@example.com"', 7],
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('createProfile rejects protected keys before inserting a profile', async () => {
    const service = new SystemSettingsService();
    await expect(
      service.createProfile({
        name: 'Evil profile',
        settings: { 'app.support_email': '"evil@example.com"', 'app.name': '"X"' },
        userId: 1,
      }),
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'PLATFORM_CONTACT_PROTECTED' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('applyProfile rejects a profile containing protected keys without partial writes', async () => {
    const service = new SystemSettingsService();
    execute.mockResolvedValueOnce([[
      { setting_key: 'app.name', setting_value: '"X"' },
      { setting_key: 'app.support_email', setting_value: '"evil@example.com"' },
    ], []]);

    await expect(service.applyProfile(17, 1)).rejects.toMatchObject({
      statusCode: 403,
      errorCode: 'PLATFORM_CONTACT_PROTECTED',
    });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(String(execute.mock.calls[0][0])).toContain('SELECT setting_key, setting_value FROM configuration_profile_settings');
  });

  it('getByKeys loads only the requested keys and parses string values', async () => {
    const service = new SystemSettingsService();
    execute.mockResolvedValueOnce([[
      { key: 'app.support_email', value: '"support@example.com"', value_type: 'string', scope: 'global', is_public: 1 },
      { key: 'legacy', value: 'raw text', value_type: 'string', scope: 'global', is_public: 1 },
    ], []]);

    const rows = await service.getByKeys(['app.support_email', 'legacy']);

    expect(execute).toHaveBeenCalledWith(
      'SELECT * FROM system_settings WHERE `key` IN (?, ?)',
      ['app.support_email', 'legacy'],
    );
    expect(rows['app.support_email'].value).toBe('support@example.com');
    expect(rows['legacy'].value).toBe('raw text');
  });
});

describe('generic HTTP settings endpoints reject protected keys', () => {
  function buildApp() {
    const app = Fastify();
    app.setErrorHandler((error: any, _request, reply) => {
      const statusCode = Number(error?.statusCode);
      if (Array.isArray(error?.issues)) {
        return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid request data' });
      }
      if (statusCode >= 400 && statusCode < 500) {
        return reply.status(statusCode).send({
          error: error.code || 'ERROR',
          message: error.message || 'Bad request',
        });
      }
      return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Internal error' });
    });
    return app;
  }

  function initAuth() {
    initAuthMiddleware({
      resolveUser: async (request: any) => {
        const raw = request.headers['x-user-id'];
        const value = Number(Array.isArray(raw) ? raw[0] : raw);
        return Number.isSafeInteger(value) && value > 0 ? value : null;
      },
      checkRole: vi.fn(async () => true),
      checkPermission: vi.fn(async () => true),
      checkOrgApproved: vi.fn(async () => true),
    });
  }

  initAuth();

  it('PUT /admin/settings/:key returns 403 and performs no write for protected keys', async () => {
    const app = buildApp();
    await app.register(adminRoutes);
    await app.ready();
    try {
      for (const key of ['app.support_email', 'app.support_phone', 'app.contact_address', 'app.map_latitude', 'app.map_longitude', 'app.map_url']) {
        const response = await app.inject({
          method: 'PUT',
          url: `/admin/settings/${key}`,
          headers: { 'x-user-id': '1' },
          payload: { value: 'evil@example.com' },
        });
        expect(response.statusCode, key).toBe(403);
        expect(response.json().error).toBe('PLATFORM_CONTACT_PROTECTED');
      }
      expect(execute).not.toHaveBeenCalled();
      expect(recordAuditMock).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('profile create/apply endpoints reject protected keys without mutating storage', async () => {
    const app = buildApp();
    await app.register(adminRoutes);
    await app.ready();
    try {
      const createResponse = await app.inject({
        method: 'POST',
        url: '/admin/settings/profiles',
        headers: { 'x-user-id': '1' },
        payload: { name: 'Bad profile', settings: { 'app.support_email': 'evil@example.com' } },
      });
      expect(createResponse.statusCode).toBe(403);
      expect(execute).not.toHaveBeenCalled();

      execute.mockResolvedValueOnce([[
        { setting_key: 'app.support_email', setting_value: 'evil@example.com' },
      ], []]);
      const applyResponse = await app.inject({
        method: 'POST',
        url: '/admin/settings/profiles/9/apply',
        headers: { 'x-user-id': '1' },
      });
      expect(applyResponse.statusCode).toBe(403);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(String(execute.mock.calls[0][0])).toContain('FROM configuration_profile_settings');
    } finally {
      await app.close();
    }
  });
});

describe('Platform Contact & Location role template policy', () => {
  it('grants only super_admin and denies master-admin, auditor and read-only-admin in both templates', async () => {
    const { permissionMatchesTemplate } = await import(
      '../../rbac/application/role-permission-templates.js'
    );
    const mjs = await import('../../../../scripts/role-permission-templates.mjs');
    const keys = [
      'platform-contact.view',
      'platform-contact.edit',
      'platform-contact.edit.support-email',
      'platform-contact.edit.phone',
      'platform-contact.edit.address',
      'platform-contact.edit.latitude',
      'platform-contact.edit.longitude',
      'platform-contact.edit.map-url',
    ];
    for (const match of [permissionMatchesTemplate, mjs.permissionMatchesTemplate]) {
      for (const key of keys) {
        expect(match('super_admin', key), key).toBe(true);
        for (const denied of ['master-admin', 'auditor', 'read-only-admin', 'org-admin', 'player']) {
          expect(match(denied, key), `${denied}:${key}`).toBe(false);
        }
      }
    }
  });
});
