import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CampaignsPage from './CampaignsPage';

/**
 * CZ-LIVE-05 regression: a failed GET /admin/membership/campaigns must show an
 * explicit error, never "No campaigns yet.", and the page/action must remain
 * permission-gated by the existing membership.campaigns key.
 */
const mocks = vi.hoisted(() => ({
  getCampaigns: vi.fn(),
  createCampaign: vi.fn(),
  showToast: vi.fn(),
  permissions: ['membership.campaigns'] as string[],
}));

vi.mock('../../../services/membership', () => ({
  membershipApi: {
    adminGetCampaigns: (...args: unknown[]) => mocks.getCampaigns(...args),
    adminCreateCampaign: (...args: unknown[]) => mocks.createCampaign(...args),
  },
}));
vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));
vi.mock('../../../components/ui/Skeleton', () => ({
  SkeletonRow: () => <div data-testid="skeleton" />,
}));
vi.mock('../../../permissions/Can', () => ({
  Can: ({ permission, children }: { permission: string; children: ReactNode }) =>
    mocks.permissions.includes(permission) ? <>{children}</> : null,
}));
vi.mock('../../../hooks/useCan', () => ({
  useCan: () => ({
    can: (permission: string) => mocks.permissions.includes(permission),
    permissions: mocks.permissions,
  }),
}));

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <CampaignsPage />
    </QueryClientProvider>,
  );
}

const CAMPAIGN = {
  id: 1,
  name: 'Weekend double points',
  points_multiplier: '2.00',
  start_date: '2026-11-28T00:00:00.000Z',
  end_date: '2026-11-30T00:00:00.000Z',
  is_active: 1,
};

beforeEach(() => {
  mocks.getCampaigns.mockReset();
  mocks.createCampaign.mockReset();
  mocks.showToast.mockReset();
  mocks.permissions = ['membership.campaigns'];
});

describe('CZ-LIVE-05 CampaignsPage states', () => {
  it('shows loading first and then real campaign rows', async () => {
    mocks.getCampaigns.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve([CAMPAIGN]), 10)));
    renderPage();

    expect(screen.getByTestId('skeleton')).toBeTruthy();
    expect(await screen.findByText('Weekend double points')).toBeTruthy();
    expect(screen.queryByText('No campaigns yet.')).toBeNull();
  });

  it('shows an explicit error and Retry, never the empty state', async () => {
    mocks.getCampaigns
      .mockRejectedValueOnce(new Error('404 Not Found'))
      .mockResolvedValueOnce([CAMPAIGN]);
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Failed to load campaigns.')).toBeTruthy();
    expect(screen.queryByText('No campaigns yet.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Weekend double points')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the legitimate empty state when the API returns no campaigns', async () => {
    mocks.getCampaigns.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No campaigns yet.')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders nothing without the membership.campaigns permission', async () => {
    mocks.permissions = [];
    mocks.getCampaigns.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(mocks.getCampaigns).not.toHaveBeenCalled());
    expect(screen.queryByText('Loyalty Campaigns')).toBeNull();
  });
});
