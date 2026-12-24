import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AppSettingsPage from './AppSettingsPage';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../../../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mocks.get(...args),
    put: (...args: unknown[]) => mocks.put(...args),
  },
}));
vi.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));
vi.mock('../../../permissions/Can', () => ({
  Can: ({ children }: { permission: string; children: ReactNode }) => <>{children}</>,
}));
vi.mock('../../../components/app-settings/AppSettingsImageUpload', () => ({
  default: ({ value }: { value?: string }) => <div data-testid="image-upload">{value ?? ''}</div>,
}));
vi.mock('./BankSettingsTab', () => ({
  default: () => <div data-testid="bank-settings" />,
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppSettingsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.put.mockReset();
  mocks.showToast.mockReset();
  mocks.get.mockResolvedValue({
    data: {
      data: [
        { setting_key: 'site_name', value: 'CourtZon' },
        { setting_key: 'site_tagline', value: 'Book. Play. Connect.' },
        { setting_key: 'support_email', value: 'legacy-support@example.com' },
        { setting_key: 'domain_name', value: 'courtzon.example' },
        { setting_key: 'maintenance_mode', value: false },
      ],
    },
  });
  mocks.put.mockResolvedValue({ data: { data: [] } });
});

describe('AppSettingsPage support_email decoupling', () => {
  it('does not render the legacy Support Email control and omits it from the save payload', async () => {
    renderPage();

    const save = await screen.findByRole('button', { name: 'Save settings' });
    expect(screen.queryByText('Support Email')).toBeNull();

    fireEvent.click(save);

    await waitFor(() => expect(mocks.put).toHaveBeenCalledTimes(1));
    const [url, body] = mocks.put.mock.calls[0] as [string, { settings: Record<string, unknown> }];
    expect(url).toBe('/admin/app-settings');
    expect(body.settings).toMatchObject({
      site_name: 'CourtZon',
      site_tagline: 'Book. Play. Connect.',
      domain_name: 'courtzon.example',
      maintenance_mode: false,
    });
    expect(body.settings).not.toHaveProperty('support_email');
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('App settings saved!'));
  });
});
