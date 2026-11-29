import { describe, expect, it, vi } from 'vitest';
import type { PaginatedResult } from '../types/api';
import { API_MAX_PAGE_LIMIT, fetchAllPaginated } from './paginatedList';

type Row = { id: number };

function result(data: Row[], total: number, page: number): PaginatedResult<Row> {
  return { data, total, page, limit: API_MAX_PAGE_LIMIT };
}

function makeFetcher() {
  return vi.fn(() => Promise.resolve(result([], 0, 1)));
}

describe('fetchAllPaginated', () => {
  it('requests the maximum supported limit and returns a short first page', async () => {
    const fetchPage = makeFetcher();
    fetchPage.mockResolvedValueOnce(result([{ id: 1 }, { id: 2 }], 2, 1));

    expect(await fetchAllPaginated(fetchPage)).toEqual([{ id: 1 }, { id: 2 }]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith({ page: 1, limit: 100 });
  });

  it('loads all pages when the selector has more than 100 records', async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({ id: i + 1 }));
    const second = Array.from({ length: 100 }, (_, i) => ({ id: i + 101 }));
    const third = [{ id: 201 }, { id: 202 }];
    const fetchPage = makeFetcher();
    fetchPage
      .mockResolvedValueOnce(result(first, 202, 1))
      .mockResolvedValueOnce(result(second, 202, 2))
      .mockResolvedValueOnce(result(third, 202, 3));

    const rows = await fetchAllPaginated(fetchPage);

    expect(rows).toHaveLength(202);
    expect(rows[0]).toEqual({ id: 1 });
    expect(rows[201]).toEqual({ id: 202 });
    expect(fetchPage.mock.calls).toEqual([
      [{ page: 1, limit: 100 }],
      [{ page: 2, limit: 100 }],
      [{ page: 3, limit: 100 }],
    ]);
  });

  it('stops after one full page when the total is already satisfied', async () => {
    const fetchPage = makeFetcher();
    fetchPage.mockResolvedValueOnce(
      result(Array.from({ length: 100 }, (_, i) => ({ id: i })), 100, 1),
    );

    expect(await fetchAllPaginated(fetchPage)).toHaveLength(100);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list without requesting another page', async () => {
    const fetchPage = makeFetcher();

    expect(await fetchAllPaginated(fetchPage)).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('forwards extra params without changing the safe page size', async () => {
    const fetchPage = makeFetcher();

    await fetchAllPaginated(fetchPage, { status: 'published' });

    expect(fetchPage).toHaveBeenCalledWith({ status: 'published', page: 1, limit: 100 });
  });

  it('propagates API failures', async () => {
    const fetchPage = makeFetcher();
    fetchPage.mockRejectedValueOnce(new Error('API down'));

    await expect(fetchAllPaginated(fetchPage)).rejects.toThrow('API down');
  });
});
