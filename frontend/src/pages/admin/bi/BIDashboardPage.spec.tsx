import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import BIDashboardPage from './BIDashboardPage';

const __state = vi.hoisted(() => ({ getMock: vi.fn() }));

vi.mock('../../../services/api', () => ({
  default: { get: __state.getMock },
}));

vi.mock('../../../permissions/Can', () => ({
  Can: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('./ExportPanel', () => ({
  ExportPanel: () => <div data-testid="export-panel" />,
}));

function payload(overrides: Record<string, unknown> = {}) {
  return {
    revenue: { last30d: 100, last7d: 10, today: 5 },
    bookings: { last30d: 4, last7d: 2, today: 1 },
    activeUsers: 3,
    activeOrganisations: 2,
    revenueTrend: [],
    bookingTrend: [],
    topOrgs: [],
    userGrowth: [],
    ...overrides,
  };
}

function mockApi(data: Record<string, unknown>) {
  __state.getMock.mockImplementation((url: string) => {
    if (url.startsWith('/organisations')) return Promise.resolve({ data: { data: [] } });
    return Promise.resolve({ data: { data } });
  });
}

async function renderDashboard(data: Record<string, unknown>) {
  mockApi(data);
  const utils = render(<BIDashboardPage />);
  await screen.findByText('Business Intelligence');
  return utils;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('D-02-A: KPI 7d/30d percentage', () => {
  it('renders 0% (never NaN/Infinity) when the 30d denominator is zero', async () => {
    await renderDashboard(payload({ revenue: { last30d: 0, last7d: 0, today: 0 } }));

    expect(screen.getByText('7d: 0%')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('treats a positive 7d against zero 30d as 0% (no division by zero)', async () => {
    await renderDashboard(payload({ revenue: { last30d: 0, last7d: 5, today: 0 } }));

    expect(screen.getByText('7d: 0%')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('keeps the correct percentage for a positive denominator', async () => {
    await renderDashboard(payload({ revenue: { last30d: 100, last7d: 10, today: 0 } }));

    expect(screen.getByText('7d: 10%')).toBeTruthy();
  });

  it('handles null/undefined/invalid numbers safely', async () => {
    await renderDashboard(
      payload({
        revenue: { last30d: null as unknown as number, last7d: 'abc' as unknown as number, today: 0 },
      }),
    );

    expect(screen.getByText('7d: 0%')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });
});

describe('D-02-B: chart bar heights', () => {
  it('applies proportional percentages inside a definite-height track and keeps zero bars empty', async () => {
    await renderDashboard(
      payload({
        revenueTrend: [],
        userGrowth: [],
        bookingTrend: [
          { date: '2026-10-30T00:00:00.000Z', total: 10 },
          { date: '2026-10-31', total: 5 },
          { date: '2026-11-01', total: 0 },
        ],
      }),
    );

    const tracks = screen.getAllByTestId('bi-bar-track');
    const bars = screen.getAllByTestId('bi-bar');
    expect(tracks).toHaveLength(3);
    expect(bars).toHaveLength(3);

    // Maximum value fills the plot area; halves scale; zero collapses.
    expect(bars[0].style.height).toBe('100%');
    expect(bars[1].style.height).toBe('50%');
    expect(bars[2].style.height).toBe('0%');

    // Positive bars keep the 4px minimum; zero bars must not.
    expect(bars[0].style.minHeight).toBe('4px');
    expect(bars[1].style.minHeight).toBe('4px');
    expect(Number.parseFloat(bars[2].style.minHeight || '0')).toBe(0);
  });
});

describe('D-02-C: axis date labels', () => {
  it('formats ISO timestamps and date-only strings to MM-DD without timezone parsing', async () => {
    await renderDashboard(
      payload({
        revenueTrend: [],
        userGrowth: [],
        bookingTrend: [
          { date: '2026-10-30T00:00:00.000Z', total: 1 },
          { date: '2026-10-31', total: 1 },
        ],
      }),
    );

    expect(screen.getByText('10-30')).toBeTruthy();
    expect(screen.getByText('10-31')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/T00:00:00/);
  });

  it('keeps the existing month label behaviour', async () => {
    await renderDashboard(
      payload({
        bookingTrend: [],
        userGrowth: [],
        revenueTrend: [
          { month: '2026-10', total: 10 },
          { month: '2026-11', total: 20 },
        ],
      }),
    );

    expect(screen.getAllByText('10').length).toBeGreaterThan(0);
    expect(screen.getAllByText('11').length).toBeGreaterThan(0);
  });

  it('handles null/invalid date values without crashing', async () => {
    await renderDashboard(
      payload({
        revenueTrend: [],
        userGrowth: [],
        bookingTrend: [
          { date: null, total: 1 },
          { date: 'not-a-date', total: 1 },
        ],
      }),
    );

    expect(screen.getByText('Business Intelligence')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|Invalid Date/);
  });
});

describe('CZ-009: chart bar visibility', () => {
  it('uses a resolvable primary token plus opacity class instead of an invalid alpha modifier', async () => {
    await renderDashboard(
      payload({
        revenueTrend: [],
        userGrowth: [],
        bookingTrend: [{ date: '2026-12-01', total: 1 }],
      }),
    );

    const bars = screen.getAllByTestId('bi-bar');
    expect(bars).toHaveLength(1);
    expect(bars[0].className).toContain('bg-[var(--color-primary)]');
    expect(bars[0].className).toContain('opacity-70');
    expect(bars[0].className).not.toContain('/70');
  });
});
