import type { PlayerRanking } from '../domain/sports-engine.types.js';
import { rankingRepository } from '../infrastructure/repositories/ranking.repository.js';

const DEFAULT_RATING = 1200;
const K_FACTOR = 32;

class RankingService {
  async getRankings(filters: { type?: string; sportId?: number; orgId?: number; limit?: number }): Promise<PlayerRanking[]> {
    const sportId = filters.sportId ? filters.sportId : undefined;
    const limit = filters.limit ? filters.limit : 100;
    const rows = await rankingRepository.findRankings(sportId, limit);

    return rows.map((r: any) => ({
      ...r, wins: r.matches_played, losses: 0,
      win_rate: r.matches_played > 0 ? 100 : 0,
    }));
  }

  async calculateElo(matchId: number, winnerId: number, loserId: number, sportId: number): Promise<{ winnerNewRating: number; loserNewRating: number }> {
    const getRating = async (userId: number): Promise<number> => {
      const stored = await rankingRepository.findEloRating(userId, sportId);
      if (stored !== undefined) return stored.rating;
      await rankingRepository.insertEloRating(userId, sportId, DEFAULT_RATING, K_FACTOR);
      return DEFAULT_RATING;
    };

    const rA = await getRating(winnerId);
    const rB = await getRating(loserId);
    const expectedA = 1 / (1 + Math.pow(10, (rB - rA) / 400));
    const expectedB = 1 - expectedA;
    const newA = Math.round(rA + K_FACTOR * (1 - expectedA));
    const newB = Math.round(rB + K_FACTOR * (0 - expectedB));

    await rankingRepository.updateEloRating(newA, winnerId, sportId);
    await rankingRepository.updateEloRating(newB, loserId, sportId);
    return { winnerNewRating: newA, loserNewRating: newB };
  }
}

export const rankingService = new RankingService();
