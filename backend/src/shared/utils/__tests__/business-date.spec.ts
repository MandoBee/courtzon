import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const execute = vi.hoisted(() => vi.fn());

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute }),
}));

import {
  getLocalBusinessDate,
  getPlatformTimezone,
  setPlatformTimezone,
} from '../business-date.js';

function storedTimezone(value: unknown) {
  execute.mockResolvedValueOnce([[{ value }]]);
}

describe('business-date timezone setting compatibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPlatformTimezone(null);
  });

  afterEach(() => {
    setPlatformTimezone(null);
  });

  it('decodes a JSON-encoded IANA timezone', async () => {
    storedTimezone(JSON.stringify('Africa/Cairo'));

    await expect(getPlatformTimezone()).resolves.toBe('Africa/Cairo');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(String(execute.mock.calls[0][0])).toContain('system_settings');
    expect(execute.mock.calls[0][1]).toBeUndefined();
  });

  it('keeps supporting a legacy raw IANA timezone', async () => {
    storedTimezone('Africa/Cairo');

    await expect(getPlatformTimezone()).resolves.toBe('Africa/Cairo');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['empty string', ''],
    ['null value', null],
    ['malformed JSON', '{bad json'],
    ['non-string JSON value', JSON.stringify(42)],
    ['invalid IANA timezone', JSON.stringify('Invalid/Trigger')],
  ])('falls back to the default timezone for %s', async (_label, value) => {
    storedTimezone(value);

    await expect(getPlatformTimezone()).resolves.toBe('Africa/Cairo');
  });

  it('uses the configured timezone when resolving a date around a UTC boundary', async () => {
    storedTimezone(JSON.stringify('Africa/Cairo'));

    await expect(getLocalBusinessDate('2026-01-15T22:30:00.000Z')).resolves.toBe('2026-01-16');
  });

  it('preserves valid IANA timezone identifiers beyond the default', async () => {
    storedTimezone(JSON.stringify('Europe/London'));

    await expect(getPlatformTimezone()).resolves.toBe('Europe/London');
    await expect(getLocalBusinessDate('2026-01-15T23:30:00.000Z')).resolves.toBe('2026-01-15');
  });
});
