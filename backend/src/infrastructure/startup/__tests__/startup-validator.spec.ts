// ============================================================================
// CZ-022 / OI-07 — static regression for the startup table-required list.
//
// No database, Docker or Live access: the authoritative schema source is the
// committed baseline export. This test fails at build time if REQUIRED_TABLES
// drifts away from the baseline again (the historical `courts` / `payments`
// false-alarm bug), so the boot-time warning stays meaningful.
// ============================================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CRITICAL_TABLES,
  REQUIRED_TABLES,
  RUNTIME_CREATED_TABLES,
} from '../required-tables.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const baselinePath = resolve(projectRoot, 'database', 'baseline', '001_courtzon_v3.sql');
const baselineSql = readFileSync(baselinePath, 'utf8');

/** Table names physically created by the baseline export. */
const baselineTables = new Set(
  [...baselineSql.matchAll(/^\s*CREATE\s+TABLE\s+`([^`]+)`/gim)].map((m) => m[1]),
);

describe('startup validator required tables (CZ-022 / OI-07 static regression)', () => {
  it('reads a non-empty authoritative baseline', () => {
    expect(baselineTables.size).toBeGreaterThan(300);
  });

  it('every baseline-backed required table exists in the baseline schema', () => {
    const missing = REQUIRED_TABLES.filter(
      (table) => !RUNTIME_CREATED_TABLES.includes(table) && !baselineTables.has(table),
    );
    expect(missing).toEqual([]);
  });

  it('the retired table names courts and payments are no longer required', () => {
    expect(REQUIRED_TABLES).not.toContain('courts');
    expect(REQUIRED_TABLES).not.toContain('payments');
  });

  it('the replacement tables resources and payment_transactions are real baseline tables', () => {
    expect(REQUIRED_TABLES).toContain('resources');
    expect(REQUIRED_TABLES).toContain('payment_transactions');
    expect(baselineTables.has('resources')).toBe(true);
    expect(baselineTables.has('payment_transactions')).toBe(true);
  });

  it('runtime-created exceptions are genuinely absent from the baseline', () => {
    for (const table of RUNTIME_CREATED_TABLES) {
      expect(baselineTables.has(table)).toBe(false);
      expect(REQUIRED_TABLES).toContain(table);
    }
  });

  it('critical tables are a subset of the required list', () => {
    for (const table of CRITICAL_TABLES) {
      expect(REQUIRED_TABLES).toContain(table);
    }
  });
});
