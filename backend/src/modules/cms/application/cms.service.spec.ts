import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ getBlogBySlug: vi.fn() }));

vi.mock('../infrastructure/repositories/cms.repository.js', () => ({
  cmsRepository: { getBlogBySlug: mocks.getBlogBySlug },
}));

import { cmsService } from './cms.service.js';

beforeEach(() => {
  vi.resetAllMocks();
});

describe('cmsService.getBlogBySlug — Rule 12 Batch 1B-2a', () => {
  it('returns the repository blog object unchanged', async () => {
    const blog = { id: 3, slug: 'public-post', title: 'Public Post' };
    mocks.getBlogBySlug.mockResolvedValue(blog);

    const result = await cmsService.getBlogBySlug('public-post');

    expect(mocks.getBlogBySlug).toHaveBeenCalledTimes(1);
    expect(mocks.getBlogBySlug).toHaveBeenCalledWith('public-post');
    expect(result).toBe(blog);
  });

  it('returns null unchanged', async () => {
    mocks.getBlogBySlug.mockResolvedValue(null);

    const result = await cmsService.getBlogBySlug('missing');

    expect(mocks.getBlogBySlug).toHaveBeenCalledTimes(1);
    expect(mocks.getBlogBySlug).toHaveBeenCalledWith('missing');
    expect(result).toBeNull();
  });

  it('propagates repository rejection unchanged', async () => {
    const error = new Error('db down');
    mocks.getBlogBySlug.mockRejectedValue(error);

    await expect(cmsService.getBlogBySlug('boom')).rejects.toBe(error);

    expect(mocks.getBlogBySlug).toHaveBeenCalledTimes(1);
    expect(mocks.getBlogBySlug).toHaveBeenCalledWith('boom');
  });
});
