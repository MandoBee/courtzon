// ============================================================================
// P7-03 Wave B — Module 28 (scheduling) application flow.
// SAFETY: getPool and every collaborator are mocked. No database, Docker,
// migration, seed, Live or financial environment is accessed. These specs pin
// the availability decision left in the service, the exact ISO datetime values
// passed to session creation, lock release and saga error propagation.
// ============================================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
});

const m = vi.hoisted(() => ({
  booking: { createBooking: vi.fn(), compensateFailedBooking: vi.fn() },
  commission: { calculate: vi.fn() },
  resource: { findById: vi.fn() },
  activities: {
    findCoachById: vi.fn(),
    getBranchCoachPolicy: vi.fn(),
    isCoachEligibleAtBranch: vi.fn(),
    getBranchOrganisationId: vi.fn(),
    getAcceptedAgreement: vi.fn(),
    createCoachSession: vi.fn(),
    updateSessionBooking: vi.fn(),
    cancelCoachSession: vi.fn(),
  },
  lock: { acquireCoach: vi.fn(), releaseCoach: vi.fn() },
  createLockOwner: vi.fn(() => 'lock-owner'),
  repo: { findConflictingCoachSessions: vi.fn() },
  getPool: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: m.getPool }));
vi.mock('../../booking/application/booking.service.js', () => ({ bookingService: m.booking }));
vi.mock('../../financial/application/commission.service.js', () => ({ commissionService: m.commission }));
vi.mock('../../organisations/infrastructure/repositories/resource.repository.js', () => ({ resourceRepository: m.resource }));
vi.mock('../../activities/infrastructure/repositories/activities.repository.js', () => ({ activitiesRepository: m.activities }));
vi.mock('../../booking/infrastructure/redis/redis-lock.js', () => ({ redisLock: m.lock, createLockOwner: m.createLockOwner }));
vi.mock('../infrastructure/repositories/scheduling-booking-data.repository.js', () => ({ schedulingBookingDataRepository: m.repo }));
vi.mock('../../../shared/utils/logger.js', () => ({ createModuleLogger: () => m.logger }));

import { ConflictError } from '../../../shared/errors/app-error.js';
import { schedulingBookingService } from '../application/scheduling-booking.service.js';

const request = {
  coachId: 77,
  resourceId: 10,
  date: '2026-07-20',
  startTime: '09:00',
  endTime: '10:00',
  paymentMethod: 'card',
};

beforeEach(() => {
  Object.values(m).forEach((value) => {
    if (typeof value?.mockReset === 'function') value.mockReset();
    else Object.values(value as object).forEach((fn: any) => fn?.mockReset?.());
  });

  m.activities.findCoachById.mockResolvedValue({ id: 77, sports: '[21]', hourly_rate: 350, currency_code: 'EGP' });
  m.resource.findById.mockResolvedValue({ id: 10, is_active: 1, branch_id: 5, sport_id: 21 });
  m.activities.getBranchCoachPolicy.mockResolvedValue('independent_coaches_allowed');
  m.activities.isCoachEligibleAtBranch.mockResolvedValue({ eligible: true });
  m.activities.getBranchOrganisationId.mockResolvedValue(7);
  m.commission.calculate.mockResolvedValue({ rate: 10, netAmount: 315 });
  m.lock.acquireCoach.mockResolvedValue(true);
  m.lock.releaseCoach.mockResolvedValue(undefined);
  m.createLockOwner.mockReturnValue('lock-owner');
  m.repo.findConflictingCoachSessions.mockResolvedValue([]);
  m.booking.createBooking.mockResolvedValue({
    id: 123, booking_status: 'confirmed', payment_status: 'pending', total_amount: 600, commission_amount: 60,
  });
  m.activities.createCoachSession.mockResolvedValue(456);
  m.activities.updateSessionBooking.mockResolvedValue(undefined);
});

describe('Module 28 — scheduling booking availability decision', () => {
  it('treats an empty repository result as available and keeps the exact session datetime strings', async () => {
    const result = await schedulingBookingService.bookSession(request, 999);

    expect(m.repo.findConflictingCoachSessions).toHaveBeenCalledTimes(1);
    expect(m.repo.findConflictingCoachSessions).toHaveBeenCalledWith(77, '2026-07-20', '09:00', '10:00');
    expect(m.activities.createCoachSession).toHaveBeenCalledWith(expect.objectContaining({
      startTime: '2026-07-20T09:00:00',
      endTime: '2026-07-20T10:00:00',
      price: 350,
    }));
    expect(result).toEqual({
      bookingId: 123,
      sessionId: 456,
      status: 'confirmed',
      priceBreakdown: {
        courtFee: 250,
        coachFee: 350,
        coachEarnings: 315,
        orgEarnings: 0,
        orgSplitPct: 0,
        platformFee: 95,
        total: 600,
        currency: 'EGP',
      },
    });
    expect(m.lock.releaseCoach).toHaveBeenCalledTimes(1);
    expect(m.lock.releaseCoach).toHaveBeenCalledWith(77, '2026-07-20', '09:00', 'lock-owner');
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('treats any returned conflict row as unavailable and never creates a booking', async () => {
    m.repo.findConflictingCoachSessions.mockResolvedValueOnce([{ id: 11 }]);

    const attempt = schedulingBookingService.bookSession(request, 999);
    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toThrow('Coach is no longer available at this time');
    expect(m.booking.createBooking).not.toHaveBeenCalled();
    expect(m.activities.createCoachSession).not.toHaveBeenCalled();
    expect(m.lock.releaseCoach).toHaveBeenCalledTimes(1);
  });

  it('propagates a repository failure without creating a booking and releases the coach lock', async () => {
    const failure = new Error('db unavailable');
    m.repo.findConflictingCoachSessions.mockRejectedValue(failure);

    await expect(schedulingBookingService.bookSession(request, 999)).rejects.toBe(failure);
    expect(m.booking.createBooking).not.toHaveBeenCalled();
    expect(m.activities.createCoachSession).not.toHaveBeenCalled();
    expect(m.lock.releaseCoach).toHaveBeenCalledTimes(1);
  });
});
