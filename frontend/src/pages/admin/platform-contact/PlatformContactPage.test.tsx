import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PlatformContactPage from './PlatformContactPage';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  showToast: vi.fn(),
  storeFetch: vi.fn(),
  permissions: ['*'] as string[],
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
vi.mock('../../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../permissions/Can', () => ({
  Can: ({
    permission,
    children,
    fallback = null,
  }: {
    permission: string;
    children: ReactNode;
    fallback?: ReactNode;
  }) => {
    const allowed = mocks.permissions.includes('*') || mocks.permissions.includes(permission);
    return <>{allowed ? children : fallback}</>;
  },
}));
vi.mock('../../../hooks/useCan', () => ({
  useCan: () => ({
    can: (permission: string) =>
      mocks.permissions.includes('*') || mocks.permissions.includes(permission),
    permissions: mocks.permissions,
  }),
}));
vi.mock('../../../store/platform-contact.store', () => ({
  EMPTY_PLATFORM_CONTACT: {
    supportEmail: '',
    supportPhone: '',
    address: '',
    latitude: '',
    longitude: '',
    mapUrl: '',
  },
  usePlatformContactStore: {
    getState: () => ({ fetch: mocks.storeFetch }),
  },
}));

const CONTACT = {
  supportEmail: 'support@example.com',
  supportPhone: '+20 100 000 0000',
  address: '123 Example Street',
  latitude: '30.0444',
  longitude: '31.2357',
  mapUrl: 'https://maps.example.test/place',
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PlatformContactPage />
    </QueryClientProvider>,
  );
}

function input(name: string): HTMLInputElement | HTMLTextAreaElement {
  return document.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLTextAreaElement;
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.put.mockReset();
  mocks.showToast.mockReset();
  mocks.storeFetch.mockReset();
  mocks.permissions = ['*'];
  mocks.get.mockResolvedValue({ data: { data: CONTACT } });
  mocks.put.mockImplementation(async (_url: string, payload: unknown) => ({
    data: { data: payload },
  }));
  mocks.storeFetch.mockResolvedValue(undefined);
});

describe('PlatformContactPage', () => {
  it('renders all six canonical fields with values and save control', async () => {
    renderPage();

    expect(await screen.findByText('admin.platform_contact.title')).toBeTruthy();
    expect(screen.getByText('admin.platform_contact.subtitle')).toBeTruthy();
    await waitFor(() => expect(input('supportEmail')).not.toBeNull());
    expect(input('supportEmail').value).toBe(CONTACT.supportEmail);
    expect(input('supportPhone').value).toBe(CONTACT.supportPhone);
    expect(input('address').value).toBe(CONTACT.address);
    expect(input('latitude').value).toBe(CONTACT.latitude);
    expect(input('longitude').value).toBe(CONTACT.longitude);
    expect(input('mapUrl').value).toBe(CONTACT.mapUrl);
    expect(screen.getByRole('button', { name: 'admin.platform_contact.save' })).toBeTruthy();
  });

  it('denies rendering and skips admin API access without platform-contact.view', async () => {
    mocks.permissions = [];
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('admin.platform_contact.permission_denied');
    expect(mocks.get).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'admin.platform_contact.save' })).toBeNull();
  });

  it('shows a read-only state without edit controls for view-only users', async () => {
    mocks.permissions = ['platform-contact.view'];
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('admin.platform_contact.read_only'),
    );
    expect(input('supportEmail')).toBeNull();
    expect(screen.queryByRole('button', { name: 'admin.platform_contact.save' })).toBeNull();
  });

  it('enforces field permissions and submits untouched hidden values unchanged', async () => {
    mocks.permissions = [
      'platform-contact.view',
      'platform-contact.edit',
      'platform-contact.edit.support-email',
      'platform-contact.edit.phone',
    ];
    renderPage();

    await waitFor(() => expect(input('supportEmail')).not.toBeNull());
    expect(input('supportPhone')).not.toBeNull();
    expect(input('address')).toBeNull();
    expect(input('latitude')).toBeNull();
    expect(input('longitude')).toBeNull();
    expect(input('mapUrl')).toBeNull();

    fireEvent.change(input('supportPhone'), { target: { value: ' +20 100 000 0001 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'admin.platform_contact.save' }));

    await waitFor(() => expect(mocks.put).toHaveBeenCalledTimes(1));
    expect(mocks.put).toHaveBeenCalledWith('/admin/platform-contact', {
      supportEmail: CONTACT.supportEmail,
      supportPhone: '+20 100 000 0001',
      address: CONTACT.address,
      latitude: CONTACT.latitude,
      longitude: CONTACT.longitude,
      mapUrl: CONTACT.mapUrl,
    });
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('admin.platform_contact.saved'));
    expect(mocks.storeFetch).toHaveBeenCalledTimes(1);
  });

  it('blocks duplicate submissions while save is pending', async () => {
    let resolvePut!: (value: unknown) => void;
    mocks.put.mockImplementationOnce(
      () => new Promise((resolve) => { resolvePut = resolve; }),
    );
    renderPage();
    const saveButton = await screen.findByRole('button', { name: 'admin.platform_contact.save' });
    const form = saveButton.closest('form')!;
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.put).toHaveBeenCalledTimes(1));
    const savingButton = screen.getByRole('button', { name: 'admin.platform_contact.saving' });
    expect(savingButton).toBeDisabled();
    fireEvent.submit(form);

    expect(mocks.put).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolvePut({ data: { data: CONTACT } });
    });
  });

  it('validates all fields and rejects unsafe URLs before calling the API', async () => {
    renderPage();
    await waitFor(() => expect(input('supportEmail')).not.toBeNull());

    fireEvent.change(input('supportEmail'), { target: { value: 'bad' } });
    fireEvent.change(input('supportPhone'), { target: { value: 'abc' } });
    fireEvent.change(input('latitude'), { target: { value: '91' } });
    fireEvent.change(input('longitude'), { target: { value: '-181' } });
    fireEvent.change(input('mapUrl'), {
      target: { value: 'https://user:pass@maps.example.test/private' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'admin.platform_contact.save' }));

    expect(await screen.findByText('admin.platform_contact.error.email_invalid')).toBeTruthy();
    expect(screen.getByText('admin.platform_contact.error.phone_invalid')).toBeTruthy();
    expect(screen.getByText('admin.platform_contact.error.latitude_invalid')).toBeTruthy();
    expect(screen.getByText('admin.platform_contact.error.longitude_invalid')).toBeTruthy();
    expect(screen.getByText('admin.platform_contact.error.map_url_invalid')).toBeTruthy();
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it('shows backend failure and never shows success toast when save is rejected', async () => {
    mocks.put.mockRejectedValueOnce({
      response: { data: { message: 'Backend rejected update' } },
    });
    renderPage();
    const saveButton = await screen.findByRole('button', { name: 'admin.platform_contact.save' });
    fireEvent.click(saveButton);

    await waitFor(() =>
      expect(mocks.showToast).toHaveBeenCalledWith('Backend rejected update', 'error'),
    );
    expect(mocks.showToast).not.toHaveBeenCalledWith('admin.platform_contact.saved');
    expect(mocks.storeFetch).not.toHaveBeenCalled();
  });

  it('shows load error and retries successfully', async () => {
    mocks.get
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: { data: CONTACT } });
    renderPage();

    expect(await screen.findByText('admin.platform_contact.load_error')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'admin.platform_contact.retry' }));
    await waitFor(() => expect(input('supportEmail')?.value).toBe(CONTACT.supportEmail));
  });
});
