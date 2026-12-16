import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

/**
 * B38-R2 — Wallet top-up client key lifecycle.
 *
 * - an uncertain (network) failure keeps the SAME key on retry;
 * - an explicit card cancel ends the operation (next attempt = new key);
 * - editing the amount ends the operation (new key).
 */

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockShowToast = vi.fn();

vi.mock('../../services/api', () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

vi.mock('../../components/ui/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../store/auth.store', () => ({
  useAuthStore: Object.assign(
    (selector: (state: { user: { id: number; permissions: string[] } }) => unknown) =>
      selector({ user: { id: 1, permissions: ['*'] } }),
    { getState: () => ({ user: { id: 1, permissions: ['*'], defaultCurrency: 'EGP' } }) },
  ),
}));

vi.mock('../../hooks/usePaymentConfirm', () => ({
  usePaymentConfirm: () => ({
    state: 'idle',
    confirm: vi.fn().mockResolvedValue({ confirmed: false }),
  }),
}));

vi.mock('../../components/payment/PaymobPixelCard', () => ({
  default: ({ onCancel }: { onCancel: () => void }) => <button onClick={onCancel}>CANCEL_PIXEL</button>,
}));

vi.mock('../../components/payment/PaymentStatusPoller', () => ({
  default: ({ endpoint }: { endpoint: string }) => <div>POLLING:{endpoint}</div>,
}));

import WalletPage from './WalletPage';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={['/wallet']}>
      <QueryClientProvider client={qc}>
        <WalletPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function depositCalls() {
  return mockPost.mock.calls.filter((call) => call[0] === '/wallets/deposit');
}

function depositKeys() {
  return depositCalls().map((call) => (call[1] as { idempotencyKey?: string } | undefined)?.idempotencyKey);
}

async function fillAndSubmit(amount = '250') {
  const amountInput = await screen.findByPlaceholderText('player.wallet.deposit_placeholder');
  fireEvent.change(amountInput, { target: { value: amount } });
  fireEvent.click(await screen.findByRole('button', { name: 'Card' }));
  const submit = screen.getByRole('button', { name: 'player.wallet.deposit_button' });
  fireEvent.click(submit);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockImplementation((url: string) => {
    if (url === '/wallets/me') {
      return Promise.resolve({ data: { id: 1, balance: 100, reserved_balance: 0, currencyCode: 'EGP', isLocked: false } });
    }
    if (url === '/public/payment-methods') {
      return Promise.resolve({ data: { data: [{ id: 1, slug: 'card', name: 'Card' }] } });
    }
    if (url === '/wallets/transactions') {
      return Promise.resolve({ data: { data: [], total: 0 } });
    }
    return Promise.resolve({ data: {} });
  });
  mockPost.mockResolvedValue({
    data: { success: false, clientSecret: 'cs_test', paymentId: 9, status: 'pending' },
  });
});

describe('WalletPage — B38-R2 idempotency key lifecycle', () => {
  it('sends a client idempotency key with the deposit request', async () => {
    renderPage();
    await fillAndSubmit();

    await waitFor(() => expect(depositCalls().length).toBe(1));
    expect(depositKeys()[0]).toBeTruthy();
    expect(depositCalls()[0][1]).toMatchObject({ amount: 250, paymentMethod: 'card' });
  });

  it('reuses the same key when an uncertain (network) failure is retried', async () => {
    mockPost.mockImplementationOnce(() => Promise.reject(new Error('Network Error')));

    renderPage();
    await fillAndSubmit();
    await waitFor(() => expect(depositCalls().length).toBe(1));

    // Retry the identical operation.
    fireEvent.click(screen.getByRole('button', { name: 'player.wallet.deposit_button' }));
    await waitFor(() => expect(depositCalls().length).toBe(2));

    expect(depositKeys()[0]).toBe(depositKeys()[1]);
  });

  it('starts a new operation (new key) after an explicit card cancel', async () => {
    renderPage();
    await fillAndSubmit();
    await waitFor(() => expect(depositCalls().length).toBe(1));

    fireEvent.click(await screen.findByText('CANCEL_PIXEL'));

    fireEvent.click(screen.getByRole('button', { name: 'player.wallet.deposit_button' }));
    await waitFor(() => expect(depositCalls().length).toBe(2));

    expect(depositKeys()[0]).toBeTruthy();
    expect(depositKeys()[1]).toBeTruthy();
    expect(depositKeys()[1]).not.toBe(depositKeys()[0]);
  });

  it('starts a new operation (new key) when the amount changes after a failure', async () => {
    mockPost.mockImplementationOnce(() => Promise.reject(new Error('Network Error')));

    renderPage();
    await fillAndSubmit('250');
    await waitFor(() => expect(depositCalls().length).toBe(1));

    const amountInput = screen.getByPlaceholderText('player.wallet.deposit_placeholder');
    fireEvent.change(amountInput, { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'player.wallet.deposit_button' }));
    await waitFor(() => expect(depositCalls().length).toBe(2));

    expect(depositKeys()[0]).not.toBe(depositKeys()[1]);
    expect(depositCalls()[1][1]).toMatchObject({ amount: 300 });
  });

  it('watches an already-open top-up instead of starting a second intention', async () => {
    // Server-side duplicate guard: an earlier top-up of this amount is still open
    // (e.g. the page was reloaded and the original client key was lost).
    mockPost.mockResolvedValue({
      data: {
        success: false,
        clientSecret: null,
        status: 'processing',
        paymentId: 9,
        message: 'A top-up of this amount is already being processed.',
      },
    });

    renderPage();
    await fillAndSubmit();

    await waitFor(() => expect(depositCalls().length).toBe(1));
    expect(await screen.findByText('POLLING:/payments/status/9')).toBeTruthy();
    // Exactly one request: the UI never initiates a second payable intention.
    expect(depositCalls().length).toBe(1);
  });

  it('keeps the key and surfaces the message when the backend cannot verify existing top-ups (503)', async () => {
    const message = 'We could not verify your existing top-ups right now. Please try again in a moment.';
    mockPost.mockImplementationOnce(() => Promise.reject({
      response: {
        status: 503,
        data: { error: 'SERVICE_UNAVAILABLE', code: 'SYSTEM_SERVICE_UNAVAILABLE', message },
      },
    }));

    renderPage();
    await fillAndSubmit();
    await waitFor(() => expect(depositCalls().length).toBe(1));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(message, 'error'));

    // A 5xx is transient: the retry must reuse the SAME key so the retry can
    // never create a second intention once the backend can verify again.
    fireEvent.click(screen.getByRole('button', { name: 'player.wallet.deposit_button' }));
    await waitFor(() => expect(depositCalls().length).toBe(2));
    expect(depositKeys()[1]).toBe(depositKeys()[0]);
  });
});
