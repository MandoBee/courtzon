import { organisationCurrencyRepository } from '../infrastructure/repositories/organisation-currency.repository.js';

/**
 * Authoritative Tournament/Organisation currency resolution (Group 1A).
 *
 * Precedence:
 *   1. Tournament Branch currency  — `branches.currency_id → currencies.code`
 *   2. Organisation Country default — `organisations.country_id →
 *      countries.default_currency`
 *   3. null (caller decides the system fallback)
 *
 * This is the SINGLE server-side source of truth for an organisation-scoped
 * transaction currency. No new currency tables/columns were added; the schema
 * already models the hierarchy (branches.currency_id is documented as
 * "Override org currency").
 */
export async function resolveOrganisationCurrency(orgId: number, branchId?: number | null): Promise<string | null> {
  if (branchId != null) {
    const branchRows = await organisationCurrencyRepository.findBranchCurrency(branchId);
    if (branchRows.length && branchRows[0].code) return branchRows[0].code;
  }

  if (orgId != null) {
    const orgRows = await organisationCurrencyRepository.findOrganisationCountryCurrency(orgId);
    if (orgRows.length && orgRows[0].code) return orgRows[0].code;
  }

  return null;
}