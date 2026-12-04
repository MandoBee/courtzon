import { QueryClient } from '@tanstack/react-query';

/**
 * Single source of truth for the default transient-retry budget. The global
 * client keeps exactly one retry (unchanged behaviour); feature queries may
 * reuse the exported helper below to opt out of retries for terminal statuses.
 */
export const DEFAULT_QUERY_RETRY = 1;

/**
 * Retry policy for read queries that must fail fast on "not found".
 *
 * HTTP 404 is a terminal business answer (missing/private/draft/cancelled or
 * archived resource) — retrying it only delays the final UI state. Every other
 * failure (transport error, timeout, 5xx, no status) keeps the existing
 * transient retry budget.
 */
export function retryUnlessNotFound(failureCount: number, error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | undefined)?.response?.status;
  if (status === 404) return false;
  return failureCount < DEFAULT_QUERY_RETRY;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: DEFAULT_QUERY_RETRY, staleTime: 30000, refetchOnWindowFocus: false },
  },
});
