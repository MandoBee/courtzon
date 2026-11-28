// ============================================================================
// P7-03 Wave B — Module 24 (GEO) application repository boundary.
// SAFETY: `getPool`, the country/currency repositories and IP lookup are
// mocked. No database, Docker, migration, seed, Live or financial environment
// is accessed. These specs pin the moved SQL, bind order, cache behaviour,
// fallbacks, error handling and geo-signal precedence.
// ============================================================================
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  let rowsFor: Array<{ fragment: string; rows: any[] }> = [];
  let errorFor: string | null = null;

  const execute = vi.fn(async (...args: any[]) => {
    const sql = String(args[0]);
    calls.push({ sql, args });
    if (errorFor && sql.includes(errorFor)) {
      throw new Error(`forced DB error: ${errorFor}`);
    }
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

vi.mock('../../../database/mysql.js', () => ({ getPool: () => ({ execute: db.execute }) }));

const countryRepo = vi.hoisted(() => ({ findByIsoCode: vi.fn() }));
const currencyRepo = vi.hoisted(() => ({ findByCode: vi.fn() }));
vi.mock('../../countries/infrastructure/repositories/countries.repository.js', () => ({ countriesRepository: countryRepo }));
vi.mock('../../currencies/infrastructure/repositories/currencies.repository.js', () => ({ currenciesRepository: currencyRepo }));

const logs = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn() }));
vi.mock('../../../shared/utils/logger.js', () => ({ createModuleLogger: () => logs }));

const ipUtil = vi.hoisted(() => ({ isValidPublicIp: vi.fn() }));
vi.mock('../../../shared/utils/client-ip.js', () => ({ isValidPublicIp: ipUtil.isValidPublicIp }));

import { geoCountryLookupRepository } from '../infrastructure/repositories/geo-country-lookup.repository.js';
import { geoPlatformSettingsRepository } from '../infrastructure/repositories/geo-platform-settings.repository.js';

type GeoService = typeof import('../application/geo.service.js');
let service: GeoService;

const SETTINGS_SQL = `SELECT value FROM system_settings WHERE setting_key = 'platform.default_currency' LIMIT 1`;
const ISO_SQL = `SELECT iso_code FROM countries WHERE default_currency = ? AND is_active = TRUE ORDER BY sort_order, id LIMIT 1`;

beforeEach(async () => {
  db.reset();
  countryRepo.findByIsoCode.mockReset();
  currencyRepo.findByCode.mockReset();
  countryRepo.findByIsoCode.mockResolvedValue(null);
  currencyRepo.findByCode.mockResolvedValue(null);
  logs.info.mockReset();
  logs.warn.mockReset();
  logs.debug.mockReset();
  ipUtil.isValidPublicIp.mockReset();
  ipUtil.isValidPublicIp.mockImplementation((value: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(value) && value !== '127.0.0.1');
  vi.unstubAllGlobals();
  vi.resetModules();
  service = await import('../application/geo.service.js');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Module 24 — named business-data repositories', () => {
  it('keeps the platform-settings SQL verbatim with no bind arguments', async () => {
    db.setRows('FROM system_settings', [{ value: '"USD"' }]);
    await expect(geoPlatformSettingsRepository.findDefaultCurrencyValue()).resolves.toBe('"USD"');
    expect(db.calls).toEqual([{ sql: SETTINGS_SQL, args: [SETTINGS_SQL] }]);
  });

  it('returns undefined when the settings and ISO queries return no rows', async () => {
    db.setRows('FROM system_settings', []);
    db.setRows('FROM countries WHERE default_currency', []);
    await expect(geoPlatformSettingsRepository.findDefaultCurrencyValue()).resolves.toBeUndefined();
    await expect(geoCountryLookupRepository.findActiveIsoByDefaultCurrency('usd')).resolves.toBeUndefined();
    expect(db.calls[1].args[1]).toEqual(['USD']);
  });

  it('uppercases the currency bind and preserves the ISO SQL and bind order', async () => {
    db.setRows('FROM countries WHERE default_currency', [{ iso_code: 'us' }]);
    await expect(geoCountryLookupRepository.findActiveIsoByDefaultCurrency('usd')).resolves.toBe('us');
    expect(db.calls[0]).toEqual({ sql: ISO_SQL, args: [ISO_SQL, ['USD']] });
  });

  it('propagates repository DB errors to the caller', async () => {
    db.setError('FROM system_settings');
    await expect(geoPlatformSettingsRepository.findDefaultCurrencyValue()).rejects.toThrow('forced DB error');
    db.setError('FROM countries WHERE default_currency');
    await expect(geoCountryLookupRepository.findActiveIsoByDefaultCurrency('USD')).rejects.toThrow('forced DB error');
  });

  it('contains no direct DB access in the application service', () => {
    const source = readFileSync(new URL('../application/geo.service.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/getPool|pool\.execute|pool\.query|database\/mysql\.js|SELECT\s/);
  });
});

describe('Module 24 — platform default currency', () => {
  it('parses JSON, resolves symbol/ISO and caches the default without further queries', async () => {
    db.setRows('FROM system_settings', [{ value: '"USD"' }]);
    db.setRows('FROM countries WHERE default_currency', [{ iso_code: 'us' }]);
    currencyRepo.findByCode.mockResolvedValue({ symbol: '$', decimal_places: 3 });

    const first = await service.getPlatformDefaultCurrency();
    expect(first).toEqual({
      countryCode: 'US', currencyCode: 'USD', currencySymbol: '$', decimalPlaces: 3, source: 'default',
    });
    expect(currencyRepo.findByCode).toHaveBeenCalledWith('USD');
    expect(db.calls.map((call) => call.args[1])).toEqual([undefined, ['USD']]);

    first.currencyCode = 'MUTATED';
    const second = await service.getPlatformDefaultCurrency();
    expect(second).toEqual({
      countryCode: 'US', currencyCode: 'USD', currencySymbol: '$', decimalPlaces: 3, source: 'default',
    });
    expect(db.calls).toHaveLength(2);
  });

  it('falls back from unquoted values and swallows ISO lookup errors with EGP/EG', async () => {
    db.setRows('FROM system_settings', [{ value: 'egp' }]);
    db.setError('FROM countries WHERE default_currency');

    const result = await service.getPlatformDefaultCurrency();
    expect(result).toEqual({
      countryCode: 'EG', currencyCode: 'EGP', currencySymbol: 'EGP', decimalPlaces: 2, source: 'default',
    });
    expect(currencyRepo.findByCode).toHaveBeenCalledWith('EGP');
    expect(logs.warn).not.toHaveBeenCalledWith('Platform default currency fallback to EGP/EG');
  });

  it('falls back to EGP/EG/LE/2 when the settings query throws', async () => {
    db.setError('FROM system_settings');
    const result = await service.getPlatformDefaultCurrency();
    expect(result).toEqual({
      countryCode: 'EG', currencyCode: 'EGP', currencySymbol: 'LE', decimalPlaces: 2, source: 'default',
    });
    expect(logs.warn).toHaveBeenCalledWith('Platform default currency fallback to EGP/EG');
  });

  it('falls back to EGP/EG when the currency repository throws', async () => {
    db.setRows('FROM system_settings', [{ value: '"USD"' }]);
    db.setRows('FROM countries WHERE default_currency', [{ iso_code: 'us' }]);
    currencyRepo.findByCode.mockRejectedValueOnce(new Error('currency repository down'));

    const result = await service.getPlatformDefaultCurrency();
    expect(result).toEqual({
      countryCode: 'EG', currencyCode: 'EGP', currencySymbol: 'LE', decimalPlaces: 2, source: 'default',
    });
    expect(logs.warn).toHaveBeenCalledWith('Platform default currency fallback to EGP/EG');
  });

  it('returns a null country code for non-EGP currencies when the ISO query throws', async () => {
    db.setRows('FROM system_settings', [{ value: '"USD"' }]);
    db.setError('FROM countries WHERE default_currency');
    currencyRepo.findByCode.mockResolvedValue({ symbol: '$', decimal_places: 2 });

    const result = await service.getPlatformDefaultCurrency();
    expect(result).toEqual({
      countryCode: null, currencyCode: 'USD', currencySymbol: '$', decimalPlaces: 2, source: 'default',
    });
  });

  it('uses EGP with a null country when both default-data queries are empty', async () => {
    db.setRows('FROM system_settings', []);
    db.setRows('FROM countries WHERE default_currency', []);
    currencyRepo.findByCode.mockResolvedValue({ symbol: 'LE', decimal_places: 2 });

    const result = await service.getPlatformDefaultCurrency();
    expect(result).toEqual({
      countryCode: null, currencyCode: 'EGP', currencySymbol: 'LE', decimalPlaces: 2, source: 'default',
    });
  });
});

describe('Module 24 — country ISO resolution', () => {
  it('normalises the ISO and falls back to the currencies repository for a missing symbol', async () => {
    countryRepo.findByIsoCode.mockResolvedValue({ default_currency: 'usd' });
    currencyRepo.findByCode.mockResolvedValue({ symbol: '$', decimal_places: 3 });

    const result = await service.resolveCurrencyByCountryIso(' us ');
    expect(result).toEqual({
      countryCode: 'US', currencyCode: 'USD', currencySymbol: '$', decimalPlaces: 3, source: 'country',
    });
    expect(countryRepo.findByIsoCode).toHaveBeenCalledWith('US');
    expect(currencyRepo.findByCode).toHaveBeenCalledWith('USD');
  });

  it('falls back to the platform default for an invalid ISO', async () => {
    db.setRows('FROM system_settings', [{ value: '"USD"' }]);
    db.setRows('FROM countries WHERE default_currency', [{ iso_code: 'us' }]);
    currencyRepo.findByCode.mockResolvedValue({ symbol: '$', decimal_places: 2 });

    const result = await service.resolveCurrencyByCountryIso('USA');
    expect(result.source).toBe('default');
    expect(logs.warn).toHaveBeenCalledWith({ isoCode: 'USA' }, 'Invalid country ISO code, falling back to default');
    expect(countryRepo.findByIsoCode).not.toHaveBeenCalled();
  });

  it('falls back to the platform default when the country has no default currency', async () => {
    countryRepo.findByIsoCode.mockResolvedValue({ name: 'Nowhere' });
    const result = await service.resolveCurrencyByCountryIso('zz');
    expect(result.source).toBe('default');
    expect(logs.warn).toHaveBeenCalledWith({ isoCode: 'ZZ' }, 'Country has no default currency, falling back to default');
  });
});

describe('Module 24 — CF header and IP precedence', () => {
  it('prefers an explicit country query param over CF and IP signals', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    countryRepo.findByIsoCode.mockResolvedValue({
      default_currency: 'sar', currency_symbol: '﷼', currency_decimal_places: 2,
    });

    const result = await service.detectCurrency({ countryCode: ' sa ', cfCountry: 'us', clientIp: '8.8.8.8' });
    expect(result).toEqual({
      countryCode: 'SA', currencyCode: 'SAR', currencySymbol: '﷼', decimalPlaces: 2, source: 'country',
    });
    expect(countryRepo.findByIsoCode).toHaveBeenCalledWith('SA');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('prefers a valid CF-IPCountry header over the client IP', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    countryRepo.findByIsoCode.mockResolvedValue({
      default_currency: 'egp', currency_symbol: 'LE', currency_decimal_places: 2,
    });

    const result = await service.detectCurrency({ cfCountry: 'eg', clientIp: '8.8.8.8' });
    expect(result).toEqual({
      countryCode: 'EG', currencyCode: 'EGP', currencySymbol: 'LE', decimalPlaces: 2, source: 'cf-header',
    });
    expect(countryRepo.findByIsoCode).toHaveBeenCalledWith('EG');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('ignores an invalid CF header and resolves country via IP geolocation', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ country_code: 'us', currency: 'usd' }),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    countryRepo.findByIsoCode.mockResolvedValue({
      default_currency: 'usd', currency_symbol: '$', currency_decimal_places: 2,
    });

    const result = await service.detectCurrency({ cfCountry: 'USA', clientIp: '8.8.8.8' });
    // Preserved pre-existing behaviour: the IP->country branch returns the
    // country resolver's `source: 'country'` even though it logs `geo-ip`.
    expect(result).toEqual({
      countryCode: 'US', currencyCode: 'USD', currencySymbol: '$', decimalPlaces: 2, source: 'country',
    });
    expect(countryRepo.findByIsoCode).toHaveBeenCalledWith('US');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(logs.info).toHaveBeenCalledWith(
      { ip: '8.8.8.8', countryCode: 'US', source: 'geo-ip', elapsed: expect.any(Number) },
      'Country detected via IP geolocation',
    );
  });

  it('uses the IP currency when no country default currency matches', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ country_code: 'ZZ', currency: 'usd' }),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    currencyRepo.findByCode.mockResolvedValue({ symbol: '$', decimal_places: 2 });

    const result = await service.detectCurrency({ clientIp: '8.8.8.8' });
    expect(result).toEqual({
      countryCode: 'ZZ', currencyCode: 'USD', currencySymbol: '$', decimalPlaces: 2, source: 'geo-ip',
    });
    expect(currencyRepo.findByCode).toHaveBeenCalledWith('USD');
  });

  it('serves IP geo results from cache and refreshes them after the TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T00:00:00Z'));
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ country_code: 'us', currency: 'usd' }),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    countryRepo.findByIsoCode.mockResolvedValue({
      default_currency: 'usd', currency_symbol: '$', currency_decimal_places: 2,
    });

    const first = await service.detectCurrency({ clientIp: '8.8.4.4' });
    const cached = await service.detectCurrency({ clientIp: '8.8.4.4' });
    expect(cached).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60 * 60 * 1000 + 1);
    await service.detectCurrency({ clientIp: '8.8.4.4' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('skips IP detection for non-public addresses and falls back to the platform default', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const result = await service.detectCurrency({ clientIp: '127.0.0.1' });
    expect(result.source).toBe('default');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logs.warn).toHaveBeenCalledWith({ clientIp: '127.0.0.1' }, 'IP detection returned nothing, falling back to default');
  });
});
