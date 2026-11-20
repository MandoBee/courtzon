// ============================================================================
// CZ-022 — exact semantics of COURTZON_NO_DB_MODE (NO DATABASE).
// ============================================================================
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertNotNoDbMode,
  isNoDbMode,
  NO_DB_MODE_ENV_VAR,
  NO_DB_MODE_ENABLED_VALUE,
} from '../no-db-mode.js';

const savedValue = process.env[NO_DB_MODE_ENV_VAR];

beforeEach(() => {
  delete process.env[NO_DB_MODE_ENV_VAR];
  vi.resetModules();
});

afterEach(() => {
  if (savedValue === undefined) delete process.env[NO_DB_MODE_ENV_VAR];
  else process.env[NO_DB_MODE_ENV_VAR] = savedValue;
  vi.resetModules();
});

describe('COURTZON_NO_DB_MODE — exact value detection', () => {
  it('uses the documented constant name and value', () => {
    expect(NO_DB_MODE_ENV_VAR).toBe('COURTZON_NO_DB_MODE');
    expect(NO_DB_MODE_ENABLED_VALUE).toBe('1');
  });

  it('is disabled when the variable is absent', () => {
    expect(isNoDbMode()).toBe(false);
  });

  it('is enabled only by the exact string "1"', () => {
    process.env[NO_DB_MODE_ENV_VAR] = '1';
    expect(isNoDbMode()).toBe(true);
  });

  it.each(['', '0', 'true', 'TRUE', '01', ' 1', '1 ', 'false', 'yes'])(
    'stays disabled for %j',
    (value) => {
      process.env[NO_DB_MODE_ENV_VAR] = value;
      expect(isNoDbMode()).toBe(false);
    },
  );

  it('accepts an injected environment object without reading process.env', () => {
    expect(isNoDbMode({ COURTZON_NO_DB_MODE: '1' })).toBe(true);
    expect(isNoDbMode({ COURTZON_NO_DB_MODE: '0' })).toBe(false);
  });
});

describe('COURTZON_NO_DB_MODE — fail-closed guards', () => {
  it('assertNotNoDbMode throws only when the exact value is enabled', () => {
    expect(() => assertNotNoDbMode('test operation')).not.toThrow();
    process.env[NO_DB_MODE_ENV_VAR] = '0';
    expect(() => assertNotNoDbMode('test operation')).not.toThrow();
    process.env[NO_DB_MODE_ENV_VAR] = '1';
    expect(() => assertNotNoDbMode('test operation')).toThrow(
      /COURTZON_NO_DB_MODE.*test operation.*forbidden/,
    );
  });

  it('the import-time guard throws before any normal-runtime import is evaluated', async () => {
    process.env[NO_DB_MODE_ENV_VAR] = '1';
    await expect(import('../no-db-mode-app-guard.js')).rejects.toThrow(
      /importing the normal application runtime is forbidden/,
    );
  });

  it('the import-time guard is a no-op in normal mode', async () => {
    process.env[NO_DB_MODE_ENV_VAR] = '0';
    await expect(import('../no-db-mode-app-guard.js')).resolves.toBeDefined();
  });
});
