import { marketplaceAdminCatalogRepository } from '../infrastructure/repositories/marketplace-admin-catalog.repository.js';

export const adminCategoryService = {
  async listCategories() {
    return marketplaceAdminCatalogRepository.listCategories();
  },

  async getCategory(id: number) {
    return marketplaceAdminCatalogRepository.getCategory(id);
  },

  async createCategory(data: {
    name: string; slug: string; parentId?: number;
    description?: string; imageUrl?: string; sortOrder?: number;
  }) {
    return marketplaceAdminCatalogRepository.createCategory(data);
  },

  async updateCategory(id: number, data: {
    name?: string; slug?: string; parentId?: number | null;
    description?: string; imageUrl?: string; sortOrder?: number;
    isActive?: boolean;
  }) {
    return marketplaceAdminCatalogRepository.updateCategory(id, data);
  },

  async deleteCategory(id: number) {
    return marketplaceAdminCatalogRepository.deleteCategory(id);
  },
};
