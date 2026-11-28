import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockGet = vi.fn();
const canSpy = vi.fn((permission?: string) => typeof permission === 'string');

vi.mock('../../../services/api', () => ({
  default: { get: (...args: unknown[]) => mockGet(...args) },
}));

vi.mock('../../../permissions/Can', () => ({
  Can: ({ permission, children }: { permission: string; children: ReactNode }) =>
    canSpy(permission) ? children : null,
}));

import AdminShippingRatesPage from './AdminShippingRatesPage';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AdminShippingRatesPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  canSpy.mockReturnValue(true);
  mockGet.mockImplementation(async (url: string) => {
    if (url === '/marketplace/admin/sellers') {
      return { data: { data: [{ id: 20, name: 'Tenant B', province: 'Cairo', city: 'Cairo' }], total: 1 } };
    }
    if (url === '/marketplace/admin/shipping-rates') {
      return { data: { data: [{ id: 1, province: 'Cairo', city: 'Cairo', delivery_type: 'standard', price: '10.00' }] } };
    }
    return { data: { data: [] } };
  });
});

describe('Phase 1F-9 — AdminShippingRatesPage endpoint integration', () => {
  it('calls the dedicated administrative endpoint without admin=true or a seller endpoint', async () => {
    renderPage();

    const button = await screen.findByRole('button', { name: /View Rates/i });
    expect(canSpy).toHaveBeenCalledWith('marketplace.admin.shipping-rates');
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledWith('/marketplace/admin/shipping-rates', { params: { orgId: 20 } });
    });
    expect(await screen.findByText('standard')).toBeTruthy();

    const calls = mockGet.mock.calls as Array<[string, unknown?]>;
    expect(calls.some(([url]) => url === '/marketplace/seller/shipping-rates')).toBe(false);
    expect(calls.some(([, config]) => JSON.stringify(config || {}).includes('admin'))).toBe(false);
  });
});
