import { createModuleLogger } from '../../../shared/utils/logger.js';
import { featureFlagRepository } from '../infrastructure/repositories/feature-flag.repository.js';

const log = createModuleLogger('feature-flags');

const flagCache = new Map<string, boolean>();
let cacheLoaded = false;

export async function loadFeatureFlags(): Promise<void> {
  const rows = await featureFlagRepository.listFlags();
  flagCache.clear();
  for (const row of rows as any[]) {
    flagCache.set(row.flag_key, row.is_enabled === 1);
  }
  cacheLoaded = true;
}

export async function isFeatureEnabled(flagKey: string): Promise<boolean> {
  if (!cacheLoaded) await loadFeatureFlags();
  return flagCache.get(flagKey) ?? false;
}

export async function getAllFeatureFlags(): Promise<Record<string, boolean>> {
  if (!cacheLoaded) await loadFeatureFlags();
  return Object.fromEntries(flagCache);
}

export async function setFeatureFlag(flagKey: string, enabled: boolean): Promise<void> {
  await featureFlagRepository.upsertFlag(flagKey, enabled);
  flagCache.set(flagKey, enabled);
  log.info({ flagKey, enabled }, 'Feature flag updated');
}
