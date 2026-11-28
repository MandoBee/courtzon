import { createModuleLogger } from '../../../shared/utils/logger.js';
import { cleanupRepository } from '../infrastructure/repositories/cleanup.repository.js';

const log = createModuleLogger('cleanup');

export async function runCleanupPolicies(): Promise<{ policies: number; totalDeleted: number }> {
  const policies = await cleanupRepository.listEnabledPolicies();

  let totalDeleted = 0;
  let count = 0;

  for (const policy of policies as any[]) {
    try {
      const cutoff = new Date(Date.now() - policy.retention_days * 86400 * 1000);
      const deleted = await cleanupRepository.deleteExpiredRows(policy.entity_table, cutoff);
      totalDeleted += deleted;

      await cleanupRepository.recordPolicyRun(policy.id, deleted);

      count++;
      log.info({ policy: policy.policy_key, deleted }, 'Cleanup complete');
    } catch (err: any) {
      log.error({ err, policy: policy.policy_key }, 'Cleanup failed');
    }
  }

  return { policies: count, totalDeleted };
}

export async function getCleanupPolicies(): Promise<any[]> {
  return await cleanupRepository.listAllPolicies();
}

export async function updateCleanupPolicy(
  policyKey: string,
  updates: { retention_days?: number; is_enabled?: boolean },
): Promise<void> {
  await cleanupRepository.updatePolicy(policyKey, updates);
}
