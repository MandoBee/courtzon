import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { resolveTestDbPassword } from '../../../e2e/helpers/database.js';

/**
 * A-04 regression: the E2E database helper must not embed a credential.
 *
 * The password is resolved from TEST_DB_PASSWORD only; a missing value fails
 * closed. The source must not contain a literal password fallback.
 */

const ORIGINAL = process.env.TEST_DB_PASSWORD;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.TEST_DB_PASSWORD;
  else process.env.TEST_DB_PASSWORD = ORIGINAL;
});

describe('A-04 E2E DB credential handling', () => {
  it('fails closed when TEST_DB_PASSWORD is missing', () => {
    delete process.env.TEST_DB_PASSWORD;
    expect(() => resolveTestDbPassword()).toThrow(/TEST_DB_PASSWORD is required/i);
  });

  it('returns the configured password when present', () => {
    process.env.TEST_DB_PASSWORD = 'unit-test-value';
    expect(resolveTestDbPassword()).toBe('unit-test-value');
  });

  it('source contains no embedded password fallback', () => {
    const source = readFileSync(resolve(__dirname, '../../../e2e/helpers/database.ts'), 'utf8');
    // No hardcoded credential literal and no "|| fallback" for the password.
    expect(source).not.toMatch(/password:\s*process\.env\.TEST_DB_PASSWORD\s*\|\|/);
    expect(source).not.toContain('courtzon2026');
  });
});
