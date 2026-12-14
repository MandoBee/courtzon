import { describe, expect, it } from 'vitest';
import { isRedisPasswordConfigured } from '../redis-auth.js';

describe('isRedisPasswordConfigured (CZ-035-B)', () => {
  it('treats missing and blank values as not configured (fail closed)', () => {
    expect(isRedisPasswordConfigured(undefined)).toBe(false);
    expect(isRedisPasswordConfigured(null)).toBe(false);
    expect(isRedisPasswordConfigured('')).toBe(false);
    expect(isRedisPasswordConfigured('   ')).toBe(false);
    expect(isRedisPasswordConfigured('\t\n')).toBe(false);
    expect(isRedisPasswordConfigured(123)).toBe(false);
  });

  it('accepts strong passwords, including shell-special characters', () => {
    const values = [
      's3cret',
      'a'.repeat(64),
      'p@ss;$(id)`id`"\'\\ x',
      ' spaces inside are preserved ',
    ];
    for (const value of values) {
      expect(isRedisPasswordConfigured(value)).toBe(true);
    }
  });
});
