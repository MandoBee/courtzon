import { createModuleLogger } from '../../../shared/utils/logger.js';
import { buildPagination } from '../../../shared/utils/pagination.js';
import { systemSettingsRepository } from '../infrastructure/repositories/system-settings.repository.js';
import type { SettingRow } from '../infrastructure/repositories/system-settings.repository.js';

const log = createModuleLogger('system-settings');

function parseValue(raw: string | null, valueType: string): unknown {
  if (raw === null || raw === undefined) return null;
  try {
    switch (valueType) {
      case 'number':
      case 'decimal': return Number(raw);
      case 'boolean': return raw === 'true' || raw === '1';
      case 'json': return JSON.parse(raw);
      case 'enum':
      case 'text':
      default: return raw;
    }
  } catch {
    return raw;
  }
}

function serializeValue(value: unknown, valueType: string): string {
  if (value === null || value === undefined) return '';
  switch (valueType) {
    case 'number':
    case 'decimal': return String(value);
    case 'boolean': return value ? 'true' : 'false';
    case 'json': return typeof value === 'string' ? value : JSON.stringify(value);
    default: return String(value);
  }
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
      value: parseValue(r.value, r.value_type),
    })) as SettingRow[];

    return { data, pagination: { page: pag.page, limit: pag.limit, total } };
  }

  async getByKey(key: string): Promise<SettingRow | null> {
    const row = await systemSettingsRepository.findByKey(key);
    if (!row) return null;
    row.value = parseValue(row.value as string | null, row.value_type);
    return row;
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

  async update(key: string, value: unknown, userId: number): Promise<SettingRow> {
    const existing = await this.getByKey(key);
    if (!existing) {
      throw Object.assign(new Error(`Setting "${key}" not found`), { statusCode: 404 });
    }

    const serialized = serializeValue(value, existing.value_type);
    const oldValue = existing.value;

    await systemSettingsRepository.updateSettingValue(serialized, userId, key);

    await systemSettingsRepository.insertHistory(
      key,
      oldValue !== null && oldValue !== undefined ? String(oldValue) : null,
      serialized,
      userId,
    );

    // Emit setting change event for realtime + notifications
    try {
      const { eventBusV2 } = await import('../../../shared/event-bus/index.js');
      eventBusV2.emit('setting:updated' as any, { key, oldValue: String(oldValue || ''), newValue: serialized, changedBy: userId });
    } catch {}

    const updated = await this.getByKey(key);
    return updated!;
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
      settings: meta.settings.map((r: any) => ({ ...r, value: parseValue(r.value, r.value_type || 'string') })),
    };
  }

  async getPublic(): Promise<Record<string, unknown>> {
    const rows = await systemSettingsRepository.findPublicSettings();
    const map: Record<string, unknown> = {};
    for (const row of rows) {
      map[row.key as string] = parseValue(row.value as string | null, row.value_type as string);
    }
    return map;
  }
}

export const systemSettingsService = new SystemSettingsService();
