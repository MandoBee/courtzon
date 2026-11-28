/**
 * Inventory presentation-data repository (P7-03 Wave A batch 5).
 *
 * All SQL, parameter construction, dynamic filtering/sorting, pagination
 * binding and connection lifecycle for the Inventory presentation controllers
 * live here. The controllers keep request parsing, tenant/permission checks,
 * business rules, audit calls and response shaping.
 *
 * Transaction methods return explicit outcome objects instead of writing HTTP
 * responses. This preserves the original commit / rollback / release sequences
 * (including the legacy early-return paths that release without an explicit
 * rollback) while keeping business decisions in the presentation layer.
 */

import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { ConflictError, NotFoundError, ValidationError } from '../../../../shared/errors/app-error.js';

type RowData = mysql.RowDataPacket[];

interface Pagination {
  page: number;
  limit: number;
  offset: number;
}

export interface PurchaseOrderItemInput {
  variantId: number;
  quantity: number;
  unitCost: number;
  totalCost: number;
  totalCents: number;
}

export interface PermittedOrganisation {
  id: number;
  name: string;
}

export type PurchaseOrderCreateOutcome = { poId: number; totalCost: number };
export type PurchaseOrderUpdateOutcome =
  | { outcome: 'not_found' }
  | { outcome: 'invalid_status' }
  | { outcome: 'updated'; totalCost: number };
export type PurchaseOrderReceiveOutcome =
  | { outcome: 'not_found' }
  | { outcome: 'not_approved' }
  | { outcome: 'received' };
export type StockTransferCreateOutcome =
  | { outcome: 'insufficient_stock' }
  | { outcome: 'created'; transferId: number };

/** Reject a referenced supplier that is not owned by the resolved organisation. */
async function assertSupplierOwned(conn: mysql.PoolConnection, supplierId: number, orgId: number): Promise<void> {
  if (!Number.isInteger(supplierId) || supplierId <= 0) {
    throw new ValidationError('Invalid supplier for this organisation');
  }
  const [rows] = await conn.execute<RowData>(
    'SELECT id FROM suppliers WHERE id = ? AND organisation_id = ? LIMIT 1',
    [supplierId, orgId],
  );
  if (!rows.length) throw new ValidationError('Invalid supplier for this organisation');
}

/** Reject a referenced warehouse that is not owned by the resolved organisation. */
async function assertWarehouseOwned(conn: mysql.PoolConnection, warehouseId: number, orgId: number): Promise<void> {
  if (!Number.isInteger(warehouseId) || warehouseId <= 0) {
    throw new ValidationError('Invalid warehouse for this organisation');
  }
  const [rows] = await conn.execute<RowData>(
    'SELECT id FROM warehouses WHERE id = ? AND organisation_id = ? LIMIT 1',
    [warehouseId, orgId],
  );
  if (!rows.length) throw new ValidationError('Invalid warehouse for this organisation');
}

/** Reject a referenced variant whose owning product is not the resolved organisation. */
async function assertVariantOwned(
  conn: mysql.PoolConnection,
  variantId: number,
  orgId: number,
  forUpdate = false,
): Promise<void> {
  if (!Number.isInteger(variantId) || variantId <= 0) {
    throw new ValidationError('Invalid variant for this organisation');
  }
  const [rows] = await conn.execute<RowData>(
    `SELECT pv.id FROM product_variants pv
     JOIN products p ON p.id = pv.product_id
     WHERE pv.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
     ${forUpdate ? 'FOR UPDATE' : ''}`,
    [variantId, orgId],
  );
  if (!rows.length) throw new ValidationError('Invalid variant for this organisation');
}

export const inventoryPresentationRepository = {
  /** Legacy `/admin/*` organisation authority (owner ∪ membership ∪ org scope ∪ platform admin). */
  async userCanAccessOrganisation(userId: number, orgId: number): Promise<boolean> {
    if (!userId || !orgId) return false;
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM organisations o
       LEFT JOIN user_organisations uo
         ON uo.organisation_id = o.id AND uo.user_id = ?
       WHERE o.id = ? AND o.deleted_at IS NULL
         AND (
           o.owner_id = ?
           OR uo.id IS NOT NULL
           OR EXISTS (
             SELECT 1 FROM user_role_scopes urs
             JOIN user_roles ur ON ur.id = urs.user_role_id
             JOIN roles rs ON rs.id = ur.role_id
             WHERE ur.user_id = ? AND urs.scope_type = 'organisation'
               AND urs.scope_id = o.id AND ur.is_active = TRUE
               AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
               AND rs.is_active = TRUE
               AND rs.deleted_at IS NULL
           )
           OR EXISTS (
             SELECT 1 FROM user_roles ur2
             JOIN roles r ON r.id = ur2.role_id
             WHERE ur2.user_id = ? AND r.slug IN ('super_admin', 'super-admin')
               AND r.organisation_id IS NULL
               AND ur2.is_active = TRUE
               AND (ur2.expires_at IS NULL OR ur2.expires_at > NOW())
               AND r.is_active = TRUE
               AND r.deleted_at IS NULL
           )
         )
       LIMIT 1`,
      [userId, orgId, userId, userId, userId],
    );
    return rows.length > 0;
  },

  /** Organisations the actor may operate on (owner ∪ membership ∪ org role scope). */
  async findPermittedOrganisations(userId: number): Promise<PermittedOrganisation[]> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT DISTINCT o.id, o.name
       FROM organisations o
       LEFT JOIN user_organisations uo
         ON uo.organisation_id = o.id AND uo.user_id = ?
       WHERE o.is_active = TRUE AND o.deleted_at IS NULL
         AND (
           o.owner_id = ?
           OR uo.id IS NOT NULL
           OR EXISTS (
             SELECT 1 FROM user_role_scopes urs
             JOIN user_roles ur ON ur.id = urs.user_role_id
             JOIN roles r ON r.id = ur.role_id
             WHERE ur.user_id = ? AND urs.scope_type = 'organisation'
               AND urs.scope_id = o.id AND ur.is_active = TRUE
               AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
               AND r.is_active = TRUE
               AND r.deleted_at IS NULL
           )
         )
       ORDER BY o.name ASC`,
      [userId, userId, userId],
    );
    return (rows as any[]).map((row) => ({ id: Number(row.id), name: String(row.name ?? '') }));
  },

  /** Platform-admin organisation selector (capped at 500 active organisations). */
  async listPlatformOrganisations(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, name FROM organisations
       WHERE is_active = TRUE AND deleted_at IS NULL
       ORDER BY name ASC
       LIMIT 500`,
    );
    return rows;
  },

  async listStockLevels(orgId: number, query: any, pagination: Pagination) {
    const pool = getPool();
    const conditions = ['p.seller_id = ?', 'p.deleted_at IS NULL'];
    const params: any[] = [orgId];
    if (query.search) {
      conditions.push('(pv.variant_name LIKE ? OR pv.sku LIKE ? OR p.name LIKE ?)');
      const pattern = `%${query.search}%`;
      params.push(pattern, pattern, pattern);
    }
    const where = 'WHERE ' + conditions.join(' AND ');
    const from = `FROM product_variants pv
    JOIN products p ON p.id = pv.product_id`;

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total ${from} ${where}`,
      params,
    );
    const [rows] = await pool.query<RowData>(
      `SELECT pv.id, pv.variant_name, pv.sku, pv.quantity AS current_stock,
       pv.min_stock_level, pv.max_stock_level, pv.cost_price,
       p.name AS product_name
     ${from}
     ${where}
     ORDER BY pv.variant_name ASC, pv.id ASC
     LIMIT ? OFFSET ?`,
      [...params, pagination.limit, pagination.offset],
    );
    return { rows, countRows };
  },

  async searchStockVariants(orgId: number, term: string): Promise<RowData> {
    const pool = getPool();
    const pattern = `%${term}%`;
    const [rows] = await pool.execute<RowData>(
      `SELECT pv.id, pv.variant_name AS name, pv.sku, pv.quantity AS current_stock
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE p.seller_id = ? AND p.deleted_at IS NULL
        AND (pv.variant_name LIKE ? OR pv.sku LIKE ?)
      ORDER BY pv.variant_name ASC
      LIMIT 20`,
      [orgId, pattern, pattern],
    );
    return rows;
  },

  async listWarehouses(orgId: number, query: any, pagination: Pagination) {
    const pool = getPool();
    const conditions = ['organisation_id = ?'];
    const params: any[] = [orgId];
    if (query.search) {
      conditions.push('(name LIKE ? OR location LIKE ?)');
      const pattern = `%${query.search}%`;
      params.push(pattern, pattern);
    }
    const where = 'WHERE ' + conditions.join(' AND ');
    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM warehouses ${where}`,
      params,
    );
    const [rows] = await pool.query<RowData>(
      `SELECT * FROM warehouses ${where} ORDER BY name ASC LIMIT ? OFFSET ?`,
      [...params, pagination.limit, pagination.offset],
    );
    return { rows, countRows };
  },

  async createWarehouse(orgId: number, body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      'INSERT INTO warehouses (organisation_id, name, location, status) VALUES (?, ?, ?, ?)',
      [orgId, body.name, body.location ?? null, body.status ?? 'active'],
    );
    return (result as any).insertId;
  },

  async updateWarehouse(id: number, orgId: number, body: any): Promise<number> {
    const pool = getPool();
    const fields: string[] = [];
    const params: any[] = [];
    if (body.name !== undefined) { fields.push('name = ?'); params.push(body.name); }
    if (body.location !== undefined) { fields.push('location = ?'); params.push(body.location); }
    if (body.status !== undefined) { fields.push('status = ?'); params.push(body.status); }
    if (!fields.length) throw new ValidationError('No warehouse fields to update');

    const [result] = await pool.execute<RowData>(
      `UPDATE warehouses SET ${fields.join(', ')} WHERE id = ? AND organisation_id = ?`,
      [...params, id, orgId],
    );
    return (result as any).affectedRows;
  },

  async deleteWarehouse(id: number, orgId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      'DELETE FROM warehouses WHERE id = ? AND organisation_id = ?',
      [id, orgId],
    );
    return (result as any).affectedRows;
  },

  async listSuppliers(orgId: number, query: any, pagination: Pagination) {
    const pool = getPool();
    const conditions = ['organisation_id = ?'];
    const params: any[] = [orgId];
    if (query.search) {
      conditions.push('(name LIKE ? OR contact_name LIKE ? OR email LIKE ?)');
      const pattern = `%${query.search}%`;
      params.push(pattern, pattern, pattern);
    }
    const where = 'WHERE ' + conditions.join(' AND ');
    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM suppliers ${where}`,
      params,
    );
    const [rows] = await pool.query<RowData>(
      `SELECT *, contact_name AS contact_person FROM suppliers ${where} ORDER BY name ASC LIMIT ? OFFSET ?`,
      [...params, pagination.limit, pagination.offset],
    );
    return { rows, countRows };
  },

  async createSupplier(orgId: number, body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO suppliers (organisation_id, name, contact_name, email, phone, payment_terms, lead_time_days, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [orgId, body.name, body.contactName, body.email, body.phone,
       body.paymentTerms, body.leadTimeDays, body.status],
    );
    return (result as any).insertId;
  },

  async updateSupplier(id: number, orgId: number, body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `UPDATE suppliers SET name = ?, contact_name = ?, email = ?, phone = ?, payment_terms = ?,
       lead_time_days = ?, status = ? WHERE id = ? AND organisation_id = ?`,
      [body.name, body.contactName, body.email, body.phone,
       body.paymentTerms, body.leadTimeDays, body.status, id, orgId],
    );
    return (result as any).affectedRows;
  },

  async deleteSupplier(id: number, orgId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      'DELETE FROM suppliers WHERE id = ? AND organisation_id = ?',
      [id, orgId],
    );
    return (result as any).affectedRows;
  },

  async listPurchaseOrders(orgId: number, query: any, pagination: Pagination) {
    const pool = getPool();
    const conditions = ['po.organisation_id = ?'];
    const params: any[] = [orgId];
    if (query.status) {
      conditions.push('po.status = ?');
      params.push(query.status);
    }
    if (query.search) {
      conditions.push('(s.name LIKE ? OR po.notes LIKE ? OR CAST(po.id AS CHAR) LIKE ?)');
      const pattern = `%${query.search}%`;
      params.push(pattern, pattern, pattern);
    }
    const where = 'WHERE ' + conditions.join(' AND ');
    const baseFrom = `FROM purchase_orders po
    JOIN suppliers s ON s.id = po.supplier_id
    LEFT JOIN warehouses w ON w.id = po.warehouse_id`;
    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total ${baseFrom} ${where}`,
      params,
    );
    const [rows] = await pool.query<RowData>(
      `SELECT po.*, s.name AS supplier_name, w.name AS warehouse_name,
       (SELECT COUNT(*) FROM purchase_order_items WHERE purchase_order_id = po.id) AS items_count
     ${baseFrom}
     ${where}
     ORDER BY po.created_at DESC
     LIMIT ? OFFSET ?`,
      [...params, pagination.limit, pagination.offset],
    );
    return { rows, countRows };
  },

  async createPurchaseOrder(
    orgId: number,
    userId: any,
    body: any,
    items: PurchaseOrderItemInput[],
  ): Promise<PurchaseOrderCreateOutcome> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const supplierId = Number(body.supplierId);
      await assertSupplierOwned(conn, supplierId, orgId);
      const warehouseId = body.warehouseId !== undefined && body.warehouseId !== null && body.warehouseId !== ''
        ? Number(body.warehouseId)
        : null;
      if (warehouseId !== null) await assertWarehouseOwned(conn, warehouseId, orgId);
      if (items.length) {
        const checkedVariants = new Set<number>();
        for (const item of items) {
          if (!checkedVariants.has(item.variantId)) {
            await assertVariantOwned(conn, item.variantId, orgId);
            checkedVariants.add(item.variantId);
          }
        }
      }

      const [poResult] = await conn.execute<RowData>(
        `INSERT INTO purchase_orders (organisation_id, supplier_id, warehouse_id, status, total_cost, notes, created_by)
         VALUES (?, ?, ?, 'draft', 0, ?, ?)`,
        [orgId, body.supplierId, body.warehouseId ?? null, body.notes ?? null, userId],
      );
      const poId = (poResult as any).insertId;
      let totalCents = 0;
      for (const item of items) {
        totalCents += item.totalCents;
        await conn.execute<RowData>(
          `INSERT INTO purchase_order_items (purchase_order_id, variant_id, quantity, unit_cost, total_cost)
           VALUES (?, ?, ?, ?, ?)`,
          [poId, item.variantId, item.quantity, item.unitCost, item.totalCost],
        );
      }
      const totalCost = totalCents / 100;
      await conn.execute<RowData>('UPDATE purchase_orders SET total_cost = ? WHERE id = ?', [totalCost, poId]);
      await conn.commit();
      return { poId, totalCost };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async getPurchaseOrder(id: number, orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT po.*, s.name AS supplier_name, w.name AS warehouse_name FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id LEFT JOIN warehouses w ON w.id = po.warehouse_id WHERE po.id = ? AND po.organisation_id = ?',
      [id, orgId],
    );
    return rows;
  },

  async getPurchaseOrderItems(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT poi.*, pv.variant_name, pv.sku, p.name AS product_name
       FROM purchase_order_items poi
       JOIN product_variants pv ON pv.id = poi.variant_id
       JOIN products p ON p.id = pv.product_id
       WHERE poi.purchase_order_id = ?`,
      [id],
    );
    return rows;
  },

  async updatePurchaseOrder(
    id: number,
    orgId: number,
    body: any,
    items: PurchaseOrderItemInput[],
  ): Promise<PurchaseOrderUpdateOutcome> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [poRows] = await conn.execute<RowData>(
        'SELECT id, status FROM purchase_orders WHERE id = ? AND organisation_id = ? FOR UPDATE',
        [id, orgId],
      );
      if (!poRows.length) return { outcome: 'not_found' };
      if (poRows[0].status !== 'draft') return { outcome: 'invalid_status' };

      await assertSupplierOwned(conn, Number(body.supplierId), orgId);
      const updateWarehouseId = body.warehouseId !== undefined && body.warehouseId !== null && body.warehouseId !== ''
        ? Number(body.warehouseId)
        : null;
      if (updateWarehouseId !== null) await assertWarehouseOwned(conn, updateWarehouseId, orgId);
      if (items.length) {
        const checkedVariants = new Set<number>();
        for (const item of items) {
          if (!checkedVariants.has(item.variantId)) {
            await assertVariantOwned(conn, item.variantId, orgId);
            checkedVariants.add(item.variantId);
          }
        }
      }

      await conn.execute<RowData>(
        'UPDATE purchase_orders SET supplier_id = ?, warehouse_id = ?, notes = ? WHERE id = ?',
        [body.supplierId, body.warehouseId ?? null, body.notes ?? null, id],
      );
      await conn.execute<RowData>('DELETE FROM purchase_order_items WHERE purchase_order_id = ?', [id]);
      let totalCents = 0;
      for (const item of items) {
        totalCents += item.totalCents;
        await conn.execute<RowData>(
          `INSERT INTO purchase_order_items (purchase_order_id, variant_id, quantity, unit_cost, total_cost)
           VALUES (?, ?, ?, ?, ?)`,
          [id, item.variantId, item.quantity, item.unitCost, item.totalCost],
        );
      }
      const totalCost = totalCents / 100;
      await conn.execute<RowData>('UPDATE purchase_orders SET total_cost = ? WHERE id = ?', [totalCost, id]);
      await conn.commit();
      return { outcome: 'updated', totalCost };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async findPurchaseOrderStatus(id: number, orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, status FROM purchase_orders WHERE id = ? AND organisation_id = ?',
      [id, orgId],
    );
    return rows;
  },

  async setPurchaseOrderStatus(id: number, newStatus: string): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>('UPDATE purchase_orders SET status = ? WHERE id = ?', [newStatus, id]);
  },

  async receivePurchaseOrder(id: number, orgId: number, userId: any): Promise<PurchaseOrderReceiveOutcome> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [poRows] = await conn.execute<RowData>(
        'SELECT id, status, warehouse_id FROM purchase_orders WHERE id = ? AND organisation_id = ? FOR UPDATE',
        [id, orgId],
      );
      if (!poRows.length) return { outcome: 'not_found' };
      if (poRows[0].status !== 'approved') return { outcome: 'not_approved' };
      const warehouseId = poRows[0].warehouse_id;
      const [items] = await conn.execute<RowData>(
        'SELECT * FROM purchase_order_items WHERE purchase_order_id = ?',
        [id],
      );
      for (const item of items) {
        const pendingQty = item.quantity - (item.received_qty || 0);
        if (pendingQty <= 0) continue;
        const [varRows] = await conn.execute<RowData>(
          `SELECT pv.id, pv.quantity FROM product_variants pv
           JOIN products p ON p.id = pv.product_id
           WHERE pv.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
           FOR UPDATE`,
          [item.variant_id, orgId],
        );
        if (!varRows.length) continue;
        const stockBefore = Number(varRows[0].quantity);
        const stockAfter = stockBefore + pendingQty;
        await conn.execute<RowData>(
          'INSERT INTO inventory_logs (variant_id, warehouse_id, movement_type, quantity, stock_before, stock_after, reason, reference_type, reference_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [item.variant_id, warehouseId, 'in', pendingQty, stockBefore, stockAfter, 'Purchase order received', 'purchase_order', id, userId],
        );
        await conn.execute<RowData>('UPDATE product_variants SET quantity = ? WHERE id = ?', [stockAfter, item.variant_id]);
        await conn.execute<RowData>('UPDATE purchase_order_items SET received_qty = received_qty + ? WHERE id = ?', [pendingQty, item.id]);
      }
      await conn.execute<RowData>(
        "UPDATE purchase_orders SET status = 'received', received_at = NOW() WHERE id = ?",
        [id],
      );
      await conn.commit();
      return { outcome: 'received' };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async createStockTransfer(
    orgId: number,
    userId: any,
    variantId: number,
    qty: number,
    fromWhId: number,
    toWhId: number,
  ): Promise<StockTransferCreateOutcome> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      await assertWarehouseOwned(conn, fromWhId, orgId);
      await assertWarehouseOwned(conn, toWhId, orgId);

      const [varRows] = await conn.execute<RowData>(
        `SELECT pv.id, pv.quantity FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE pv.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
         FOR UPDATE`,
        [variantId, orgId],
      );
      if (!varRows.length) throw new ValidationError('Invalid variant for this organisation');
      const stockBefore = Number(varRows[0].quantity);
      if (stockBefore < qty) {
        await conn.rollback();
        return { outcome: 'insufficient_stock' };
      }
      const [result] = await conn.execute<RowData>(
        'INSERT INTO stock_transfers (variant_id, from_warehouse_id, to_warehouse_id, quantity, status, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        [variantId, fromWhId, toWhId, qty, 'pending', userId],
      );
      const transferId = (result as any).insertId;
      const stockAfter = stockBefore - qty;
      await conn.execute<RowData>(
        'INSERT INTO inventory_logs (variant_id, warehouse_id, movement_type, quantity, stock_before, stock_after, reason, reference_type, reference_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [variantId, fromWhId, 'out', -qty, stockBefore, stockAfter, 'Stock transfer out', 'stock_transfer', transferId, userId],
      );
      await conn.execute<RowData>('UPDATE product_variants SET quantity = ? WHERE id = ?', [stockAfter, variantId]);
      await conn.commit();
      return { outcome: 'created', transferId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async listStockTransfers(orgId: number, status?: any): Promise<RowData> {
    const pool = getPool();
    let sql = `SELECT st.*, pv.variant_name, pv.sku, p.name AS product_name,
    fw.name AS from_warehouse_name, tw.name AS to_warehouse_name
    FROM stock_transfers st
    JOIN product_variants pv ON pv.id = st.variant_id
    JOIN products p ON p.id = pv.product_id
    LEFT JOIN warehouses fw ON fw.id = st.from_warehouse_id
    LEFT JOIN warehouses tw ON tw.id = st.to_warehouse_id
    WHERE p.seller_id = ?`;
    const params: any[] = [orgId];
    if (status) {
      sql += ' AND st.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY st.created_at DESC';
    const [rows] = await pool.execute<RowData>(sql, params);
    return rows;
  },

  async completeStockTransfer(id: number, orgId: number, userId: any): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [trRows] = await conn.execute<RowData>(
        `SELECT st.* FROM stock_transfers st
         JOIN product_variants pv ON pv.id = st.variant_id
         JOIN products p ON p.id = pv.product_id
         WHERE st.id = ? AND st.status = ? AND p.seller_id = ? AND p.deleted_at IS NULL
         FOR UPDATE`,
        [id, 'pending', orgId],
      );
      if (!trRows.length) throw new NotFoundError('Pending stock transfer');
      const transfer = trRows[0];
      if (transfer.to_warehouse_id) {
        await assertWarehouseOwned(conn, Number(transfer.to_warehouse_id), orgId);
        const [varRows] = await conn.execute<RowData>(
          `SELECT pv.id, pv.quantity FROM product_variants pv
           JOIN products p ON p.id = pv.product_id
           WHERE pv.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
           FOR UPDATE`,
          [transfer.variant_id, orgId],
        );
        if (!varRows.length) throw new NotFoundError('Variant');
        const stockBefore = Number(varRows[0].quantity);
        const stockAfter = stockBefore + Number(transfer.quantity);
        await conn.execute<RowData>(
          'INSERT INTO inventory_logs (variant_id, warehouse_id, movement_type, quantity, stock_before, stock_after, reason, reference_type, reference_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [transfer.variant_id, transfer.to_warehouse_id, 'in', Number(transfer.quantity), stockBefore, stockAfter, 'Stock transfer in', 'stock_transfer', id, userId],
        );
        await conn.execute<RowData>('UPDATE product_variants SET quantity = ? WHERE id = ?', [stockAfter, transfer.variant_id]);
      }
      await conn.execute<RowData>(
        "UPDATE stock_transfers SET status = 'completed', completed_at = NOW() WHERE id = ?",
        [id],
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async cancelStockTransfer(id: number, orgId: number, userId: any): Promise<number> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [trRows] = await conn.execute<RowData>(
        `SELECT st.* FROM stock_transfers st
         JOIN product_variants pv ON pv.id = st.variant_id
         JOIN products p ON p.id = pv.product_id
         WHERE st.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
         FOR UPDATE`,
        [id, orgId],
      );
      if (!trRows.length) throw new NotFoundError('Stock transfer');
      const transfer = trRows[0];
      if (transfer.status !== 'pending') {
        throw new ConflictError('Only pending stock transfers can be cancelled');
      }
      if (transfer.to_warehouse_id !== null && transfer.to_warehouse_id !== undefined) {
        await assertWarehouseOwned(conn, Number(transfer.to_warehouse_id), orgId);
      }

      const [outRows] = await conn.execute<RowData>(
        `SELECT id, warehouse_id, quantity FROM inventory_logs
         WHERE reference_type = 'stock_transfer' AND reference_id = ?
           AND movement_type = 'out' AND quantity < 0
         ORDER BY id ASC
         LIMIT 1`,
        [id],
      );

      let restoredQuantity = 0;
      if (outRows.length) {
        const deductedQuantity = Math.abs(Number(outRows[0].quantity));
        if (!Number.isSafeInteger(deductedQuantity) || deductedQuantity <= 0) {
          throw new ConflictError('Cannot determine the deducted quantity for this transfer');
        }
        restoredQuantity = deductedQuantity;
        const sourceWarehouseId = transfer.from_warehouse_id;
        const restoreWarehouseId = sourceWarehouseId ?? outRows[0].warehouse_id ?? null;
        if (sourceWarehouseId !== null && sourceWarehouseId !== undefined) {
          await assertWarehouseOwned(conn, Number(sourceWarehouseId), orgId);
        }
        const [varRows] = await conn.execute<RowData>(
          `SELECT pv.id, pv.quantity FROM product_variants pv
           JOIN products p ON p.id = pv.product_id
           WHERE pv.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
           FOR UPDATE`,
          [transfer.variant_id, orgId],
        );
        if (!varRows.length) throw new NotFoundError('Variant');
        const stockBefore = Number(varRows[0].quantity);
        const stockAfter = stockBefore + restoredQuantity;
        await conn.execute<RowData>(
          'INSERT INTO inventory_logs (variant_id, warehouse_id, movement_type, quantity, stock_before, stock_after, reason, reference_type, reference_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [transfer.variant_id, restoreWarehouseId, 'return', restoredQuantity, stockBefore, stockAfter,
           'Stock transfer cancelled', 'stock_transfer', id, userId],
        );
        await conn.execute<RowData>('UPDATE product_variants SET quantity = ? WHERE id = ?', [stockAfter, transfer.variant_id]);
      }

      const [updateResult] = await conn.execute<RowData>(
        "UPDATE stock_transfers SET status = 'cancelled' WHERE id = ? AND status = 'pending'",
        [id],
      );
      if (!(updateResult as any).affectedRows) {
        throw new ConflictError('Stock transfer is no longer pending');
      }

      await conn.commit();
      return restoredQuantity;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async adjustStock(
    variantId: number,
    newQuantity: number,
    warehouseId: number | null,
    orgId: number,
    userId: any,
    reason: any,
  ): Promise<number> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [varRows] = await conn.execute<RowData>(
        `SELECT pv.id, pv.quantity, pv.product_id, p.seller_id AS organisation_id
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE pv.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL
         FOR UPDATE`,
        [variantId, orgId],
      );
      if (!varRows.length) throw new NotFoundError('Variant');
      const stockBefore = Number(varRows[0].quantity);
      const delta = newQuantity - stockBefore;
      if (warehouseId !== null) await assertWarehouseOwned(conn, warehouseId, orgId);
      await conn.execute<RowData>(
        'INSERT INTO inventory_logs (variant_id, warehouse_id, movement_type, quantity, stock_before, stock_after, reason, reference_type, reference_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [variantId, warehouseId, 'adjustment', delta, stockBefore, newQuantity, reason ?? 'Manual adjustment', 'adjustment', null, userId],
      );
      await conn.execute<RowData>('UPDATE product_variants SET quantity = ? WHERE id = ?', [newQuantity, variantId]);
      await conn.commit();
      return stockBefore;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async listInventoryLogs(orgId: number, query: any, pagination: Pagination) {
    const pool = getPool();
    const conditions = ['p.seller_id = ?', 'p.deleted_at IS NULL'];
    const params: any[] = [orgId];
    const variantId = query.variantId ?? query.variant_id;
    const warehouseId = query.warehouseId ?? query.warehouse_id;
    if (variantId) {
      conditions.push('il.variant_id = ?');
      params.push(Number(variantId));
    }
    if (warehouseId) {
      conditions.push('il.warehouse_id = ?');
      params.push(Number(warehouseId));
    }
    if (query.from) {
      conditions.push('il.created_at >= ?');
      params.push(query.from);
    }
    if (query.to) {
      conditions.push('il.created_at <= ?');
      params.push(query.to);
    }
    const where = 'WHERE ' + conditions.join(' AND ');
    const from = `FROM inventory_logs il
    JOIN product_variants pv ON pv.id = il.variant_id
    JOIN products p ON p.id = pv.product_id
    LEFT JOIN warehouses w ON w.id = il.warehouse_id`;

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total ${from} ${where}`,
      params,
    );
    const [rows] = await pool.query<RowData>(
      `SELECT il.*, pv.variant_name, pv.sku, p.name AS product_name,
       il.quantity AS quantity_change, il.stock_before AS quantity_before,
       il.stock_after AS quantity_after, w.name AS warehouse_name
     ${from}
     ${where}
     ORDER BY il.created_at DESC
     LIMIT ? OFFSET ?`,
      [...params, pagination.limit, pagination.offset],
    );
    return { rows, countRows };
  },
};
