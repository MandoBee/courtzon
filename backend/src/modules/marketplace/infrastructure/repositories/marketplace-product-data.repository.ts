import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { NotFoundError } from '../../../../shared/errors/app-error.js';
import { withMarketplaceTransaction } from './marketplace-transaction.repository.js';

type RowData = mysql.RowDataPacket[];

/** Product lifecycle and player-product data access. */
export const marketplaceProductDataRepository = {
  /**
   * Seller-scoped soft delete. Cart/wishlist cleanup and the soft delete must
   * commit together, and a zero-row claim must roll the whole transaction back.
   */
  async deleteSellerProduct(productId: number, orgIds: number[]): Promise<void> {
    const placeholders = orgIds.map(() => '?').join(', ');

    await withMarketplaceTransaction(async (conn) => {
      await conn.execute('DELETE FROM cart_items WHERE product_id = ?', [productId]);
      await conn.execute('DELETE FROM wishlist_items WHERE product_id = ?', [productId]);
      await conn.execute('UPDATE products SET is_active = 0 WHERE id = ? AND deleted_at IS NULL', [productId]);
      const [result] = await conn.execute(
        `UPDATE products SET deleted_at = NOW() WHERE id = ? AND seller_id IN (${placeholders}) AND deleted_at IS NULL`,
        [productId, ...orgIds],
      );
      if (!(result as { affectedRows: number }).affectedRows) throw new NotFoundError('Product');
    });
  },

  /** Admin soft delete: same cascade, but without seller-org scoping. */
  async adminDeleteProduct(productId: number): Promise<boolean> {
    return withMarketplaceTransaction(async (conn) => {
      await conn.execute('DELETE FROM cart_items WHERE product_id = ?', [productId]);
      await conn.execute('DELETE FROM wishlist_items WHERE product_id = ?', [productId]);
      await conn.execute('UPDATE products SET is_active = 0 WHERE id = ? AND deleted_at IS NULL', [productId]);
      const [result] = await conn.execute(
        'UPDATE products SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL',
        [productId],
      );
      if (!(result as { affectedRows: number }).affectedRows) throw new NotFoundError('Product');
      return true;
    });
  },

  async listPlayerProducts(userId: number, status?: string): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [userId];
    let statusClause = '';
    if (status) { statusClause = 'AND p.status = ?'; params.push(status); }
    const [rows] = await pool.execute<RowData>(
      `SELECT p.id, p.name, p.description, p.price, p.condition_status, p.images, p.status,
              p.created_at, p.updated_at, p.category_id, p.sport_id, p.brand_id,
              GROUP_CONCAT(pt.tag_id) as tag_ids
       FROM products p
       LEFT JOIN product_tags pt ON pt.product_id = p.id
       WHERE p.seller_user_id = ? AND p.seller_type = 'player' AND p.deleted_at IS NULL ${statusClause}
       GROUP BY p.id
       ORDER BY p.created_at DESC`,
      params,
    );
    return rows;
  },

  async findPlayerProductById(id: number): Promise<any | undefined> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT * FROM products WHERE id = ?', [id]);
    return rows[0] || undefined;
  },

  async countActivePlayerProducts(userId: number): Promise<number> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt FROM products
       WHERE seller_user_id = ? AND seller_type = 'player' AND status = 'active' AND deleted_at IS NULL`,
      [userId],
    );
    return Number((rows[0] as any)?.cnt ?? 0);
  },

  async insertPlayerProduct(data: {
    userId: number;
    categoryId?: number;
    sportId?: number;
    brandId?: number;
    name: string;
    description?: string;
    price: number;
    conditionStatus?: string;
    imagesJson: string | null;
  }): Promise<number> {
    const pool = getPool();
    const params: any[] = [data.userId, data.categoryId, data.sportId || null, data.brandId || null,
      data.name, data.description || null, data.price, data.conditionStatus || null, data.imagesJson];
    const [result] = await pool.execute<RowData>(
      `INSERT INTO products (seller_user_id, seller_type, category_id, sport_id, brand_id, name, description, price,
         currency_code, quantity, status, condition_status, images)
       VALUES (?, 'player', ?, ?, ?, ?, ?, ?, 'EGP', 1, 'pending', ?, ?)`,
      params,
    );
    return (result as any).insertId;
  },

  async findOwnedPlayerProductId(productId: number, userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM products WHERE id = ? AND seller_user_id = ? AND seller_type = \'player\' AND deleted_at IS NULL',
      [productId, userId],
    );
    return rows;
  },

  async updatePlayerProduct(productId: number, data: any): Promise<void> {
    const pool = getPool();
    const updates: string[] = [];
    const params: any[] = [];
    if (data.name !== undefined) { updates.push('name = ?'); params.push(data.name); }
    if (data.description !== undefined) { updates.push('description = ?'); params.push(data.description); }
    if (data.price !== undefined) { updates.push('price = ?'); params.push(data.price); }
    if (data.categoryId !== undefined) { updates.push('category_id = ?'); params.push(data.categoryId); }
    if (data.sportId !== undefined) { updates.push('sport_id = ?'); params.push(data.sportId || null); }
    if (data.brandId !== undefined) { updates.push('brand_id = ?'); params.push(data.brandId || null); }
    if (data.conditionStatus !== undefined) { updates.push('condition_status = ?'); params.push(data.conditionStatus); }
    if (data.images !== undefined) { updates.push('images = ?'); params.push(data.images?.length ? JSON.stringify(data.images) : null); }

    if (!updates.length) return;
    params.push(productId);
    await pool.execute(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`, params);
  },

  async markPlayerProductSold(productId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'UPDATE products SET status = \'sold\' WHERE id = ?',
      [productId],
    );
  },
};
