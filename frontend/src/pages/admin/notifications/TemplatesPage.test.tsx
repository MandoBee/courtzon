import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TemplatesPage from './TemplatesPage';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  showToast: vi.fn(),
}));

const authState: { user: { permissions: string[] } | null } = {
  user: { permissions: [] },
};

vi.mock('../../../services/api', () => ({
  default: { get: (...args: unknown[]) => mocks.get(...args) },
}));
vi.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: typeof authState) => unknown) => selector(authState),
}));
vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));
vi.mock('../../../components/ui', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
  SkeletonRow: () => <div data-testid="skeleton" />,
}));
vi.mock('../../../i18n', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    locale: 'en',
  }),
}));

const TEMPLATE = {
  id: 1,
  code: 'WELCOME',
  notification_type_id: 2,
  name: 'Welcome template',
  description: null,
  event_name: 'booking.created',
  locale: 'en',
  title_template: 'Welcome',
  body_template: 'Hello',
  content_format: 'handlebars',
  status: 'draft',
  version: 1,
  is_default: false,
  is_active: true,
  variables: null,
  created_at: '2026-11-29T00:00:00.000Z',
  updated_at: '2026-11-29T00:00:00.000Z',
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TemplatesPage />
    </QueryClientProvider>,
  );
}

function mockGet(templatesResponse: unknown) {
  mocks.get.mockImplementation((url: string) =>
    url === '/admin/templates'
      ? Promise.resolve(templatesResponse)
      : Promise.resolve({ data: { data: [] } }),
  );
}

describe('CZ-LIVE-03 TemplatesPage states', () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.showToast.mockReset();
    authState.user = { permissions: ['notification_templates.view', 'notification_templates.create'] };
  });

  it('renders returned templates and pagination', async () => {
    mockGet({
      data: {
        data: [TEMPLATE],
        pagination: { total: 21, page: 1, limit: 20, totalPages: 2 },
      },
    });

    renderPage();

    expect(await screen.findByText('Welcome template')).toBeTruthy();
    expect(screen.getByText('booking.created')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(mocks.get).toHaveBeenCalledWith('/admin/templates', {
      params: { page: 1, limit: 20, q: undefined, status: undefined },
    });
  });

  it('renders a legitimate empty state for an empty dataset', async () => {
    mockGet({
      data: {
        data: [],
        pagination: { total: 0, page: 1, limit: 20, totalPages: 0 },
      },
    });

    renderPage();

    expect(await screen.findByText('templates.empty')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders an error state, not an empty state, when the API fails', async () => {
    mocks.get.mockImplementation((url: string) =>
      url === '/admin/templates'
        ? Promise.reject(new Error('500'))
        : Promise.resolve({ data: { data: [] } }),
    );

    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('templates.empty')).toBeNull();

    const callsBeforeRetry = mocks.get.mock.calls.length;
    fireEvent.click(screen.getByText('common.retry'));
    await waitFor(() => expect(mocks.get.mock.calls.length).toBeGreaterThan(callsBeforeRetry));
  });

  it('keeps the create action permission-gated', async () => {
    mockGet({
      data: {
        data: [],
        pagination: { total: 0, page: 1, limit: 20, totalPages: 0 },
      },
    });
    authState.user = { permissions: ['notification_templates.view'] };

    renderPage();

    await screen.findByText('templates.empty');
    expect(screen.queryByText('templates.create')).toBeNull();
  });
});
