import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ProfilePage from './ProfilePage';

interface MockUser {
  id: number;
  fullName: string;
  fullPhone: string;
  email: string;
  mainSportId: number;
  gender: string;
  birthDate: string;
  isPublic: boolean;
  coachStatus: string;
  isSeller: boolean;
  languageId: number | null;
  darkMode: string;
  playingHand: string;
  defaultCurrency: string;
  permissions: string[];
}

const state = vi.hoisted(() => ({
  baseUser: {
    id: 1,
    fullName: 'QA User',
    fullPhone: '+200000000000',
    email: 'qa@example.com',
    mainSportId: 22,
    gender: 'male',
    birthDate: '1995-05-05',
    isPublic: true,
    coachStatus: 'approved',
    isSeller: false,
    languageId: null,
    darkMode: 'system',
    playingHand: 'right',
    defaultCurrency: 'EGP',
  },
  user: null as MockUser | null,
}));

vi.mock('../../services/api', () => {
  const get = vi.fn((url: string) => {
    if (url === '/public/languages') {
      return Promise.resolve({ data: { data: [{ id: 1, code: 'en', native_name: 'English' }] } });
    }
    if (url === '/sports') return Promise.resolve({ data: [{ id: 22, name: 'Padel' }] });
    if (url === '/coaches/profile/me') {
      return Promise.resolve({
        data: {
          bio: 'QA',
          experience_years: 3,
          hourly_rate: 100,
          currency_code: 'EGP',
          is_available: true,
          is_verified: 1,
          sports: '[22]',
          certifications: '[]',
        },
      });
    }
    if (url === '/notification-preferences') return Promise.resolve({ data: { data: [] } });
    if (url === '/marketplace/player/status') return Promise.resolve({ data: { active: false } });
    return Promise.resolve({ data: { data: [] } });
  });
  return {
    default: {
      get,
      put: vi.fn(() => Promise.resolve({ data: {} })),
      post: vi.fn(() => Promise.resolve({ data: {} })),
      patch: vi.fn(() => Promise.resolve({ data: {} })),
      delete: vi.fn(() => Promise.resolve({ data: {} })),
    },
    authApi: { logout: vi.fn(), checkAuth: vi.fn(), refresh: vi.fn() },
  };
});

vi.mock('../../store/auth.store', () => ({
  useAuthStore: (selector: (slice: { user: MockUser | null; setUser: () => void }) => unknown) =>
    selector({ user: state.user, setUser: vi.fn() }),
}));

vi.mock('../../i18n', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key === 'profile.appearance.open_settings' ? 'Open appearance settings →' : key,
    locale: 'en',
  }),
  setLocale: vi.fn(),
}));
vi.mock('../../components/ui/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../store/theme.store', () => ({ syncUserThemePreference: vi.fn() }));

function setUser(permissions: string[]) {
  state.user = { ...state.baseUser, permissions };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin/profile']}>
        <Routes>
          <Route path="/admin/profile" element={<ProfilePage />} />
          <Route path="/admin/design-tokens" element={<div>admin-design-tokens-reached</div>} />
          <Route path="/settings/appearance" element={<div>consumer-appearance-reached</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.user = { ...state.baseUser, permissions: [] };
});

describe('CZ-LIVE-09 — profile appearance link target', () => {
  it('routes a platform admin to the admin Appearance Studio and shows the decoded arrow', async () => {
    setUser(['platform.admin', 'appearance.role-customize', 'sidebar.design-tokens']);
    renderPage();

    const link = await screen.findByRole('link', { name: 'Open appearance settings →' });
    expect(link.getAttribute('href')).toBe('/admin/design-tokens');

    fireEvent.click(link);
    expect(await screen.findByText('admin-design-tokens-reached')).toBeInTheDocument();
  });

  it('keeps the consumer appearance route for a role-customizer without platform.admin', async () => {
    setUser(['appearance.role-customize']);
    renderPage();

    const link = await screen.findByRole('link', { name: 'Open appearance settings →' });
    expect(link.getAttribute('href')).toBe('/settings/appearance');

    fireEvent.click(link);
    expect(await screen.findByText('consumer-appearance-reached')).toBeInTheDocument();
  });

  it('hides the admin destination from a platform admin without sidebar.design-tokens', async () => {
    setUser(['platform.admin', 'appearance.role-customize']);
    renderPage();

    expect(await screen.findByText('profile.appearance.banner')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Open appearance settings/ })).not.toBeInTheDocument();
  });

  it('hides the whole banner from a user without appearance.role-customize', async () => {
    setUser(['platform.admin', 'sidebar.design-tokens']);
    renderPage();

    expect(screen.queryByText('profile.appearance.banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Open appearance settings/ })).not.toBeInTheDocument();
  });
});
