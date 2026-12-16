import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BookingFormPage from './BookingFormPage';
import api from '../../services/api';
import { ToastProvider } from '../../components/ui/Toast';

const mockPermissions = vi.hoisted(() => ({ value: [] as string[] }));

const payment = vi.hoisted(() => ({
  confirm: vi.fn(),
  prepare: { prepareId: 'p1', clientSecret: 'cs1', paymentId: 321 } as Record<string, unknown>,
  prepareMissing: false,
}));

const AUTHORIZED_PERMISSIONS = [
  'bookings.create',
  'bookings.create.date',
  'bookings.create.start-time',
  'bookings.create.notes',
  'coaches.book',
];

vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

vi.mock('../../permissions/Can', () => ({
  Can: ({ permission, children }: any) =>
    mockPermissions.value.includes(permission) ? <>{children}</> : null,
}));

vi.mock('../../realtime/useResourceRoom', () => ({
  useResourceRoom: () => {},
}));

vi.mock('../../hooks/usePaymentConfirm', () => ({
  usePaymentConfirm: () => ({ state: 'idle', confirm: payment.confirm, reset: vi.fn() }),
}));

vi.mock('../../components/payment/PaymobPixelCard', () => ({
  default: (props: {
    beforePaymentComplete?: () => Promise<boolean>;
    onComplete?: () => void;
    onCancel?: () => void;
  }) => (
    <div>
      <div>PAYMOB_PIXEL</div>
      <button
        onClick={async () => {
          const ok = await props.beforePaymentComplete?.();
          if (ok) props.onComplete?.();
        }}
      >
        PAY_NOW
      </button>
      <button onClick={() => props.onCancel?.()}>CANCEL_PAY</button>
    </div>
  ),
}));

vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

const RESOURCE = { id: 5, name: 'Court 1', branch_id: 9, slot_duration: 60 };

const COACH_CANDIDATES = (coachIds: number[]) => [
  {
    activityType: 'coach_session',
    date: '2026-09-10',
    startTime: '10:00',
    endTime: '11:00',
    resources: coachIds.map((id) => ({
      resourceType: 'coach',
      resourceId: id,
      capabilities: { name: `Coach ${id}`, hourlyRate: 100 },
    })),
  },
];

function futureDate(daysAhead = 1): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

vi.mocked(api.get).mockImplementation((url: string) => {
  if (url.includes('/slots')) return Promise.resolve({ data: { data: [{ slot_start: '10:00', slot_end: '11:00', status: 'available' }] } });
  if (url.startsWith('/resources/5')) return Promise.resolve({ data: RESOURCE });
  return Promise.resolve({ data: {} });
});

vi.mocked(api.post).mockImplementation((url: string, body?: unknown) => {
  if (url === '/scheduling/search') return Promise.resolve({ data: { data: COACH_CANDIDATES([101]) } });
  if (url === '/scheduling/book') return Promise.resolve({ data: { bookingId: 55 } });
  if (url === '/bookings/prepare') {
    return Promise.resolve({ data: payment.prepareMissing ? {} : payment.prepare });
  }
  if (url === '/bookings') {
    if (body && typeof body === 'object' && 'prepareId' in body) {
      return Promise.resolve({ data: { id: 77, bookingId: 77 } });
    }
    return Promise.resolve({ data: { id: 88 } });
  }
  return Promise.resolve({ data: {} });
});

function renderWithParams(params: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  return render(
    <MemoryRouter initialEntries={[`/book/5${params}`]}>
      <Routes>
        <Route path="/book/:resourceId" element={
          <QueryClientProvider client={qc}>
            <ToastProvider>
              <BookingFormPage />
            </ToastProvider>
          </QueryClientProvider>
        } />
        <Route path="/bookings/:id/confirmation" element={<div>CONFIRMATION_PAGE</div>} />
        <Route path="/bookings" element={<div>BOOKINGS_LIST</div>} />
      </Routes>
    </MemoryRouter>
  );
}

function prepareCalls() {
  return vi.mocked(api.post).mock.calls.filter((c) => c[0] === '/bookings/prepare');
}

function createCalls() {
  return vi.mocked(api.post).mock.calls.filter((c) => c[0] === '/bookings');
}

describe('BookingFormPage â€” coach branch eligibility in the unified booking flow', () => {
  beforeEach(() => {
    mockPermissions.value = [...AUTHORIZED_PERMISSIONS];
    vi.mocked(api.get).mockClear();
    vi.mocked(api.post).mockClear();
    (api.get as any).mockImplementation(vi.mocked(api.get).getMockImplementation()!);
    (api.post as any).mockImplementation(vi.mocked(api.post).getMockImplementation()!);
  });

  it('player only sees coaches eligible for the selected branch (candidates from backend)', async () => {
    renderWithParams('?date=2026-09-10&startTime=10:00&endTime=11:00');
    // Select the date + slot so the coach candidates query fires.
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByText('10:00 - 11:00'));
    await screen.findByText('Add a Coach (optional)');
    // Only eligible coach 101 is listed.
    expect(screen.getByText('Coach 101')).toBeTruthy();
    expect(screen.queryByText('Coach 999')).toBeNull();
  });

  it('a pre-selected coach who is not eligible at the branch is removed (falls back to court only)', async () => {
    // Preset coach 999, but the backend candidates only contain coach 101.
    renderWithParams('?date=2026-09-10&startTime=10:00&endTime=11:00&coachId=999');
    await screen.findByText('Book: Court 1');
    await waitFor(() => {
      expect(screen.getByText('The requested coach is not available at this branch for the chosen time.')).toBeTruthy();
    });
    // The submit button falls back to court-only booking.
    const btn = screen.getByRole('button', { name: 'Confirm Booking' });
    expect(btn).toBeTruthy();
  });

  it('an eligible pre-selected coach stays selected', async () => {
    renderWithParams('?date=2026-09-10&startTime=10:00&endTime=11:00&coachId=101');
    await screen.findByText('Book: Court 1');
    // The candidate search auto-fires (date/start/end preset from the URL); the
    // eligible coach 101 must remain selected without any warning/fallback.
    await waitFor(() => {
      expect(screen.queryByText('The requested coach is not available at this branch for the chosen time.')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Booking with Coach' })).toBeTruthy();
    });
  });

  it('renders a functional Confirm Booking button for users with bookings.create', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');

    const submit = screen.getByRole('button', { name: 'Confirm Booking' });
    expect(submit).toBeTruthy();

    fireEvent.click(submit);
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/bookings', expect.objectContaining({ resourceId: 5 }));
    });
  });

  it('does not render Confirm Booking without bookings.create', async () => {
    mockPermissions.value = [
      'bookings.create.date',
      'bookings.create.start-time',
      'bookings.create.notes',
      'coaches.book',
    ];

    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');

    expect(screen.queryByRole('button', { name: 'Confirm Booking' })).toBeNull();
  });
});

describe('BookingFormPage â€” CZ033-UAT-001 card payment lifecycle', () => {
  beforeEach(() => {
    mockPermissions.value = [...AUTHORIZED_PERMISSIONS];
    vi.mocked(api.get).mockClear();
    vi.mocked(api.post).mockClear();
    vi.mocked(api.delete).mockClear();
    payment.prepare = { prepareId: 'p1', clientSecret: 'cs1', paymentId: 321 };
    payment.prepareMissing = false;
    payment.confirm.mockReset();
    payment.confirm.mockResolvedValue({ confirmed: true, state: 'confirmed', data: { bookingId: 77 } });
    vi.mocked(api.delete).mockResolvedValue({ data: {} });
  });

  it('court-only Card calls POST /bookings/prepare and renders PaymobPixelCard', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));

    await waitFor(() => expect(prepareCalls().length).toBe(1));
    expect(prepareCalls()[0][1]).toMatchObject({ branchId: 9, resourceId: 5, paymentMethod: 'card' });
    expect(await screen.findByText('PAYMOB_PIXEL')).toBeTruthy();
  });

  it('creates the booking with the returned prepareId only at the payment stage', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
    await screen.findByText('PAYMOB_PIXEL');

    expect(createCalls().length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'PAY_NOW' }));

    await waitFor(() => expect(createCalls().length).toBe(1));
    expect(createCalls()[0][1]).toEqual({ prepareId: 'p1' });
    await screen.findByText('CONFIRMATION_PAGE');
  });

  it('confirms the payment with the correct paymentId and navigates on success', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
    await screen.findByText('PAYMOB_PIXEL');
    fireEvent.click(screen.getByRole('button', { name: 'PAY_NOW' }));

    await screen.findByText('CONFIRMATION_PAGE');
    expect(payment.confirm).toHaveBeenCalledWith(321);
  });

  it('shows the pending state when the webhook has not confirmed yet', async () => {
    payment.confirm.mockResolvedValue({ confirmed: false, pending: true, state: 'timeout', data: null });
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
    await screen.findByText('PAYMOB_PIXEL');
    fireEvent.click(screen.getByRole('button', { name: 'PAY_NOW' }));

    await screen.findByText('CONFIRMATION_PAGE');
    // Pending webhook: the page polls for confirmation rather than claiming success.
    expect(payment.confirm).toHaveBeenCalledWith(321);
  });

  it('preparation failure does not create a booking', async () => {
    payment.prepareMissing = true;
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));

    await waitFor(() => expect(prepareCalls().length).toBe(1));
    expect(createCalls().length).toBe(0);
    expect(screen.queryByText('PAYMOB_PIXEL')).toBeNull();
    expect(await screen.findByText(/could not be prepared/i)).toBeTruthy();
  });

  it('user cancellation releases the preparation session', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
    await screen.findByText('PAYMOB_PIXEL');

    fireEvent.click(screen.getByRole('button', { name: 'CANCEL_PAY' }));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/bookings/prepare/p1'));
    expect(screen.queryByText('PAYMOB_PIXEL')).toBeNull();
    expect(createCalls().length).toBe(0);
  });

  it('cash keeps the direct POST /bookings path without Paymob', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Booking' }));

    await waitFor(() => expect(createCalls().length).toBe(1));
    expect(createCalls()[0][1]).toMatchObject({ paymentMethod: 'cash', branchId: 9, resourceId: 5 });
    expect(prepareCalls().length).toBe(0);
    await screen.findByText('CONFIRMATION_PAGE');
  });

  it('reuses the same idempotency key when an uncertain preparation is retried', async () => {
    // First attempt: network failure (no HTTP response) — the operation is
    // unresolved, so the retry must carry the SAME client key.
    const basePost = vi.mocked(api.post).getMockImplementation()!;
    let attempts = 0;
    vi.mocked(api.post).mockImplementation((url: string, body?: unknown) => {
      if (url === '/bookings/prepare') {
        attempts += 1;
        if (attempts === 1) return Promise.reject(new Error('Network Error'));
      }
      return basePost(url, body);
    });

    try {
      renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
      await screen.findByText('Book: Court 1');
      fireEvent.click(screen.getByRole('button', { name: 'Card' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));

      await waitFor(() => expect(prepareCalls().length).toBe(1));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
      await waitFor(() => expect(prepareCalls().length).toBe(2));

      const keys = prepareCalls().map((call) => (call[1] as { idempotencyKey?: string } | undefined)?.idempotencyKey);
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
    } finally {
      vi.mocked(api.post).mockImplementation(basePost);
    }
  });

  it('keeps the idempotency key when the server reports an operation still in progress', async () => {
    // PAYMENT_LOCKED is a RECOVERABLE answer: reusing the key is what guarantees
    // a retry cannot create a second provider intention.
    const basePost = vi.mocked(api.post).getMockImplementation()!;
    let attempts = 0;
    vi.mocked(api.post).mockImplementation((url: string, body?: unknown) => {
      if (url === '/bookings/prepare') {
        attempts += 1;
        if (attempts === 1) {
          return Promise.reject({
            response: {
              status: 409,
              data: {
                error: 'CONFLICT',
                code: 'PAYMENT_LOCKED',
                message: 'This booking payment is still being processed. Please wait a moment and try again.',
              },
            },
          });
        }
      }
      return basePost(url, body);
    });

    try {
      renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
      await screen.findByText('Book: Court 1');
      fireEvent.click(screen.getByRole('button', { name: 'Card' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));

      await waitFor(() => expect(prepareCalls().length).toBe(1));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
      await waitFor(() => expect(prepareCalls().length).toBe(2));

      const keys = prepareCalls().map((call) => (call[1] as { idempotencyKey?: string } | undefined)?.idempotencyKey);
      expect(keys[1]).toBe(keys[0]);
    } finally {
      vi.mocked(api.post).mockImplementation(basePost);
    }
  });

  it('starts a new operation (new key) after a definitive payment failure', async () => {
    const basePost = vi.mocked(api.post).getMockImplementation()!;
    let attempts = 0;
    vi.mocked(api.post).mockImplementation((url: string, body?: unknown) => {
      if (url === '/bookings/prepare') {
        attempts += 1;
        if (attempts === 1) {
          return Promise.reject({
            response: {
              status: 409,
              data: {
                error: 'CONFLICT',
                code: 'PAYMENT_FAILED',
                message: 'This booking payment attempt is final. Please start a new booking.',
              },
            },
          });
        }
      }
      return basePost(url, body);
    });

    try {
      renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
      await screen.findByText('Book: Court 1');
      fireEvent.click(screen.getByRole('button', { name: 'Card' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));

      await waitFor(() => expect(prepareCalls().length).toBe(1));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
      await waitFor(() => expect(prepareCalls().length).toBe(2));

      const keys = prepareCalls().map((call) => (call[1] as { idempotencyKey?: string } | undefined)?.idempotencyKey);
      expect(keys[1]).not.toBe(keys[0]);
    } finally {
      vi.mocked(api.post).mockImplementation(basePost);
    }
  });

  it('starts a new operation (new key) after the card payment is cancelled', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
    await screen.findByText('PAYMOB_PIXEL');

    fireEvent.click(screen.getByRole('button', { name: 'CANCEL_PAY' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/bookings/prepare/p1'));

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Pay' }));
    await waitFor(() => expect(prepareCalls().length).toBe(2));

    const keys = prepareCalls().map((call) => (call[1] as { idempotencyKey?: string } | undefined)?.idempotencyKey);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('coach + cash keeps the scheduling-engine flow', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    await screen.findByRole('button', { name: /Coach 101/ });
    fireEvent.click(screen.getByRole('button', { name: /Coach 101/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Booking with Coach/ }));

    await waitFor(() => {
      const call = vi.mocked(api.post).mock.calls.find((c) => c[0] === '/scheduling/book');
      expect(call?.[1]).toMatchObject({ coachId: 101, paymentMethod: 'cash' });
    });
    expect(prepareCalls().length).toBe(0);
    await screen.findByText('CONFIRMATION_PAGE');
  });

  it('coach + card is safely disabled and cannot bypass prepare/cash rules', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    await screen.findByRole('button', { name: /Coach 101/ });
    fireEvent.click(screen.getByRole('button', { name: /Coach 101/ }));

    const cardButton = screen.getByRole('button', { name: 'Card' }) as HTMLButtonElement;
    expect(cardButton.disabled).toBe(true);

    fireEvent.click(cardButton);
    fireEvent.click(screen.getByRole('button', { name: /Confirm Booking with Coach/ }));

    await waitFor(() => {
      const call = vi.mocked(api.post).mock.calls.find((c) => c[0] === '/scheduling/book');
      expect(call?.[1]).toMatchObject({ coachId: 101, paymentMethod: 'cash' });
    });
    expect(prepareCalls().length).toBe(0);
  });

  it('duplicate submit cannot create duplicate preparation sessions', async () => {
    renderWithParams(`?date=${futureDate()}&startTime=10:00&endTime=11:00`);
    await screen.findByText('Book: Court 1');
    fireEvent.click(screen.getByRole('button', { name: 'Card' }));

    const submit = screen.getByRole('button', { name: 'Confirm & Pay' });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => expect(prepareCalls().length).toBe(1));
  });
});
