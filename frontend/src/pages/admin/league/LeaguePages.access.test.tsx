import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactElement } from 'react';

/**
 * CZ-LIVE-01 — focused render/interaction coverage for the four League pages.
 * API calls are mocked; no network, database or Live environment is involved.
 */
const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPut = vi.fn();

vi.mock('../../../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
    delete: vi.fn(),
  },
}));

vi.mock('../../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const mockAuth: { user: { permissions: string[] } | null } = { user: null };
vi.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: typeof mockAuth) => unknown) => selector(mockAuth),
}));

import LeagueDashboardPage from './LeagueDashboardPage';
import LeagueListPage from './LeagueListPage';
import SeasonListPage from './SeasonListPage';
import DivisionManagePage from './DivisionManagePage';

// Super Admin receives every registered permission key via role_permissions;
// the wildcard is also accepted by the frontend guard and covered below.
const SUPER_ADMIN_PERMISSIONS = [
  'platform.admin',
  'league.dashboard.view',
  'league.view',
  'league.create',
  'league.update',
  'league.manage',
  'league.delete',
  'season.view',
  'season.create',
  'season.update',
  'season.publish',
  'season.delete',
];

function setPermissions(permissions: string[]) {
  mockAuth.user = { permissions };
}

function renderPage(element: ReactElement, initialEntry = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>
    </MemoryRouter>,
  );
}

function divisionRoutes() {
  return (
    <Routes>
      <Route path="/admin/league/divisions" element={<DivisionManagePage />} />
      <Route path="/admin/league/divisions/:leagueId" element={<DivisionManagePage />} />
    </Routes>
  );
}

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockImplementation((url: string) => {
    if (url === '/admin/leagues/dashboard') {
      return Promise.resolve({
        data: {
          total_leagues: 1,
          open_registrations: 0,
          running: 0,
          completed: 0,
          total_teams: 2,
          total_matches: 3,
          completed_matches: 1,
        },
      });
    }
    if (url === '/admin/seasons') return Promise.resolve({ data: { data: [], total: 0 } });
    if (url === '/admin/leagues') {
      return Promise.resolve({ data: { data: [{ id: 42, name: 'Test League' }], total: 1 } });
    }
    if (/^\/admin\/leagues\/\d+\/divisions$/.test(url)) {
      return Promise.resolve({ data: [{ id: 7, name: 'Division A' }] });
    }
    return Promise.resolve({ data: {} });
  });
  setPermissions(SUPER_ADMIN_PERMISSIONS);
});

describe('CZ-LIVE-01 — Super Admin rendering', () => {
  it('renders all four previously blank pages with registered permissions', async () => {
    const cases: Array<[string, ReactElement, string]> = [
      ['dashboard', <LeagueDashboardPage />, 'admin.league.dashboard.title'],
      ['list', <LeagueListPage />, 'admin.league.title'],
      ['seasons', <SeasonListPage />, 'admin.league.season.title'],
      ['divisions', divisionRoutes(), 'admin.league.divisions'],
    ];

    for (const [name, element, heading] of cases) {
      const view = renderPage(element, '/admin/league/divisions');
      expect(await screen.findByText(heading), name).toBeTruthy();
      view.unmount();
    }
  });

  it('also renders when the frontend wildcard permission is present', async () => {
    setPermissions(['*']);
    const view = renderPage(<LeagueDashboardPage />);
    expect(await screen.findByText('admin.league.dashboard.title')).toBeTruthy();
    view.unmount();
  });
});

describe('CZ-LIVE-01 — unauthorized users', () => {
  it('hides all four pages when the League/Season view keys are absent', async () => {
    setPermissions(['platform.admin']);
    const cases: Array<[string, ReactElement, string]> = [
      ['dashboard', <LeagueDashboardPage />, 'admin.league.dashboard.title'],
      ['list', <LeagueListPage />, 'admin.league.title'],
      ['seasons', <SeasonListPage />, 'admin.league.season.title'],
      ['divisions', divisionRoutes(), 'admin.league.divisions'],
    ];

    for (const [name, element, heading] of cases) {
      const view = renderPage(element, '/admin/league/divisions');
      await waitFor(() => expect(mockGet).toHaveBeenCalled());
      expect(screen.queryByText(heading), name).toBeNull();
      view.unmount();
    }
  });
});

describe('CZ-LIVE-01 — Division league id guard', () => {
  it('does not call the divisions API before a league is selected', async () => {
    const view = renderPage(divisionRoutes(), '/admin/league/divisions');
    expect(await screen.findByLabelText('admin.league.name')).toBeTruthy();

    expect(mockGet).toHaveBeenCalledWith('/admin/leagues', { params: { limit: 100 } });
    expect(mockGet.mock.calls.some(([url]) => String(url).includes('/divisions'))).toBe(false);
    expect(mockGet.mock.calls.some(([url]) => String(url).includes('NaN'))).toBe(false);
    view.unmount();
  });

  it('does not call the divisions API for an invalid route id', async () => {
    const view = renderPage(divisionRoutes(), '/admin/league/divisions/NaN');
    expect(await screen.findByLabelText('admin.league.name')).toBeTruthy();

    expect(mockGet.mock.calls.some(([url]) => String(url).includes('NaN'))).toBe(false);
    expect(mockGet.mock.calls.some(([url]) => String(url).includes('/divisions'))).toBe(false);
    view.unmount();
  });

  it('loads divisions after selecting a valid league', async () => {
    const view = renderPage(divisionRoutes(), '/admin/league/divisions');
    const select = (await screen.findByLabelText('admin.league.name')) as HTMLSelectElement;
    await waitFor(() => expect(select.disabled).toBe(false));
    fireEvent.change(select, { target: { value: '42' } });
    expect(select.value).toBe('42');

    await waitFor(() => expect(mockGet).toHaveBeenCalledWith('/admin/leagues/42/divisions'));
    expect(await screen.findByText('Division A')).toBeTruthy();
    view.unmount();
  });

  it('loads divisions directly for a valid route id', async () => {
    const view = renderPage(divisionRoutes(), '/admin/league/divisions/42');
    expect(await screen.findByText('Division A')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('/admin/leagues/42/divisions');
    view.unmount();
  });

  it('shows an API error instead of a false empty state', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url === '/admin/leagues/42/divisions') return Promise.reject(new Error('500'));
      return Promise.resolve({ data: { data: [], total: 0 } });
    });

    const view = renderPage(divisionRoutes(), '/admin/league/divisions/42');
    expect(await screen.findByText('common.error')).toBeTruthy();
    expect(screen.queryByText('common.no_results')).toBeNull();
    view.unmount();
  });
});
