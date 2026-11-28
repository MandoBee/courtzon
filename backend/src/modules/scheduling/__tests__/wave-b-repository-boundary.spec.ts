// ============================================================================
// P7-03 Wave B — Module 28 (scheduling) repository boundary.
// SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
// financial environment is accessed. These specs pin the exact coach-conflict
// SQL, bind order/date construction, empty-result shape and error semantics.
// ============================================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const execute = vi.fn(async () => [[], []] as any);
  const query = vi.fn(async () => [[], []] as any);
  const getPool = vi.fn(() => ({ execute, query }));
  return { execute, query, getPool };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: h.getPool }));

import { SchedulingBookingDataRepository, schedulingBookingDataRepository } from '../infrastructure/repositories/scheduling-booking-data.repository.js';

const repo = new SchedulingBookingDataRepository();
const normalise = (sql: string): string => sql.replace(/\s+/g, ' ').trim();

const EXPECTED_SQL = "SELECT id FROM coach_sessions WHERE coach_id = ? AND DATE(start_time) = ? AND status NOT IN ('cancelled', 'no_show', 'completed') AND start_time < ? AND end_time > ?";

beforeEach(() => {
  h.execute.mockReset();
  h.query.mockReset();
  h.getPool.mockClear();
  h.execute.mockResolvedValue([[], []] as any);
  h.query.mockResolvedValue([[], []] as any);
});

describe('Module 28 — scheduling booking data repository', () => {
  it('owns the exact conflict SQL with the original bind order and date construction', async () => {
    h.execute.mockResolvedValueOnce([[{ id: 11 }], []] as any);

    const rows = await repo.findConflictingCoachSessions(77, '2026-07-20', '09:00', '10:00');
    const [sql, params] = h.execute.mock.calls[0] as [string, unknown[]];

    expect(rows).toEqual([{ id: 11 }]);
    expect(normalise(sql)).toBe(EXPECTED_SQL);
    expect(params).toEqual([77, '2026-07-20', '2026-07-20T10:00:00', '2026-07-20T09:00:00']);
    expect(h.getPool).toHaveBeenCalledTimes(1);
    expect(h.query).not.toHaveBeenCalled();
  });

  it('builds the boundary strings from the supplied date even at a day boundary', async () => {
    await repo.findConflictingCoachSessions(9, '2030-12-31', '23:15', '23:45');
    expect(h.execute.mock.calls[0][1]).toEqual([9, '2030-12-31', '2030-12-31T23:45:00', '2030-12-31T23:15:00']);
  });

  it('returns an empty row set when no overlapping session exists', async () => {
    await expect(schedulingBookingDataRepository.findConflictingCoachSessions(77, '2026-07-20', '09:00', '10:00')).resolves.toEqual([]);
    expect(h.execute).toHaveBeenCalledTimes(1);
  });

  it('propagates a pool failure unchanged to the application layer', async () => {
    const failure = new Error('pool unavailable');
    h.execute.mockRejectedValueOnce(failure);
    await expect(repo.findConflictingCoachSessions(77, '2026-07-20', '09:00', '10:00')).rejects.toBe(failure);
  });
});
