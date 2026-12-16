import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * Safety guard for the integration global setup/teardown (B9 remediation;
 * integrated with the 2026-12-16 OI-09 disposable-database owner decision).
 *
 * Integration runs now require an explicitly authorized disposable isolated
 * database (`COURTZON_INTEGRATION_DISPOSABLE_DB=1`). The global setup must not
 * contain destructive SQL or hard-coded credentials and must open only the
 * disposable platform accounting period it needs. No database connection is made.
 */

const SOURCE_URL = new URL('../../vitest.integration.global-setup.ts', import.meta.url);

describe('integration global setup safety', () => {
  const source = readFileSync(SOURCE_URL, 'utf8');

  it('contains no destructive SQL (DELETE/TRUNCATE/DROP)', () => {
    expect(source).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(source).not.toMatch(/\bTRUNCATE\b/i);
    expect(source).not.toMatch(/\bDROP\s+(TABLE|DATABASE)\b/i);
  });

  it('keeps the controlled accounting-period creation', () => {
    expect(source).toMatch(/INSERT INTO accounting_periods/i);
  });

  it('closes the fixture connection without deleting data', () => {
    expect(source).toMatch(/conn\.end\(\)/);
  });

  it('uses the disposable integration guard and no hard-coded credentials', () => {
    expect(source).toMatch(/assertDisposableIntegrationTarget/);
    expect(source).not.toMatch(/courtzon2026/);
    expect(source).not.toMatch(/LOCAL_TEST_DB/);
  });
});
