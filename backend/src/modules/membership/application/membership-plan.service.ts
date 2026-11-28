import { NotFoundError, ConflictError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { membershipPlanDataRepository } from '../infrastructure/repositories/membership-plan-data.repository.js';
import type { MembershipPlanAttributes, MembershipBenefitAttributes, MembershipPlanWithBenefits } from '../domain/membership.types.js';

class MembershipPlanService {
  async list(filters: {
    page?: number;
    limit?: number;
    search?: string;
    category?: string;
    status?: string;
  }) {
    const { rows, total, page, limit } = await membershipPlanDataRepository.list(filters);
    return { data: rows as MembershipPlanAttributes[], total, page, limit };
  }

  async getById(id: number): Promise<MembershipPlanWithBenefits | null> {
    const plans = await membershipPlanDataRepository.findById(id);
    if (!plans.length) return null;
    const plan = plans[0] as MembershipPlanAttributes;
    const benefits = await membershipPlanDataRepository.listBenefits(id);
    return { ...plan, benefits: benefits as MembershipBenefitAttributes[] };
  }

  async create(
    data: {
      code: string;
      name: string;
      description?: string;
      category: string;
      duration_type: string;
      duration_value: number;
      /** NOT NULL, no DB default — caller-supplied business value. */
      plan_type: string;
      /** NOT NULL, no DB default — caller-supplied business value. */
      duration_days: number;
      price: number;
      currency?: string;
      status?: string;
      is_default?: boolean;
      is_public?: boolean;
      sort_order?: number;
      benefits?: { benefit_key: string; benefit_value: string; display_order?: number }[];
    },
    userId: number,
  ): Promise<MembershipPlanWithBenefits> {
    const existing = await membershipPlanDataRepository.findCode(data.code);
    if (existing.length) throw new ConflictError('Plan code already exists', ErrorCodes.VALIDATION_INVALID_VALUE);

    const planId = await membershipPlanDataRepository.insert(data, userId);

    if (data.benefits?.length) {
      await membershipPlanDataRepository.insertBenefits(planId, data.benefits);
    }

    return (await this.getById(planId))!;
  }

  async update(
    id: number,
    data: {
      code?: string;
      name?: string;
      description?: string;
      category?: string;
      duration_type?: string;
      duration_value?: number;
      plan_type?: string;
      duration_days?: number;
      price?: number;
      currency?: string;
      status?: string;
      is_default?: boolean;
      is_public?: boolean;
      sort_order?: number;
      benefits?: { benefit_key: string; benefit_value: string; display_order?: number }[];
    },
    userId: number,
  ): Promise<MembershipPlanWithBenefits> {
    const existing = await this.getById(id);
    if (!existing) throw new NotFoundError('Membership plan', ErrorCodes.MEMBERSHIP_NOT_FOUND);

    if (data.code) {
      const dup = await membershipPlanDataRepository.findDuplicateCode(data.code, id);
      if (dup.length) throw new ConflictError('Plan code already exists', ErrorCodes.VALIDATION_INVALID_VALUE);
    }

    await membershipPlanDataRepository.update(id, data, userId);

    if (data.benefits !== undefined) {
      await membershipPlanDataRepository.deleteBenefits(id);
      if (data.benefits.length) {
        await membershipPlanDataRepository.insertBenefits(id, data.benefits);
      }
    }

    return (await this.getById(id))!;
  }

  async delete(id: number, _userId: number): Promise<void> {
    const existing = await this.getById(id);
    if (!existing) throw new NotFoundError('Membership plan', ErrorCodes.MEMBERSHIP_NOT_FOUND);

    const activeCount = await membershipPlanDataRepository.countActiveMemberships(id);
    if (activeCount > 0) {
      throw new ConflictError('Cannot delete plan with active memberships', ErrorCodes.VALIDATION_INVALID_VALUE);
    }

    await membershipPlanDataRepository.deleteBenefits(id);
    await membershipPlanDataRepository.deletePlan(id);
  }

  async getOptions() {
    const categories = await membershipPlanDataRepository.listCategories();
    return {
      categories: categories.map((r: any) => r.category),
      duration_types: ['days', 'months', 'years', 'perpetual'],
      statuses: ['draft', 'active', 'archived'],
    };
  }
}

export const membershipPlanService = new MembershipPlanService();
