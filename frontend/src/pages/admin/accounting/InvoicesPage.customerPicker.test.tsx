import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import InvoicesPage from './InvoicesPage';

/**
 * CZ-LIVE-08 regression: the invoice customer picker must use the registered
 * admin endpoint, map its { data, total } envelope, and keep the selected user.
 */
type ApiEnvelope = { data: { data?: Array<Record<string, unknown>>; total?: number } };

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mocks.get(...args),
    post: (...args: unknown[]) => mocks.post(...args),
  },
}));

vi.mock('../../../components/ui', () => ({
  Button: ({ children, onClick, loading }: { children: ReactNode; onClick?: () => void; loading?: boolean }) => (
    <button type="button" onClick={onClick} disabled={loading}>{children}</button>
  ),
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Spinner: () => <div data-testid="spinner">Loading…</div>,
  Pagination: () => null,
}));

vi.mock('../../../permissions/Can', () => ({
  Can: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));

function setupApi(users: () => Promise<ApiEnvelope>) {
  mocks.get.mockImplementation((url: string) => {
    switch (url) {
      case '/admin/accounting/invoices':
        return Promise.resolve({ data: { data: [], total: 0 } });
      case '/organisations':
        return Promise.resolve({ data: { data: [{ id: 1, name: 'Org A' }] } });
      case '/admin/users':
        return users();
      case '/admin/accounting/tax-rates':
        return Promise.resolve({ data: { data: [] } });
      default:
        return Promise.resolve({ data: { data: [], total: 0 } });
    }
  });
}

function userSelect(): HTMLSelectElement {
  const select = screen.getByText('User').parentElement?.querySelector('select');
  if (!select) throw new Error('User select not found');
  return select as HTMLSelectElement;
}

function optionLabels(): string[] {
  return Array.from(userSelect().options).map((option) => option.textContent ?? '');
}

async function openForm() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <InvoicesPage />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '+ New Invoice' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  setupApi(() => Promise.resolve({
    data: {
      data: [
        { id: 10, full_name: 'Jane Doe' },
        { id: 11, name: 'Fallback Name' },
      ],
      total: 2,
    },
  }));
});

describe('InvoicesPage — customer picker', () => {
  it('loads customers from /admin/users and maps the { data, total } envelope into options', async () => {
    await openForm();

    await waitFor(() => expect(optionLabels()).toContain('Jane Doe'));

    expect(mocks.get).toHaveBeenCalledWith('/admin/users', { params: { limit: 200 } });
    expect(mocks.get).not.toHaveBeenCalledWith('/users', expect.anything());
    expect(optionLabels()).toEqual(['None', 'Jane Doe', 'Fallback Name']);
    expect(Array.from(userSelect().options).map((option) => option.value)).toEqual(['', '10', '11']);
  });

  it('keeps the chosen customer selected in the invoice form', async () => {
    await openForm();
    await waitFor(() => expect(optionLabels()).toContain('Jane Doe'));

    fireEvent.change(userSelect(), { target: { value: '11' } });

    expect(userSelect().value).toBe('11');
  });

  it('shows only the None option while the customer request is still loading', async () => {
    let resolveUsers: ((value: ApiEnvelope) => void) | undefined;
    const pending = new Promise<ApiEnvelope>((resolve) => { resolveUsers = resolve; });
    setupApi(() => pending);

    await openForm();
    expect(optionLabels()).toEqual(['None']);

    resolveUsers?.({ data: { data: [{ id: 9, full_name: 'Late User' }], total: 1 } });
    await waitFor(() => expect(optionLabels()).toEqual(['None', 'Late User']));
  });

  it('renders an empty picker when the admin users response contains no records', async () => {
    setupApi(() => Promise.resolve({ data: { data: [], total: 0 } }));

    await openForm();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/admin/users', { params: { limit: 200 } }));

    expect(optionLabels()).toEqual(['None']);
    expect(screen.getByText('Invoices')).toBeTruthy();
  });

  it('does not break the invoice screen when the customer request fails', async () => {
    setupApi(() => Promise.reject(new Error('Forbidden')));

    await openForm();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/admin/users', { params: { limit: 200 } }));

    expect(screen.getByText('Invoices')).toBeTruthy();
    expect(optionLabels()).toEqual(['None']);
  });
});
