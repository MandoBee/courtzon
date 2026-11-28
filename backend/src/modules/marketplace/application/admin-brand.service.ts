import { marketplaceAdminCatalogRepository } from '../infrastructure/repositories/marketplace-admin-catalog.repository.js';

export const adminBrandService = {
  async list() {
    return marketplaceAdminCatalogRepository.listBrands();
  },

  async getById(id: number) {
    return marketplaceAdminCatalogRepository.getBrandById(id);
  },

  async create(data: {
    name: string; slug: string; description?: string; logoUrl?: string;
    website?: string; country?: string; sortOrder?: number;
  }) {
    return marketplaceAdminCatalogRepository.createBrand(data);
  },

  async update(id: number, data: {
    name?: string; slug?: string; description?: string; logoUrl?: string;
    website?: string; country?: string; sortOrder?: number; isActive?: boolean;
  }) {
    return marketplaceAdminCatalogRepository.updateBrand(id, data);
  },

  async delete(id: number) {
    return marketplaceAdminCatalogRepository.deleteBrand(id);
  },
};
