import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B / Module 1 audit follow-up — tournament recipient repository
 * extraction. getPool is mocked; audience decisions stay in the service while
 * the repository owns every SQL string and bind order.
 */
const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));
const dispatcher = vi.hoisted(() => ({ dispatchToUser: vi.fn() }));
const notices = vi.hoisted(() => ({ renderRecipientNotice: vi.fn() }));
const notificationRepo = vi.hoisted(() => ({ hasExisting: vi.fn() }));
const participantMembers = vi.hoisted(() => ({ listMembersByParticipant: vi.fn() }));
const participantDraws = vi.hoisted(() => ({
  findParticipantById: vi.fn(),
  listParticipantsByTournament: vi.fn(),
}));
const tournamentRepo = vi.hoisted(() => ({
  getOrganisationId: vi.fn(),
  findMatches: vi.fn(),
  findMatchById: vi.fn(),
  findMatchBySharedMatchId: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));
vi.mock('../application/dispatcher.service.js', () => dispatcher);
vi.mock('../application/template.service.js', () => notices);
vi.mock('../infrastructure/repositories/notification.repository.js', () => notificationRepo);
vi.mock('../../tournaments/infrastructure/repositories/participant-member.repository.js', () => participantMembers);
vi.mock('../../tournaments/infrastructure/repositories/participant-draw.repository.js', () => participantDraws);
vi.mock('../../tournaments/infrastructure/repositories/tournament.repository.js', () => tournamentRepo);
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { tournamentNotificationService } from '../application/tournament-notification.service.js';

interface Internals {
  refereeUserIds(refereeId: number): Promise<number[]>;
  orgStaffUserIds(organisationId: number): Promise<number[]>;
  permissionUserIds(permissionKey: string): Promise<number[]>;
  findWithdrawalAdvancedSlots(
    tournamentId: number,
    withdrawnParticipantId: number,
  ): Promise<Array<{ id: number; participant1_id: number | null; participant2_id: number | null }>>;
}

const internals = tournamentNotificationService as unknown as Internals;

beforeEach(() => {
  vi.clearAllMocks();
  db.execute.mockResolvedValue([[]]);
  db.query.mockResolvedValue([[]]);
});

describe('Rule 10 audit follow-up — tournament-notification.service', () => {
  it('resolves referee user ids and returns empty on no match', async () => {
    const query = 'SELECT user_id FROM referees WHERE id = ? AND deleted_at IS NULL LIMIT 1';

    db.query.mockResolvedValueOnce([[{ user_id: '77' }]]);
    await expect(internals.refereeUserIds(5)).resolves.toEqual([77]);
    expect(db.query).toHaveBeenCalledWith(query, [5]);

    await expect(internals.refereeUserIds(6)).resolves.toEqual([]);
    expect(db.query).toHaveBeenLastCalledWith(query, [6]);
  });

  it('resolves tenant-scoped org staff ids and returns empty on no rows', async () => {
    db.query.mockResolvedValueOnce([[{ id: '3' }, { id: 4 }]]);
    await expect(internals.orgStaffUserIds(9)).resolves.toEqual([3, 4]);
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('JOIN user_organisations uo ON u.id = uo.user_id'),
      [9],
    );
    expect(String(db.query.mock.calls[0][0])).toContain("u.account_status = 'active' AND u.deleted_at IS NULL");

    await expect(internals.orgStaffUserIds(10)).resolves.toEqual([]);
  });

  it('resolves permission-key holders and returns empty on no rows', async () => {
    db.query.mockResolvedValueOnce([[{ id: '8' }]]);
    await expect(internals.permissionUserIds('tournament.manage')).resolves.toEqual([8]);
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('JOIN role_permissions rp ON ur.role_id = rp.role_id'),
      ['tournament.manage'],
    );
    expect(String(db.query.mock.calls[0][0])).toContain('JOIN permissions p ON rp.permission_id = p.id');
    expect(String(db.query.mock.calls[0][0])).toContain('ur.is_active = TRUE');

    await expect(internals.permissionUserIds('other.permission')).resolves.toEqual([]);
  });

  it('finds withdrawal-advanced slots and returns empty on no rows', async () => {
    const slot = { id: 12, participant1_id: 11, participant2_id: null };
    db.query.mockResolvedValueOnce([[slot]]);

    await expect(internals.findWithdrawalAdvancedSlots(100, 11)).resolves.toEqual([slot]);
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('LEFT JOIN matches m ON m.id = tm.match_id'),
      [100, 11, 11],
    );
    const sql = String(db.query.mock.calls[0][0]);
    expect(sql).toContain("tm.status = 'completed'");
    expect(sql).toContain("tm.progression_state = 'completed'");
    expect(sql).toContain("(tm.match_id IS NULL OR m.status = 'cancelled')");

    await expect(internals.findWithdrawalAdvancedSlots(100, 12)).resolves.toEqual([]);
  });
});
