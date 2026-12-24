import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  execute: vi.fn(),
  acquireConnection: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: db.execute, query: db.execute }),
  acquireConnection: db.acquireConnection,
}));

const orgAccess = vi.hoisted(() => ({
  hasGlobalPermission: vi.fn(),
}));
vi.mock('../../../shared/middleware/org-access.js', () => orgAccess);

const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: audit.recordAudit }));

const events = vi.hoisted(() => ({ emit: vi.fn(), on: vi.fn() }));
vi.mock('../../../shared/event-bus/index.js', () => ({ eventBusV2: events }));

import { PlatformContactService } from '../application/platform-contact.service.js';
import { SystemSettingsService } from '../../admin/application/system-settings.service.js';
import {
  PLATFORM_CONTACT_FIELD_PERMISSIONS,
  PLATFORM_CONTACT_KEY_LIST,
  type PlatformContact,
} from '../domain/platform-contact.js';
import type { SettingRow } from '../../admin/infrastructure/repositories/system-settings.repository.js';

function settingRow(
  key: string,
  value: string,
  overrides: Partial<SettingRow> = {},
): SettingRow {
  return {
    id: 1,
    category: 'contact',
    key,
    value,
    value_type: 'string',
    description: null,
    display_name: null,
    unit: null,
    min_value: null,
    max_value: null,
    allowed_values: null,
    placeholder: null,
    help_text: null,
    sort_order: 10,
    is_visible: 1,
    is_required: 0,
    is_public: 1,
    is_editable: 1,
    scope: 'global',
    restart_policy: null,
    feature_flag: null,
    setting_version: 1,
    validation_rules: null,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    created_by: null,
    updated_by: null,
    ...overrides,
  };
}

function contactRows(overrides: Record<string, Partial<SettingRow>> = {}): Record<string, SettingRow> {
  const base: Record<string, SettingRow> = {
    'app.support_email': settingRow('app.support_email', 'support@example.com'),
    'app.support_phone': settingRow('app.support_phone', ''),
    'app.contact_address': settingRow('app.contact_address', ''),
    'app.map_latitude': settingRow('app.map_latitude', ''),
    'app.map_longitude': settingRow('app.map_longitude', ''),
    'app.map_url': settingRow('app.map_url', ''),
  };
  for (const [key, patch] of Object.entries(overrides)) {
    if (patch === undefined) {
      delete base[key];
    } else {
      base[key] = { ...(base[key] ?? settingRow(key, '')), ...patch };
    }
  }
  return base;
}

function makeFakeConnection() {
  const conn = {
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(),
  };
  return conn;
}

function makeService(initialRows: Record<string, SettingRow>) {
  const rows = { ...initialRows };
  const getByKeys = vi.fn(async (keys: readonly string[], _connection?: unknown) => {
    const result: Record<string, SettingRow> = {};
    for (const key of keys) {
      if (rows[key]) result[key] = { ...rows[key] };
    }
    return result;
  });
  const updatePlatformContact = vi.fn(
    async (key: string, value: string, userId: number, options?: unknown) => {
      rows[key] = { ...rows[key], value, updated_by: userId };
      return rows[key];
    },
  );
  const service = new PlatformContactService({
    getByKeys,
    updatePlatformContact,
  } as any);
  return { service, getByKeys, updatePlatformContact, rows };
}

const validInput = {
  supportEmail: 'support@example.com',
  supportPhone: '',
  address: '',
  latitude: '',
  longitude: '',
  mapUrl: '',
};

beforeEach(() => {
  vi.clearAllMocks();
  db.execute.mockReset();
  db.acquireConnection.mockReset();
  db.acquireConnection.mockImplementation(async () => makeFakeConnection());
  orgAccess.hasGlobalPermission.mockReset();
  orgAccess.hasGlobalPermission.mockResolvedValue(true);
  audit.recordAudit.mockReset();
  audit.recordAudit.mockResolvedValue(undefined);
  events.emit.mockReset();
  events.emit.mockResolvedValue(undefined);
  events.on.mockReset();
});

describe('PlatformContactService', () => {
  it('reads the six canonical settings for the Super Admin endpoint', async () => {
    const { service, getByKeys } = makeService(
      contactRows({
        'app.support_phone': { value: '+20 100 000 0000' },
        'app.contact_address': { value: '123 Example Street, Cairo' },
        'app.map_latitude': { value: '30.0444' },
        'app.map_longitude': { value: '31.2357' },
        'app.map_url': { value: 'https://maps.example.test/place' },
      }),
    );

    await expect(service.getAdminContact()).resolves.toEqual({
      supportEmail: 'support@example.com',
      supportPhone: '+20 100 000 0000',
      address: '123 Example Street, Cairo',
      latitude: '30.0444',
      longitude: '31.2357',
      mapUrl: 'https://maps.example.test/place',
    });
    expect(getByKeys).toHaveBeenCalledWith(PLATFORM_CONTACT_KEY_LIST);
  });

  it('public projection returns only the explicit allowlist and only global+public rows', async () => {
    const rows = contactRows({
      'app.support_phone': { value: '+20 100 000 0000', is_public: 1, scope: 'global' },
      'app.contact_address': { value: 'Hidden address', is_public: 0, scope: 'global' },
      'app.map_url': { value: 'https://maps.example.test/private', is_public: 1, scope: 'platform' },
    });
    rows['internal.secret'] = settingRow('internal.secret', 'do-not-expose');
    const { service } = makeService(rows);

    const result = await service.getPublicContact();

    expect(result).toEqual({
      supportEmail: 'support@example.com',
      supportPhone: '+20 100 000 0000',
      address: '',
      latitude: '',
      longitude: '',
      mapUrl: '',
    });
    expect(Object.keys(result).sort()).toEqual(
      ['address', 'latitude', 'longitude', 'mapUrl', 'supportEmail', 'supportPhone'].sort(),
    );
    expect(JSON.stringify(result)).not.toContain('internal.secret');
    expect(JSON.stringify(result)).not.toContain('Hidden address');
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('updates only changed keys inside one transaction and emits events only after commit', async () => {
    const initial = contactRows({
      'app.support_phone': { value: '' },
      'app.contact_address': { value: 'Old address' },
    });
    const { service, updatePlatformContact } = makeService(initial);
    const conn = makeFakeConnection();
    db.acquireConnection.mockResolvedValueOnce(conn);
    const order: string[] = [];
    conn.beginTransaction.mockImplementation(async () => { order.push('begin'); });
    conn.commit.mockImplementation(async () => { order.push('commit'); });
    conn.rollback.mockImplementation(async () => { order.push('rollback'); });
    events.emit.mockImplementation(async (name: string, payload: any) => {
      order.push(`emit:${name}:${payload.key}`);
    });

    const result = await service.updateContact(
      {
        supportEmail: 'support@example.com',
        supportPhone: '+20 100 000 0000',
        address: 'Old address',
        latitude: '30.0444',
        longitude: '31.2357',
        mapUrl: 'https://maps.example.test/place',
      },
      42,
      { ipAddress: '127.0.0.1', userAgent: 'audit-test' },
    );

    expect(result.before).toEqual({
      supportEmail: 'support@example.com',
      supportPhone: '',
      address: 'Old address',
      latitude: '',
      longitude: '',
      mapUrl: '',
    });
    expect(result.after).toEqual({
      supportEmail: 'support@example.com',
      supportPhone: '+20 100 000 0000',
      address: 'Old address',
      latitude: '30.0444',
      longitude: '31.2357',
      mapUrl: 'https://maps.example.test/place',
    });
    expect(result.changedKeys).toEqual([
      'app.support_phone',
      'app.map_latitude',
      'app.map_longitude',
      'app.map_url',
    ]);
    expect(updatePlatformContact).toHaveBeenCalledTimes(4);
    expect(updatePlatformContact).toHaveBeenNthCalledWith(
      1,
      'app.support_phone',
      '+20 100 000 0000',
      42,
      { connection: conn, emitEvent: false },
    );
    expect(updatePlatformContact).toHaveBeenNthCalledWith(
      4,
      'app.map_url',
      'https://maps.example.test/place',
      42,
      { connection: conn, emitEvent: false },
    );
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 42,
        action: 'PLATFORM_CONTACT.UPDATE',
        entityType: 'platform_contact_settings',
        entityId: 'global',
        beforeState: { values: result.before },
        afterState: { changedKeys: result.changedKeys, values: result.after },
        ipAddress: '127.0.0.1',
        userAgent: 'audit-test',
      }),
      conn,
    );
    expect(events.emit).toHaveBeenCalledTimes(4);
    expect(events.emit).toHaveBeenCalledWith('setting:updated', {
      key: 'app.support_phone',
      oldValue: '',
      newValue: '"+20 100 000 0000"',
      changedBy: 42,
    });
    expect(order).toEqual([
      'begin',
      'commit',
      'emit:setting:updated:app.support_phone',
      'emit:setting:updated:app.map_latitude',
      'emit:setting:updated:app.map_longitude',
      'emit:setting:updated:app.map_url',
    ]);
  });

  it('accepts unchanged payload without writes, history, audit, or events', async () => {
    const { service, updatePlatformContact } = makeService(contactRows());
    const conn = makeFakeConnection();
    db.acquireConnection.mockResolvedValueOnce(conn);

    const result = await service.updateContact(validInput, 7);

    expect(updatePlatformContact).not.toHaveBeenCalled();
    expect(result.changedKeys).toEqual([]);
    expect(result.before).toEqual(result.after);
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
  });

  it('fails before writing when any canonical row is missing', async () => {
    const { service, updatePlatformContact } = makeService(
      contactRows({ 'app.map_url': undefined as any }),
    );
    const conn = makeFakeConnection();
    db.acquireConnection.mockResolvedValueOnce(conn);

    await expect(service.updateContact(validInput, 1)).rejects.toMatchObject({
      statusCode: 500,
      errorCode: 'PLATFORM_CONTACT_NOT_INITIALIZED',
      message: 'Platform contact settings are not initialized',
    });
    expect(updatePlatformContact).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rolls back and emits no events when a later setting write fails', async () => {
    const { service, updatePlatformContact } = makeService(contactRows());
    const conn = makeFakeConnection();
    db.acquireConnection.mockResolvedValueOnce(conn);
    updatePlatformContact.mockImplementationOnce(async (key: string, value: string, userId: number) => {
      return { key, value, updated_by: userId } as any;
    });
    updatePlatformContact.mockImplementationOnce(async () => {
      throw new Error('second setting write failed');
    });

    await expect(
      service.updateContact(
        { ...validInput, supportPhone: '+20 100 000 0000', address: '123 Example Street' },
        9,
      ),
    ).rejects.toThrow('second setting write failed');

    expect(updatePlatformContact).toHaveBeenCalledTimes(2);
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rolls back and emits no events when the main audit record fails', async () => {
    const { service, updatePlatformContact } = makeService(contactRows());
    const conn = makeFakeConnection();
    db.acquireConnection.mockResolvedValueOnce(conn);
    audit.recordAudit.mockRejectedValueOnce(new Error('audit insert failed'));

    await expect(
      service.updateContact({ ...validInput, supportPhone: '+20 100 000 0000' }, 9),
    ).rejects.toThrow('audit insert failed');

    expect(updatePlatformContact).toHaveBeenCalledTimes(1);
    expect(audit.recordAudit).toHaveBeenCalledWith(expect.any(Object), conn);
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rejects changing any field when the caller lacks that field-specific permission', async () => {
    const fieldCases: Array<{
      field: keyof PlatformContact;
      value: string;
      permission: string;
    }> = [
      {
        field: 'supportEmail',
        value: 'support+changed@example.com',
        permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.supportEmail,
      },
      {
        field: 'supportPhone',
        value: '+20 100 000 0001',
        permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.supportPhone,
      },
      {
        field: 'address',
        value: '456 New Address',
        permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.address,
      },
      {
        field: 'latitude',
        value: '30.0444',
        permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.latitude,
      },
      {
        field: 'longitude',
        value: '31.2357',
        permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.longitude,
      },
      {
        field: 'mapUrl',
        value: 'https://maps.example.test/new',
        permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.mapUrl,
      },
    ];

    for (const { field, value, permission } of fieldCases) {
      orgAccess.hasGlobalPermission.mockReset();
      orgAccess.hasGlobalPermission.mockResolvedValue(false);
      const { service, updatePlatformContact } = makeService(contactRows());
      const conn = makeFakeConnection();
      db.acquireConnection.mockResolvedValueOnce(conn);
      const input = { ...validInput };
      (input as any)[field] = value;

      await expect(service.updateContact(input, 42)).rejects.toMatchObject({
        statusCode: 403,
        errorCode: 'PLATFORM_CONTACT_FIELD_FORBIDDEN',
        field,
        permission,
      });

      expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(42, permission);
      expect(updatePlatformContact).not.toHaveBeenCalled();
      expect(conn.rollback).toHaveBeenCalledTimes(1);
      expect(conn.commit).not.toHaveBeenCalled();
      expect(audit.recordAudit).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    }
  });
});

describe('PlatformContactService transactional persistence with SystemSettingsService', () => {
  const initialEncoded: Record<string, string> = {
    'app.support_email': '"support@example.com"',
    'app.support_phone': '""',
    'app.contact_address': '""',
    'app.map_latitude': '""',
    'app.map_longitude': '""',
    'app.map_url': '""',
  };

  function makeTransactionalDb(options?: {
    failUpdateOnKey?: string;
    failHistory?: boolean;
    order?: string[];
  }) {
    let committed = new Map(Object.entries(initialEncoded));
    let working = new Map(committed);
    const historyRows: string[] = [];
    const execute = vi.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('SELECT * FROM system_settings WHERE `key` IN (')) {
        const keys = params as string[];
        const rows = keys
          .filter((key) => working.has(key))
          .map((key) => ({
            key,
            value: working.get(key),
            value_type: 'string',
            scope: 'global',
            is_public: 1,
          }));
        return [rows, []];
      }
      if (sql.includes('SELECT * FROM system_settings WHERE `key` = ? LIMIT 1')) {
        const key = params[0];
        const row = working.has(key)
          ? [{ key, value: working.get(key), value_type: 'string', scope: 'global', is_public: 1 }]
          : [];
        return [row, []];
      }
      if (sql.includes('UPDATE system_settings SET value = ?')) {
        const [value, , key] = params;
        if (options?.failUpdateOnKey === key) {
          throw new Error('setting write failure');
        }
        working.set(key, value);
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('INSERT INTO application_settings_history')) {
        if (options?.failHistory) throw new Error('history insert failure');
        historyRows.push(String(params[0]));
        return [{ insertId: historyRows.length }, []];
      }
      return [[], []];
    });
    const conn = {
      execute,
      beginTransaction: vi.fn(async () => {
        options?.order?.push('begin');
        working = new Map(committed);
      }),
      commit: vi.fn(async () => {
        options?.order?.push('commit');
        committed = new Map(working);
      }),
      rollback: vi.fn(async () => {
        options?.order?.push('rollback');
        working = new Map(committed);
      }),
      release: vi.fn(),
    };
    return {
      conn,
      execute,
      historyRows,
      committedValues: () => Object.fromEntries(committed),
    };
  }

  it('commits all changed settings, history rows and strict audit together, then emits events', async () => {
    const order: string[] = [];
    const tx = makeTransactionalDb({ order });
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    events.emit.mockImplementation(async (_name: string, payload: any) => {
      order.push(`emit:${payload.key}`);
    });
    const service = new PlatformContactService(new SystemSettingsService());

    const result = await service.updateContact(
      {
        ...validInput,
        supportPhone: '+20 100 000 0000',
        address: '123 Example Street',
      },
      42,
      { ipAddress: '127.0.0.1' },
    );

    expect(result.changedKeys).toEqual(['app.support_phone', 'app.contact_address']);
    expect(tx.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(tx.conn.commit).toHaveBeenCalledTimes(1);
    expect(tx.conn.rollback).not.toHaveBeenCalled();
    expect(tx.committedValues()).toMatchObject({
      'app.support_email': '"support@example.com"',
      'app.support_phone': '"+20 100 000 0000"',
      'app.contact_address': '"123 Example Street"',
      'app.map_latitude': '""',
      'app.map_longitude': '""',
      'app.map_url': '""',
    });
    expect(tx.historyRows.sort()).toEqual(['app.contact_address', 'app.support_phone']);
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PLATFORM_CONTACT.UPDATE',
        afterState: expect.objectContaining({
          changedKeys: ['app.support_phone', 'app.contact_address'],
        }),
      }),
      tx.conn,
    );
    expect(events.emit).toHaveBeenCalledTimes(2);
    expect(order).toEqual([
      'begin',
      'commit',
      'emit:app.support_phone',
      'emit:app.contact_address',
    ]);
    expect(tx.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE system_settings SET value = ?'))).toBe(true);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('rolls back earlier writes and history when a later setting UPDATE fails', async () => {
    const tx = makeTransactionalDb({ failUpdateOnKey: 'app.contact_address' });
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    const service = new PlatformContactService(new SystemSettingsService());

    await expect(
      service.updateContact(
        { ...validInput, supportPhone: '+20 100 000 0000', address: '123 Example Street' },
        42,
      ),
    ).rejects.toThrow('setting write failure');

    expect(tx.conn.rollback).toHaveBeenCalledTimes(1);
    expect(tx.conn.commit).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual(initialEncoded);
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rolls back the settings write when inserting history fails', async () => {
    const tx = makeTransactionalDb({ failHistory: true });
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    const service = new PlatformContactService(new SystemSettingsService());

    await expect(
      service.updateContact({ ...validInput, supportPhone: '+20 100 000 0000' }, 42),
    ).rejects.toThrow('history insert failure');

    expect(tx.conn.rollback).toHaveBeenCalledTimes(1);
    expect(tx.conn.commit).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual(initialEncoded);
    expect(tx.historyRows).toEqual([]);
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rolls back settings and history when strict audit insertion fails', async () => {
    const tx = makeTransactionalDb();
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    audit.recordAudit.mockRejectedValueOnce(new Error('audit insert failure'));
    const service = new PlatformContactService(new SystemSettingsService());

    await expect(
      service.updateContact({ ...validInput, supportPhone: '+20 100 000 0000' }, 42),
    ).rejects.toThrow('audit insert failure');

    expect(audit.recordAudit).toHaveBeenCalledWith(expect.any(Object), tx.conn);
    expect(tx.conn.rollback).toHaveBeenCalledTimes(1);
    expect(tx.conn.commit).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual(initialEncoded);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('performs no writes, history, audit or events for a no-op update', async () => {
    const tx = makeTransactionalDb();
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    const service = new PlatformContactService(new SystemSettingsService());

    const result = await service.updateContact(validInput, 42);

    expect(result.changedKeys).toEqual([]);
    expect(tx.conn.commit).toHaveBeenCalledTimes(1);
    expect(tx.conn.rollback).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual(initialEncoded);
    expect(tx.historyRows).toEqual([]);
    expect(tx.execute.mock.calls.some(([sql]) => /UPDATE|INSERT INTO application_settings_history/.test(String(sql)))).toBe(false);
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('allows all six field updates when the caller has all required field permissions', async () => {
    const order: string[] = [];
    const tx = makeTransactionalDb({ order });
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    orgAccess.hasGlobalPermission.mockImplementation(async (_id: number, key: string) =>
      Object.values(PLATFORM_CONTACT_FIELD_PERMISSIONS).includes(key),
    );
    events.emit.mockImplementation(async (_name: string, payload: any) => {
      order.push(`emit:${payload.key}`);
    });
    const service = new PlatformContactService(new SystemSettingsService());
    const updatedInput = {
      supportEmail: 'support+new@example.com',
      supportPhone: '+20 100 000 0001',
      address: '456 New Street',
      latitude: '30.0444',
      longitude: '31.2357',
      mapUrl: 'https://maps.example.test/new',
    };

    const result = await service.updateContact(updatedInput, 42, { ipAddress: '127.0.0.1' });

    expect(result.changedKeys).toEqual(PLATFORM_CONTACT_KEY_LIST);
    expect(orgAccess.hasGlobalPermission).toHaveBeenCalledTimes(6);
    for (const permission of Object.values(PLATFORM_CONTACT_FIELD_PERMISSIONS)) {
      expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(42, permission);
    }
    expect(tx.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(tx.conn.commit).toHaveBeenCalledTimes(1);
    expect(tx.conn.rollback).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual({
      'app.support_email': JSON.stringify(updatedInput.supportEmail),
      'app.support_phone': JSON.stringify(updatedInput.supportPhone),
      'app.contact_address': JSON.stringify(updatedInput.address),
      'app.map_latitude': JSON.stringify(updatedInput.latitude),
      'app.map_longitude': JSON.stringify(updatedInput.longitude),
      'app.map_url': JSON.stringify(updatedInput.mapUrl),
    });
    expect(tx.historyRows.sort()).toEqual([...PLATFORM_CONTACT_KEY_LIST].sort());
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PLATFORM_CONTACT.UPDATE',
        afterState: expect.objectContaining({ changedKeys: [...PLATFORM_CONTACT_KEY_LIST] }),
      }),
      tx.conn,
    );
    expect(events.emit).toHaveBeenCalledTimes(6);
    expect(order).toEqual([
      'begin',
      'commit',
      ...PLATFORM_CONTACT_KEY_LIST.map((key) => `emit:${key}`),
    ]);
  });

  it('allows a single authorized field change and writes only that field', async () => {
    const order: string[] = [];
    const tx = makeTransactionalDb({ order });
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    orgAccess.hasGlobalPermission.mockImplementation(async (_id: number, key: string) =>
      key === PLATFORM_CONTACT_FIELD_PERMISSIONS.supportPhone,
    );
    events.emit.mockImplementation(async (_name: string, payload: any) => {
      order.push(`emit:${payload.key}`);
    });
    const service = new PlatformContactService(new SystemSettingsService());

    const result = await service.updateContact(
      { ...validInput, supportPhone: '+20 100 000 0001' },
      42,
    );

    expect(result.changedKeys).toEqual(['app.support_phone']);
    expect(orgAccess.hasGlobalPermission).toHaveBeenCalledTimes(1);
    expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(
      42,
      PLATFORM_CONTACT_FIELD_PERMISSIONS.supportPhone,
    );
    expect(tx.conn.commit).toHaveBeenCalledTimes(1);
    expect(tx.conn.rollback).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual({
      ...initialEncoded,
      'app.support_phone': JSON.stringify('+20 100 000 0001'),
    });
    expect(tx.historyRows).toEqual(['app.support_phone']);
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PLATFORM_CONTACT.UPDATE',
        afterState: expect.objectContaining({ changedKeys: ['app.support_phone'] }),
      }),
      tx.conn,
    );
    expect(events.emit).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['begin', 'commit', 'emit:app.support_phone']);
  });

  it('rejects a mixed authorized/unauthorized request entirely without any write, history, audit, or events', async () => {
    const tx = makeTransactionalDb();
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    orgAccess.hasGlobalPermission.mockImplementation(async (_id: number, key: string) =>
      key === PLATFORM_CONTACT_FIELD_PERMISSIONS.supportPhone,
    );
    const service = new PlatformContactService(new SystemSettingsService());

    await expect(
      service.updateContact(
        {
          ...validInput,
          supportPhone: '+20 100 000 0001',
          address: 'Unauthorized Address',
        },
        42,
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      errorCode: 'PLATFORM_CONTACT_FIELD_FORBIDDEN',
      field: 'address',
      permission: PLATFORM_CONTACT_FIELD_PERMISSIONS.address,
    });

    expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(
      42,
      PLATFORM_CONTACT_FIELD_PERMISSIONS.supportPhone,
    );
    expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(
      42,
      PLATFORM_CONTACT_FIELD_PERMISSIONS.address,
    );
    expect(tx.conn.rollback).toHaveBeenCalledTimes(1);
    expect(tx.conn.commit).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual(initialEncoded);
    expect(tx.historyRows).toEqual([]);
    expect(tx.execute.mock.calls.some(([sql]) => /UPDATE|INSERT INTO application_settings_history/.test(String(sql)))).toBe(false);
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('does not require field-specific permissions for a no-op update', async () => {
    const tx = makeTransactionalDb();
    db.acquireConnection.mockResolvedValueOnce(tx.conn);
    orgAccess.hasGlobalPermission.mockResolvedValue(false);
    const service = new PlatformContactService(new SystemSettingsService());

    const result = await service.updateContact(validInput, 42);

    expect(result.changedKeys).toEqual([]);
    expect(orgAccess.hasGlobalPermission).not.toHaveBeenCalled();
    expect(tx.conn.commit).toHaveBeenCalledTimes(1);
    expect(tx.conn.rollback).not.toHaveBeenCalled();
    expect(tx.committedValues()).toEqual(initialEncoded);
    expect(tx.historyRows).toEqual([]);
    expect(tx.execute.mock.calls.some(([sql]) => /UPDATE|INSERT INTO application_settings_history/.test(String(sql)))).toBe(false);
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});
