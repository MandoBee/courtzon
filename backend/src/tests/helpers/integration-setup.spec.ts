import { describe, it, expect } from 'vitest';

// Keep this isolated — the harness module imports the app's DB pool at load.
vi.mock('../../database/mysql.js', () => ({ closePool: vi.fn() }));

import { buildSchemaSetupCommands, buildAccountingPeriodSetupStep } from './integration-setup.js';

describe('integration harness schema setup (regression: migrate.js --fresh --seed)', () => {
  it('never passes the unsupported --seed flag to any setup command', () => {
    const steps = buildSchemaSetupCommands(33060);
    for (const step of steps) {
      expect(step.args).not.toContain('--seed');
      expect(step.cmd).not.toMatch(/migrate/);
    }
  });

  it('drops + recreates a fresh database as the first step', () => {
    const [step] = buildSchemaSetupCommands(33060);
    expect(step.cmd).toBe('mysql');
    expect(step.args.join(' ')).toContain('DROP DATABASE IF EXISTS courtzon_test');
    expect(step.args.join(' ')).toContain('CREATE DATABASE courtzon_test');
  });

  it('imports the authoritative baseline schema with --force and tolerates residual warnings', () => {
    const [, step] = buildSchemaSetupCommands(33060);
    expect(step.args).toContain('--force');
    expect(step.args).toContain('courtzon_test');
    // The real baseline content is piped in — proves a complete schema import.
    expect(step.input).toContain('CREATE TABLE');
    expect(step.input).toContain('payment_transactions');
    expect(step.expectFail).toBe(true);
  });

  it('orders reference seeds, limited data migrations, and accounting seeds exactly', () => {
    const steps = buildSchemaSetupCommands(33060);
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
      expect(s.args).toContain('courtzon_test');
      expect(s.args).not.toContain('--force');
      expect(s.args).not.toContain('--seed');
      expect(s.input).toBeTruthy();
    }
    expect(migrationSteps[0].input).toContain("'REVENUE-COURT'");
    expect(migrationSteps[1].input).toContain("'5270'");
    expect(migrationSteps[2].input).toContain('CREATE PROCEDURE migration_212');
  });

  it('opens a platform accounting period for the run date as a test-only extra step', () => {
    const step = buildAccountingPeriodSetupStep(33060, { mysqlBin: 'mysql', businessDate: '2026-10-11' });
    expect(step.cmd).toBe('mysql');
    expect(step.expectFail).toBeUndefined();
    const sql = step.args.join(' ');
    expect(sql).toContain('courtzon_test');
    expect(sql).toContain('accounting_periods');
    // Platform period (NULL organisation) for the whole business month.
    expect(sql).toContain('(NULL, 2026, 10,');
    expect(sql).toContain("'2026-10-01'");
    expect(sql).toContain("'2026-10-31'");
  });

  it('derives the business month for a single-digit month without zero-padding the period number', () => {
    const step = buildAccountingPeriodSetupStep(33060, { mysqlBin: 'mysql', businessDate: '2026-03-05' });
    const sql = step.args.join(' ');
    expect(sql).toContain('(NULL, 2026, 3,');
    expect(sql).toContain("'2026-03-01'");
    expect(sql).toContain("'2026-03-31'");
  });
});