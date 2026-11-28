import { describe, it, expect, vi, beforeEach } from 'vitest';

// P7-03 Wave B — Module 19 (activities).
// The service must own business rules while every SQL statement is reached
// through the named data repository. These tests drive the real repository
// with a mocked getPool so SQL text, binds and error propagation are checked.
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getPlanLimit: vi.fn(),
  findAcademies: vi.fn(),
  createAcademy: vi.fn(),
  findAcademyById: vi.fn(),
  findCoachByUserId: vi.fn(),
  setCoachServiceLocations: vi.fn(),
  getCoachServiceLocations: vi.fn(),
  resetCoachStatus: vi.fn(),
  createCoachProfile: vi.fn(),
  respondToOrgInvite: vi.fn(),
  findOrgNameById: vi.fn(),
  findOrgAgreements: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('../../../config/env.js', () => ({
  env: {
    NODE_ENV: 'test',
    REDIS_HOST: '127.0.0.1', REDIS_PORT: 6379, REDIS_DB: 0,
    DB_HOST: '127.0.0.1', DB_PORT: 3307, DB_USER: 'root', DB_PASSWORD: 'test', DB_NAME: 'courtzon_v3',
  },
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: mocks.execute,
    query: mocks.query,
    getConnection: vi.fn(),
  }),
}));

vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: vi.fn(() => ({ get: vi.fn(), set: vi.fn(), del: vi.fn(), incr: vi.fn(), expire: vi.fn(), on: vi.fn(), quit: vi.fn() })),
  closeRedisClient: vi.fn(),
}));

vi.mock('../infrastructure/repositories/activities.repository.js', () => ({
  activitiesRepository: {
    findAcademies: (...args: any[]) => mocks.findAcademies(...args),
    createAcademy: (...args: any[]) => mocks.createAcademy(...args),
    findAcademyById: (...args: any[]) => mocks.findAcademyById(...args),
    findCoachByUserId: (...args: any[]) => mocks.findCoachByUserId(...args),
    setCoachServiceLocations: (...args: any[]) => mocks.setCoachServiceLocations(...args),
    getCoachServiceLocations: (...args: any[]) => mocks.getCoachServiceLocations(...args),
    resetCoachStatus: (...args: any[]) => mocks.resetCoachStatus(...args),
    createCoachProfile: (...args: any[]) => mocks.createCoachProfile(...args),
    respondToOrgInvite: (...args: any[]) => mocks.respondToOrgInvite(...args),
    findOrgNameById: (...args: any[]) => mocks.findOrgNameById(...args),
    findOrgAgreements: (...args: any[]) => mocks.findOrgAgreements(...args),
  },
}));

vi.mock('../../organisations/application/plan-limits.util.js', () => ({
  getPlanNumericLimit: (...args: any[]) => mocks.getPlanLimit(...args),
}));

vi.mock('../../financial/application/commission.service.js', () => ({
  commissionService: { calculate: vi.fn(async () => ({ rate: 0, netAmount: 0, commissionAmount: 0 })) },
}));

vi.mock('../../booking/application/booking.service.js', () => ({
  bookingService: { cancelBooking: vi.fn(), cancelBookingByProvider: vi.fn(), updateBookingStatus: vi.fn() },
}));

vi.mock('../../booking/infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: { findById: vi.fn() },
}));

vi.mock('../../coaches/application/coach-session-state.service.js', () => ({
  coachSessionStateService: { transition: vi.fn() },
}));

vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emit },
}));

import { activitiesService } from '../application/activities.service.js';
import { ConflictError, NotFoundError } from '../../../shared/errors/app-error.js';

const COUNT_SQL = 'SELECT COUNT(*) AS cnt FROM academies WHERE organisation_id = ? AND deleted_at IS NULL';
const BRANCH_SQL = 'SELECT id FROM branches WHERE id = ? AND deleted_at IS NULL';
const FULL_NAME_SQL = 'SELECT full_name FROM users WHERE id = ?';
const AGREEMENT_SQL = 'SELECT organisation_id FROM coach_org_agreements WHERE id = ?';

describe('P7-03 Wave B — activities application uses named data repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockResolvedValue([[], []]);
    mocks.query.mockResolvedValue([[], []]);
    mocks.getPlanLimit.mockResolvedValue(10);
    mocks.findAcademies.mockResolvedValue([]);
    mocks.createAcademy.mockResolvedValue(11);
    mocks.findAcademyById.mockResolvedValue({ id: 11, organisation_id: 42, name: 'Academy A' });
    mocks.findCoachByUserId.mockResolvedValue({ id: 5, user_id: 1, is_available: 1 });
    mocks.setCoachServiceLocations.mockResolvedValue(undefined);
    mocks.getCoachServiceLocations.mockResolvedValue([{ branch_id: 7 }]);
    mocks.resetCoachStatus.mockResolvedValue(undefined);
    mocks.createCoachProfile.mockResolvedValue(undefined);
    mocks.respondToOrgInvite.mockResolvedValue(1);
    mocks.findOrgNameById.mockResolvedValue('Club 5');
    mocks.findOrgAgreements.mockResolvedValue([]);
  });

  describe('create / list academies', () => {
    it('createAcademy checks the tenant-scoped active count and creates through the repository', async () => {
      mocks.execute.mockResolvedValueOnce([[{ cnt: 2 }], []]);
      const data = { organisationId: 42, name: 'Academy A' };

      const result = await activitiesService.createAcademy(data);

      expect(mocks.getPlanLimit).toHaveBeenCalledWith(42, 'academies', 0);
      expect(mocks.execute).toHaveBeenCalledWith(COUNT_SQL, [42]);
      expect(mocks.createAcademy).toHaveBeenCalledWith(data);
      expect(result).toEqual({ id: 11, organisation_id: 42, name: 'Academy A' });
    });

    it('createAcademy treats an empty count result as zero active academies', async () => {
      mocks.execute.mockResolvedValueOnce([[], []]);

      await expect(activitiesService.createAcademy({ organisationId: 42, name: 'New' })).resolves.toEqual({
        id: 11, organisation_id: 42, name: 'Academy A',
      });
      expect(mocks.createAcademy).toHaveBeenCalledTimes(1);
    });

    it('createAcademy keeps the plan-limit ConflictError and does not write', async () => {
      mocks.getPlanLimit.mockResolvedValue(1);
      mocks.execute.mockResolvedValueOnce([[{ cnt: 1 }], []]);

      const error = await activitiesService.createAcademy({ organisationId: 42, name: 'New' }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictError);
      expect((error as Error).message).toContain('Academy limit reached (max 1)');
      expect(mocks.createAcademy).not.toHaveBeenCalled();
    });

    it('createAcademy binds each organisation id separately (no tenant crossover)', async () => {
      mocks.execute
        .mockResolvedValueOnce([[{ cnt: 0 }], []])
        .mockResolvedValueOnce([[{ cnt: 9 }], []]);

      await activitiesService.createAcademy({ organisationId: 42, name: 'A' });
      await activitiesService.createAcademy({ organisationId: 99, name: 'B' });

      const countCalls = mocks.execute.mock.calls.filter((call: any[]) => call[0] === COUNT_SQL);
      expect(countCalls.map((call: any[]) => call[1])).toEqual([[42], [99]]);
    });

    it('createAcademy propagates a database error without creating an academy', async () => {
      const dbError = new Error('db down');
      mocks.execute.mockRejectedValueOnce(dbError);

      await expect(activitiesService.createAcademy({ organisationId: 42, name: 'A' })).rejects.toBe(dbError);
      expect(mocks.createAcademy).not.toHaveBeenCalled();
    });

    it('listAcademies forwards organisation and branch scope and returns empty results unchanged', async () => {
      await expect(activitiesService.listAcademies(42, 7)).resolves.toEqual([]);
      expect(mocks.findAcademies).toHaveBeenCalledWith(42, 7);

      const rows = [{ id: 1, organisation_id: 42, branch_id: 7 }];
      mocks.findAcademies.mockResolvedValue(rows);
      await expect(activitiesService.listAcademies(42, 7)).resolves.toEqual(rows);
      expect(mocks.execute).not.toHaveBeenCalled();
    });
  });

  describe('coach data reads kept inside the repository', () => {
    it('setMyCoachServiceLocations validates every unique branch with the repository SQL', async () => {
      mocks.execute
        .mockResolvedValueOnce([[{ id: 7 }], []])
        .mockResolvedValueOnce([[{ id: 8 }], []]);

      const saved = await activitiesService.setMyCoachServiceLocations(1, [7, 7, 8]);

      expect(mocks.execute).toHaveBeenNthCalledWith(1, BRANCH_SQL, [7]);
      expect(mocks.execute).toHaveBeenNthCalledWith(2, BRANCH_SQL, [8]);
      expect(mocks.setCoachServiceLocations).toHaveBeenCalledWith(5, [7, 8]);
      expect(saved).toEqual([{ branch_id: 7 }]);
    });

    it('setMyCoachServiceLocations rejects a missing branch before writing', async () => {
      mocks.execute.mockResolvedValueOnce([[], []]);

      await expect(activitiesService.setMyCoachServiceLocations(1, [404])).rejects.toBeInstanceOf(NotFoundError);
      expect(mocks.setCoachServiceLocations).not.toHaveBeenCalled();
    });

    it('setMyCoachServiceLocations propagates a branch-lookup failure', async () => {
      const dbError = new Error('branch db down');
      mocks.execute.mockRejectedValueOnce(dbError);

      await expect(activitiesService.setMyCoachServiceLocations(1, [7])).rejects.toBe(dbError);
      expect(mocks.setCoachServiceLocations).not.toHaveBeenCalled();
    });

    it('createCoachProfile emits the submitted event with the repository-resolved player name', async () => {
      mocks.execute.mockResolvedValueOnce([[{ full_name: 'Player One' }], []]);
      mocks.findCoachByUserId
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 3, user_id: 1 });

      await activitiesService.createCoachProfile(1, { bio: 'x' });

      expect(mocks.execute).toHaveBeenCalledWith(FULL_NAME_SQL, [1]);
      expect(mocks.createCoachProfile).toHaveBeenCalledWith(1, { bio: 'x' });
      const submitted = mocks.emit.mock.calls.find((call: any[]) => call[0] === 'coach:application-submitted');
      expect(submitted?.[1]).toMatchObject({ userId: 1, coachId: 3, playerName: 'Player One' });
    });

    it('createCoachProfile keeps the A player fallback on an empty user result', async () => {
      mocks.execute.mockResolvedValueOnce([[], []]);
      mocks.findCoachByUserId
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 3, user_id: 1 });

      await activitiesService.createCoachProfile(1, {});

      const submitted = mocks.emit.mock.calls.find((call: any[]) => call[0] === 'coach:application-submitted');
      expect(submitted?.[1]).toMatchObject({ playerName: 'A player' });
    });

    it('respondToOrgInvite resolves the agreement organisation and coach name through the repository', async () => {
      mocks.execute
        .mockResolvedValueOnce([[{ organisation_id: 5 }], []])
        .mockResolvedValueOnce([[{ full_name: 'Coach One' }], []]);

      const result = await activitiesService.respondToOrgInvite(1, 77, true);

      expect(mocks.respondToOrgInvite).toHaveBeenCalledWith(5, 77, true);
      expect(mocks.execute).toHaveBeenNthCalledWith(1, AGREEMENT_SQL, [77]);
      expect(mocks.execute).toHaveBeenNthCalledWith(2, FULL_NAME_SQL, [1]);
      expect(mocks.emit).toHaveBeenCalledWith('coach:invite-accepted', expect.objectContaining({
        organisationId: 5,
        organisationName: 'Club 5',
        coachName: 'Coach One',
      }));
      expect(result).toEqual({ agreementId: 77, status: 'active' });
    });

    it('respondToOrgInvite keeps the A coach fallback on an empty user result', async () => {
      mocks.execute
        .mockResolvedValueOnce([[{ organisation_id: 5 }], []])
        .mockResolvedValueOnce([[], []]);

      await activitiesService.respondToOrgInvite(1, 77, false);

      expect(mocks.emit).toHaveBeenCalledWith('coach:invite-rejected', expect.objectContaining({ coachName: 'A coach' }));
    });

    it('respondToOrgInvite with no agreement rows emits nothing and reads no further data', async () => {
      mocks.execute.mockResolvedValueOnce([[], []]);

      const result = await activitiesService.respondToOrgInvite(1, 88, true);

      expect(result).toEqual({ agreementId: 88, status: 'active' });
      expect(mocks.execute).toHaveBeenCalledTimes(1);
      expect(mocks.findOrgNameById).not.toHaveBeenCalled();
      expect(mocks.emit).not.toHaveBeenCalled();
    });
  });
});
