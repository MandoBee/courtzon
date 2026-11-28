// ============================================================================
// P7-03 Wave B — Module 16 repository boundary.
// SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
// financial environment is accessed. These specs pin moved SQL, bind order,
// tenant scope, empty results, error propagation and the coach-conflict rules.
// ============================================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'courtzon2026';
  process.env.DB_NAME = 'courtzon_v3';
});

const h = vi.hoisted(() => {
  const calls: Array<{ sql: string; params: any[] }> = [];
  let rowsFor: Record<string, any[]> = {};
  let forcedError: Error | null = null;

  const pool: any = {
    query: async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (forcedError) throw forcedError;
      const key = Object.keys(rowsFor).find((k) => sql.includes(k));
      return [key ? rowsFor[key] : [], []];
    },
    execute: async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (forcedError) throw forcedError;
      return [{ affectedRows: 0 }, []];
    },
  };
  pool.getConnection = async () => ({
    query: pool.query,
    execute: pool.execute,
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
  });

  return {
    pool,
    calls,
    reset() {
      calls.length = 0;
      rowsFor = {};
      forcedError = null;
    },
    setRows(map: Record<string, any[]>) {
      rowsFor = map;
    },
    setError(error: Error | null) {
      forcedError = error;
    },
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));

const orgAccess = vi.hoisted(() => ({
  canAccessOrganisation: vi.fn(),
  canAccessBranch: vi.fn(),
  isPlatformAdmin: vi.fn(),
  findAccessibleOrgIds: vi.fn(),
  findAccessibleBranchIds: vi.fn(),
}));
vi.mock('../../../shared/middleware/org-access.js', () => orgAccess);

const bookingRepo = vi.hoisted(() => ({
  checkSlotAvailability: vi.fn(),
  findBookingsByBusinessDate: vi.fn(),
}));
vi.mock('../../booking/infrastructure/repositories/booking.repository.js', () => ({ bookingRepository: bookingRepo }));

const scheduleRepo = vi.hoisted(() => ({
  findCompetingHolds: vi.fn(),
  downgradeLaterHolders: vi.fn(),
}));
vi.mock('../infrastructure/repositories/academy-schedule.repository.js', () => ({ academyScheduleRepository: scheduleRepo }));

import { academyConfirmationDataRepository } from '../infrastructure/repositories/academy-confirmation-data.repository.js';
import { academyConflictDataRepository } from '../infrastructure/repositories/academy-conflict-data.repository.js';
import { academyScheduleDataRepository } from '../infrastructure/repositories/academy-schedule-data.repository.js';
import { ConflictError, NotFoundError } from '../../../shared/errors/app-error.js';
import {
  assertCanManageAcademy,
  getCoachOrgRelation,
  isApprovedCoach,
  resolveProgramScope,
  validateAcademyScopeInput,
} from '../application/academy-scope.js';
import { isAcademyGroupStarted, isAcademyProgramStarted } from '../application/academy-start.js';
import { academyConflictService } from '../application/academy-conflict.service.js';

beforeEach(() => {
  h.reset();
  Object.values(orgAccess).forEach((fn) => fn.mockReset());
  bookingRepo.checkSlotAvailability.mockReset();
  bookingRepo.findBookingsByBusinessDate.mockReset();
  scheduleRepo.findCompetingHolds.mockReset();
  scheduleRepo.downgradeLaterHolders.mockReset();
});

describe('Module 16 — confirmation data repository', () => {
  it('moves the active-court lookup with exact placeholders and bind order', async () => {
    h.setRows({ 'FROM resources': [{ id: 10, branch_id: 5, is_active: 1, deleted_at: null }] });
    const rows = await academyConfirmationDataRepository.findActiveCourtRows([10, 11]);
    expect(rows).toHaveLength(1);
    expect(h.calls[0].sql).toContain('SELECT id, branch_id, is_active, deleted_at FROM resources');
    expect(h.calls[0].sql).toContain('IN (?,?)');
    expect(h.calls[0].params).toEqual([10, 11]);
  });

  it('adds FOR UPDATE only when a transaction connection is supplied', async () => {
    h.setRows({ 'FROM academy_enrollments e': [] });
    await academyConfirmationDataRepository.listConfirmedEnrollmentRows(7);
    expect(h.calls[0].sql).not.toContain('FOR UPDATE');
    expect(h.calls[0].params).toEqual([7]);

    h.reset();
    h.setRows({ 'FROM academy_groups g': [] });
    await academyConfirmationDataRepository.listNonArchivedGroupRows(7, h.pool as any);
    expect(h.calls[0].sql).toContain('ORDER BY g.id ASC FOR UPDATE');
    expect(h.calls[0].params).toEqual([7]);
  });

  it('propagates pool errors unchanged', async () => {
    h.setError(new Error('db unavailable'));
    await expect(academyConfirmationDataRepository.findActiveCourtRows([1])).rejects.toThrow('db unavailable');
  });
});

describe('Module 16 — conflict detection data rules', () => {
  it('preserves all six coach-overlay SQL statements and binds', async () => {
    h.setRows({
      'FROM coach_profiles': [{ id: 42 }],
      'FROM coach_service_locations': [{ timezone: 'Asia/Riyadh' }],
      'FROM coach_availability WHERE': [],
      'FROM coach_availability_blackouts': [],
      'FROM coach_sessions': [],
      'FROM academy_group_sessions': [],
    });

    await academyConflictDataRepository.findCoachProfileIdByUser(77);
    await academyConflictDataRepository.findCoachVenueTimezone(42);
    await academyConflictDataRepository.listCoachAvailability(42, 3);
    await academyConflictDataRepository.findCoachBlackout(42, '2028-06-01');
    await academyConflictDataRepository.findOverlappingCoachSession(42, '2028-06-01', '09:00', '10:00');
    await academyConflictDataRepository.findOverlappingAcademySession(77, '2028-06-01', null, '09:00', '10:00');

    expect(h.calls).toHaveLength(6);
    expect(h.calls[0].params).toEqual([77]);
    expect(h.calls[1].params).toEqual([42]);
    expect(h.calls[2].params).toEqual([42, 3]);
    expect(h.calls[3].params).toEqual([42, '2028-06-01']);
    expect(h.calls[4].params).toEqual([42, '2028-06-01', '2028-06-01T10:00:00', '2028-06-01T09:00:00']);
    expect(h.calls[5].params).toEqual([77, '2028-06-01', 0, '10:00', '09:00', '10:00', '09:00']);
  });

  it('still dominates a court hold with coach_conflict when the coach is unavailable', async () => {
    bookingRepo.checkSlotAvailability.mockResolvedValue(true);
    bookingRepo.findBookingsByBusinessDate.mockResolvedValue([]);
    scheduleRepo.findCompetingHolds.mockResolvedValue([]);
    scheduleRepo.downgradeLaterHolders.mockResolvedValue(undefined);
    h.setRows({
      'FROM coach_profiles': [{ id: 42 }],
      'FROM coach_service_locations': [{ timezone: 'Asia/Riyadh' }],
      'FROM coach_availability WHERE': [{ start_time: '12:00:00', end_time: '13:00:00' }],
      'FROM coach_availability_blackouts': [],
      'FROM coach_sessions': [],
      'FROM academy_group_sessions': [],
    });

    const resource: any = {
      id: 10, name: 'Court A', branch_id: 5, is_active: 1, deleted_at: null,
      opening_time: '06:00', closing_time: '23:00', sport_id: 21,
    };
    const ctx: any = {
      schedule: {
        id: 5, timezone: 'Asia/Riyadh', branch_id: 5, weekdays: ['mon'],
        start_date: '2099-01-01', end_date: '2099-12-31',
        local_start_time: '09:00', local_end_time: '10:00', pending_priority_minutes: 1440,
      },
      groupCoachId: 77,
      resource,
      branchCourts: [resource],
    };

    const ev = await academyConflictService.evaluate(10, '2099-01-01', '09:00', '10:00', ctx);
    expect(ev.state).toBe('CONFLICT');
    expect(ev.reason).toBe('coach_conflict');
    expect((ev.conflict as any)?.coach?.reason).toContain('outside weekly availability');
    expect(h.calls.some((c) => c.sql.includes('FROM coach_availability WHERE'))).toBe(true);
  });
});

describe('Module 16 — schedule data repository', () => {
  it('moves every branch/court lookup without changing bind coercion', async () => {
    h.setRows({ 'FROM branches': [], 'FROM resources': [] });
    await academyScheduleDataRepository.getScheduleBranch(null);
    await academyScheduleDataRepository.getPreferredResource('10');
    await academyScheduleDataRepository.listActiveBranchCourts(5);
    await academyScheduleDataRepository.getCreateBranch(5);
    await academyScheduleDataRepository.getActiveCourt('11');
    await academyScheduleDataRepository.getCourtBranch(11);
    await academyScheduleDataRepository.getFullActiveCourt(11);

    expect(h.calls).toHaveLength(7);
    expect(h.calls.map((c) => c.params)).toEqual([
      [null], ['10'], [5], [5], ['11'], [11], [11],
    ]);
    expect(h.calls[0].sql).toBe('SELECT id, timezone, opening_time, closing_time FROM branches WHERE id = ?');
    expect(h.calls[6].sql).toContain('opening_time, closing_time, sport_id FROM resources');
  });
});

describe('Module 16 — scope resolution and tenant isolation', () => {
  it('resolves stored program ownership as the authoritative scope', async () => {
    h.setRows({
      'FROM academy_programs': [{
        program_id: 9, organisation_id: 7, branch_id: 5, sport_id: 21, lifecycle_state: 'setup',
      }],
    });
    const scope = await resolveProgramScope(9);
    expect(scope).toEqual({
      programId: 9, organisationId: 7, branchId: 5, sportId: 21, lifecycleState: 'setup',
    });
    expect(h.calls[0].params).toEqual([9]);
  });

  it('validates organisation, branch and sport through named data methods', async () => {
    h.setRows({
      'FROM organisations': [{ id: 7 }],
      'FROM branches': [{ id: 5 }],
      'FROM sports': [{ id: 21 }],
    });
    await expect(validateAcademyScopeInput(7, 5, 21)).resolves.toBeUndefined();
    expect(h.calls.map((c) => c.params)).toEqual([[7], [5, 7], [21]]);

    h.reset();
    h.setRows({ 'FROM organisations': [] });
    await expect(validateAcademyScopeInput(99, null, null)).rejects.toBeInstanceOf(ConflictError);
  });

  it('denies cross-tenant management with a non-revealing error', async () => {
    orgAccess.canAccessOrganisation.mockResolvedValue(false);
    await expect(assertCanManageAcademy(3, {
      programId: 9, organisationId: 7, branchId: 5, sportId: 21, lifecycleState: 'setup',
    })).rejects.toBeInstanceOf(NotFoundError);
    expect(orgAccess.canAccessOrganisation).toHaveBeenCalledWith(3, 7);
  });

  it('computes empty results for coach approval and agreement label', async () => {
    h.setRows({ 'FROM coach_profiles': [] });
    expect(await isApprovedCoach(77)).toBe(false);

    h.reset();
    h.setRows({ 'FROM coach_profiles': [{ id: 42 }] });
    expect(await isApprovedCoach(77)).toBe(true);

    h.reset();
    h.setRows({ 'FROM coach_org_agreements coa': [] });
    expect(await getCoachOrgRelation(77, 7)).toBe('external');
  });
});

describe('Module 16 — authoritative start state', () => {
  it('treats empty, future and started aggregates exactly as before', async () => {
    h.setRows({ 'FROM academy_group_sessions': [] });
    expect(await isAcademyGroupStarted(4)).toBe(false);

    h.reset();
    h.setRows({
      'FROM academy_group_sessions': [{
        any_started: 0,
        earliest_utc: new Date(Date.now() + 3_600_000).toISOString(),
        earliest_date: null,
      }],
    });
    expect(await isAcademyGroupStarted(4)).toBe(false);

    h.reset();
    h.setRows({
      'FROM academy_group_sessions': [{
        any_started: 0,
        earliest_utc: new Date(Date.now() - 3_600_000).toISOString(),
        earliest_date: null,
      }],
    });
    expect(await isAcademyGroupStarted(4)).toBe(true);
    expect(h.calls[0].params).toEqual([4]);

    h.reset();
    h.setRows({
      'FROM academy_group_sessions gs': [{ any_started: 1, earliest_utc: null, earliest_date: null }],
    });
    expect(await isAcademyProgramStarted(9)).toBe(true);
    expect(h.calls[0].params).toEqual([9]);
  });
});
