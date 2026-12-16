import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { Button, Input, Card, Modal } from '../../components/ui';
import { Can } from '../../permissions/Can';
import { useToast } from '../../components/ui/Toast';
import { useTranslation } from '../../i18n';
import { localToday } from '../../utils/dateRange';
import { useResourceRoom } from '../../realtime/useResourceRoom';
import { useState, useEffect, useRef } from 'react';
import { formatPrice } from '../../utils/currency';
import PaymobPixelCard from '../../components/payment/PaymobPixelCard';
import { usePaymentConfirm } from '../../hooks/usePaymentConfirm';
import { keyForOperation, operationFingerprint, type OperationKey } from '../../utils/idempotency';

const BookingSchema = z.object({
  bookingDate: z.string().min(1, 'Date is required'),
  startTime: z.string().min(1, 'Start time is required'),
  endTime: z.string().min(1, 'End time is required'),
  paymentMethod: z.enum(['cash', 'card']),
  notes: z.string().optional(),
});

type BookingForm = z.infer<typeof BookingSchema>;

/** Extract a safe API error message without an explicit `any`. */
function bookingErrorMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string } }; message?: string } | null | undefined;
  return e?.response?.data?.message || e?.message || fallback;
}

function getDayOfWeek(dateStr: string): number {
  const d = new Date(dateStr + 'T00:00:00');
  return d.getDay() === 0 ? 7 : d.getDay();
}

function durationFromWindow(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  return (eh * 60 + em) - (sh * 60 + sm);
}

export default function BookingFormPage() {
  const { resourceId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();
  const { t } = useTranslation();
  const today = localToday();
  const presetCoachId = searchParams.get('coachId') ? Number(searchParams.get('coachId')) : null;

  // Unified "Book a Coach" flow (Flow B): when arriving from a coach profile the
  // coach is pre-selected; it stays selected only while the coach is eligible at
  // the chosen court/branch for the chosen time, otherwise the booking falls back
  // to court-only with a notice.
  const [coachId, setCoachId] = useState<number | null>(presetCoachId);

  // CZ033-UAT-001 — card bookings must use the two-phase prepare → Paymob
  // Pixel → confirm flow (the same one BookingModal uses). The prepare session
  // holds the slot lock and the gateway intention; the booking row is created
  // only right before the payment is sent to Paymob, and the existing backend
  // confirm path links the payment and confirms only after verified payment.
  const [pixelClientSecret, setPixelClientSecret] = useState<string | null>(null);
  const [preparePaymentId, setPreparePaymentId] = useState<number | null>(null);
  const [pendingBookingId, setPendingBookingId] = useState<number | null>(null);
  const prepareIdRef = useRef<string | null>(null);
  // B38-R2 — stable client key for the current logical card-preparation attempt.
  const bookingKeyRef = useRef<OperationKey | null>(null);
  const pendingBookingIdRef = useRef<number | null>(null);
  const submitLockRef = useRef(false);
  const bookingCreateLockRef = useRef(false);
  const queryClient = useQueryClient();
  const { confirm: confirmPayment } = usePaymentConfirm();

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<BookingForm>({
    resolver: zodResolver(BookingSchema),
    defaultValues: {
      bookingDate: searchParams.get('date') || today,
      startTime: searchParams.get('startTime') || '',
      endTime: searchParams.get('endTime') || '',
      paymentMethod: 'cash',
    },
  });

  const date = watch('bookingDate');
  const startTime = watch('startTime');
  const endTime = watch('endTime');

  useResourceRoom(resourceId ? Number(resourceId) : null);

  const { data: resource } = useQuery({
    queryKey: ['resource', resourceId],
    queryFn: () => api.get(`/resources/${resourceId}`).then((r) => r.data),
    enabled: !!resourceId,
  });

  const { data: slotsResponse } = useQuery({
    // Keep the key numeric so realtime invalidation (`['resource-slots', p.resourceId, p.bookingDate]`,
    // where the socket payload carries a numeric id) matches this active query.
    queryKey: ['resource-slots', resourceId ? Number(resourceId) : null, date],
    queryFn: () => api.get(`/resources/${resourceId}/slots?date=${date}`).then((r) => r.data),
    enabled: !!resourceId && !!date,
  });

  // Authoritative booking window from the backend (BRANCH timezone). The
  // backend never trusts the browser clock for policy; this is UX only.
  const slotsData: any[] = slotsResponse?.data || [];
  const bookingWindow = (slotsResponse?.bookingWindow as { minDate?: string; maxDate?: string | null } | undefined);
  const minDate = bookingWindow?.minDate || today;
  const maxDate = bookingWindow?.maxDate || undefined;

  // If the browser's local date is behind the branch-local today (branch tz
  // ahead of the browser), or a deep-link `/book?date=` lands outside the
  // authoritative window, bring the default into the allowed window.
  useEffect(() => {
    if (!bookingWindow?.minDate) return;
    const current = watch('bookingDate');
    if (!current) return;
    let next: string | undefined;
    if (current < bookingWindow.minDate) next = bookingWindow.minDate;
    if (bookingWindow.maxDate && current > bookingWindow.maxDate) next = bookingWindow.maxDate;
    if (next && next !== current) setValue('bookingDate', next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingWindow?.minDate, bookingWindow?.maxDate]);

  // Orchestrated coach session booking (Flow B): when a coach is selected, the
  // court + coach are booked together via the scheduling engine, which derives
  // the coach session duration from the court slot duration and enforces the
  // branch coach policy + the coach's service locations.
  const coachBookingMutation = useMutation({
    mutationFn: (data: any) => api.post('/scheduling/book', data),
    onSuccess: (res) => {
      submitLockRef.current = false;
      showToast('Court booked with coach session!');
      navigate(`/bookings/${res.data.bookingId}/confirmation`, { replace: true });
    },
    onError: (err) => {
      submitLockRef.current = false;
      showToast((err as any)?.response?.data?.message || 'Booking failed', 'error');
    },
  });

  const coachCandidates = useQuery({
    queryKey: ['scheduling-search-resource', resourceId, date, startTime, endTime],
    queryFn: () =>
      api.post('/scheduling/search', {
        date,
        dayOfWeek: getDayOfWeek(date),
        durationMinutes: durationFromWindow(startTime, endTime),
        resourceId: Number(resourceId),
      }).then((r) => r.data.data),
    enabled: !!resource && !!date && !!startTime && !!endTime,
  });

  // Keep the pre-selected coach only while it is eligible at the chosen court
  // and time; otherwise fall back to court-only booking.
  useEffect(() => {
    if (!presetCoachId) return;
    if (coachCandidates.data && coachCandidates.data.length > 0) {
      const eligible = coachCandidates.data.some((candidate: any) => {
        const coachRes = candidate.resources?.find((r: any) => r.resourceType === 'coach');
        return coachRes?.resourceId === presetCoachId;
      });
      if (!eligible && coachId === presetCoachId) {
        setCoachId(null);
        showToast('The requested coach is not available at this branch for the chosen time.', 'warning');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coachCandidates.data, presetCoachId]);

  const bookingMutation = useMutation({
    mutationFn: (data: any) => api.post('/bookings', data),
    onSuccess: (res, variables) => {
      const d = res.data || {};
      // Card confirmation step: the prepare id is present, so the booking was
      // just created in pending_payment. Keep the user on the page while the
      // pixel completes; navigation happens in onComplete.
      if (variables && typeof variables === 'object' && 'prepareId' in variables) {
        const createdId = d.id || d.bookingId || null;
        pendingBookingIdRef.current = createdId;
        setPendingBookingId(createdId);
        submitLockRef.current = false;
        queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
        queryClient.invalidateQueries({ queryKey: ['resource-slots', Number(resourceId), date] });
        return;
      }
      // Cash path: unchanged.
      showToast(t('booking.success.created'));
      submitLockRef.current = false;
      navigate(`/bookings/${d.id}/confirmation`, { replace: true, state: { qrToken: d.qrToken } });
    },
    onError: (err) => {
      submitLockRef.current = false;
      showToast(t('booking.error.creation_failed') + ': ' + ((err as any)?.response?.data?.message || (err as any).message), 'error');
    },
  });

  const preparePaymentMutation = useMutation({
    mutationFn: (data: unknown) => api.post('/bookings/prepare', data),
    onSuccess: (res) => {
      submitLockRef.current = false;
      const d = res.data || {};
      if (!d.prepareId || !d.clientSecret) {
        // Fail closed: never open a payment form without a real intention.
        if (d.prepareId) api.delete(`/bookings/prepare/${d.prepareId}`).catch(() => {});
        bookingKeyRef.current = null;
        showToast('Payment could not be prepared. Please try again.', 'error');
        return;
      }
      prepareIdRef.current = d.prepareId;
      setPreparePaymentId(typeof d.paymentId === 'number' ? d.paymentId : null);
      setPixelClientSecret(d.clientSecret);
    },
    onError: (err) => {
      submitLockRef.current = false;
      const message = bookingErrorMessage(err, 'Unknown error');
      // Only DEFINITIVE outcomes end the logical operation. "Still being
      // processed" (PAYMENT_LOCKED), timeouts and network errors keep the key so
      // a retry can never create a second provider intention.
      const code = (err as { response?: { data?: { code?: string } } } | null | undefined)?.response?.data?.code;
      const definitive = code === 'PAYMENT_ALREADY_PROCESSED'
        || code === 'PAYMENT_FAILED'
        || /different (booking|payment) payload|new idempotency key|already completed|attempt is final/i.test(message);
      if (definitive) bookingKeyRef.current = null;
      showToast('Payment preparation failed: ' + message, 'error');
    },
  });

  const releasePrepareSession = () => {
    const prepareId = prepareIdRef.current;
    prepareIdRef.current = null;
    // Explicit user cancel ends the logical operation; the next attempt is new.
    bookingKeyRef.current = null;
    setPixelClientSecret(null);
    setPreparePaymentId(null);
    if (prepareId) api.delete(`/bookings/prepare/${prepareId}`).catch(() => {});
  };

  const handlePaymentCancel = () => {
    releasePrepareSession();
    showToast('Payment cancelled', 'warning');
  };

  const onSubmit = (data: BookingForm) => {
    if (!resource) return;
    // Client-side UX guard (backend remains authoritative): a player date
    // outside the branch-local 7-day window is reported immediately.
    if (data.bookingDate < minDate) {
      showToast('Booking date cannot be in the past.', 'error');
      return;
    }
    if (maxDate && data.bookingDate > maxDate) {
      showToast('Players can book only within the next 7 days.', 'error');
      return;
    }
    if (coachId) {
      // Coach sessions are orchestrated by the scheduling engine and currently
      // support cash only. Card is disabled in the selector; this guard keeps a
      // programmatic/legacy submit from bypassing it.
      if (data.paymentMethod !== 'cash') {
        showToast('Coach sessions currently support cash payment only. Please switch to Cash.', 'error');
        return;
      }
      if (submitLockRef.current) return;
      submitLockRef.current = true;
      // Orchestrated coach+session booking — duration derived from the court slot.
      coachBookingMutation.mutate({
        coachId,
        resourceId: Number(resourceId),
        date: data.bookingDate,
        startTime: data.startTime,
        endTime: data.endTime,
        paymentMethod: data.paymentMethod,
      });
      return;
    }
    const payload = {
      branchId: resource.branch_id,
      resourceId: Number(resourceId),
      bookingDate: data.bookingDate,
      startTime: data.startTime,
      endTime: data.endTime,
      paymentMethod: data.paymentMethod,
      notes: data.notes || '',
      returnUrl: window.location.origin + '/bookings',
    };
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    // CZ033-UAT-001: card/online must be prepared (gateway intention) before a
    // booking row is created. Cash keeps the direct create path.
    if (data.paymentMethod === 'card' || (data.paymentMethod as string) === 'online') {
      // B38-R2 — one stable client key per logical preparation attempt; a retry
      // of the identical payload reuses it, a different slot/amount does not.
      const operation = keyForOperation(
        bookingKeyRef.current,
        operationFingerprint([
          payload.branchId,
          payload.resourceId,
          payload.bookingDate,
          payload.startTime,
          payload.endTime,
          payload.paymentMethod,
        ]),
      );
      bookingKeyRef.current = operation;
      preparePaymentMutation.mutate({ ...payload, idempotencyKey: operation.key });
      return;
    }
    bookingMutation.mutate(payload);
  };

  const slots: { slot_start: string; slot_end: string; status: string }[] = slotsData || [];

  const renderSlotButtons = () => {
    const available = slots.filter((s) => s.status === 'available');
    if (!available.length) return <p className="text-sm text-[var(--color-text-muted)]">No slots available</p>;
    return (
      <div className="flex flex-wrap gap-2">
        {available.map((slot) => {
          const isSelected = startTime === slot.slot_start;
          return (
            <button
              key={slot.slot_start}
              type="button"
              onClick={() => {
                setValue('startTime', slot.slot_start);
                setValue('endTime', slot.slot_end);
                setCoachId(null);
              }}
              className={`px-3 py-1.5 text-sm rounded-[var(--radius-md)] border transition-colors ${
                isSelected
                  ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                  : 'border-[var(--color-border)] text-[var(--color-text)] hover:border-[var(--color-primary)]'
              }`}
            >
              {slot.slot_start} - {slot.slot_end}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="max-w-2xl">
      <Link to={resource ? `/branches/${resource.branch_id}/resources` : '/browse'} className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-primary)] mb-4 inline-block">
        ← Back
      </Link>

      <h1 className="text-2xl font-bold text-[var(--color-text)] mb-6">
        Book: {resource?.name || 'Resource'}
      </h1>

      <Card>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <Can permission="bookings.create.date">
            <Input
              label="Select Date"
              type="date"
              {...register('bookingDate')}
              min={minDate}
              max={maxDate}
              onChange={(e) => { setValue('bookingDate', e.target.value); setValue('startTime', ''); setValue('endTime', ''); }}
              error={errors.bookingDate?.message}
            />
          </Can>

          <Can permission="bookings.create.start-time">
            {date && (
              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-2">Select Time</label>
                {renderSlotButtons()}
                {errors.startTime && <p className="mt-1 text-sm text-[var(--color-error)]">{errors.startTime.message}</p>}
              </div>
            )}
          </Can>

          <Can permission="coaches.book">
            {date && startTime && endTime && (
              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-2">Add a Coach (optional)</label>
                <p className="text-xs text-[var(--color-text-muted)] mb-2">Book a coach session with this court. The session duration matches your selected court time. Only coaches available at this branch are shown.</p>
                {coachCandidates.isLoading ? (
                  <p className="text-sm text-[var(--color-text-muted)]">Loading coaches...</p>
                ) : coachCandidates.isError ? (
                  <p className="text-sm text-[var(--color-error)]">Could not load coaches for this branch.</p>
                ) : coachCandidates.data && coachCandidates.data.length === 0 ? (
                  <p className="text-sm text-[var(--color-text-muted)]">No coaches available at this branch for the selected time.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setCoachId(null)}
                      className={`px-3 py-1.5 text-sm rounded-[var(--radius-md)] border transition-colors ${
                        coachId === null ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]' : 'border-[var(--color-border)]'
                      }`}
                    >
                      Court only
                    </button>
                    {(coachCandidates.data || []).map((candidate: any) => {
                      const coachRes = candidate.resources?.find((r: any) => r.resourceType === 'coach');
                      return (
                        <button
                          key={coachRes?.resourceId}
                          type="button"
                          onClick={() => { setCoachId(coachRes?.resourceId); setValue('paymentMethod', 'cash'); }}
                          className={`px-3 py-1.5 text-sm rounded-[var(--radius-md)] border transition-colors ${
                            coachId === coachRes?.resourceId ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]' : 'border-[var(--color-border)]'
                          }`}
                        >
                          {coachRes?.capabilities?.name || candidate.coachName || `Coach #${coachRes?.resourceId}`}
                          {coachRes?.capabilities?.hourlyRate && (
                            <span className="ml-1 text-xs opacity-80">{formatPrice(Number(coachRes.capabilities.hourlyRate))}/hr</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </Can>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-2">Payment Method</label>
            <div className="flex gap-3">
              {['cash', 'card'].map((method) => {
                const cardUnsupportedForCoach = method === 'card' && !!coachId;
                return (
                  <button
                    key={method}
                    type="button"
                    disabled={cardUnsupportedForCoach}
                    title={cardUnsupportedForCoach ? 'Coach sessions currently support cash payment only' : undefined}
                    onClick={() => {
                      if (cardUnsupportedForCoach) return;
                      setValue('paymentMethod', method as any);
                    }}
                    className={`px-4 py-2 text-sm rounded-[var(--radius-md)] border transition-colors ${
                      cardUnsupportedForCoach
                        ? 'opacity-50 cursor-not-allowed border-[var(--color-border)] text-[var(--color-text-muted)]'
                        : watch('paymentMethod') === method
                          ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                          : 'border-[var(--color-border)] text-[var(--color-text)]'
                    }`}
                  >
                    {method.charAt(0).toUpperCase() + method.slice(1)}
                  </button>
                );
              })}
            </div>
            {coachId && (
              <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                Coach sessions currently support cash payment only.
              </p>
            )}
          </div>

          <Can permission="bookings.create.notes">
            <Input
              label="Notes (optional)"
              tag="textarea"
              {...register('notes')}
              rows={2}
            />
          </Can>

          {(bookingMutation.isError || preparePaymentMutation.isError) && (
            <p className="text-sm text-[var(--color-error)]">
              {((bookingMutation.error || preparePaymentMutation.error) as any)?.response?.data?.message || 'Booking failed'}
            </p>
          )}

          <Can permission="bookings.create">
            <Button
              type="submit"
              disabled={!startTime}
              loading={coachId ? coachBookingMutation.isPending : (bookingMutation.isPending || preparePaymentMutation.isPending)}
              className="w-full"
            >
              {coachId ? `Confirm Booking with Coach` : (watch('paymentMethod') === 'card' ? 'Confirm & Pay' : 'Confirm Booking')}
            </Button>
          </Can>
        </form>
      </Card>

      <Modal
        open={!!pixelClientSecret}
        onClose={handlePaymentCancel}
        title="Pay with Card"
        size="lg"
      >
        {pixelClientSecret && (
          <PaymobPixelCard
            clientSecret={pixelClientSecret}
            containerId="pixel-container-booking-form"
            beforePaymentComplete={async () => {
              // Create the booking immediately before the charge is sent, using
              // the prepared intention. If this fails, the pixel must not charge.
              const prepareId = prepareIdRef.current;
              if (!prepareId) return false;
              if (bookingCreateLockRef.current) return false;
              bookingCreateLockRef.current = true;
              try {
                await bookingMutation.mutateAsync({ prepareId });
                return true;
              } catch {
                showToast('Failed to create booking', 'error');
                return false;
              } finally {
                bookingCreateLockRef.current = false;
              }
            }}
            onComplete={async () => {
              setPixelClientSecret(null);
              const paymentId = preparePaymentId;
              const bookingId = pendingBookingIdRef.current ?? pendingBookingId;
              prepareIdRef.current = null;
              // The charged operation is terminal; the next booking is a new one.
              bookingKeyRef.current = null;

              // Verify with the provider before declaring success. If the
              // webhook has not landed yet, fall through to the confirmation
              // page which polls; the payment listener confirms on arrival.
              if (paymentId) {
                const result = await confirmPayment(paymentId);
                if (result.confirmed) {
                  const finalId = result.data?.bookingId || bookingId;
                  if (finalId) {
                    queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
                    navigate(`/bookings/${finalId}/confirmation`, { replace: true });
                    return;
                  }
                }
              }

              if (bookingId) {
                queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
                showToast('Payment submitted — waiting for confirmation', 'info');
                navigate(`/bookings/${bookingId}/confirmation`, { replace: true });
                return;
              }

              showToast('Payment submitted — waiting for confirmation', 'info');
              navigate('/bookings', { replace: true });
            }}
            onCancel={handlePaymentCancel}
          />
        )}
      </Modal>
    </div>
  );
}
