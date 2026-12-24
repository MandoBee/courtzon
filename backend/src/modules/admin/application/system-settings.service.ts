import { createModuleLogger } from '../../../shared/utils/logger.js';
import { buildPagination } from '../../../shared/utils/pagination.js';
import type { PoolConnection } from 'mysql2/promise';
import { systemSettingsRepository } from '../infrastructure/repositories/system-settings.repository.js';
import type { SettingRow } from '../infrastructure/repositories/system-settings.repository.js';
import { isPlatformContactKey } from '../../platform-contact/domain/platform-contact.js';

const log = createModuleLogger('system-settings');

function tryParseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

/**
 * Decode a stored `system_settings.value`.
 *
 * New writes are valid JSON for every type (strings are JSON string literals).
 * Legacy rows may still carry raw unquoted strings (migration 019), so string
 * types unwrap JSON strings when present and otherwise pass the raw text
 * through unchanged. Numeric/boolean/json parsing preserves existing behavior.
 */
export function parseSettingValue(raw: string | null | undefined, valueType: string): unknown {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') {
    if (valueType === 'number' || valueType === 'decimal') return Number(raw);
    if (valueType === 'boolean') return Boolean(raw);
    return raw;
  }
  const text = raw;

  switch (valueType) {
    case 'number':
    case 'decimal': {
      const parsed = tryParseJson(text);
      if (parsed.ok && (typeof parsed.value === 'number' || typeof parsed.value === 'string')) {
        const numeric = Number(parsed.value);
        if (!Number.isNaN(numeric)) return numeric;
      }
      return Number(text);
    }
    case 'boolean': {
      if (text === 'true' || text === '1') return true;
      if (text === 'false' || text === '0') return false;
      const parsed = tryParseJson(text);
      return parsed.ok ? Boolean(parsed.value) : false;
    }
    case 'json': {
      const parsed = tryParseJson(text);
      return parsed.ok ? parsed.value : text;
    }
    case 'string':
    case 'text':
    case 'select':
    case 'enum':
    default: {
      const parsed = tryParseJson(text);
      if (parsed.ok && typeof parsed.value === 'string') return parsed.value;
      return text;
    }
  }
}

/**
 * Encode a value for `system_settings.value` (which enforces
 * `CHECK (json_valid(value))`). String-like types are stored as JSON string
 * literals; legacy raw strings are still handled by `parseSettingValue`.
 */
export function serializeSettingValue(value: unknown, valueType: string): string {
  switch (valueType) {
    case 'number':
    case 'decimal': {
      if (value === null || value === undefined || value === '') return 'null';
      return String(value);
    }
    case 'boolean':
      return value ? 'true' : 'false';
    case 'json':
      if (value === null || value === undefined) return 'null';
      return typeof value === 'string' ? value : JSON.stringify(value);
    case 'string':
    case 'text':
    case 'select':
    case 'enum':
    default:
      return JSON.stringify(value === null || value === undefined ? '' : String(value));
  }
}

function protectedSettingError(key: string): Error {
  return Object.assign(
    new Error(`Setting "${key}" is protected and can only be modified through the Platform Contact & Location API`),
    {
      statusCode: 403,
      errorCode: 'PLATFORM_CONTACT_PROTECTED',
      code: 'PLATFORM_CONTACT_PROTECTED',
    },
  );
}

export class SystemSettingsService {
  async list(filters: {
    category?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: SettingRow[]; pagination: { page: number; limit: number; total: number } }> {
    const pag = buildPagination(filters.page, filters.limit);
    const { rows, total } = await systemSettingsRepository.listSettings(
      { category: filters.category, search: filters.search },
      pag,
    );

    const data = (rows as any[]).map((r) => ({
      ...r,
      value: parseSettingValue(r.value, r.value_type),
    })) as SettingRow[];

    return { data, pagination: { page: pag.page, limit: pag.limit, total } };
  }

  async getByKey(key: string, connection?: PoolConnection): Promise<SettingRow | null> {
    const row = await systemSettingsRepository.findByKey(key, connection);
    if (!row) return null;
    row.value = parseSettingValue(row.value as string | null, row.value_type);
    return row;
  }

  async getByKeys(keys: readonly string[], connection?: PoolConnection): Promise<Record<string, SettingRow>> {
    const rows = await systemSettingsRepository.findByKeys(keys, connection);
    const result: Record<string, SettingRow> = {};
    for (const row of rows) {
      result[row.key] = {
        ...row,
        value: parseSettingValue(row.value as string | null, row.value_type),
      };
    }
    return result;
  }

  /**
   * Canonical typed read for a numeric system setting. Returns the stored value
   * coerced to a non-negative integer, or `fallback` when the setting row is
   * absent or holds an invalid value. This is the single read path business
   * logic should use for configuration that is admin-controllable.
   */
  async getInt(key: string, fallback: number): Promise<number> {
    const row = await this.getByKey(key);
    if (!row || row.value === null || row.value === undefined || row.value === '') return fallback;
    const num = Math.floor(Number(row.value));
    if (!Number.isFinite(num) || num < 0) return fallback;
    return num;
  }

  private async persistUpdate(
    key: string,
    existing: SettingRow,
    value: unknown,
    userId: number,
    platformContact: boolean,
    options?: { connection?: PoolConnection; emitEvent?: boolean },
  ): Promise<SettingRow> {
    const serialized = serializeSettingValue(value, existing.value_type);
    const oldValue = existing.value;

    if (platformContact) {
      await systemSettingsRepository.updatePlatformContactSettingValue(
        serialized,
        userId,
        key,
        options?.connection,
      );
    } else {
      await systemSettingsRepository.updateSettingValue(
        serialized,
        userId,
        key,
        options?.connection,
      );
    }

    await systemSettingsRepository.insertHistory(
      key,
      oldValue !== null && oldValue !== undefined ? String(oldValue) : null,
      serialized,
      userId,
      options?.connection,
    );

    // Emit setting change event for realtime + notifications (best-effort;
    // transactional callers defer event publication until after commit).
    if (options?.emitEvent !== false) {
      try {
        const { eventBusV2 } = await import('../../../shared/event-bus/index.js');
        eventBusV2.emit('setting:updated' as any, { key, oldValue: String(oldValue || ''), newValue: serialized, changedBy: userId });
      } catch {}
    }

    const updated = await this.getByKey(key, options?.connection);
    return updated!;
  }

  async update(key: string, value: unknown, userId: number): Promise<SettingRow> {
    if (isPlatformContactKey(key)) {
      throw protectedSettingError(key);
    }
    const existing = await this.getByKey(key);
    if (!existing) {
      throw Object.assign(new Error(`Setting "${key}" not found`), { statusCode: 404 });
    }
    return this.persistUpdate(key, existing, value, userId, false);
  }

  /**
   * Dedicated writer for the six protected Platform Contact & Location keys.
   * Callers must also enforce the Super Admin-only API guard.
   */
  async updatePlatformContact(
    key: string,
    value: unknown,
    userId: number,
    options?: { connection?: PoolConnection; emitEvent?: boolean },
  ): Promise<SettingRow> {
    if (!isPlatformContactKey(key)) {
      throw Object.assign(
        new Error(`Setting "${key}" is not a Platform Contact & Location setting`),
        {
          statusCode: 403,
          errorCode: 'PLATFORM_CONTACT_KEY_INVALID',
          code: 'PLATFORM_CONTACT_KEY_INVALID',
        },
      );
    }
    const existing = await this.getByKey(key, options?.connection);
    if (!existing) {
      throw Object.assign(new Error(`Setting "${key}" not found`), { statusCode: 404 });
    }
    return this.persistUpdate(key, existing, value, userId, true, options);
  }

  // ── Configuration Profiles ──
  async listProfiles() {
    const { profiles: rows, settings: sRows } = await systemSettingsRepository.listProfiles();
    const settingsMap: Record<number, any[]> = {};
    for (const s of sRows as any[]) {
      if (!settingsMap[s.profile_id]) settingsMap[s.profile_id] = [];
      settingsMap[s.profile_id].push({ key: s.setting_key, value: s.setting_value });
    }
    return rows.map((r: any) => ({ ...r, settings: settingsMap[r.id] || [] }));
  }

  async createProfile(data: { name: string; description?: string; category?: string; scope?: string; settings?: Record<string, string>; userId: number }) {
    if (data.settings) {
      const protectedKey = Object.keys(data.settings).find((key) => isPlatformContactKey(key));
      if (protectedKey) throw protectedSettingError(protectedKey);
    }
    const id = await systemSettingsRepository.insertProfile(
      data.name,
      data.description || null,
      data.category || 'general',
      data.scope || 'global',
      data.userId,
    );
    if (data.settings) {
      for (const [key, value] of Object.entries(data.settings)) {
        await systemSettingsRepository.insertProfileSetting(id, key, value);
      }
    }
    return { id, name: data.name };
  }

  async applyProfile(profileId: number, userId: number) {
    const sRows = await systemSettingsRepository.findProfileSettings(profileId);
    const protectedRow = (sRows as any[]).find((s) => isPlatformContactKey(s.setting_key));
    if (protectedRow) throw protectedSettingError(protectedRow.setting_key);
    for (const s of sRows as any[]) {
      await systemSettingsRepository.updateSettingValue(s.setting_value, userId, s.setting_key);
    }
    return { applied: sRows.length };
  }

  async deleteProfile(profileId: number) {
    await systemSettingsRepository.deleteProfile(profileId);
  }

  async archiveProfile(profileId: number) {
    await systemSettingsRepository.archiveProfile(profileId);
  }

  async getHistory(page: number = 1, limit: number = 50): Promise<{ data: any[]; total: number }> {
    const offset = (page - 1) * limit;
    const countRows = await systemSettingsRepository.countHistory();
    const rows = await systemSettingsRepository.listHistory(limit, offset);
    return { data: rows, total: Number(countRows[0].total) };
  }

  async getCategories(): Promise<string[]> {
    const rows = await systemSettingsRepository.listCategories();
    return rows.map((r: any) => r.category as string);
  }

  async getMetadata(): Promise<{ categories: string[]; scopes: string[]; valueTypes: string[]; settings: SettingRow[] }> {
    const meta = await systemSettingsRepository.getMetadataRows();
    return {
      categories: meta.categories.map((r: any) => r.cat),
      scopes: meta.scopes.map((r: any) => r.sc),
      valueTypes: meta.types.map((r: any) => r.vt),
      settings: meta.settings.map((r: any) => ({ ...r, value: parseSettingValue(r.value, r.value_type || 'string') })),
    };
  }

  async getPublic(): Promise<Record<string, unknown>> {
    const rows = await systemSettingsRepository.findPublicSettings();
    const map: Record<string, unknown> = {};
    for (const row of rows) {
      map[row.key as string] = parseSettingValue(row.value as string | null, row.value_type as string);
    }
    return map;
  }
}

export const systemSettingsService = new SystemSettingsService();
