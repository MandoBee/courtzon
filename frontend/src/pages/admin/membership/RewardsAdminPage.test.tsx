import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RewardsAdminPage from './RewardsAdminPage';

/**
 * CZ-LIVE-06 regression: the admin catalog must call /admin/membership/rewards,
 * show an explicit error instead of an empty catalog, and stay permission-gated.
 */
const mocks = vi.hoisted(() => ({
  adminGetRewards: vi.fn(),
  getRewards: vi.fn(),
  adminCreateReward: vi.fn(),
  showToast: vi.fn(),
  permissions: ['membership.rewards'] as string[],
}));

vi.mock('../../../services/membership', () => ({
  membershipApi: {
    adminGetRewards: (...args: unknown[]) => mocks.adminGetRewards(...args),
    getRewards: (...args: unknown[]) => mocks.getRewards(...args),
    adminCreateReward: (...args: unknown[]) => mocks.adminCreateReward(...args),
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
      <RewardsAdminPage />
    </QueryClientProvider>,
  );
}

const REWARD = {
  id: 3,
  name: 'Free booking',
  reward_type: 'free_booking',
  points_cost: 500,
  reward_value: '0.00',
  quantity: 4,
  is_active: 1,
};

beforeEach(() => {
  mocks.adminGetRewards.mockReset();
  mocks.getRewards.mockReset();
  mocks.adminCreateReward.mockReset();
  mocks.showToast.mockReset();
  mocks.permissions = ['membership.rewards'];
});

describe('CZ-LIVE-06 RewardsAdminPage states', () => {
  it('uses the admin API and shows loading then real reward rows', async () => {
    mocks.adminGetRewards.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve([REWARD]), 10)));
    renderPage();

    expect(screen.getByTestId('skeleton')).toBeTruthy();
    expect(await screen.findByText('Free booking')).toBeTruthy();
    expect(mocks.adminGetRewards).toHaveBeenCalledTimes(1);
    expect(mocks.getRewards).not.toHaveBeenCalled();
    expect(screen.queryByText('No rewards created yet.')).toBeNull();
  });

  it('shows an explicit error and Retry, never the empty state', async () => {
    mocks.adminGetRewards
      .mockRejectedValueOnce(new Error('404 Not Found'))
      .mockResolvedValueOnce([REWARD]);
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Failed to load rewards.')).toBeTruthy();
    expect(screen.queryByText('No rewards created yet.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Free booking')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the legitimate empty state when the admin API returns no rewards', async () => {
    mocks.adminGetRewards.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No rewards created yet.')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders nothing and skips the API without membership.rewards', async () => {
    mocks.permissions = [];
    mocks.adminGetRewards.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(mocks.adminGetRewards).not.toHaveBeenCalled());
    expect(screen.queryByText('Rewards Catalog')).toBeNull();
  });
});
