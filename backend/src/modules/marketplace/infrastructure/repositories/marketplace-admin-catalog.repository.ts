import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * Admin CRUD data access for marketplace categories, brands and tags.
 * Dynamic UPDATE field order and bind order are preserved verbatim.
 */
export const marketplaceAdminCatalogRepository = {
  // ── Categories ──
  async listCategories(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pc.*, p.name as parent_name
       FROM product_categories pc
       LEFT JOIN product_categories p ON pc.parent_id = p.id
       ORDER BY pc.sort_order ASC, pc.id ASC`,
    );
    return rows;
  },

  async getCategory(id: number): Promise<any | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pc.*, p.name as parent_name
       FROM product_categories pc
       LEFT JOIN product_categories p ON pc.parent_id = p.id
       WHERE pc.id = ?`,
      [id],
    );
    return rows[0] || null;
  },

  async createCategory(data: {
    name: string; slug: string; parentId?: number;
    description?: string; imageUrl?: string; sortOrder?: number;
  }): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute(
      `INSERT INTO product_categories (parent_id, name, slug, description, image_url, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [data.parentId || null, data.name, data.slug,
        data.description || null, data.imageUrl || null, data.sortOrder ?? 0],
    );
    return (result as any).insertId;
  },

  async updateCategory(id: number, data: {
    name?: string; slug?: string; parentId?: number | null;
    description?: string; imageUrl?: string; sortOrder?: number;
    isActive?: boolean;
  }): Promise<boolean> {
    const pool = getPool();
    const fields: string[] = [];
    const params: any[] = [];
    if (data.name !== undefined) { fields.push('name = ?'); params.push(data.name); }
    if (data.slug !== undefined) { fields.push('slug = ?'); params.push(data.slug); }
    if (data.parentId !== undefined) { fields.push('parent_id = ?'); params.push(data.parentId); }
    if (data.description !== undefined) { fields.push('description = ?'); params.push(data.description); }
    if (data.imageUrl !== undefined) { fields.push('image_url = ?'); params.push(data.imageUrl); }
    if (data.sortOrder !== undefined) { fields.push('sort_order = ?'); params.push(data.sortOrder); }
    if (data.isActive !== undefined) { fields.push('is_active = ?'); params.push(data.isActive); }
    if (!fields.length) return false;
    params.push(id);
    const [result] = await pool.execute(
      `UPDATE product_categories SET ${fields.join(', ')} WHERE id = ?`,
      params,
    );
    return (result as any).affectedRows > 0;
  },

  async deleteCategory(id: number): Promise<boolean> {
    const pool = getPool();
    await pool.execute('UPDATE product_categories SET parent_id = NULL WHERE parent_id = ?', [id]);
    const [result] = await pool.execute(
      'UPDATE product_categories SET is_active = FALSE WHERE id = ?',
      [id],
    );
    return (result as any).affectedRows > 0;
  },

  // ── Brands ──
  async listBrands(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM brands ORDER BY sort_order ASC, name ASC',
    );
    return rows;
  },

  async getBrandById(id: number): Promise<any | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT * FROM brands WHERE id = ?', [id]);
    return rows[0] || null;
  },

  async createBrand(data: {
    name: string; slug: string; description?: string; logoUrl?: string;
    website?: string; country?: string; sortOrder?: number;
  }): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute(
      `INSERT INTO brands (name, slug, description, logo_url, website, country, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.name, data.slug, data.description || null, data.logoUrl || null,
        data.website || null, data.country || null, data.sortOrder ?? 0],
    );
    return (result as any).insertId;
  },

  async updateBrand(id: number, data: {
    name?: string; slug?: string; description?: string; logoUrl?: string;
    website?: string; country?: string; sortOrder?: number; isActive?: boolean;
  }): Promise<boolean> {
    const pool = getPool();
    const fields: string[] = []; const params: any[] = [];
    if (data.name !== undefined) { fields.push('name = ?'); params.push(data.name); }
    if (data.slug !== undefined) { fields.push('slug = ?'); params.push(data.slug); }
    if (data.description !== undefined) { fields.push('description = ?'); params.push(data.description); }
    if (data.logoUrl !== undefined) { fields.push('logo_url = ?'); params.push(data.logoUrl); }
    if (data.website !== undefined) { fields.push('website = ?'); params.push(data.website); }
    if (data.country !== undefined) { fields.push('country = ?'); params.push(data.country); }
    if (data.sortOrder !== undefined) { fields.push('sort_order = ?'); params.push(data.sortOrder); }
    if (data.isActive !== undefined) { fields.push('is_active = ?'); params.push(data.isActive); }
    if (!fields.length) return false;
    params.push(id);
    const [result] = await pool.execute(
      `UPDATE brands SET ${fields.join(', ')} WHERE id = ?`, params,
    );
    return (result as any).affectedRows > 0;
  },

  async deleteBrand(id: number): Promise<boolean> {
    const pool = getPool();
    const [result] = await pool.execute('UPDATE brands SET is_active = FALSE WHERE id = ?', [id]);
    return (result as any).affectedRows > 0;
  },

  // ── Tags ──
  async listTags(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT t.*, (SELECT COUNT(*) FROM product_tags pt WHERE pt.tag_id = t.id) as product_count FROM tags t ORDER BY t.name ASC',
    );
    return rows;
  },

  async getTagById(id: number): Promise<any | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT * FROM tags WHERE id = ?', [id]);
    return rows[0] || null;
  },

  async createTag(data: { name: string; slug: string }): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute(
      'INSERT INTO tags (name, slug) VALUES (?, ?)',
      [data.name, data.slug],
    );
    return (result as any).insertId;
  },

  async updateTag(id: number, data: { name?: string; slug?: string; isActive?: boolean }): Promise<boolean> {
    const pool = getPool();
    const fields: string[] = []; const params: any[] = [];
    if (data.name !== undefined) { fields.push('name = ?'); params.push(data.name); }
    if (data.slug !== undefined) { fields.push('slug = ?'); params.push(data.slug); }
    if (data.isActive !== undefined) { fields.push('is_active = ?'); params.push(data.isActive); }
    if (!fields.length) return false;
    params.push(id);
    const [result] = await pool.execute(`UPDATE tags SET ${fields.join(', ')} WHERE id = ?`, params);
    return (result as any).affectedRows > 0;
  },

  async deleteTag(id: number): Promise<boolean> {
    const pool = getPool();
    const [result] = await pool.execute('DELETE FROM tags WHERE id = ?', [id]);
    return (result as any).affectedRows > 0;
  },
};
