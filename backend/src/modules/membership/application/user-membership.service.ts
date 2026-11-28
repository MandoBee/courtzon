import { NotFoundError, ConflictError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { recordAudit } from '../../audit-log/index.js';
import { userMembershipDataRepository } from '../infrastructure/repositories/user-membership-data.repository.js';
import type { UserMembershipAttributes, MembershipPlanAttributes, MembershipHistoryAttributes } from '../domain/membership.types.js';

class UserMembershipService {
  async assign(userId: number, planId: number, startDate: string, renewalType: 'auto' | 'manual' | 'none'): Promise<number> {
    const plans = await userMembershipDataRepository.findActivePlan(planId);
    if (!plans.length) throw new NotFoundError('Membership plan', ErrorCodes.MEMBERSHIP_NOT_FOUND);
    const plan = plans[0] as MembershipPlanAttributes;

    const existing = await userMembershipDataRepository.findActiveOrFrozenForUser(userId);
    if (existing.length) throw new ConflictError('User already has an active or frozen membership', ErrorCodes.VALIDATION_INVALID_VALUE);

    const endDate = this.calculateEndDate(startDate, plan.duration_type, plan.duration_value);

    const membershipId = await userMembershipDataRepository.insert(userId, planId, startDate, endDate, renewalType);

    await userMembershipDataRepository.insertAssignmentHistory(membershipId, userId);

    recordAudit({
      actorId: userId,
      action: 'MEMBERSHIP.ASSIGN',
      entityType: 'user_membership',
      entityId: membershipId,
      afterState: { userId, planId, startDate, endDate, renewalType },
      ipAddress: undefined,
      userAgent: undefined,
    });

    return membershipId;
  }

  async getUserMemberships(userId: number, filters?: { status?: string; page?: number; limit?: number }) {
    const rows = await userMembershipDataRepository.listByUser(userId, filters);
    const total = rows.length;
    return { data: rows, total };
  }

  async getById(id: number): Promise<UserMembershipAttributes | null> {
    return userMembershipDataRepository.findById(id) as Promise<UserMembershipAttributes | null>;
  }

  async freeze(id: number): Promise<void> {
    const membership = await this.getById(id);
    if (!membership) throw new NotFoundError('User membership', ErrorCodes.MEMBERSHIP_NOT_FOUND);
    if (membership.status !== 'active') throw new ConflictError('Only active memberships can be frozen', ErrorCodes.VALIDATION_INVALID_VALUE);

    await userMembershipDataRepository.freeze(id);
    await this.recordHistory(id, 'frozen', membership.status, 'frozen', membership.user_id);
  }

  async resume(id: number): Promise<void> {
    const membership = await this.getById(id);
    if (!membership) throw new NotFoundError('User membership', ErrorCodes.MEMBERSHIP_NOT_FOUND);
    if (membership.status !== 'frozen') throw new ConflictError('Only frozen memberships can be resumed', ErrorCodes.VALIDATION_INVALID_VALUE);

    await userMembershipDataRepository.resume(id);
    await this.recordHistory(id, 'resumed', 'frozen', 'active', membership.user_id);
  }

  async cancel(id: number): Promise<void> {
    const membership = await this.getById(id);
    if (!membership) throw new NotFoundError('User membership', ErrorCodes.MEMBERSHIP_NOT_FOUND);
    if (membership.status === 'cancelled') throw new ConflictError('Membership is already cancelled', ErrorCodes.VALIDATION_INVALID_VALUE);
    if (membership.status === 'expired') throw new ConflictError('Cannot cancel an expired membership', ErrorCodes.VALIDATION_INVALID_VALUE);

    await userMembershipDataRepository.cancel(id);
    await this.recordHistory(id, 'cancelled', membership.status, 'cancelled', membership.user_id);
  }

  async expire(id: number): Promise<void> {
    const membership = await this.getById(id);
    if (!membership) throw new NotFoundError('User membership', ErrorCodes.MEMBERSHIP_NOT_FOUND);
    if (membership.status === 'expired') throw new ConflictError('Membership is already expired', ErrorCodes.VALIDATION_INVALID_VALUE);

    await userMembershipDataRepository.expire(id);
    await this.recordHistory(id, 'expired', membership.status, 'expired', membership.user_id);
  }

  async renew(userMembershipId: number, planId?: number): Promise<void> {
    const membership = await this.getById(userMembershipId);
    if (!membership) throw new NotFoundError('User membership', ErrorCodes.MEMBERSHIP_NOT_FOUND);

    const targetPlanId = planId ?? membership.membership_plan_id;
    const plans = await userMembershipDataRepository.findActivePlan(targetPlanId);
    if (!plans.length) throw new NotFoundError('Membership plan', ErrorCodes.MEMBERSHIP_NOT_FOUND);
    const plan = plans[0] as MembershipPlanAttributes;

    const startDate = new Date().toISOString().split('T')[0];
    const endDate = this.calculateEndDate(startDate, plan.duration_type, plan.duration_value);

    await userMembershipDataRepository.renew(userMembershipId, targetPlanId, startDate, endDate);

    const action = planId ? 'plan_changed' : 'renewed';
    await this.recordHistory(
      userMembershipId, action, membership.status, 'active',
      membership.user_id, `Renewed to plan #${targetPlanId}`,
    );
  }

  async getHistory(userMembershipId: number): Promise<MembershipHistoryAttributes[]> {
    const rows = await userMembershipDataRepository.listHistory(userMembershipId);
    return rows as MembershipHistoryAttributes[];
  }

  private async recordHistory(
    userMembershipId: number, action: string,
    oldStatus: string | null, newStatus: string,
    createdBy: number, notes?: string,
  ): Promise<void> {
    await userMembershipDataRepository.insertHistory(userMembershipId, action, oldStatus, newStatus, createdBy, notes);
  }

  private calculateEndDate(startDate: string, durationType: string, durationValue: number): string | null {
    if (!durationValue) return null;
    const start = new Date(startDate);
    switch (durationType) {
      case 'day':
        return new Date(start.getTime() + durationValue * 86400000).toISOString().split('T')[0];
      case 'week':
        return new Date(start.getTime() + durationValue * 7 * 86400000).toISOString().split('T')[0];
      case 'month': {
        const d = new Date(start);
        d.setMonth(d.getMonth() + durationValue);
        return d.toISOString().split('T')[0];
      }
      case 'year': {
        const d = new Date(start);
        d.setFullYear(d.getFullYear() + durationValue);
        return d.toISOString().split('T')[0];
      }
      default:
        return null;
    }
  }
}

export const userMembershipService = new UserMembershipService();
