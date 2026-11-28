// P7-03 Wave B — Module 26 (translations) application repository boundary.
// SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
// financial environment is accessed. These specs pin the moved locale SQL,
// grid/locales shaping, cache invalidation and error propagation.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  let rowsFor: Array<{ fragment: string; rows: any[] }> = [];
  let errorFor: string | null = null;

  const execute = vi.fn(async (...args: any[]) => {
    const sql = String(args[0]);
    calls.push({ sql, args });
    if (errorFor && sql.includes(errorFor)) throw new Error(`forced DB error: ${errorFor}`);
    const match = rowsFor.find((entry) => sql.includes(entry.fragment));
    return [match ? match.rows : [], []];
  });

  return {
    execute,
    calls,
    reset() {
      calls.length = 0;
      rowsFor = [];
      errorFor = null;
      execute.mockClear();
    },
    setRows(fragment: string, rows: any[]) {
      rowsFor.push({ fragment, rows });
    },
    setError(fragment: string) {
      errorFor = fragment;
    },
  };
});

const deps = vi.hoisted(() => ({
  listPaginated: vi.fn(),
  getValuesForKeys: vi.fn(),
  listDistinctLocales: vi.fn(),
  listAllKeys: vi.fn(),
  getDefaultsMap: vi.fn(),
  getValuesByLocale: vi.fn(),
  getById: vi.fn(),
  getByKeyAndLocale: vi.fn(),
  create: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  exportAll: vi.fn(),
  getRegistryHash: vi.fn(),
  upsertKey: vi.fn(),
  deprecateMissingKeys: vi.fn(),
  setRegistryHash: vi.fn(),
  listForLocalePack: vi.fn(),
  listModules: vi.fn(),
  listElementTypes: vi.fn(),
  getByKey: vi.fn(),
  localeHasAnyTranslation: vi.fn(),
  createLocalePack: vi.fn(),
  list: vi.fn(),
  recordAudit: vi.fn(),
  parseRegistry: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => ({ execute: db.execute }) }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: deps.recordAudit }));
vi.mock('../infrastructure/repositories/translations.repository.js', () => ({
  translationsRepository: {
    list: deps.list,
    getById: deps.getById,
    getByKeyAndLocale: deps.getByKeyAndLocale,
    create: deps.create,
    upsert: deps.upsert,
    getValuesForKeys: deps.getValuesForKeys,
    getValuesByLocale: deps.getValuesByLocale,
    createLocalePack: deps.createLocalePack,
    localeHasAnyTranslation: deps.localeHasAnyTranslation,
    listDistinctLocales: deps.listDistinctLocales,
    update: deps.update,
    delete: deps.delete,
    exportAll: deps.exportAll,
  },
}));
vi.mock('../infrastructure/translation-keys.repository.js', () => ({
  translationKeysRepository: {
    listPaginated: deps.listPaginated,
    getRegistryHash: deps.getRegistryHash,
    upsertKey: deps.upsertKey,
    deprecateMissingKeys: deps.deprecateMissingKeys,
    setRegistryHash: deps.setRegistryHash,
    listAllKeys: deps.listAllKeys,
    listForLocalePack: deps.listForLocalePack,
    getDefaultsMap: deps.getDefaultsMap,
    listModules: deps.listModules,
    listElementTypes: deps.listElementTypes,
    getByKey: deps.getByKey,
  },
}));
vi.mock('../infrastructure/translation-registry-parser.js', () => ({
  parseTranslationKeysRegistry: deps.parseRegistry,
}));

const GRID_LOCALES_SQL = `SELECT code FROM languages WHERE is_active = TRUE AND code != 'en' ORDER BY sort_order, code`;
const ACTIVE_LOCALES_SQL = `SELECT code FROM languages WHERE is_active = TRUE ORDER BY sort_order, code`;

type TranslationsService = typeof import('../application/translations.service.js')['translationsService'];
let service: TranslationsService;

beforeEach(async () => {
  db.reset();
  for (const mock of Object.values(deps)) mock.mockReset();
  deps.listPaginated.mockResolvedValue({ rows: [], total: 0, page: 1, limit: 10 });
  deps.getValuesForKeys.mockResolvedValue([]);
  deps.listDistinctLocales.mockResolvedValue([]);
  deps.getDefaultsMap.mockResolvedValue({ key: 'default' });
  deps.getValuesByLocale.mockResolvedValue({});
  deps.getById.mockResolvedValue({ id: 7, key: 'key', locale: 'fr', value: 'valeur' });
  deps.upsertKey.mockResolvedValue('updated');
  deps.deprecateMissingKeys.mockResolvedValue(0);
  deps.parseRegistry.mockReturnValue([
    { key: 'key', defaultValue: 'default', moduleSlug: 'common', elementType: 'button', elementLabel: 'Key' },
  ]);
  vi.resetModules();
  const module = await import('../application/translations.service.js');
  service = module.translationsService;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Module 26 — locale SQL moved into a named repository', () => {
  it('keeps the grid locale lookup SQL verbatim and shapes the grid per locale', async () => {
    db.setRows("code != 'en'", [{ code: 'fr' }, { code: 'ar' }]);
    deps.listPaginated.mockResolvedValue({
      rows: [{ key: 'hello', default_value: 'Hello', module_slug: 'common', element_type: 'button', element_label: 'Hello' }],
      total: 7,
      page: 2,
      limit: 3,
    });
    deps.getValuesForKeys.mockResolvedValue([
      { id: 11, key: 'hello', locale: 'ar', value: 'مرحبا' },
      { id: 12, key: 'hello', locale: 'zz', value: 'ignored' },
    ]);
    deps.listDistinctLocales.mockResolvedValue(['ar', 'en']);

    const result = await service.getGrid({ page: 2, limit: 3, search: 'hel' });

    expect(db.calls).toEqual([{ sql: GRID_LOCALES_SQL, args: [GRID_LOCALES_SQL] }]);
    expect(deps.listPaginated).toHaveBeenCalledWith({ page: 2, limit: 3, search: 'hel' });
    expect(deps.getValuesForKeys).toHaveBeenCalledWith(['hello'], ['fr', 'ar']);
    expect(result.locales).toEqual(['fr', 'ar']);
    expect(result.localesWithPacks).toEqual(['ar', 'en']);
    expect(result.data).toEqual([
      {
        key: 'hello',
        defaultValue: 'Hello',
        moduleSlug: 'common',
        elementType: 'button',
        elementLabel: 'Hello',
        translations: { fr: '', ar: 'مرحبا' },
        translationIds: { ar: 11 },
      },
    ]);
    expect(result.meta).toEqual({ page: 2, limit: 3, total: 7, totalPages: 3 });
  });

  it('keeps the locale-list SQL verbatim and returns codes including English', async () => {
    db.setRows('WHERE is_active = TRUE ORDER BY', [{ code: 'en' }, { code: 'ar' }]);

    await expect(service.listLocales()).resolves.toEqual(['en', 'ar']);
    expect(db.calls).toEqual([{ sql: ACTIVE_LOCALES_SQL, args: [ACTIVE_LOCALES_SQL] }]);
  });

  it('returns empty grid/locales without querying translation values when no keys exist', async () => {
    db.setRows("code != 'en'", []);
    const result = await service.getGrid({ page: 1, limit: 10 });

    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 10, total: 0, totalPages: 0 },
      locales: [],
      localesWithPacks: [],
    });
    expect(deps.getValuesForKeys).not.toHaveBeenCalled();

    db.setRows('WHERE is_active = TRUE ORDER BY', []);
    await expect(service.listLocales()).resolves.toEqual([]);
  });

  it('propagates DB errors from both locale queries unchanged', async () => {
    db.setError("code != 'en'");
    await expect(service.getGrid({ page: 1, limit: 10 })).rejects.toThrow('forced DB error');

    db.reset();
    db.setError('WHERE is_active = TRUE ORDER BY');
    await expect(service.listLocales()).rejects.toThrow('forced DB error');
  });

  it('invalidates the bundle cache after a translation update audit', async () => {
    const first = await service.getPublicBundle('en');
    deps.getDefaultsMap.mockResolvedValue({ key: 'changed' });
    await expect(service.getPublicBundle('en')).resolves.toEqual(first);

    await service.update(7, { value: 'valeur' });
    expect(deps.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'TRANSLATION.UPDATE',
      entityType: 'translation',
      entityId: 7,
    }));
    await expect(service.getPublicBundle('en')).resolves.toEqual({ key: 'changed' });
  });

  it('invalidates the bundle cache after a translation delete audit', async () => {
    await service.getPublicBundle('en');
    deps.getDefaultsMap.mockResolvedValue({ key: 'after-delete' });

    await service.delete(7);
    expect(deps.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'TRANSLATION.DELETE',
      entityType: 'translation',
      entityId: 7,
    }));
    await expect(service.getPublicBundle('en')).resolves.toEqual({ key: 'after-delete' });
  });

  it('invalidates the bundle cache when the registry hash changes', async () => {
    await service.getPublicBundle('en');
    deps.getDefaultsMap.mockResolvedValue({ key: 'after-sync' });
    deps.getRegistryHash.mockResolvedValue('old-hash');

    await expect(service.syncKeysFromRegistry()).resolves.toEqual({
      inserted: 0,
      updated: 1,
      deprecated: 0,
      total: 1,
      skipped: false,
    });
    expect(deps.setRegistryHash).toHaveBeenCalled();
    await expect(service.getPublicBundle('en')).resolves.toEqual({ key: 'after-sync' });
  });

  it('leaves no direct DB access or DB-specific type alias in the application service', () => {
    const source = readFileSync(new URL('../application/translations.service.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/getPool|pool\.execute|pool\.query|database\/mysql\.js|mysql2|RowDataPacket|SELECT\s/);
  });
});
