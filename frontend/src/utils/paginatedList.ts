import type { PaginatedResult } from '../types/api';

/** Backend Academy list DTOs cap `limit` at 100 (see shared/utils/pagination.ts). */
export const API_MAX_PAGE_LIMIT = 100;

type PageFetcher<T> = (params: { page: number; limit: number }) => Promise<PaginatedResult<T>>;

/**
 * Load every page of a paginated list using the maximum limit accepted by the API.
 * Stops on a short page or once the reported total is reached, so selector data is
 * complete without sending an unsupported `limit=200` / `limit=500` request.
 */
export async function fetchAllPaginated<T>(
  fetchPage: PageFetcher<T>,
  params: Record<string, unknown> = {},
): Promise<T[]> {
  const all: T[] = [];
  let page = 1;

  for (;;) {
    const result = await fetchPage({ ...params, page, limit: API_MAX_PAGE_LIMIT });
    const rows = Array.isArray(result?.data) ? result.data : [];
    all.push(...rows);

    if (rows.length < API_MAX_PAGE_LIMIT) return all;

    const total = Number(result?.total);
    if (!Number.isFinite(total) || all.length >= total) return all;

    page += 1;
  }
}
