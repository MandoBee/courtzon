import { marketplaceAdminCatalogRepository } from '../infrastructure/repositories/marketplace-admin-catalog.repository.js';

export const adminTagService = {
  async list() {
    return marketplaceAdminCatalogRepository.listTags();
  },

  async getById(id: number) {
    return marketplaceAdminCatalogRepository.getTagById(id);
  },

  async create(data: { name: string; slug: string }) {
    return marketplaceAdminCatalogRepository.createTag(data);
  },

  async update(id: number, data: { name?: string; slug?: string; isActive?: boolean }) {
    return marketplaceAdminCatalogRepository.updateTag(id, data);
  },

  async delete(id: number) {
    return marketplaceAdminCatalogRepository.deleteTag(id);
  },
};
