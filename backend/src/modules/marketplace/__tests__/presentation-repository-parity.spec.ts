import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * P7-03 Wave A batch 5 — Marketplace presentation/repository parity.
 *
 * SAFETY: `getPool` is mocked. No database, Docker, network or Live access.
 * The inventory/complaint controllers must own only parsing, authorization,
 * business rules, audit and response shaping; every SQL statement, parameter
 * list, dynamic filter and connection lifecycle belongs to a repository.
 */

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getConnection: vi.fn(),
  recordAudit: vi.fn(),
  isSuperAdmin: vi.fn(),
  getComplaintDetail: vi.fn(),
  findSellerOrgsForUser: vi.fn(),
}));
const conn = vi.hoisted(() => ({
  beginTransaction: vi.fn(),
  execute: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query, getConnection: mocks.getConnection }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../application/marketplace-complaint.service.js', () => ({
  marketplaceComplaintService: { getComplaintDetail: mocks.getComplaintDetail },
}));
vi.mock('../infrastructure/repositories/marketplace-complaint.repository.js', () => ({
  marketplaceComplaintRepository: {},
  ComplaintVersionConflict: class extends Error {},
  isSuperAdmin: mocks.isSuperAdmin,
}));
vi.mock('../infrastructure/repositories/marketplace.repository.js', () => ({
  marketplaceRepository: { findSellerOrgsForUser: mocks.findSellerOrgsForUser },
}));

const inventory = await import('../presentation/inventory.controller.js');
const complaint = await import('../presentation/marketplace-complaint.controller.js');
const actualComplaintRepo = await vi.importActual<typeof import('../infrastructure/repositories/marketplace-complaint.repository.js')>(
  '../infrastructure/repositories/marketplace-complaint.repository.js',
);

function req(overrides: any = {}): any {
  return {
    userId: 9,
    ip: '127.0.0.1',
    headers: { 'user-agent': 'parity-spec' },
    params: {},
    query: {},
    body: {},
    orgInventoryScope: { orgId: 11, isPlatformAdmin: false, permissions: [] },
    ...overrides,
  };
}

function res(): any {
  const out: any = { sent: undefined, statusCode: 200 };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

function connReply(sql: string, params: any[]): any {
  const s = String(sql);
  if (s.startsWith('SELECT id FROM suppliers')) return [[{ id: 2 }], []];
  if (s.startsWith('SELECT id FROM warehouses')) return [[{ id: 3 }], []];
  if (s.includes('SELECT pv.id FROM product_variants pv')) return [[{ id: 5 }], []];
  if (s.includes('INSERT INTO purchase_orders (')) return [{ insertId: 77 }, []];
  if (s.includes('INSERT INTO stock_transfers')) return [{ insertId: 31 }, []];
  if (s.includes("UPDATE stock_transfers SET status = 'cancelled'")) return [{ affectedRows: 1 }, []];
  if (s.includes('SELECT COUNT(*)') || params.length === 0) return [[], []];
  return [{ affectedRows: 1 }, []];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.execute.mockResolvedValue([[], []]);
  mocks.query.mockResolvedValue([[], []]);
  mocks.getConnection.mockResolvedValue(conn);
  mocks.findSellerOrgsForUser.mockResolvedValue([]);
  mocks.isSuperAdmin.mockResolvedValue(false);
  mocks.getComplaintDetail.mockResolvedValue({ id: 1, buyer_id: 9, seller_org_id: 3 });
  conn.beginTransaction.mockResolvedValue(undefined);
  conn.execute.mockImplementation(async (sql: string, params: any[] = []) => connReply(sql, params));
  conn.commit.mockResolvedValue(undefined);
  conn.rollback.mockResolvedValue(undefined);
  conn.release.mockReturnValue(undefined);
});

describe('zero direct DB access in Marketplace presentation', () => {
  it('inventory and complaint controllers contain no pool/connection calls or SQL strings', () => {
    for (const file of ['inventory.controller.ts', 'marketplace-complaint.controller.ts']) {
      const source = readFileSync(
        fileURLToPath(new URL(`../presentation/${file}`, import.meta.url)), 'utf8',
      );
      for (const forbidden of [
        'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
        'RowDataPacket',
      ]) {
        expect(source, `${file} must not contain ${forbidden}`).not.toContain(forbidden);
      }
      expect(source, `${file} must not contain SQL statements`).not.toMatch(
        /\b(?:SELECT|INSERT|UPDATE|DELETE)\s+(?:[A-Z_*a-z])/,
      );
    }
    const inventorySource = readFileSync(
      fileURLToPath(new URL('../presentation/inventory.controller.ts', import.meta.url)), 'utf8',
    );
    expect(inventorySource).toContain('inventoryPresentationRepository');
  });

  it('the owning repository has named methods and no generic raw-SQL pass-through', () => {
    const repository = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/inventory-presentation.repository.ts', import.meta.url)),
      'utf8',
    );
    for (const method of [
      'userCanAccessOrganisation', 'findPermittedOrganisations', 'listPlatformOrganisations',
      'listStockLevels', 'searchStockVariants', 'listWarehouses', 'createWarehouse',
      'updateWarehouse', 'deleteWarehouse', 'listSuppliers', 'createSupplier', 'updateSupplier',
      'deleteSupplier', 'listPurchaseOrders', 'createPurchaseOrder', 'getPurchaseOrder',
      'updatePurchaseOrder', 'findPurchaseOrderStatus', 'setPurchaseOrderStatus',
      'receivePurchaseOrder', 'createStockTransfer', 'listStockTransfers',
      'completeStockTransfer', 'cancelStockTransfer', 'adjustStock', 'listInventoryLogs',
    ]) {
      expect(repository, `repository must own ${method}`).toContain(`async ${method}(`);
    }
    expect(repository).not.toMatch(/execute\s*\(\s*sql\s*,/);
    expect(repository).not.toMatch(/query\s*\(\s*sql\s*,/);
  });
});

describe('organisation scoping and access selector', () => {
  it('getOrgInventoryAccess normalises the platform-admin and org-bound capability sets', async () => {
    const admin = res();
    await inventory.getOrgInventoryAccessHandler(req({
      orgInventoryScope: { orgId: 11, isPlatformAdmin: true, permissions: [] },
    }), admin);
    expect(admin.out.sent.data.orgId).toBe(11);
    expect(admin.out.sent.data.isPlatformAdmin).toBe(true);
    expect(admin.out.sent.data.permissions).toContain('inventory.stock.adjust');

    const staff = res();
    await inventory.getOrgInventoryAccessHandler(req({
      orgInventoryScope: { orgId: 11, isPlatformAdmin: false, permissions: ['inventory.stock.view'] },
    }), staff);
    expect(staff.out.sent.data.permissions).toEqual(['inventory.stock.view', 'inventory.transfers.view']);
  });

  it('legacy ?orgId access uses the canonical five-parameter organisation predicate', async () => {
    mocks.execute.mockImplementation(async (sql: string) =>
      String(sql).includes('FROM organisations o') ? [[{ 1: 1 }], []] : [[], []],
    );
    const reply = res();
    await inventory.listStockLevelsHandler(req({
      orgInventoryScope: undefined, query: { orgId: '7', page: '1', limit: '5' },
    }), reply);

    const accessCall = mocks.execute.mock.calls.find(([sql]: any[]) =>
      String(sql).includes('FROM organisations o'),
    );
    expect(accessCall?.[1]).toEqual([9, 7, 9, 9, 9]);
    expect(reply.out.sent).toEqual({ data: [], total: 0, page: 1, limit: 5 });
  });

  it('denies a foreign organisation before any stock query', async () => {
    mocks.execute.mockImplementation(async (sql: string) =>
      String(sql).includes('FROM organisations o') ? [[], []] : [[{ total: 5 }], []],
    );
    await expect(inventory.listStockLevelsHandler(req({
      orgInventoryScope: undefined, query: { orgId: '7' },
    }), res()))
      .rejects.toMatchObject({ statusCode: 403, message: 'You do not have access to this organisation' });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('platform admins get the capped organisation selector with explicit selection required', async () => {
    mocks.execute.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes("r.slug IN ('super_admin','super-admin')")) return [[{ 1: 1 }], []];
      if (s.includes('SELECT id, name FROM organisations')) return [[{ id: 1, name: 'A' }], []];
      return [[], []];
    });
    const reply = res();
    await inventory.listInventoryOrganisationsHandler(req({ orgInventoryScope: undefined }), reply);
    const selectorCall = mocks.execute.mock.calls.find(([sql]: any[]) =>
      String(sql).includes('SELECT id, name FROM organisations'),
    );
    expect(String(selectorCall?.[0])).toContain('LIMIT 500');
    expect(reply.out.sent).toEqual({
      data: [{ id: 1, name: 'A' }], requiresExplicitSelection: true,
    });
  });
});

describe('stock list/search filters and response shapes', () => {
  it('binds search + LIMIT/OFFSET exactly and preserves the stock pagination shape', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total: 4 }]]);
    mocks.query.mockResolvedValueOnce([[]]);
    const reply = res();

    await inventory.listStockLevelsHandler(req({ query: { search: 'rack', page: '2', limit: '7' } }), reply);

    expect(String(mocks.execute.mock.calls[0][0])).toContain('SELECT COUNT(*) AS total');
    expect(mocks.execute.mock.calls[0][1]).toEqual([11, '%rack%', '%rack%', '%rack%']);
    const [sql, params] = mocks.query.mock.calls[0];
    expect(String(sql)).toContain('(pv.variant_name LIKE ? OR pv.sku LIKE ? OR p.name LIKE ?)');
    expect(String(sql)).toContain('LIMIT ? OFFSET ?');
    expect(params).toEqual([11, '%rack%', '%rack%', '%rack%', 7, 7]);
    expect(reply.out.sent).toEqual({ data: [], total: 4, page: 2, limit: 7 });
  });

  it('short variant searches return an empty list without a database call', async () => {
    const reply = res();
    await inventory.searchInventoryVariantsHandler(req({ query: { q: ' a ' } }), reply);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(reply.out.sent).toEqual({ data: [] });
  });

  it('variant search trims the term and binds the 20-row cap', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 5, name: 'Ball' }]]);
    const reply = res();
    await inventory.searchInventoryVariantsHandler(req({ query: { q: '  ba  ' } }), reply);
    const [sql, params] = mocks.execute.mock.calls[0];
    expect(String(sql)).toContain('LIMIT 20');
    expect(params).toEqual([11, '%ba%', '%ba%']);
    expect(reply.out.sent).toEqual({ data: [{ id: 5, name: 'Ball' }] });
  });

  it('inventory logs apply all optional filters in parameter order', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total: 0 }]]);
    mocks.query.mockResolvedValueOnce([[]]);
    const reply = res();
    await inventory.getInventoryLogsHandler(req({
      query: {
        variantId: '5', warehouse_id: '2', from: '2026-01-01', to: '2026-02-01',
        page: '2', limit: '5',
      },
    }), reply);
    const expected = [11, 5, 2, '2026-01-01', '2026-02-01'];
    expect(mocks.execute.mock.calls[0][1]).toEqual(expected);
    expect(mocks.query.mock.calls[0][1]).toEqual([...expected, 5, 5]);
    expect(reply.out.sent).toEqual({ data: [], total: 0, page: 2, limit: 5 });
  });
});

describe('warehouses and suppliers CRUD', () => {
  it('creates a warehouse with defaults, 201 payload and audit entry', async () => {
    mocks.execute.mockResolvedValueOnce([{ insertId: 91 }]);
    const reply = res();
    await inventory.createWarehouseHandler(req({ body: { name: 'Main', location: 'Court 1' } }), reply);
    expect(mocks.execute.mock.calls[0][1]).toEqual([11, 'Main', 'Court 1', 'active']);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ id: 91 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'WAREHOUSE.CREATE', entityId: 91, afterState: { name: 'Main', organisationId: 11 },
    }));
  });

  it('partial warehouse update binds dynamic fields before id and org', async () => {
    mocks.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const reply = res();
    await inventory.updateWarehouseHandler(req({ params: { id: '4' }, body: { status: 'archived' } }), reply);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('UPDATE warehouses SET status = ? WHERE id = ? AND organisation_id = ?');
    expect(mocks.execute.mock.calls[0][1]).toEqual(['archived', 4, 11]);
    expect(reply.out.sent).toEqual({ success: true });
  });

  it('warehouse/supplier not-found replies propagate without audit, and 204 on delete', async () => {
    mocks.execute.mockResolvedValueOnce([{ affectedRows: 0 }]);
    const missing = res();
    await inventory.updateWarehouseHandler(req({ params: { id: '4' }, body: { name: 'X' } }), missing);
    expect(missing.out.statusCode).toBe(404);
    expect(missing.out.sent).toEqual({ error: 'Warehouse not found' });
    expect(mocks.recordAudit).not.toHaveBeenCalled();

    mocks.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const deleted = res();
    await inventory.deleteSupplierHandler(req({ params: { id: '8' } }), deleted);
    expect(mocks.execute.mock.calls[1][1]).toEqual([8, 11]);
    expect(deleted.out.statusCode).toBe(204);
  });

  it('supplier list binds the three search predicates and creates from snake_case payload', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total: 1 }]]);
    mocks.query.mockResolvedValueOnce([[]]);
    const listed = res();
    await inventory.listSuppliersHandler(req({ query: { search: 'acme', page: '2', limit: '5' } }), listed);
    expect(mocks.execute.mock.calls[0][1]).toEqual([11, '%acme%', '%acme%', '%acme%']);
    expect(mocks.query.mock.calls[0][1]).toEqual([11, '%acme%', '%acme%', '%acme%', 5, 5]);
    expect(listed.out.sent).toEqual({ data: [], total: 1, page: 2, limit: 5 });

    mocks.execute.mockResolvedValueOnce([{ insertId: 12 }]);
    const created = res();
    await inventory.createSupplierHandler(req({
      body: { name: 'Acme', contact_person: 'Rami', payment_terms: '30d', lead_time_days: 4 },
    }), created);
    const supplierInsert = mocks.execute.mock.calls.find(([sql]: any[]) =>
      String(sql).includes('INSERT INTO suppliers'),
    );
    expect(supplierInsert?.[1]).toEqual([11, 'Acme', 'Rami', null, null, '30d', 4, 'active']);
    expect(created.out.statusCode).toBe(201);
    expect(created.out.sent).toEqual({ id: 12 });
  });
});

describe('purchase-order lifecycle', () => {
  it('creates header/items in one transaction, commits once and audits the computed total', async () => {
    const reply = res();
    await inventory.createPurchaseOrderHandler(req({
      body: {
        supplierId: 2, warehouseId: 3, notes: 'n',
        items: [{ variantId: 5, quantity: 2, unitCost: '10.50' }],
      },
    }), reply);

    const poInsert = conn.execute.mock.calls.find(([sql]: any[]) =>
      String(sql).includes('INSERT INTO purchase_orders ('),
    );
    const itemInsert = conn.execute.mock.calls.find(([sql]: any[]) =>
      String(sql).includes('INSERT INTO purchase_order_items'),
    );
    const totalUpdate = conn.execute.mock.calls.find(([sql]: any[]) =>
      String(sql).includes('UPDATE purchase_orders SET total_cost'),
    );
    expect(poInsert?.[1]).toEqual([11, 2, 3, 'n', 9]);
    expect(itemInsert?.[1]).toEqual([77, 5, 2, 10.5, 21]);
    expect(totalUpdate?.[1]).toEqual([21, 77]);
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ id: 77 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PURCHASE_ORDER.CREATE', entityId: 77,
      afterState: { supplierId: 2, totalCost: 21 },
    }));
  });

  it('update not-found returns 404 after releasing the locked connection without commit', async () => {
    conn.execute.mockResolvedValueOnce([[]]);
    const reply = res();
    await inventory.updatePurchaseOrderHandler(req({
      params: { id: '77' }, body: { supplierId: 2, items: [] },
    }), reply);
    const [sql, params] = conn.execute.mock.calls[0];
    expect(String(sql)).toContain('SELECT id, status FROM purchase_orders');
    expect(String(sql)).toContain('FOR UPDATE');
    expect(params).toEqual([77, 11]);
    expect(reply.out.statusCode).toBe(404);
    expect(reply.out.sent).toEqual({ error: 'Purchase order not found' });
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('illegal transitions return 400 with the original message and no write', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 77, status: 'received' }]]);
    const reply = res();
    await inventory.submitPurchaseOrderHandler(req({ params: { id: '77' } }), reply);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(reply.out.statusCode).toBe(400);
    expect(reply.out.sent).toEqual({ error: 'Cannot transition from received to submitted' });
  });

  it('legal transition writes status and audits', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 77, status: 'draft' }]]);
    const reply = res();
    await inventory.submitPurchaseOrderHandler(req({ params: { id: '77' } }), reply);
    expect(mocks.execute.mock.calls[1][1]).toEqual(['submitted', 77]);
    expect(reply.out.sent).toEqual({ success: true });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'PURCHASE_ORDER.SUBMIT', entityId: 77, afterState: { status: 'submitted' },
    }));
  });

  it('receiving an approved order locks the header, applies pending quantity once and commits', async () => {
    conn.execute.mockImplementation(async (sql: string, params: any[] = []) => {
      const s = String(sql);
      if (s.includes('SELECT id, status, warehouse_id')) return [[{ id: 77, status: 'approved', warehouse_id: 3 }], []];
      if (s.includes('SELECT * FROM purchase_order_items')) return [[{ id: 1, variant_id: 5, quantity: 3, received_qty: 1 }], []];
      if (s.includes('SELECT pv.id, pv.quantity')) return [[{ id: 5, quantity: 10 }], []];
      return [{ affectedRows: 1 }, []];
    });
    const reply = res();
    await inventory.receivePurchaseOrderHandler(req({ params: { id: '77' } }), reply);

    const log = conn.execute.mock.calls.find(([sql]: any[]) => String(sql).includes('INSERT INTO inventory_logs'));
    expect(log?.[1]).toEqual([5, 3, 'in', 2, 10, 12, 'Purchase order received', 'purchase_order', 77, 9]);
    expect(conn.execute.mock.calls.some(([sql]: any[]) =>
      String(sql).includes('UPDATE product_variants SET quantity = ?'),
    )).toBe(true);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(reply.out.sent).toEqual({ success: true });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'PURCHASE_ORDER.RECEIVE' }));
  });
});

describe('stock transfer locking and stock adjustment concurrency guards', () => {
  it('insufficient stock rolls back explicitly, releases and returns the 400 payload', async () => {
    conn.execute.mockImplementation(async (sql: string, params: any[] = []) => {
      const s = String(sql);
      if (s.startsWith('SELECT id FROM warehouses')) return [[{ id: 3 }], []];
      if (s.includes('SELECT pv.id, pv.quantity')) return [[{ id: 5, quantity: 1 }], []];
      return [{ insertId: 31 }, []];
    });
    const reply = res();
    await inventory.createStockTransferHandler(req({
      body: { variantId: 5, quantity: 5, fromWarehouseId: 2, toWarehouseId: 3 },
    }), reply);
    expect(reply.out.statusCode).toBe(400);
    expect(reply.out.sent).toEqual({ error: 'Insufficient stock' });
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('successful transfer deducts stock inside the lock and audits the transfer id', async () => {
    conn.execute.mockImplementation(async (sql: string, params: any[] = []) => {
      const s = String(sql);
      if (s.startsWith('SELECT id FROM warehouses')) return [[{ id: 3 }], []];
      if (s.includes('SELECT pv.id, pv.quantity')) return [[{ id: 5, quantity: 10 }], []];
      if (s.includes('INSERT INTO stock_transfers')) return [{ insertId: 31 }, []];
      return [{ affectedRows: 1 }, []];
    });
    const reply = res();
    await inventory.createStockTransferHandler(req({
      body: { variantId: 5, quantity: 4, fromWarehouseId: 2, toWarehouseId: 3 },
    }), reply);
    const log = conn.execute.mock.calls.find(([sql]: any[]) => String(sql).includes('INSERT INTO inventory_logs'));
    expect(log?.[1]).toEqual([5, 2, 'out', -4, 10, 6, 'Stock transfer out', 'stock_transfer', 31, 9]);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ id: 31 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'STOCK_TRANSFER.CREATE', entityId: 31,
      afterState: { variantId: 5, quantity: 4, fromWarehouseId: 2, toWarehouseId: 3 },
    }));
  });

  it('completing a missing pending transfer rolls back and propagates 404', async () => {
    conn.execute.mockResolvedValueOnce([[]]);
    await expect(inventory.completeStockTransferHandler(req({ params: { id: '31' } }), res()))
      .rejects.toMatchObject({ statusCode: 404, message: 'Pending stock transfer not found' });
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('cancel restores the creation-time deduction but propagates a lost pending race as 409', async () => {
    conn.execute.mockImplementation(async (sql: string, params: any[] = []) => {
      const s = String(sql);
      if (s.includes('FROM stock_transfers st')) {
        return [[{ id: 31, status: 'pending', variant_id: 5, from_warehouse_id: 2, to_warehouse_id: null }], []];
      }
      if (s.includes('FROM inventory_logs')) return [[{ id: 7, warehouse_id: 2, quantity: -3 }], []];
      if (s.startsWith('SELECT id FROM warehouses')) return [[{ id: 2 }], []];
      if (s.includes('SELECT pv.id, pv.quantity')) return [[{ id: 5, quantity: 7 }], []];
      if (s.includes("UPDATE stock_transfers SET status = 'cancelled'")) return [{ affectedRows: 0 }, []];
      return [{ affectedRows: 1 }, []];
    });
    await expect(inventory.cancelStockTransferHandler(req({ params: { id: '31' } }), res()))
      .rejects.toMatchObject({ statusCode: 409, message: 'Stock transfer is no longer pending' });
    const log = conn.execute.mock.calls.find(([, params]: any[]) => params?.includes('return'));
    expect(log?.[1]).toEqual([5, 2, 'return', 3, 7, 10, 'Stock transfer cancelled', 'stock_transfer', 31, 9]);
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('adjustment locks the variant, logs the exact delta and preserves the response/audit shape', async () => {
    conn.execute.mockImplementation(async (sql: string, params: any[] = []) => {
      const s = String(sql);
      if (s.includes('SELECT pv.id, pv.quantity, pv.product_id')) return [[{ id: 5, quantity: 8 }], []];
      if (s.startsWith('SELECT id FROM warehouses')) return [[{ id: 2 }], []];
      return [{ affectedRows: 1 }, []];
    });
    const reply = res();
    await inventory.adjustStockHandler(req({
      params: { variantId: '5' }, body: { quantity: 11, warehouseId: 2, reason: 'count' },
    }), reply);
    const [lockSql, lockParams] = conn.execute.mock.calls[0];
    expect(String(lockSql)).toContain('FOR UPDATE');
    expect(lockParams).toEqual([5, 11]);
    const log = conn.execute.mock.calls.find(([sql]: any[]) => String(sql).includes('INSERT INTO inventory_logs'));
    expect(log?.[1]).toEqual([5, 2, 'adjustment', 3, 8, 11, 'count', 'adjustment', null, 9]);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(reply.out.sent).toEqual({ success: true, stockBefore: 8, stockAfter: 11 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'STOCK.ADJUST', entityId: 5,
      afterState: { quantityBefore: 8, quantityAfter: 11, reason: 'count' },
    }));
  });

  it('adjustment of a foreign/missing variant rolls back and propagates 404', async () => {
    conn.execute.mockResolvedValueOnce([[]]);
    await expect(inventory.adjustStockHandler(req({
      params: { variantId: '5' }, body: { quantity: 3 },
    }), res())).rejects.toMatchObject({ statusCode: 404, message: 'Variant not found' });
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('complaint detail viewer authorization', () => {
  it('buyer sees the enriched response without an admin-role lookup', async () => {
    const reply = res();
    await complaint.getComplaintHandler(req({ params: { id: '1' }, userId: 9 }), reply);
    expect(reply.out.sent).toEqual({ id: 1, buyer_id: 9, seller_org_id: 3, viewerId: 9 });
    expect(mocks.isSuperAdmin).not.toHaveBeenCalled();
  });

  it('seller organisation staff see the complaint; admins see any complaint', async () => {
    mocks.getComplaintDetail.mockResolvedValue({ id: 1, buyer_id: 8, seller_org_id: 3 });
    mocks.findSellerOrgsForUser.mockResolvedValue([{ id: 3 }]);
    const orgReply = res();
    await complaint.getComplaintHandler(req({ params: { id: '1' } }), orgReply);
    expect(orgReply.out.sent.viewerId).toBe(9);
    expect(mocks.isSuperAdmin).not.toHaveBeenCalled();

    mocks.findSellerOrgsForUser.mockResolvedValue([]);
    mocks.isSuperAdmin.mockResolvedValue(true);
    const adminReply = res();
    await complaint.getComplaintHandler(req({ params: { id: '1' } }), adminReply);
    expect(mocks.isSuperAdmin).toHaveBeenCalledWith(9);
    expect(adminReply.out.statusCode).toBe(200);
  });

  it('unrelated viewers receive the original 403 payload', async () => {
    mocks.getComplaintDetail.mockResolvedValue({ id: 1, buyer_id: 8, seller_org_id: 3 });
    const reply = res();
    await complaint.getComplaintHandler(req({ params: { id: '1' } }), reply);
    expect(reply.out.statusCode).toBe(403);
    expect(reply.out.sent).toEqual({ error: 'FORBIDDEN', message: 'Access denied' });
  });

  it('the repository-owned admin predicate keeps the original SQL and parameter', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);
    expect(await actualComplaintRepo.isSuperAdmin(9)).toBe(false);
    const [sql, params] = mocks.execute.mock.calls[0];
    expect(String(sql)).toContain("r.slug IN ('super_admin','super-admin','admin')");
    expect(params).toEqual([9]);
  });
});
