import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ listPublic: vi.fn() }));

vi.mock('../infrastructure/repositories/countries.repository.js', () => ({
  countriesRepository: { listPublic: mocks.listPublic },
}));

import { countriesService } from './countries.service.js';

beforeEach(() => {
  vi.resetAllMocks();
});

describe('countriesService.listPublic — Rule 12 Batch 1B-2b', () => {
  it('delegates to countriesRepository.listPublic exactly once with no arguments', async () => {
    mocks.listPublic.mockResolvedValue([]);

    const result = await countriesService.listPublic();

    expect(mocks.listPublic).toHaveBeenCalledTimes(1);
    expect(mocks.listPublic).toHaveBeenCalledWith();
    expect(result).toEqual([]);
  });

  it('returns the repository array unchanged by identity', async () => {
    const rows = [{ id: 1, name: 'Egypt', iso_code: 'EG' }];
    mocks.listPublic.mockResolvedValue(rows);

    const result = await countriesService.listPublic();

    expect(result).toBe(rows);
  });

  it('preserves an empty repository result', async () => {
    const rows: unknown[] = [];
    mocks.listPublic.mockResolvedValue(rows);

    const result = await countriesService.listPublic();

    expect(result).toBe(rows);
    expect(result).toEqual([]);
  });

  it('propagates repository rejection unchanged', async () => {
    const error = new Error('db down');
    mocks.listPublic.mockRejectedValue(error);

    await expect(countriesService.listPublic()).rejects.toBe(error);

    expect(mocks.listPublic).toHaveBeenCalledTimes(1);
    expect(mocks.listPublic).toHaveBeenCalledWith();
  });
});
