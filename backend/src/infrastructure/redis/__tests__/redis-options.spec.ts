import { describe, expect, it } from 'vitest';
import { buildRedisConnectionOptions } from '../redis-options.js';

const base = {
  REDIS_HOST: 'redis',
  REDIS_PORT: 6379,
  REDIS_DB: 0,
};

describe('buildRedisConnectionOptions (CZ-035-B)', () => {
  it('forwards the password verbatim, including shell-special characters', () => {
    const password = 'p@ss;$(id)`id`"\'\\ x y';
    const options = buildRedisConnectionOptions({ ...base, REDIS_PASSWORD: password });
    expect(options.password).toBe(password);
  });

  it('omits AUTH when the password is absent or empty', () => {
    expect(buildRedisConnectionOptions(base).password).toBeUndefined();
    expect(buildRedisConnectionOptions({ ...base, REDIS_PASSWORD: '' }).password).toBeUndefined();
  });

  it('passes host/port/db through and keeps the BullMQ requirements', () => {
    const options = buildRedisConnectionOptions({ ...base, REDIS_PASSWORD: 'x' });
    expect(options.host).toBe('redis');
    expect(options.port).toBe(6379);
    expect(options.db).toBe(0);
    expect(options.maxRetriesPerRequest).toBeNull();
    expect(options.retryStrategy(1)).toBe(100);
    expect(options.retryStrategy(1000)).toBe(3000);
  });
});
