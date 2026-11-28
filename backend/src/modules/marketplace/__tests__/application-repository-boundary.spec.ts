import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 8 — Marketplace application/repository boundary.
 *
 * SAFETY: `getPool` is mocked. No database, Docker, network or Live access.
 * These specs verify that application-facing services delegate to named
 * repositories and that SQL, bind order, transaction boundaries and scoping
 * guards stay inside those repositories.
 */

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getConnection: vi.fn(),
}));

const conn = vi.hoisted(() => ({
  beginTransaction: vi.fn(),
  execute: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: mocks.execute,
    query: mocks.query,
    getConnection: mocks.getConnection,
  }),
}));

import { adminBrandService } from '../application/admin-brand.service.js';
import { adminCategoryService } from '../application/admin-category.service.js';
import { adminTagService } from '../application/admin-tag.service.js';
import { marketplaceAdminCatalogRepository } from '../infrastructure/repositories/marketplace-admin-catalog.repository.js';
import { marketplaceComplaintWriteRepository } from '../infrastructure/repositories/marketplace-complaint-write.repository.js';
import { marketplaceOrderDataRepository } from '../infrastructure/repositories/marketplace-order-data.repository.js';
import { marketplaceProductDataRepository } from '../infrastructure/repositories/marketplace-product-data.repository.js';
import { marketplaceRepository } from '../infrastructure/repositories/marketplace.repository.js';
import { marketplaceSellerDataRepository } from '../infrastructure/repositories/marketplace-seller-data.repository.js';
import { withMarketplaceTransaction } from '../infrastructure/repositories/marketplace-transaction.repository.js';

function executeCalls() {
  return mocks.execute.mock.calls.map(([sql, params]) => ({ sql: String(sql), params }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.execute.mockResolvedValue([{ affectedRows: 1, insertId: 7 }, []]);
  mocks.query.mockResolvedValue([[], {}]);
  mocks.getConnection.mockResolvedValue(conn);
  conn.beginTransaction.mockResolvedValue(undefined);
  conn.execute.mockResolvedValue([{ affectedRows: 1 }, []]);
  conn.commit.mockResolvedValue(undefined);
  conn.rollback.mockResolvedValue(undefined);
  conn.release.mockResolvedValue(undefined);
});

describe('marketplace listings and orders stay in repositories', () => {
  it('preserves the public visible-only catalog filter and pagination', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ id: 1 }], []])
      .mockResolvedValueOnce([[{ total: 1 }], []]);

    const result = await marketplaceRepository.findProducts({
      visibleOnly: true, page: 2, limit: 10, sort: 'price_asc',
    } as any);

    expect(result.total).toBe(1);
    const [sql, params] = mocks.query.mock.calls[0] as [string, any[]];
    expect(sql).toContain('p.marketplace_visible = 1');
    expect(sql).toContain('ORDER BY p.price ASC');
    expect(params.slice(-2)).toEqual([10, 10]);
  });

  it('preserves admin order filters, bind order and pagination', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ id: 5 }], []])
      .mockResolvedValueOnce([[{ total: 9 }], []]);

    const result = await marketplaceRepository.adminFindAllOrders({
      status: 'confirmed', search: 'ahmed', sellerId: 7, page: 2, limit: 5,
    });

    expect(result.data).toHaveLength(1);
    expect(result.total).toBe(9);
    const [sql, params] = mocks.query.mock.calls[0] as [string, any[]];
    const [countSql, countParams] = mocks.query.mock.calls[1] as [string, any[]];
    expect(sql).toContain('AND o.status = ?');
    expect(sql).toContain('AND (buyer.full_name LIKE ? OR p.name LIKE ?)');
    expect(params).toEqual(['confirmed', '%ahmed%', '%ahmed%', 7, 5, 5]);
    expect(countSql).toContain('COUNT(DISTINCT o.id)');
    expect(countParams).toEqual(['confirmed', 7]);
  });

  it('keeps tax lookup and payment-status writes in the order repository', async () => {
    mocks.execute.mockResolvedValueOnce([[{ rate: 14, type: 'percentage' }], []]);

    const rows = await marketplaceOrderDataRepository.findActiveTaxRate(42);
    await marketplaceOrderDataRepository.resetCashOrderPaymentStatus(9);
    await marketplaceOrderDataRepository.markPaymentTransactionRefunded(8, conn as any);

    expect(rows[0].rate).toBe(14);
    const [taxCall, cashCall] = executeCalls();
    expect(taxCall.sql).toContain('ORDER BY (organisation_id IS NOT NULL) DESC, id ASC');
    expect(taxCall.params).toEqual([42]);
    expect(cashCall.sql).toBe("UPDATE orders SET payment_status = 'unpaid', paid_at = NULL WHERE id = ?");
    expect(cashCall.params).toEqual([9]);
    expect(conn.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE payment_transactions'), [8]);
  });
});

describe('admin catalog CRUD delegates to the named repository', () => {
  it('preserves category SQL, dynamic update order and bind order', async () => {
    await adminCategoryService.listCategories();
    await adminCategoryService.getCategory(11);
    await adminCategoryService.createCategory({ name: 'C', slug: 'c' });
    await adminCategoryService.updateCategory(11, { name: 'C2', isActive: true });
    await adminCategoryService.deleteCategory(11);

    const calls = executeCalls();
    expect(calls[0].sql).toContain('LEFT JOIN product_categories p ON pc.parent_id = p.id');
    expect(calls[1].params).toEqual([11]);
    expect(calls[2].sql).toContain('INSERT INTO product_categories');
    expect(calls[2].params).toEqual([null, 'C', 'c', null, null, 0]);
    expect(calls[3].sql).toContain('UPDATE product_categories SET name = ?, is_active = ? WHERE id = ?');
    expect(calls[3].params).toEqual(['C2', true, 11]);
    expect(calls[4].sql).toBe('UPDATE product_categories SET parent_id = NULL WHERE parent_id = ?');
    expect(calls[5].sql).toBe('UPDATE product_categories SET is_active = FALSE WHERE id = ?');
  });

  it('preserves brand SQL, defaults and dynamic update order', async () => {
    await adminBrandService.list();
    await adminBrandService.getById(3);
    await adminBrandService.create({ name: 'B', slug: 'b' });
    await adminBrandService.update(3, { slug: 'b2', sortOrder: 4 });
    await adminBrandService.delete(3);

    const calls = executeCalls();
    expect(calls[0].sql).toBe('SELECT * FROM brands ORDER BY sort_order ASC, name ASC');
    expect(calls[1].params).toEqual([3]);
    expect(calls[2].params).toEqual(['B', 'b', null, null, null, null, 0]);
    expect(calls[3].sql).toContain('UPDATE brands SET slug = ?, sort_order = ? WHERE id = ?');
    expect(calls[3].params).toEqual(['b2', 4, 3]);
    expect(calls[4].sql).toBe('UPDATE brands SET is_active = FALSE WHERE id = ?');
  });

  it('preserves tag SQL and returns false for an empty dynamic update', async () => {
    await adminTagService.list();
    await adminTagService.getById(2);
    await adminTagService.create({ name: 'T', slug: 't' });
    expect(await adminTagService.update(2, {})).toBe(false);
    await adminTagService.update(2, { name: 'T2', isActive: true });
    await adminTagService.delete(2);

    const calls = executeCalls();
    expect(calls[0].sql).toContain('SELECT t.*, (SELECT COUNT(*) FROM product_tags pt');
    expect(calls[1].params).toEqual([2]);
    expect(calls[2].params).toEqual(['T', 't']);
    expect(calls[3].sql).toContain('UPDATE tags SET name = ?, is_active = ? WHERE id = ?');
    expect(calls[3].params).toEqual(['T2', true, 2]);
    expect(calls[4].sql).toBe('DELETE FROM tags WHERE id = ?');
  });

  it('returns null/empty for empty result sets and propagates database errors', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);
    expect(await marketplaceAdminCatalogRepository.getBrandById(404)).toBeNull();

    mocks.execute.mockRejectedValueOnce(new Error('db down'));
    await expect(adminBrandService.list()).rejects.toThrow('db down');
  });
});

describe('transaction boundary and complaint writes stay in repositories', () => {
  it('commits then releases on success', async () => {
    const value = await withMarketplaceTransaction(async (c) => {
      await c.execute('SELECT 1');
      return 'ok';
    });

    expect(value).toBe('ok');
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.commit.mock.invocationCallOrder[0]).toBeLessThan(conn.release.mock.invocationCallOrder[0]);
  });

  it('rolls back and propagates errors without committing', async () => {
    await expect(withMarketplaceTransaction(async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('never rolls back or double-releases when post-commit work fails', async () => {
    await expect(withMarketplaceTransaction(
      async () => 'committed',
      async () => { throw new Error('post-commit detail read failed'); },
    )).rejects.toThrow('post-commit detail read failed');

    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('preserves complaint lock, entitlement snapshot and refund snapshot SQL', async () => {
    await marketplaceComplaintWriteRepository.lockOrderItem(200, conn as any);
    await marketplaceComplaintWriteRepository.setEntitlementIds([11, 12], 5, conn as any);
    await marketplaceComplaintWriteRepository.recordRefundSnapshot(400, 0.4, 5, conn as any);

    const calls = conn.execute.mock.calls as Array<[string, any[]]>;
    expect(calls[0][0]).toBe('SELECT id FROM order_items WHERE id = ? FOR UPDATE');
    expect(calls[0][1]).toEqual([200]);
    expect(calls[1][0]).toBe('UPDATE marketplace_complaints SET entitlement_ids = ? WHERE id = ?');
    expect(calls[1][1]).toEqual(['[11,12]', 5]);
    expect(calls[2][0]).toContain('refund_amount = ?, refund_ratio = ?');
    expect(calls[2][1]).toEqual([400, 0.4, 5, 400]);
  });
});

describe('seller scope and player-product data stay in repositories', () => {
  it('uses the seller-org guard and commits the cascade exactly once', async () => {
    await marketplaceProductDataRepository.deleteSellerProduct(99, [10, 20]);

    const calls = conn.execute.mock.calls as Array<[string, any[]]>;
    expect(calls[0][0]).toBe('DELETE FROM cart_items WHERE product_id = ?');
    expect(calls[1][0]).toBe('DELETE FROM wishlist_items WHERE product_id = ?');
    expect(calls[2][0]).toBe('UPDATE products SET is_active = 0 WHERE id = ? AND deleted_at IS NULL');
    expect(calls[3][0]).toContain('seller_id IN (?, ?)');
    expect(calls[3][1]).toEqual([99, 10, 20]);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back when the seller-org guard claims no rows', async () => {
    conn.execute.mockImplementation(async (sql: unknown) => (
      String(sql).includes('deleted_at = NOW()')
        ? [{ affectedRows: 0 }, []]
        : [{ affectedRows: 1 }, []]
    ));

    await expect(marketplaceProductDataRepository.deleteSellerProduct(99, [10]))
      .rejects.toThrow('Product');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
  });

  it('preserves player listing filters, ownership scope and empty results', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 1 }], []]);
    await marketplaceProductDataRepository.listPlayerProducts(7, 'active');
    expect(executeCalls()[0].params).toEqual([7, 'active']);
    expect(executeCalls()[0].sql).toContain('AND p.status = ?');

    mocks.execute.mockResolvedValueOnce([[], []]);
    expect(await marketplaceProductDataRepository.listPlayerProducts(7)).toEqual([]);

    mocks.execute.mockResolvedValueOnce([[], []]);
    await marketplaceProductDataRepository.findOwnedPlayerProductId(5, 7);
    expect(executeCalls()[2].sql).toContain('seller_user_id = ? AND seller_type = \'player\'');
    expect(executeCalls()[2].params).toEqual([5, 7]);
  });

  it('keeps seller activation and upgrade-request writes in the seller repository', async () => {
    await marketplaceSellerDataRepository.activateSelling(3);
    const requestId = await marketplaceSellerDataRepository.insertUpgradeRequest(8, 3, 12, null);

    expect(requestId).toBe(7);
    const calls = executeCalls();
    expect(calls[0].sql).toBe('UPDATE users SET has_activated_selling = 1 WHERE id = ?');
    expect(calls[0].params).toEqual([3]);
    expect(calls[1].sql).toContain("VALUES (?, ?, ?, 'pending', ?)");
    expect(calls[1].params).toEqual([8, 3, 12, null]);
  });
});
