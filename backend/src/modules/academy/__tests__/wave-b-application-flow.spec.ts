// ============================================================================
// P7-03 Wave B — Module 16 application flow / transaction boundary.
// SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
// financial environment is accessed. These specs pin commit/rollback/release
// ordering and the business decisions that remain in the application layer.
// ============================================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'courtzon2026';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
});

const db = vi.hoisted(() => {
  const conn = {
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
    query: vi.fn(),
    execute: vi.fn(),
  };
  const pool = {
    query: vi.fn(async () => [[], []]),
    execute: vi.fn(async () => [{ affectedRows: 0 }, []]),
    getConnection: vi.fn(async () => conn),
  };
  return { conn, pool };
});
vi.mock('../../../database/mysql.js', () => ({ getPool: () => db.pool }));

const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
vi.mock('../../audit-log/index.js', () => audit);

const confirmationData = vi.hoisted(() => ({
  findActiveCourtRows: vi.fn(),
  listConfirmedEnrollmentRows: vi.fn(),
  listNonArchivedGroupRows: vi.fn(),
}));
vi.mock('../infrastructure/repositories/academy-confirmation-data.repository.js', () => ({
  academyConfirmationDataRepository: confirmationData,
}));

const scheduleData = vi.hoisted(() => ({
  getScheduleBranch: vi.fn(),
  getPreferredResource: vi.fn(),
  listActiveBranchCourts: vi.fn(),
  getCreateBranch: vi.fn(),
  getActiveCourt: vi.fn(),
  getCourtBranch: vi.fn(),
  getFullActiveCourt: vi.fn(),
}));
vi.mock('../infrastructure/repositories/academy-schedule-data.repository.js', () => ({
  academyScheduleDataRepository: scheduleData,
}));

const programRepo = vi.hoisted(() => ({
  getByIdForUpdate: vi.fn(),
  getById: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock('../infrastructure/repositories/program.repository.js', () => ({ programRepository: programRepo }));

const groupRepo = vi.hoisted(() => ({ getById: vi.fn(), confirmLock: vi.fn() }));
vi.mock('../infrastructure/repositories/group.repository.js', () => ({ groupRepository: groupRepo }));

const enrollmentRepo = vi.hoisted(() => ({ getById: vi.fn(), getConfirmedUserIdsByGroup: vi.fn() }));
vi.mock('../infrastructure/repositories/enrollment.repository.js', () => ({ enrollmentRepository: enrollmentRepo }));

const scheduleRepo = vi.hoisted(() => ({
  lockScheduleIdsForProgram: vi.fn(),
  lockSessionIdsForProgram: vi.fn(),
  listSchedulesByProgram: vi.fn(),
  listFutureSessionsForProgram: vi.fn(),
  updateSessionG2: vi.fn(),
  lockSchedule: vi.fn(),
  getScheduleById: vi.fn(),
  getSessionById: vi.fn(),
  listScheduleSessions: vi.fn(),
}));
vi.mock('../infrastructure/repositories/academy-schedule.repository.js', () => ({
  academyScheduleRepository: scheduleRepo,
}));

const paymentRepo = vi.hoisted(() => ({ getSnapshotByEnrollment: vi.fn() }));
vi.mock('../infrastructure/repositories/academy-payment.repository.js', () => ({
  academyPaymentRepository: paymentRepo,
}));

const paymentService = vi.hoisted(() => ({ recordOfflineCashPayment: vi.fn() }));
vi.mock('../application/academy-payment.service.js', () => ({ academyPaymentService: paymentService }));

const bookingRepo = vi.hoisted(() => ({
  lockResource: vi.fn(),
  checkSlotAvailability: vi.fn(),
  findBookingsByBusinessDate: vi.fn(),
}));
vi.mock('../../booking/infrastructure/repositories/booking.repository.js', () => ({ bookingRepository: bookingRepo }));

const pricing = vi.hoisted(() => ({ calculatePrice: vi.fn() }));
vi.mock('../../booking/domain/pricing-engine.js', () => ({ pricingEngine: pricing }));

const scope = vi.hoisted(() => ({
  resolveProgramScope: vi.fn(),
  assertCanManageAcademy: vi.fn(),
  isApprovedCoach: vi.fn(),
}));
vi.mock('../application/academy-scope.js', () => scope);

const conflict = vi.hoisted(() => ({
  playerHorizonUtc: vi.fn(() => ({ horizonUtc: '2020-01-01T00:00:00.000Z', horizonDate: '2020-01-01' })),
  evaluate: vi.fn(),
}));
vi.mock('../application/academy-conflict.service.js', () => ({ academyConflictService: conflict }));

const eventBus = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: eventBus }));

const scheduler = vi.hoisted(() => ({ scheduleAcademySessionReminder: vi.fn() }));
vi.mock('../../notifications/application/scheduler.service.js', () => scheduler);

import { ConflictError } from '../../../shared/errors/app-error.js';
import { academyConfirmationService } from '../application/academy-confirmation.service.js';
import { AcademyScheduleService } from '../application/academy-schedule.service.js';

function resetAll(obj: Record<string, any>): void {
  Object.values(obj).forEach((value) => {
    if (typeof value?.mockReset === 'function') value.mockReset();
  });
}

beforeEach(() => {
  resetAll(db.conn);
  resetAll(db.pool);
  resetAll(audit);
  resetAll(confirmationData);
  resetAll(scheduleData);
  resetAll(programRepo);
  resetAll(groupRepo);
  resetAll(enrollmentRepo);
  resetAll(scheduleRepo);
  resetAll(paymentRepo);
  resetAll(paymentService);
  resetAll(bookingRepo);
  resetAll(pricing);
  resetAll(scope);
  resetAll(eventBus);
  resetAll(scheduler);

  db.pool.getConnection.mockResolvedValue(db.conn);
  db.pool.query.mockResolvedValue([[], []]);
  db.conn.beginTransaction.mockResolvedValue(undefined);
  db.conn.commit.mockResolvedValue(undefined);
  db.conn.rollback.mockResolvedValue(undefined);
  db.conn.release.mockResolvedValue(undefined);
});

async function setupConfirmation(slotAvailable = true): Promise<void> {
  programRepo.getByIdForUpdate.mockResolvedValue({
    id: 1, name: 'Program', lifecycle_state: 'setup',
    organisation_id: 7, branch_id: 5, sport_id: 21, price: 0, currency: 'USD',
  });
  scope.assertCanManageAcademy.mockResolvedValue(undefined);
  scope.isApprovedCoach.mockResolvedValue(true);
  confirmationData.listNonArchivedGroupRows.mockResolvedValue([
    { id: 2, coach_id: 77, comp_type: 'fixed_total', status: 'active' },
  ]);
  scheduleRepo.lockScheduleIdsForProgram.mockResolvedValue([11]);
  scheduleRepo.lockSessionIdsForProgram.mockResolvedValue([21]);
  scheduleRepo.listSchedulesByProgram.mockResolvedValue([
    { id: 11, status: 'active', preferred_court_id: 10 },
  ]);
  scheduleRepo.listFutureSessionsForProgram.mockResolvedValue([
    {
      id: 21, court_id: 10, session_date: '2028-06-01',
      start_time: '10:00', end_time: '11:00', reservation_status: 'pending_court',
    },
  ]);
  confirmationData.listConfirmedEnrollmentRows.mockResolvedValue([
    { id: 31, payment_confirmed_at: null },
  ]);
  confirmationData.findActiveCourtRows.mockResolvedValue([
    { id: 10, branch_id: 5, is_active: 1, deleted_at: null },
  ]);
  bookingRepo.lockResource.mockResolvedValue(undefined);
  bookingRepo.checkSlotAvailability.mockResolvedValue(slotAvailable);
  pricing.calculatePrice.mockResolvedValue({ totalPrice: 100 });
  scheduleRepo.updateSessionG2.mockResolvedValue(undefined);
  scheduleRepo.lockSchedule.mockResolvedValue(undefined);
  groupRepo.confirmLock.mockResolvedValue(undefined);
  programRepo.confirm.mockResolvedValue(undefined);
  audit.recordAudit.mockResolvedValue(undefined);
  enrollmentRepo.getConfirmedUserIdsByGroup.mockResolvedValue([]);
  scheduler.scheduleAcademySessionReminder.mockResolvedValue(undefined);
}

async function setupSchedule(): Promise<void> {
  scheduleRepo.getScheduleById.mockResolvedValue({
    id: 12, group_id: 4, branch_id: 5, timezone: 'Asia/Riyadh',
    preferred_court_id: null, status: 'active', weekdays: [],
    start_date: '2028-01-01', end_date: '2028-12-31',
    local_start_time: '10:00', local_end_time: '11:00', pending_priority_minutes: 1440,
  });
  groupRepo.getById.mockResolvedValue({ id: 4, program_id: 7, coach_id: 77 });
  programRepo.getById.mockResolvedValue({ id: 7, organisation_id: 7, branch_id: 5 });
  scope.resolveProgramScope.mockResolvedValue({
    programId: 7, organisationId: 7, branchId: 5, sportId: 21, lifecycleState: 'setup',
  });
  scope.assertCanManageAcademy.mockResolvedValue(undefined);
  scheduleData.getScheduleBranch.mockResolvedValue([
    { id: 5, timezone: 'Asia/Riyadh', opening_time: '06:00', closing_time: '23:00' },
  ]);
  scheduleData.getPreferredResource.mockResolvedValue([]);
  scheduleData.listActiveBranchCourts.mockResolvedValue([]);
  conflict.playerHorizonUtc.mockReturnValue({
    horizonUtc: '2020-01-01T00:00:00.000Z', horizonDate: '2020-01-01',
  });
  scheduleRepo.getSessionById
    .mockResolvedValueOnce({ id: 99, schedule_id: 12, court_id: 10 })
    .mockResolvedValueOnce({ id: 99, schedule_id: 12, reservation_status: 'resolved' });
  scheduleRepo.updateSessionG2.mockResolvedValue(undefined);
}

describe('Module 16 — confirmation transaction remains in the service', () => {
  it('commits exactly once and preserves the confirmation result', async () => {
    await setupConfirmation(true);
    const result = await academyConfirmationService.confirm(1, 9, {});

    expect(result).toMatchObject({
      confirmed: true, programId: 1, finalizedSessions: 1, lockedSchedules: 1, lockedGroups: 1,
    });
    expect(db.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(db.conn.commit).toHaveBeenCalledTimes(1);
    expect(db.conn.rollback).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
    expect(audit.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'ACADEMY_PROGRAM.CONFIRMED', entityId: 1,
    }));
    expect(confirmationData.listConfirmedEnrollmentRows).toHaveBeenCalledWith(1, db.conn);
    expect(confirmationData.listNonArchivedGroupRows).toHaveBeenCalledWith(1, db.conn);
  });

  it('rolls back and releases when a court race is detected', async () => {
    await setupConfirmation(false);
    await expect(academyConfirmationService.confirm(1, 9, {})).rejects.toBeInstanceOf(ConflictError);

    expect(db.conn.rollback).toHaveBeenCalled();
    expect(db.conn.commit).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
  });

  it('never rolls back the committed program when post-commit audit or reminders fail', async () => {
    await setupConfirmation(true);
    audit.recordAudit.mockRejectedValueOnce(new Error('audit unavailable'));

    await expect(academyConfirmationService.confirm(1, 9, {})).rejects.toThrow('audit unavailable');

    expect(db.conn.commit).toHaveBeenCalledTimes(1);
    expect(db.conn.rollback).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
    expect(scheduler.scheduleAcademySessionReminder).not.toHaveBeenCalled();
  });

  it('never rolls back the committed program when post-commit reminder scheduling fails', async () => {
    await setupConfirmation(true);
    enrollmentRepo.getConfirmedUserIdsByGroup.mockResolvedValueOnce([200]);
    scheduler.scheduleAcademySessionReminder.mockRejectedValueOnce(new Error('scheduler unavailable'));

    await expect(academyConfirmationService.confirm(1, 9, {})).rejects.toThrow('scheduler unavailable');

    expect(db.conn.commit).toHaveBeenCalledTimes(1);
    expect(db.conn.rollback).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('Module 16 — scheduling transaction remains in the service', () => {
  it('commits a pending-session decision and writes through the connection', async () => {
    await setupSchedule();
    const service = new AcademyScheduleService();
    const result = await service.resolveSession(99, { type: 'keep' }, 9);

    expect(result).toMatchObject({ id: 99, reservation_status: 'resolved' });
    expect(db.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(db.conn.commit).toHaveBeenCalledTimes(1);
    expect(db.conn.rollback).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
    expect(scheduleRepo.updateSessionG2).toHaveBeenCalledWith(
      99,
      expect.objectContaining({ reservation_status: 'resolved', pending_resolved_by: 9 }),
      db.conn,
    );
  });

  it('rolls back and rethrows a scheduling write failure', async () => {
    await setupSchedule();
    scheduleRepo.updateSessionG2.mockRejectedValueOnce(new Error('write failed'));
    const service = new AcademyScheduleService();

    await expect(service.resolveSession(99, { type: 'keep' }, 9)).rejects.toThrow('write failed');
    expect(db.conn.rollback).toHaveBeenCalled();
    expect(db.conn.commit).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
  });
});
