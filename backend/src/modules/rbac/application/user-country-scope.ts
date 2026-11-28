import { userCountryScopeRepository } from '../infrastructure/repositories/user-country-scope.repository.js';

export async function getUserCountryScope(userId: number): Promise<{ isSystem: boolean; countryId: number | null }> {
  const roles = await userCountryScopeRepository.getActiveRoleSlugs(userId);
  const isSystem = roles.some((r) => r === 'super_admin' || r === 'super-admin');

  if (isSystem) return { isSystem: true, countryId: null };

  const countryId = await userCountryScopeRepository.getCountryIdForActiveUser(userId);
  return { isSystem: false, countryId };
}
