import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** CZ-010 — the page must use the admin JSON endpoint, never the /metrics scrape. */
type MockResponse = { data: { data?: Record<string, unknown> } };
const DUMMY_METRICS_TOKEN = 'dummy-cz010-metrics-token-not-a-real-secret';
const mockGet = vi.fn<(url: string, config?: unknown) => Promise<MockResponse>>();

vi.mock('../../../services/api', () => ({
  default: { get: (url: string, config?: unknown) => mockGet(url, config) },
}));

import SystemHealthPage from './SystemHealthPage';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SystemHealthPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockImplementation(async (url) => ({
    data: {
      data: url === '/admin/security/metrics'
        ? { metrics: { courtzon_http_requests_total: 7 } }
        : {},
    },
  }));
});

describe('SystemHealthPage metrics source — CZ-010', () => {
  it('renders metrics from the admin endpoint without calling /metrics or sending a token', async () => {
    renderPage();

    await screen.findByText('Platform Health');
    expect(await screen.findByText('Metrics Summary')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/admin/security/metrics', undefined);
    expect(mockGet.mock.calls.map((call) => call[0])).not.toContain('/metrics');
    expect(JSON.stringify(mockGet.mock.calls)).not.toContain(DUMMY_METRICS_TOKEN);
    expect(mockGet.mock.calls.every((call) => call[1] === undefined)).toBe(true);
  });

  it('keeps a graceful empty metrics state when the admin endpoint fails', async () => {
    mockGet.mockImplementation(async (url) => {
      if (url === '/admin/security/metrics') throw new Error('metrics unavailable');
      return { data: { data: {} } };
    });
    renderPage();

    expect(await screen.findByText('Platform Health')).toBeTruthy();
    expect(screen.queryByText('Metrics Summary')).toBeNull();
  });
});
