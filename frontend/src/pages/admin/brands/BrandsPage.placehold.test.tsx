import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BrandsPage from './BrandsPage';

/**
 * CZ-017 — the Brands admin list must never request `placehold.co`.
 * Placeholder logos render the deterministic local letter fallback; uploaded
 * logos keep working; the CRUD rows remain intact.
 */
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mocks.get(...args),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../../../components/ui', () => ({
  Button: ({ children, onClick, loading }: { children: ReactNode; onClick?: () => void; loading?: boolean }) => (
    <button type="button" onClick={onClick} disabled={loading}>{children}</button>
  ),
  Spinner: () => <div data-testid="spinner">Loading</div>,
  EntityImage: ({ src, name, alt }: { src?: string | null; name?: string; alt?: string }) =>
    src ? <img src={src} alt={alt ?? name ?? ''} /> : <span>{(name ?? '?').charAt(0)}</span>,
}));

vi.mock('../../../permissions/Can', () => ({
  Can: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));

vi.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { permissions: string[] } }) => unknown) =>
    selector({ user: { permissions: ['*'] } }),
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <BrandsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.showToast.mockReset();
  mocks.get.mockImplementation((url: string) => {
    if (url === '/admin/brands') {
      return Promise.resolve({
        data: {
          data: [
            { id: 1, name: 'Nike', slug: 'nike', description: null, logo_url: 'https://placehold.co/200x80/eee/333?text=Nike', website: null, country: 'USA', sort_order: 0, is_active: 1 },
            { id: 2, name: 'Adidas', slug: 'adidas', description: null, logo_url: '/uploads/brands/adidas.png', website: null, country: 'Germany', sort_order: 1, is_active: 1 },
            { id: 3, name: 'Puma', slug: 'puma', description: null, logo_url: null, website: null, country: 'Germany', sort_order: 2, is_active: 1 },
          ],
        },
      });
    }
    return Promise.resolve({ data: { data: [] } });
  });
});

describe('CZ-017 Brands page logo origins', () => {
  it('never emits a placehold.co image request', async () => {
    const { container } = renderPage();
    await waitFor(() => expect(screen.getByText('Nike')).toBeTruthy());

    expect(container.querySelectorAll('img[src*="placehold.co"]')).toHaveLength(0);
    expect(container.innerHTML).not.toContain('placehold.co');
  });

  it('renders local letter fallbacks for placeholder and missing logos', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Adidas')).toBeTruthy());

    expect(screen.getAllByText('N').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('P').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the uploaded logo and the CRUD rows intact', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Adidas')).toBeTruthy());

    const img = screen.getByRole('img', { name: 'Adidas' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('/uploads/brands/adidas.png');
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(3);
  });
});
