import { describe, it, expect } from 'vitest';

// Keep this isolated — the harness module imports the app's DB pool at load.
vi.mock('../../database/mysql.js', () => ({ closePool: vi.fn() }));

import { buildSchemaSetupCommands, buildAccountingPeriodSetupStep, type TestContext } from './integration-setup.js';
import {
  EXTERNAL_INTEGRATION_SERVICES_ENV,
  EXTERNAL_INTEGRATION_SERVICES_VALUE,
  EXTERNAL_RUN_TOKEN_ENV,
  INTEGRATION_DISPOSABLE_MODE_ENV,
  assertDisposableRunTokenMarker,
  assertExternalDisposableConfig,
  resolveIntegrationServicesMode,
  verifyExternalDisposableMarker,
} from '../../../../e2e/helpers/cleanup-guard.js';

const ctx: TestContext = {
  mysqlHost: '127.0.0.1',
  mysqlPort: 33060,
  mysqlUser: 'integration_user',
  mysqlPassword: 'unit-test-password',
  mysqlDatabase: 'courtzon_test_unit',
  redisHost: '127.0.0.1',
  redisPort: 36379,
  redisDb: 0,
  redisPassword: 'unit-redis-password',
  externalDisposable: true,
};

describe('integration harness schema setup (regression: migrate.js --fresh --seed)', () => {
  it('never passes the unsupported --seed flag to any setup command', () => {
    const steps = buildSchemaSetupCommands(ctx);
    for (const step of steps) {
      expect(step.args).not.toContain('--seed');
      expect(step.cmd).not.toMatch(/migrate/);
    }
  });

  it('drops + recreates the explicit fixture database as the first step without argv passwords', () => {
    const [step] = buildSchemaSetupCommands(ctx);
    const sql = step.args.join(' ');
    expect(step.cmd).toBe('mysql');
    expect(sql).toContain('DROP DATABASE IF EXISTS');
    expect(sql).toContain('CREATE DATABASE');
    expect(sql).toContain(ctx.mysqlDatabase);
    expect(step.args).toContain(ctx.mysqlUser);
    expect(step.args).not.toContain(ctx.mysqlPassword);
  });

  it('imports the authoritative baseline schema with --force and tolerates residual warnings', () => {
    const [, step] = buildSchemaSetupCommands(ctx);
    expect(step.args).toContain('--force');
    expect(step.args).toContain(ctx.mysqlDatabase);
    expect(step.input).toContain('CREATE TABLE');
    expect(step.input).toContain('payment_transactions');
    expect(step.expectFail).toBe(true);
  });

  it('orders reference seeds, limited data migrations, and accounting seeds exactly', () => {
    const steps = buildSchemaSetupCommands(ctx);
    expect(steps.map((s) => s.cmd)).toEqual([
      'mysql',
      'mysql',
      process.execPath,
      process.execPath,
      process.execPath,
      'mysql',
      'mysql',
      'mysql',
      process.execPath,
      process.execPath,
    ]);

    const seedSteps = steps.filter((s) => s.args.includes('--seed-file'));
    expect(seedSteps).toHaveLength(5);
    expect(seedSteps.map((s) => s.args[2])).toEqual([
      '001_baseline.sql',
      '002_academy_programs.sql',
      '003_player_demo.sql',
      '005_accounting_defaults.sql',
      '006_account_templates.sql',
    ]);
    for (const s of seedSteps) {
      expect(s.cmd).toBe(process.execPath);
      expect(s.args[0]).toContain('seed.js');
      expect(s.args).toContain('--seed-file');
    }

    const migrationSteps = steps.slice(5, 8);
    expect(migrationSteps).toHaveLength(3);
    for (const s of migrationSteps) {
      expect(s.cmd).toBe('mysql');
      expect(s.args).toContain(ctx.mysqlDatabase);
      expect(s.args).not.toContain('--force');
      expect(s.args).not.toContain('--seed');
      expect(s.input).toBeTruthy();
    }
    expect(migrationSteps[0].input).toContain("'REVENUE-COURT'");
    expect(migrationSteps[1].input).toContain("'5270'");
    expect(migrationSteps[2].input).toContain('CREATE PROCEDURE migration_212');
  });

  it('opens a platform accounting period for the run date as a test-only extra step', () => {
    const step = buildAccountingPeriodSetupStep(ctx, { mysqlBin: 'mysql', businessDate: '2026-10-11' });
    expect(step.cmd).toBe('mysql');
    expect(step.expectFail).toBeUndefined();
    const sql = step.args.join(' ');
    expect(sql).toContain(ctx.mysqlDatabase);
    expect(sql).toContain('accounting_periods');
    expect(sql).toContain('(NULL, 2026, 10,');
    expect(sql).toContain("'2026-10-01'");
    expect(sql).toContain("'2026-10-31'");
  });

  it('derives the business month for a single-digit month without zero-padding the period number', () => {
    const step = buildAccountingPeriodSetupStep(ctx, { mysqlBin: 'mysql', businessDate: '2026-03-05' });
    const sql = step.args.join(' ');
    expect(sql).toContain('(NULL, 2026, 3,');
    expect(sql).toContain("'2026-03-01'");
    expect(sql).toContain("'2026-03-31'");
  });
});

describe('external disposable services mode contract (fail-closed)', () => {
  const token = 'a'.repeat(64);
  const validExternalEnv: Record<string, string | undefined> = {
    [EXTERNAL_INTEGRATION_SERVICES_ENV]: EXTERNAL_INTEGRATION_SERVICES_VALUE,
    [INTEGRATION_DISPOSABLE_MODE_ENV]: '1',
    NODE_ENV: 'test',
    COURTZON_INTEGRATION_DB_HOST: '127.0.0.1',
    COURTZON_INTEGRATION_DB_PORT: '3307',
    COURTZON_INTEGRATION_DB_USER: 'external_user',
    COURTZON_INTEGRATION_DB_PASSWORD: 'external-password',
    COURTZON_INTEGRATION_REDIS_HOST: '127.0.0.1',
    COURTZON_INTEGRATION_REDIS_PORT: '6379',
    COURTZON_INTEGRATION_REDIS_DB: '0',
    COURTZON_INTEGRATION_REDIS_PASSWORD: 'external-redis-password',
    [EXTERNAL_RUN_TOKEN_ENV]: token,
  };

  it('keeps Testcontainers mode when the external switch is unset and rejects unknown modes', () => {
    expect(resolveIntegrationServicesMode({})).toBe('testcontainers');
    expect(resolveIntegrationServicesMode({ [EXTERNAL_INTEGRATION_SERVICES_ENV]: '' })).toBe('testcontainers');
    expect(resolveIntegrationServicesMode(validExternalEnv)).toBe('external-disposable');
    expect(() =>
      resolveIntegrationServicesMode({ [EXTERNAL_INTEGRATION_SERVICES_ENV]: 'something-else' }),
    ).toThrow(/not a supported value/);
  });

  it('accepts a complete explicit loopback configuration', () => {
    const parsed = assertExternalDisposableConfig(validExternalEnv);
    expect(parsed.db).toEqual({
      host: '127.0.0.1',
      port: 3307,
      user: 'external_user',
      password: 'external-password',
    });
    expect(parsed.redis.port).toBe(6379);
    expect(parsed.runToken).toBe(token);
  });

  it('rejects every missing or empty required setting without falling back to DB_*/REDIS_*', () => {
    const requiredKeys = [
      'COURTZON_INTEGRATION_DB_HOST',
      'COURTZON_INTEGRATION_DB_PORT',
      'COURTZON_INTEGRATION_DB_USER',
      'COURTZON_INTEGRATION_DB_PASSWORD',
      'COURTZON_INTEGRATION_REDIS_HOST',
      'COURTZON_INTEGRATION_REDIS_PORT',
      'COURTZON_INTEGRATION_REDIS_DB',
      'COURTZON_INTEGRATION_REDIS_PASSWORD',
      EXTERNAL_RUN_TOKEN_ENV,
    ];
    for (const key of requiredKeys) {
      const missing = { ...validExternalEnv };
      delete missing[key];
      expect(() => assertExternalDisposableConfig(missing), `missing ${key}`).toThrow();
      expect(() => assertExternalDisposableConfig({ ...validExternalEnv, [key]: '' }), `empty ${key}`).toThrow();
    }
    const withLegacyDbOnly = {
      ...validExternalEnv,
      COURTZON_INTEGRATION_DB_HOST: undefined,
      DB_HOST: '127.0.0.1',
      DB_PORT: '3307',
      DB_NAME: 'courtzon_v3',
    };
    expect(() => assertExternalDisposableConfig(withLegacyDbOnly)).toThrow();
  });

  it('rejects production markers and non-loopback hosts', () => {
    expect(() =>
      assertExternalDisposableConfig({ ...validExternalEnv, NODE_ENV: 'production' }),
    ).toThrow(/production/i);
    expect(() =>
      assertExternalDisposableConfig({ ...validExternalEnv, COURTZON_MIGRATION_ENV: 'production' }),
    ).toThrow(/production/i);
    for (const host of ['10.0.0.5', 'mysql', 'example.com', '']) {
      expect(() =>
        assertExternalDisposableConfig({ ...validExternalEnv, COURTZON_INTEGRATION_DB_HOST: host }),
      ).toThrow();
      expect(() =>
        assertExternalDisposableConfig({ ...validExternalEnv, COURTZON_INTEGRATION_REDIS_HOST: host }),
      ).toThrow();
    }
    expect(() =>
      assertExternalDisposableConfig({ ...validExternalEnv, [INTEGRATION_DISPOSABLE_MODE_ENV]: '0' }),
    ).toThrow(/disposable/i);
  });

  it('rejects malformed run tokens', () => {
    for (const bad of ['', 'short', 'z'.repeat(64), 'A'.repeat(64)]) {
      expect(() =>
        assertExternalDisposableConfig({ ...validExternalEnv, [EXTERNAL_RUN_TOKEN_ENV]: bad }),
      ).toThrow();
    }
  });

  it('positively validates the marker table and exact run-token value', async () => {
    expect(() => assertDisposableRunTokenMarker(1, [{ run_token: token }], token)).not.toThrow();
    expect(() => assertDisposableRunTokenMarker(0, [], token)).toThrow(/marker table .* absent/i);
    expect(() => assertDisposableRunTokenMarker(1, [], token)).toThrow(/exactly one run-token row/i);
    expect(() => assertDisposableRunTokenMarker(1, [{ run_token: 'b'.repeat(64) }], token)).toThrow(/does not match/i);

    const queryable = (tableCount: number, rows: unknown[]) => ({
      async query(sql: string) {
        if (sql.includes('information_schema.TABLES')) return [[{ count: tableCount }], []];
        return [rows, []];
      },
    });
    await expect(verifyExternalDisposableMarker(queryable(1, [{ run_token: token }]), token)).resolves.toBeUndefined();
    await expect(verifyExternalDisposableMarker(queryable(0, []), token)).rejects.toThrow(/absent/i);
    await expect(
      verifyExternalDisposableMarker(queryable(1, [{ run_token: 'c'.repeat(64) }]), token),
    ).rejects.toThrow(/does not match/i);
  });
});
