import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ObservabilityPage from './ObservabilityPage';

/**
 * CZ-LIVE-04 regression: an API failure must never be rendered as the
 * legitimate "No errors reported" empty state. Loading, empty and error
 * states remain distinguishable, and one failed request cannot suppress
 * data from the other observability request.
 */
const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('../../../services/api', () => ({
  default: { get: (...args: unknown[]) => mocks.get(...args) },
}));
vi.mock('../../../permissions/Can', () => ({
  Can: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const VITALS = { data: { data: [{ date: '2026-11-29', avgLcp: 1.2, avgCls: 0.1, avgFcp: 0.9, sampleCount: 4 }] } };
const ERRORS = {
  data: {
    data: [{
      errorMessage: 'TypeError: boom',
      errorStack: 'at App (index.js:1)',
      errorType: 'runtime',
      frequency: 3,
      firstSeen: '2026-11-29T00:00:00.000Z',
      lastSeen: '2026-11-29T10:00:00.000Z',
    }],
  },
};

function mockRequests(vitals: unknown, errors: unknown) {
  mocks.get.mockImplementation((url: string) =>
    url.startsWith('/bi/web-vitals')
      ? Promise.resolve(vitals)
      : Promise.resolve(errors),
  );
}

function rejectErrorsOnce() {
  let calls = 0;
  mocks.get.mockImplementation((url: string) => {
    if (url.startsWith('/bi/web-vitals')) return Promise.resolve(VITALS);
    calls += 1;
    return calls === 1
      ? Promise.reject(new Error('500 INTERNAL_ERROR'))
      : Promise.resolve(ERRORS);
  });
}

beforeEach(() => {
  mocks.get.mockReset();
});

describe('CZ-LIVE-04 ObservabilityPage states', () => {
  it('renders real client-error rows and uses limit=60', async () => {
    mockRequests(VITALS, ERRORS);
    render(<ObservabilityPage />);

    expect(await screen.findByText('TypeError: boom')).toBeTruthy();
    expect(screen.getByText('runtime')).toBeTruthy();
    expect(screen.queryByText('No errors reported')).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith(expect.stringContaining('/bi/client-errors?limit=60'));
  });

  it('shows an explicit error and never claims "No errors reported" on API failure', async () => {
    rejectErrorsOnce();
    render(<ObservabilityPage />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Client errors could not be loaded/)).toBeTruthy();
    expect(screen.queryByText('No errors reported')).toBeNull();
    // A failed client-errors request must not discard successful web-vitals data.
    expect(screen.getByText('LCP (Largest Contentful Paint)')).toBeTruthy();
    expect(screen.queryByText('No data')).toBeNull();
  });

  it('keeps the legitimate empty state when the API succeeds with no rows', async () => {
    mockRequests({ data: { data: [] } }, { data: { data: [] } });
    render(<ObservabilityPage />);

    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(screen.getByText('No errors reported')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('retry reloads client errors after a failure', async () => {
    rejectErrorsOnce();
    render(<ObservabilityPage />);

    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('TypeError: boom')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
