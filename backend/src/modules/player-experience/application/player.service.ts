import { recordAudit } from '../../audit-log/index.js';
import { playerProfileRepository } from '../infrastructure/repositories/player-profile.repository.js';
import { playerNavRepository } from '../infrastructure/repositories/player-nav.repository.js';
import { playerDashboardRepository } from '../infrastructure/repositories/player-dashboard.repository.js';
import { playerStatisticsRepository } from '../infrastructure/repositories/player-statistics.repository.js';
import { playerProfileDataRepository } from '../infrastructure/repositories/player-profile-data.repository.js';
import { playerSearchRepository } from '../infrastructure/repositories/player-search.repository.js';
import { playerFavoritesRepository } from '../infrastructure/repositories/player-favorites.repository.js';
import { playerDevicesRepository } from '../infrastructure/repositories/player-devices.repository.js';
import { playerAchievementsRepository } from '../infrastructure/repositories/player-achievements.repository.js';
import type {
  PlayerDashboardData, PlayerActivityItem, PlayerStatisticsSummary, PlayerNavSummary,
  PlayerSearchResult, QRProfileData, PlayerFavorite, PlayerDevice, PlayerAchievement,
} from '../domain/player.types.js';

class PlayerService {
  /**
   * Authoritative navigation counters for the player shell. ONE endpoint feeds
   * every badge so all surfaces show the same numbers. Scoped to the
   * authenticated user only — no client-supplied ids are ever trusted.
   */
  async getNavSummary(userId: number): Promise<PlayerNavSummary> {
    const { bookingsRow, matchesRow, tournamentsRow, academiesRow, chatRow, ordersRow } =
      await playerNavRepository.loadNavCounters(userId);

    return {
      bookings: Number(bookingsRow?.cnt ?? 0),
      matches: Number(matchesRow?.cnt ?? 0),
      tournaments: Number(tournamentsRow?.cnt ?? 0),
      academies: Number(academiesRow?.cnt ?? 0),
      chat: Number(chatRow?.cnt ?? 0),
      marketplace: Number(ordersRow?.cnt ?? 0),
    };
  }

  async getDashboard(userId: number): Promise<PlayerDashboardData> {
    const {
      walletRow, notifRow, bookingsRow, matchesRow, academyRow, tournRow, leagueRow, activityRows,
    } = await playerDashboardRepository.loadDashboardRows(userId);

    return {
      wallet_balance: Number(walletRow?.balance ?? 0),
      unread_notifications: Number(notifRow?.cnt ?? 0),
      upcoming_bookings: Number(bookingsRow?.cnt ?? 0),
      upcoming_matches: Number(matchesRow?.cnt ?? 0),
      active_academy_enrollments: Number(academyRow?.cnt ?? 0),
      active_tournament_registrations: Number(tournRow?.cnt ?? 0),
      active_league_teams: Number(leagueRow?.cnt ?? 0),
      recent_activity: (activityRows ?? []).map((r: any) => ({
        type: r.type,
        title: r.title,
        description: r.description ?? undefined,
        timestamp: r.timestamp,
        status: r.status ?? undefined,
        reference_id: r.reference_id ? Number(r.reference_id) : undefined,
        reference_type: r.reference_type ?? undefined,
      })),
    };
  }

  async getUpcoming(userId: number): Promise<any[]> {
    return playerDashboardRepository.findUpcomingRows(userId);
  }

  async getStatistics(userId: number): Promise<PlayerStatisticsSummary> {
    const {
      bookingsRow, matchesRow, academyRow, tournRow, followersRow, followingRow, walletRow,
    } = await playerStatisticsRepository.loadStatisticsCounters(userId);

    return {
      total_bookings: Number(bookingsRow?.cnt ?? 0),
      total_matches_played: Number(matchesRow?.cnt ?? 0),
      total_academy_sessions: Number(academyRow?.cnt ?? 0),
      total_tournaments_joined: Number(tournRow?.cnt ?? 0),
      total_achievements: 0,
      total_followers: Number(followersRow?.cnt ?? 0),
      total_following: Number(followingRow?.cnt ?? 0),
      wallet_balance: Number(walletRow?.balance ?? 0),
    };
  }

  async getQRProfile(userId: number): Promise<QRProfileData> {
    const userRow = await playerProfileDataRepository.findQrUserRow(userId);
    if (!userRow) throw new Error('User not found');

    const { bookingsRow, matchesRow, followersRow } =
      await playerProfileDataRepository.findQrProfileCounters(userId);

    return {
      id: userRow.id,
      full_name: userRow.full_name,
      avatar_url: userRow.avatar_url ?? undefined,
      player_since: userRow.created_at?.toString() ?? '',
      stats: [
        { label: 'Bookings', value: Number(bookingsRow?.cnt ?? 0) },
        { label: 'Matches Played', value: Number(matchesRow?.cnt ?? 0) },
        { label: 'Followers', value: Number(followersRow?.cnt ?? 0) },
      ],
    };
  }

  async searchPlayers(query: string, page = 1, limit = 20, currentUserId?: number): Promise<{ data: PlayerSearchResult[]; total: number }> {
    const offset = (page - 1) * limit;
    const like = `%${query}%`;

    const countRow = await playerSearchRepository.countActivePlayers(like);
    const total = countRow?.total ?? 0;

    const rows = await playerSearchRepository.findActivePlayers(currentUserId ?? 0, like, limit, offset);

    return {
      data: rows.map((r: any) => ({
        id: r.id,
        full_name: r.full_name,
        email: r.email ?? undefined,
        avatar_url: r.avatar_url ?? undefined,
        is_public: !!r.is_public,
        is_following: !!r.is_following,
      })),
      total,
    };
  }

  async getPlayerProfile(playerId: number, currentUserId?: number): Promise<any> {
    const userRow = await playerProfileDataRepository.findActivePlayerRow(playerId, currentUserId ?? 0);
    if (!userRow) throw new Error('Player not found');
    return {
      id: userRow.id,
      full_name: userRow.full_name,
      email: userRow.email,
      avatar_url: userRow.avatar_url ?? undefined,
      gender: userRow.gender,
      is_public: !!userRow.is_public,
      is_following: !!userRow.is_following,
      member_since: userRow.created_at,
    };
  }

  async getFavoriteClubs(userId: number): Promise<PlayerFavorite[]> {
    const rows = await playerFavoritesRepository.findFollowedClubs(userId);
    return rows.map((r: any) => ({
      id: r.id,
      type: 'club' as const,
      name: r.name,
      image_url: r.image_url ?? undefined,
      description: r.description ?? undefined,
      created_at: r.created_at?.toString() ?? '',
    }));
  }

  async addFavoriteClub(userId: number, orgId: number): Promise<void> {
    await playerFavoritesRepository.followClub(userId, orgId);
  }

  async removeFavoriteClub(userId: number, orgId: number): Promise<void> {
    await playerFavoritesRepository.unfollowClub(userId, orgId);
  }

  async getFavoriteCoaches(userId: number): Promise<PlayerFavorite[]> {
    const rows = await playerFavoritesRepository.findFollowedCoaches(userId);
    return rows.map((r: any) => ({
      id: r.id,
      type: 'coach' as const,
      name: r.name,
      image_url: r.image_url ?? undefined,
      created_at: r.created_at?.toString() ?? '',
    }));
  }

  async removeFavoriteCoach(userId: number, coachId: number): Promise<void> {
    await playerFavoritesRepository.unfollowCoach(userId, coachId);
  }

  async getDevices(userId: number): Promise<PlayerDevice[]> {
    const rows = await playerDevicesRepository.findDevices(userId);
    return rows.map((r: any) => ({
      id: r.id,
      device_name: r.device_name ?? undefined,
      device_type: r.device_type ?? undefined,
      os: r.os ?? undefined,
      browser: r.browser ?? undefined,
      last_active_at: r.last_active_at?.toString() ?? undefined,
      created_at: r.created_at?.toString() ?? '',
    }));
  }

  async removeDevice(userId: number, deviceId: number): Promise<void> {
    const affectedRows = await playerDevicesRepository.deleteOwnedDevice(userId, deviceId);
    if (affectedRows === 0) throw new Error('Device not found or does not belong to you');
  }

  async getAchievements(userId: number): Promise<PlayerAchievement[]> {
    const rows = await playerAchievementsRepository.findVisibleAchievements(userId);
    if (rows.length > 0) {
      return rows.map((r: any) => ({
        id: r.id,
        key: r.key,
        title: r.title,
        description: r.description ?? undefined,
        icon_url: r.icon_url ?? undefined,
        unlocked_at: r.unlocked_at?.toString() ?? undefined,
        progress: r.progress != null ? Number(r.progress) : undefined,
        max_progress: r.max_progress != null ? Number(r.max_progress) : undefined,
      }));
    }

    return [
      { id: 1, key: 'first_booking', title: 'First Booking', description: 'Made your first booking', icon_url: undefined },
      { id: 2, key: 'five_bookings', title: 'Regular Player', description: 'Made 5 bookings', icon_url: undefined },
      { id: 3, key: 'first_match', title: 'First Match', description: 'Played your first match', icon_url: undefined },
      { id: 4, key: 'tournament_participant', title: 'Tournament Participant', description: 'Joined your first tournament', icon_url: undefined },
      { id: 5, key: 'academy_graduate', title: 'Academy Graduate', description: 'Completed an academy program', icon_url: undefined },
    ];
  }

  // ── G11.6 — player bank payout details (player-scoped) ─────────────────────
  // Stored plaintext on player_profiles per the repo's established convention
  // (mirrors the org branch_financial_details pattern); zod-validated at the API
  // and never exposed to other users.

  async getBankPayoutDetails(userId: number) {
    const details = await playerProfileRepository.findBankPayoutDetails(userId);
    return {
      bankAccountHolder: details?.bankAccountHolder ?? null,
      bankAccountNumber: details?.bankAccountNumber ?? null,
      bankName: details?.bankName ?? null,
      iban: details?.iban ?? null,
      hasValidBankDetails: Boolean(
        details && String(details.bankAccountHolder ?? '').trim()
          && String(details.bankAccountNumber ?? '').trim()
          && String(details.bankName ?? '').trim(),
      ),
    };
  }

  async upsertBankPayoutDetails(userId: number, details: { bankAccountHolder: string; bankAccountNumber: string; bankName: string; iban?: string | null }) {
    await playerProfileRepository.upsertBankPayoutDetails(userId, details);
    return this.getBankPayoutDetails(userId);
  }
}

export const playerService = new PlayerService();
