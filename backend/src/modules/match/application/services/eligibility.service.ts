import type { MatchCriteria } from '../../domain/match-criteria.vo.js';
import { eligibilityRepository } from '../../infrastructure/repositories/eligibility.repository.js';

export class EligibilityService {
  async isEligible(userId: number, criteria: MatchCriteria, sportId: number, branchId: number): Promise<boolean> {
    return eligibilityRepository.isEligible(userId, criteria, sportId, branchId);
  }

  async findEligiblePlayerIds(
    criteria: MatchCriteria,
    sportId: number,
    excludeUserId: number
  ): Promise<number[]> {
    return eligibilityRepository.findEligiblePlayerIds(criteria, sportId, excludeUserId);
  }
}

export const eligibilityService = new EligibilityService();
