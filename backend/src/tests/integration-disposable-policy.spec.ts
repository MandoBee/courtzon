import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  INTEGRATION_DISPOSABLE_MODE_ENV,
  assertDisposableIntegrationTarget,
  isDisposableIntegrationMode,
  isApprovedTestTarget,
} from '../../../e2e/helpers/cleanup-guard.js';

/**
 * OI-09 regression: owner decision 2026-12-16 (disposable isolated integration
 * database). Integration runs must opt in explicitly, reject production
 * environments, and keep the exact loopback:3307 address allowlist inside the
 * disposable environment. Pure checks; no DB/network/env mutation.
 */

const validTarget = { host: '127.0.0.1', port: 3307, database: 'courtzon_v3' };
const disposableEnv = { [INTEGRATION_DISPOSABLE_MODE_ENV]: '1', NODE_ENV: 'test' };

describe('integration disposable-database mode gate', () => {
  it('requires the explicit disposable opt-in value "1"', () => {
    expect(isDisposableIntegrationMode(disposableEnv)).toBe(true);
    for (const value of [undefined, '', '0', 'true', 'yes', ' 1 ', '1 ']) {
      const env = value === undefined ? {} : { [INTEGRATION_DISPOSABLE_MODE_ENV]: value };
      expect(isDisposableIntegrationMode(env)).toBe(false);
      expect(() => assertDisposableIntegrationTarget(validTarget, env)).toThrow(/disposable isolated database/i);
    }
  });

  it('accepts the approved target only inside disposable mode', () => {
    expect(() => assertDisposableIntegrationTarget(validTarget, disposableEnv)).not.toThrow();
    for (const host of ['127.0.0.1', 'localhost', '::1']) {
      expect(() =>
        assertDisposableIntegrationTarget({ ...validTarget, host }, disposableEnv),
      ).not.toThrow();
    }
  });

  it('refuses production runtime or migration environments even with the marker', () => {
    expect(() =>
      assertDisposableIntegrationTarget(validTarget, { ...disposableEnv, NODE_ENV: 'production' }),
    ).toThrow(/production/i);
    expect(() =>
      assertDisposableIntegrationTarget(validTarget, {
        ...disposableEnv,
        COURTZON_MIGRATION_ENV: 'production',
      }),
    ).toThrow(/production/i);
  });

  it('keeps the fail-closed address allowlist with disposable mode enabled', () => {
    for (const target of [
      { ...validTarget, host: '10.0.0.5' },
      { ...validTarget, host: 'mysql' },
      { ...validTarget, host: '' },
      { ...validTarget, port: 3306 },
      { ...validTarget, port: Number.NaN },
      { ...validTarget, database: 'courtzon_v2' },
      { ...validTarget, database: 'courtzon_test' },
      { ...validTarget, database: '' },
    ]) {
      expect(isApprovedTestTarget(target)).toBe(false);
      expect(() => assertDisposableIntegrationTarget(target, disposableEnv)).toThrow(/refused/i);
    }
  });
});

describe('integration config/guard alignment (static)', () => {
  const setupSource = readFileSync(new URL('../../vitest.integration.setup.ts', import.meta.url), 'utf8');
  const globalSetupSource = readFileSync(
    new URL('../../vitest.integration.global-setup.ts', import.meta.url),
    'utf8',
  );
  const workflowSource = readFileSync(
    new URL('../../../.github/workflows/test.yml', import.meta.url),
    'utf8',
  );

  it('integration setup enforces the disposable guard and does not read .env', () => {
    expect(setupSource).toMatch(/assertDisposableIntegrationTarget/);
    expect(setupSource).not.toMatch(/from ['"]node:fs['"]/);
    expect(setupSource).not.toMatch(/\breadFileSync\b/);
    expect(setupSource).not.toMatch(/\.env['"]/);
    expect(setupSource).not.toMatch(/courtzon2026/);
  });

  it('global setup uses DB_* env with the disposable guard and no hard-coded credentials', () => {
    expect(globalSetupSource).toMatch(/assertDisposableIntegrationTarget/);
    expect(globalSetupSource).toMatch(/process\.env\.DB_HOST/);
    expect(globalSetupSource).toMatch(/process\.env\.DB_PORT/);
    expect(globalSetupSource).toMatch(/process\.env\.DB_NAME/);
    expect(globalSetupSource).not.toMatch(/courtzon2026/);
    expect(globalSetupSource).not.toMatch(/LOCAL_TEST_DB/);
  });

  it('CI integration job explicitly enables disposable mode', () => {
    expect(workflowSource).toMatch(
      new RegExp(`${INTEGRATION_DISPOSABLE_MODE_ENV}:\\s*["']?1["']?`),
    );
  });
});
