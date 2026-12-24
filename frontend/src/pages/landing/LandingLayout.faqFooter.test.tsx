import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

interface ApiState {
  publishedSlugs: string[];
}

const state = vi.hoisted(() => ({
  publishedSlugs: ['faq', 'about', 'blog'] as string[],
}));

const apiMock = vi.hoisted(() => ({
  get: vi.fn((url: string) => {
    if (url === '/public/published-pages') {
      return Promise.resolve({ data: { data: state.publishedSlugs } });
    }
    if (url.startsWith('/public/translations/')) {
      return Promise.resolve({ data: { data: {} } });
    }
    if (url === '/public/languages') {
      return Promise.resolve({ data: { data: [] } });
    }
    return Promise.resolve({ data: {} });
  }),
}));

vi.mock('../../services/api', () => ({ default: apiMock }));

interface AppSettingsSlice {
  siteName: string;
}

vi.mock('../../store/app-settings.store', () => ({
  useAppSettingsStore: (selector?: (slice: AppSettingsSlice) => unknown) =>
    selector ? selector({ siteName: 'CourtZon' }) : { siteName: 'CourtZon' },
}));

const contactState = vi.hoisted(() => ({
  supportEmail: 'support@example.com',
  supportPhone: '+20 100 000 0000',
  address: '123 Example Street, Cairo',
  latitude: '',
  longitude: '',
  mapUrl: '',
  loaded: true,
  loading: false,
  fetch: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('../../store/platform-contact.store', () => ({
  usePlatformContactStore: (selector?: (slice: typeof contactState) => unknown) =>
    selector ? selector(contactState) : contactState,
}));

vi.mock('../../store/theme.store', () => ({
  useThemeStore: () => ({ resolved: 'light', setMode: vi.fn() }),
}));

vi.mock('../../components/branding/SiteLogo', () => ({
  default: () => <div data-testid="site-logo">CourtZon</div>,
}));

vi.mock('../../components/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../utils/scroll', () => ({ scrollToTop: vi.fn() }));

import LandingLayout from './LandingLayout';
import { useI18nStore } from '../../i18n';

function renderFooter() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route element={<LandingLayout />}>
            <Route path="/login" element={<div>login-page-content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  const stateForTest: ApiState = { publishedSlugs: ['faq', 'about', 'blog'] };
  state.publishedSlugs = stateForTest.publishedSlugs;
  apiMock.get.mockClear();
  contactState.supportEmail = 'support@example.com';
  contactState.supportPhone = '+20 100 000 0000';
  contactState.address = '123 Example Street, Cairo';
});

describe('CZ-LIVE-10 — landing footer FAQ label', () => {
  it('renders FAQ with the /faq href in English instead of the raw key', async () => {
    await useI18nStore.getState().setLocale('en');
    renderFooter();

    const link = await screen.findByRole('link', { name: 'FAQ' });
    expect(link.getAttribute('href')).toBe('/faq');
    expect(screen.queryByText('landing.nav.faq')).not.toBeInTheDocument();
  });

  it('renders the Arabic label with the /faq href when locale is ar', async () => {
    await useI18nStore.getState().setLocale('ar');
    renderFooter();

    const link = await screen.findByRole('link', { name: 'الأسئلة الشائعة' });
    expect(link.getAttribute('href')).toBe('/faq');
    expect(screen.queryByText('landing.nav.faq')).not.toBeInTheDocument();
  });

  it('keeps the FAQ link hidden when the FAQ CMS page is not published', async () => {
    state.publishedSlugs = ['about', 'blog'];
    await useI18nStore.getState().setLocale('en');
    renderFooter();

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'FAQ' })).not.toBeInTheDocument();
    });
    expect(screen.queryByText('landing.nav.faq')).not.toBeInTheDocument();
  });
});

describe('landing footer canonical contact details', () => {
  it('renders canonical support email/phone/address and no hardcoded email', async () => {
    await useI18nStore.getState().setLocale('en');
    renderFooter();

    const emailLink = await screen.findByRole('link', { name: 'support@example.com' });
    expect(emailLink.getAttribute('href')).toBe('mailto:support@example.com');
    const phoneLink = screen.getByRole('link', { name: '+20 100 000 0000' });
    expect(phoneLink.getAttribute('href')).toBe('tel:+201000000000');
    expect(screen.getByText('123 Example Street, Cairo')).toBeInTheDocument();
    expect(screen.queryByText('support@courtzon.com')).not.toBeInTheDocument();
    expect(document.querySelector('a[href="mailto:support@courtzon.com"]')).toBeNull();
  });

  it('hides unconfigured optional footer contact fields', async () => {
    contactState.supportEmail = '';
    contactState.supportPhone = '';
    contactState.address = '';
    await useI18nStore.getState().setLocale('en');
    renderFooter();

    await screen.findByRole('link', { name: 'FAQ' });
    expect(screen.queryByRole('link', { name: /mailto:/ })).not.toBeInTheDocument();
    expect(screen.queryByText('support@example.com')).not.toBeInTheDocument();
    expect(screen.queryByText('+20 100 000 0000')).not.toBeInTheDocument();
    expect(screen.queryByText('123 Example Street, Cairo')).not.toBeInTheDocument();
  });
});
