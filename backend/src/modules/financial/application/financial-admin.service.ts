import { financialAdminRepository } from '../infrastructure/repositories/financial-admin.repository.js';

class FinancialAdminService {
  async listOrganisations(search?: string) {
    return financialAdminRepository.listOrganisations(search);
  }
}

export const financialAdminService = new FinancialAdminService();
