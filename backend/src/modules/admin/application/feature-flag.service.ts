import { createModuleLogger } from '../../../shared/utils/logger.js';
import { buildPagination } from '../../../shared/utils/pagination.js';
import { recordAudit } from '../../audit-log/index.js';
import { featureFlagRepository } from '../infrastructure/repositories/feature-flag.repository.js';
import type { FeatureFlagRow, FlagAssignment } from '../infrastructure/repositories/feature-flag.repository.js';

const log = createModuleLogger('feature-flags');

export class FeatureFlagService {
  async list(filters: {
    page?: number;
    limit?: number;
  }): Promise<{ data: FeatureFlagRow[]; pagination: { page: number; limit: number; total: number } }> {
    const pag = buildPagination(filters.page, filters.limit);

    const total = await featureFlagRepository.count();
    const rows = await featureFlagRepository.list(pag);

    return { data: rows, pagination: { page: pag.page, limit: pag.limit, total } };
  }

  async toggle(id: number, enabled: boolean, userId: number): Promise<FeatureFlagRow> {
    const rows = await featureFlagRepository.findById(id);
    if (!rows.length) {
      throw Object.assign(new Error('Feature flag not found'), { statusCode: 404 });
    }

    const flag = rows[0] as FeatureFlagRow;
    const beforeEnabled = !!flag.is_enabled;

    await featureFlagRepository.setEnabled(id, enabled);

    recordAudit({
      actorId: userId,
      action: 'FEATURE_FLAG.TOGGLE',
      entityType: 'feature_flag',
      entityId: id,
      beforeState: { is_enabled: beforeEnabled },
      afterState: { is_enabled: enabled },
    });

    const updatedRows = await featureFlagRepository.findById(id);
    return updatedRows[0] as FeatureFlagRow;
  }

  async create(
    data: { flagKey: string; label: string; description?: string; module?: string; isEnabled?: boolean },
    userId: number,
  ): Promise<FeatureFlagRow> {
    const id = await featureFlagRepository.insert(
      data.flagKey,
      data.label,
      data.description || null,
      data.module || 'general',
      !!data.isEnabled,
    );

    recordAudit({
      actorId: userId,
      action: 'FEATURE_FLAG.CREATE',
      entityType: 'feature_flag',
      entityId: id,
      afterState: { flag_key: data.flagKey, label: data.label, module: data.module || 'general' },
    });

    const rows = await featureFlagRepository.findById(id);
    return rows[0] as FeatureFlagRow;
  }

  async update(
    id: number,
    data: { flagKey?: string; label?: string; description?: string; module?: string; isEnabled?: boolean },
    userId: number,
  ): Promise<FeatureFlagRow> {
    const existing = await featureFlagRepository.findById(id);
    if (!existing.length) {
      throw Object.assign(new Error('Feature flag not found'), { statusCode: 404 });
    }

    const assignments: FlagAssignment[] = [];
    const fieldMap: Record<string, FlagAssignment['column']> = {
      flagKey: 'flag_key',
      label: 'label',
      description: 'description',
      module: 'module',
      isEnabled: 'is_enabled',
    };

    for (const [key, col] of Object.entries(fieldMap)) {
      if ((data as any)[key] !== undefined) {
        const raw = (data as any)[key];
        assignments.push({ column: col, value: col === 'is_enabled' ? (raw ? 1 : 0) : raw });
      }
    }

    if (assignments.length) {
      await featureFlagRepository.updateFields(id, assignments);
    }

    recordAudit({
      actorId: userId,
      action: 'FEATURE_FLAG.UPDATE',
      entityType: 'feature_flag',
      entityId: id,
      beforeState: existing[0],
      afterState: data,
    });

    const rows = await featureFlagRepository.findById(id);
    return rows[0] as FeatureFlagRow;
  }

  async delete(id: number, userId: number): Promise<void> {
    const existing = await featureFlagRepository.findById(id);
    if (!existing.length) {
      throw Object.assign(new Error('Feature flag not found'), { statusCode: 404 });
    }

    await featureFlagRepository.remove(id);

    recordAudit({
      actorId: userId,
      action: 'FEATURE_FLAG.DELETE',
      entityType: 'feature_flag',
      entityId: id,
      beforeState: existing[0],
    });
  }
}

export const featureFlagService = new FeatureFlagService();
