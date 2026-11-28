import type { FastifyRequest, FastifyReply } from 'fastify';
import { recordAudit } from '../../audit-log/index.js';
import {
  AuthenticationError,
  ForbiddenError,
  ValidationError,
} from '../../../shared/errors/app-error.js';
import {
  expandInventoryPermissionKeys,
  INVENTORY_PERMISSION_KEYS,
  parseInventoryOrgId,
  userCanAccessInventoryOrganisation,
} from '../application/inventory-access.js';
import { isPlatformAdmin } from '../../../shared/middleware/org-access.js';
import { inventoryPresentationRepository as repo } from '../infrastructure/repositories/inventory-presentation.repository.js';

/**
 * Resolve the organisation scope of the current request.
 *
 * Precedence:
 *   1. The scope already validated by `requireOrgInventoryPermission` /
 *      `requireOrgInventoryAccess` for `/org/:orgId/inventory/*` (the route
 *      organisation is authoritative — never a stale `?orgId=` selector).
 *   2. `params.orgId` (the explicit organisation workspace route).
 *      It is validated with the organisation-clone-aware Inventory predicate, so an
 *      organisation staff role can operate even though the legacy admin resolver
 *      deliberately excludes role clones.
 *   3. `?orgId=` (legacy `/admin/*` contract) — treated as a request, never as
 *      authority: the actor must pass the organisation-access check. Without
 *      `orgId`, the scope is derived from the actor's membership records.
 *
 * Platform administrators have no implicit tenant (their access spans
 * organisations), so they must name one.
 */
async function resolveOrgId(request: FastifyRequest): Promise<number> {
  const userId = (request as any).userId;
  if (!userId) throw new AuthenticationError();

  // 1. Organisation workspace guard already resolved and authorised the scope.
  const scoped = (request as any).orgInventoryScope?.orgId;
  if (Number.isInteger(scoped) && scoped > 0) return scoped;

  // 2. `/org/:orgId/inventory/*` route parameter.
  const params = request.params as any;
  const paramOrgId = parseInventoryOrgId(params?.orgId);
  if (params?.orgId !== undefined && params?.orgId !== null && params?.orgId !== '') {
    if (paramOrgId === null) {
      throw new ValidationError('Invalid organisation id');
    }
    if (!(await userCanAccessInventoryOrganisation(userId, paramOrgId))) {
      throw new ForbiddenError('You do not have access to this organisation');
    }
    return paramOrgId;
  }

  // 3. Legacy `/admin/*` contract.
  const query = request.query as any;
  const rawQueryOrgId = query?.orgId;
  const requestedOrgId = parseInventoryOrgId(rawQueryOrgId);
  if (rawQueryOrgId !== undefined && rawQueryOrgId !== null && rawQueryOrgId !== '' && requestedOrgId === null) {
    throw new ValidationError('Invalid organisation id');
  }

  if (requestedOrgId !== null) {
    if (!(await repo.userCanAccessOrganisation(userId, requestedOrgId))) {
      throw new ForbiddenError('You do not have access to this organisation');
    }
    return requestedOrgId;
  }

  if (await isPlatformAdmin(userId)) {
    throw new ValidationError('organisationId is required for platform administrators');
  }

  const permitted = await repo.findPermittedOrganisations(userId);
  if (!permitted.length) throw new ForbiddenError('No organisation access');
  if (permitted.length > 1) {
    throw new ValidationError('organisationId is required when multiple organisations are accessible');
  }
  return permitted[0].id;
}

/**
 * GET /org/:orgId/inventory/access
 *
 * Effective Inventory capabilities for the route organisation. The guard has
 * already validated the organisation and attached the org-bound permission
 * set; this endpoint only normalises it into the UI capability list. An empty
 * list means "the organisation is valid but your role has no Inventory access"
 * — the frontend renders an explicit no-access surface.
 */
export async function getOrgInventoryAccessHandler(request: FastifyRequest, reply: FastifyReply) {
  const scope = (request as any).orgInventoryScope as
    | { orgId: number; isPlatformAdmin: boolean; permissions: string[] }
    | undefined;
  if (!scope) throw new ForbiddenError('Organisation inventory scope was not resolved');

  const permissions = scope.isPlatformAdmin
    ? [...INVENTORY_PERMISSION_KEYS]
    : expandInventoryPermissionKeys(scope.permissions);

  return reply.send({
    data: {
      orgId: scope.orgId,
      permissions,
      isPlatformAdmin: scope.isPlatformAdmin,
    },
  });
}

/** Safe pagination bounds shared by the admin Inventory list endpoints. */
function parsePagination(query: any, defaultLimit = 20, maxLimit = 100) {
  const page = Math.max(1, Number(query?.page) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number(query?.limit) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

/** MySQL INT UNSIGNED upper bound (ids, quantities). */
const MAX_UINT32 = 4294967295;
/** MySQL DECIMAL(14,2) upper bound for monetary values. */
const MAX_DECIMAL_14_2 = 999999999999.99;

/**
 * Strict integer parsing for ids/quantities. Rejects booleans, objects,
 * empty/whitespace strings, fractional values, NaN/Infinity and out-of-range
 * numbers before any database work happens.
 */
function parseIntField(raw: unknown, field: string, min: number, max: number): number {
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    throw new ValidationError(`${field} must be an integer`);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new ValidationError(`${field} must be an integer`);
    }
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new ValidationError(`${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

/** Strict monetary parsing for DECIMAL(14,2) columns (non-negative, finite). */
function parseUnitCost(raw: unknown, field: string): number {
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    throw new ValidationError(`${field} must be a non-negative number`);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+(\.\d+)?$/.test(trimmed)) {
      throw new ValidationError(`${field} must be a non-negative number`);
    }
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > MAX_DECIMAL_14_2) {
    throw new ValidationError(`${field} must be a non-negative number up to ${MAX_DECIMAL_14_2}`);
  }
  // Match the canonical DECIMAL(14,2) storage precision.
  return Math.round(value * 100) / 100;
}

interface ValidatedPurchaseOrderItem {
  variantId: number;
  quantity: number;
  unitCost: number;
  totalCost: number;
  totalCents: number;
}

/**
 * Validates every purchase-order line before any header/item mutation and
 * computes line totals in integer cents so floating-point drift cannot reach
 * the DECIMAL(14,2) columns.
 */
function validatePurchaseOrderItems(items: any[]): ValidatedPurchaseOrderItem[] {
  return (items ?? []).map((item: any, index: number) => {
    const variantId = parseIntField(item?.variantId, `items[${index}].variantId`, 1, MAX_UINT32);
    const quantity = parseIntField(item?.quantity, `items[${index}].quantity`, 1, MAX_UINT32);
    const unitCost = parseUnitCost(item?.unitCost, `items[${index}].unitCost`);
    const totalCents = Math.round(unitCost * 100) * quantity;
    if (!Number.isSafeInteger(totalCents) || totalCents / 100 > MAX_DECIMAL_14_2) {
      throw new ValidationError(`items[${index}] total exceeds the supported range`);
    }
    return { variantId, quantity, unitCost, totalCost: totalCents / 100, totalCents };
  });
}

/**
 * Normalise the purchase-order body once at the API boundary so the secured
 * business logic below only ever sees camelCase fields.
 */
function normalizePurchaseOrderBody(raw: any) {
  const body = raw ?? {};
  return {
    supplierId: body.supplierId ?? body.supplier_id,
    warehouseId: body.warehouseId ?? body.warehouse_id,
    notes: body.notes,
    items: Array.isArray(body.items)
      ? body.items.map((item: any) => ({
          variantId: item.variantId ?? item.variant_id,
          quantity: item.quantity,
          unitCost: item.unitCost ?? item.unit_cost,
        }))
      : [],
  };
}

// ── Stock levels & variant search (frontend contracts) ──

/**
 * GET /admin/inventory/organisations
 *
 * Returns exactly the organisations the Phase A resolver will authorise for
 * this actor, so the UI can never offer an organisation the backend rejects
 * and never omits a valid membership. Canonical policy (mirrors
 * `resolveOrgId` / the organisation-access check):
 *   • organisation owner
 *   • explicit `user_organisations` membership
 *   • active organisation role scope (`user_role_scopes`)
 *   • platform administrator → all active organisations
 * Role-clone organisations (`roles.organisation_id`) are intentionally NOT
 * part of the established organisation-access policy and are excluded.
 */
export async function listInventoryOrganisationsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  if (!userId) throw new AuthenticationError();

  if (await isPlatformAdmin(userId)) {
    const rows = await repo.listPlatformOrganisations();
    return reply.send({ data: rows, requiresExplicitSelection: true });
  }

  const orgs = await repo.findPermittedOrganisations(userId);
  return reply.send({
    data: orgs,
    requiresExplicitSelection: orgs.length > 1,
  });
}

/**
 * GET /admin/inventory/stock
 * Canonical stock is `product_variants.quantity`; products belong to the
 * organisation through `products.seller_id`.
 */
export async function listStockLevelsHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const pagination = parsePagination(query, 20, 100);
  const { rows, countRows } = await repo.listStockLevels(orgId, query, pagination);
  return reply.send({ data: rows, total: Number(countRows?.[0]?.total ?? 0), page: pagination.page, limit: pagination.limit });
}

/** GET /admin/inventory/variants/search?q= — capped at 20 rows. */
export async function searchInventoryVariantsHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const term = String(query.q ?? '').trim();
  if (term.length < 2) return reply.send({ data: [] });

  const rows = await repo.searchStockVariants(orgId, term);
  return reply.send({ data: rows });
}

/**
 * POST /admin/inventory/stock/adjust
 * Thin adapter over the Phase A-secured `adjustStockHandler`: the UI sends
 * `variant_id` / `new_quantity`, the secured handler expects the variant in the
 * path and `quantity` in the body. No second adjustment implementation exists.
 */
export async function adjustStockFromFrontendHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body as any) ?? {};
  const variantId = Number(body.variant_id ?? body.variantId);
  if (!Number.isInteger(variantId) || variantId <= 0) {
    throw new ValidationError('variant_id must be a positive integer');
  }
  const newQuantity = Number(body.new_quantity ?? body.newQuantity);
  if (!Number.isInteger(newQuantity) || newQuantity < 0) {
    throw new ValidationError('new_quantity must be a non-negative integer');
  }
  (request as any).params = { ...((request as any).params ?? {}), variantId: String(variantId) };
  (request as any).body = {
    quantity: newQuantity,
    reason: body.reason,
    warehouseId: body.warehouse_id ?? body.warehouseId,
  };
  return adjustStockHandler(request, reply);
}

/**
 * POST /admin/inventory/stock/transfer
 * Thin adapter over the Phase A-secured `createStockTransferHandler`.
 */
export async function createStockTransferFromFrontendHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body as any) ?? {};
  const variantId = parseIntField(body.variant_id ?? body.variantId, 'variant_id', 1, MAX_UINT32);
  const quantity = parseIntField(body.quantity, 'quantity', 1, MAX_UINT32);
  const fromWarehouseId = parseIntField(
    body.from_warehouse_id ?? body.fromWarehouseId,
    'from_warehouse_id',
    1,
    MAX_UINT32,
  );
  const toWarehouseId = parseIntField(
    body.to_warehouse_id ?? body.toWarehouseId,
    'to_warehouse_id',
    1,
    MAX_UINT32,
  );
  if (fromWarehouseId === toWarehouseId) {
    throw new ValidationError('from_warehouse_id and to_warehouse_id must differ');
  }

  (request as any).body = {
    variantId,
    quantity,
    fromWarehouseId,
    toWarehouseId,
  };
  return createStockTransferHandler(request, reply);
}

// ── Warehouses ──
export async function listWarehousesHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const pagination = parsePagination(query, 20, 500);
  const { rows, countRows } = await repo.listWarehouses(orgId, query, pagination);
  return reply.send({ data: rows, total: Number(countRows[0]?.total ?? 0), page: pagination.page, limit: pagination.limit });
}

export async function createWarehouseHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const body = request.body as any;
  const id = await repo.createWarehouse(orgId, body);
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'WAREHOUSE.CREATE',
    entityType: 'warehouse',
    entityId: id,
    afterState: { name: body.name, organisationId: orgId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.status(201).send({ id });
}

export async function updateWarehouseHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const body = request.body as any;

  // Partial updates are supported so the UI's archive action (status only)
  // keeps working. Status semantics are unchanged.
  if (body.name === undefined && body.location === undefined && body.status === undefined) {
    throw new ValidationError('No warehouse fields to update');
  }
  const affectedRows = await repo.updateWarehouse(Number(id), orgId, body);
  if (!affectedRows) return reply.status(404).send({ error: 'Warehouse not found' });
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'WAREHOUSE.UPDATE',
    entityType: 'warehouse',
    entityId: Number(id),
    afterState: { name: body.name, status: body.status },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

export async function deleteWarehouseHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const affectedRows = await repo.deleteWarehouse(Number(id), orgId);
  if (!affectedRows) return reply.status(404).send({ error: 'Warehouse not found' });
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'WAREHOUSE.DELETE',
    entityType: 'warehouse',
    entityId: Number(id),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.status(204).send();
}

// ── Suppliers ──
export async function listSuppliersHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const pagination = parsePagination(query, 20, 500);
  const { rows, countRows } = await repo.listSuppliers(orgId, query, pagination);
  return reply.send({ data: rows, total: Number(countRows[0]?.total ?? 0), page: pagination.page, limit: pagination.limit });
}

/** Accept both the UI's snake_case payload and the legacy camelCase payload. */
function normalizeSupplierBody(raw: any) {
  const body = raw ?? {};
  return {
    name: body.name,
    contactName: body.contact_person ?? body.contactName ?? null,
    email: body.email ?? null,
    phone: body.phone ?? null,
    paymentTerms: body.payment_terms ?? body.paymentTerms ?? null,
    leadTimeDays: body.lead_time_days ?? body.leadTimeDays ?? 0,
    status: body.status ?? 'active',
  };
}

export async function createSupplierHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const body = normalizeSupplierBody(request.body);
  const id = await repo.createSupplier(orgId, body);
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'SUPPLIER.CREATE',
    entityType: 'supplier',
    entityId: id,
    afterState: { name: body.name, organisationId: orgId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.status(201).send({ id });
}

export async function updateSupplierHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const body = normalizeSupplierBody(request.body);
  const affectedRows = await repo.updateSupplier(Number(id), orgId, body);
  if (!affectedRows) return reply.status(404).send({ error: 'Supplier not found' });
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'SUPPLIER.UPDATE',
    entityType: 'supplier',
    entityId: Number(id),
    afterState: { name: body.name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

export async function deleteSupplierHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const affectedRows = await repo.deleteSupplier(Number(id), orgId);
  if (!affectedRows) return reply.status(404).send({ error: 'Supplier not found' });
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'SUPPLIER.DELETE',
    entityType: 'supplier',
    entityId: Number(id),
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.status(204).send();
}

// ── Purchase Orders ──
export async function listPurchaseOrdersHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const pagination = parsePagination(query, 20, 100);
  const { rows, countRows } = await repo.listPurchaseOrders(orgId, query, pagination);
  return reply.send({ data: rows, total: Number(countRows[0]?.total ?? 0), page: pagination.page, limit: pagination.limit });
}

export async function createPurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const body = normalizePurchaseOrderBody(request.body);
  const items = validatePurchaseOrderItems(body.items);
  const userId = (request as any).userId;
  const { poId, totalCost } = await repo.createPurchaseOrder(orgId, userId, body, items);
  recordAudit({
    actorId: userId ?? null,
    action: 'PURCHASE_ORDER.CREATE',
    entityType: 'purchase_order',
    entityId: poId,
    afterState: { supplierId: body.supplierId, totalCost },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.status(201).send({ id: poId });
}

export async function getPurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const poRows = await repo.getPurchaseOrder(Number(id), orgId);
  if (!poRows.length) return reply.status(404).send({ error: 'Purchase order not found' });
  const items = await repo.getPurchaseOrderItems(Number(id));
  return reply.send({ ...poRows[0], items, data: { ...poRows[0], items } });
}

export async function updatePurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const body = normalizePurchaseOrderBody(request.body);
  const items = validatePurchaseOrderItems(body.items);
  const outcome = await repo.updatePurchaseOrder(Number(id), orgId, body, items);
  if (outcome.outcome === 'not_found') return reply.status(404).send({ error: 'Purchase order not found' });
  if (outcome.outcome === 'invalid_status') return reply.status(400).send({ error: 'Can only update draft orders' });
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'PURCHASE_ORDER.UPDATE',
    entityType: 'purchase_order',
    entityId: Number(id),
    afterState: { supplierId: body.supplierId, totalCost: outcome.totalCost },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

async function transitionPurchaseOrder(poId: number, orgId: number, newStatus: string): Promise<boolean> {
  const rows = await repo.findPurchaseOrderStatus(poId, orgId);
  if (!rows.length) return false;
  const transitions: Record<string, string[]> = {
    draft: ['submitted'],
    submitted: ['approved', 'cancelled'],
    approved: ['received', 'cancelled'],
    received: [],
    cancelled: [],
  };
  const current = rows[0].status;
  if (!transitions[current]?.includes(newStatus)) {
    throw new Error(`Cannot transition from ${current} to ${newStatus}`);
  }
  await repo.setPurchaseOrderStatus(poId, newStatus);
  return true;
}

export async function submitPurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  try {
    const found = await transitionPurchaseOrder(Number(id), orgId, 'submitted');
    if (!found) return reply.status(404).send({ error: 'Purchase order not found' });
  } catch (e: any) {
    return reply.status(400).send({ error: e.message });
  }
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'PURCHASE_ORDER.SUBMIT',
    entityType: 'purchase_order',
    entityId: Number(id),
    afterState: { status: 'submitted' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

export async function approvePurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  try {
    const found = await transitionPurchaseOrder(Number(id), orgId, 'approved');
    if (!found) return reply.status(404).send({ error: 'Purchase order not found' });
  } catch (e: any) {
    return reply.status(400).send({ error: e.message });
  }
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'PURCHASE_ORDER.APPROVE',
    entityType: 'purchase_order',
    entityId: Number(id),
    afterState: { status: 'approved' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

export async function receivePurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  const outcome = await repo.receivePurchaseOrder(Number(id), orgId, (request as any).userId);
  if (outcome.outcome === 'not_found') return reply.status(404).send({ error: 'Purchase order not found' });
  if (outcome.outcome === 'not_approved') return reply.status(400).send({ error: 'Purchase order must be approved before receiving' });
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'PURCHASE_ORDER.RECEIVE',
    entityType: 'purchase_order',
    entityId: Number(id),
    afterState: { status: 'received' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

export async function cancelPurchaseOrderHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const orgId = await resolveOrgId(request);
  try {
    const found = await transitionPurchaseOrder(Number(id), orgId, 'cancelled');
    if (!found) return reply.status(404).send({ error: 'Purchase order not found' });
  } catch (e: any) {
    return reply.status(400).send({ error: e.message });
  }
  recordAudit({
    actorId: (request as any).userId ?? null,
    action: 'PURCHASE_ORDER.CANCEL',
    entityType: 'purchase_order',
    entityId: Number(id),
    afterState: { status: 'cancelled' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

/**
 * Frontend-compatible status endpoint: maps a requested status onto the
 * existing guarded transition handlers. No new transitions are introduced —
 * unsupported targets are rejected before any state change.
 */
const PURCHASE_ORDER_STATUS_ACTIONS: Record<
  string,
  (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>
> = {
  submitted: submitPurchaseOrderHandler,
  approved: approvePurchaseOrderHandler,
  received: receivePurchaseOrderHandler,
  cancelled: cancelPurchaseOrderHandler,
};

export async function updatePurchaseOrderStatusHandler(request: FastifyRequest, reply: FastifyReply) {
  const status = (request.body as any)?.status;
  if (typeof status !== 'string' || !PURCHASE_ORDER_STATUS_ACTIONS[status]) {
    throw new ValidationError(`Unsupported purchase order status '${String(status ?? '')}'`);
  }
  return PURCHASE_ORDER_STATUS_ACTIONS[status](request, reply);
}

// ── Stock Transfers ──
export async function createStockTransferHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const orgId = await resolveOrgId(request);

  // R1: the complete transfer shape is validated before any transaction or
  // stock mutation. A missing source warehouse can never reach the deduction
  // step, so completion can no longer inflate stock.
  const variantId = parseIntField(body?.variantId, 'variantId', 1, MAX_UINT32);
  const qty = parseIntField(body?.quantity, 'quantity', 1, MAX_UINT32);
  const fromWhId = parseIntField(body?.fromWarehouseId, 'fromWarehouseId', 1, MAX_UINT32);
  const toWhId = parseIntField(body?.toWarehouseId, 'toWarehouseId', 1, MAX_UINT32);
  if (fromWhId === toWhId) {
    throw new ValidationError('Source and destination warehouses must differ');
  }

  const outcome = await repo.createStockTransfer(orgId, userId, variantId, qty, fromWhId, toWhId);
  if (outcome.outcome === 'insufficient_stock') {
    return reply.status(400).send({ error: 'Insufficient stock' });
  }
  recordAudit({
    actorId: userId ?? null,
    action: 'STOCK_TRANSFER.CREATE',
    entityType: 'stock_transfer',
    entityId: outcome.transferId,
    afterState: { variantId, quantity: qty, fromWarehouseId: fromWhId, toWarehouseId: toWhId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.status(201).send({ id: outcome.transferId });
}

export async function listStockTransfersHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const rows = await repo.listStockTransfers(orgId, query.status);
  return reply.send({ data: rows });
}

export async function completeStockTransferHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const orgId = await resolveOrgId(request);
  await repo.completeStockTransfer(Number(id), orgId, userId);
  recordAudit({
    actorId: userId ?? null,
    action: 'STOCK_TRANSFER.COMPLETE',
    entityType: 'stock_transfer',
    entityId: Number(id),
    afterState: { status: 'completed' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true });
}

/**
 * POST /admin/stock-transfers/:id/cancel
 *
 * Cancels a pending transfer and restores exactly the quantity deducted at
 * creation. The transfer row is locked `FOR UPDATE`, which serialises this
 * operation against completion (also locked), so concurrent attempts cannot
 * double-restore. The actual deduction is taken from the creation-time
 * `inventory_logs` row, which also covers legacy transfers whose source
 * warehouse was later deleted (`from_warehouse_id` set to NULL).
 *
 * The existing schema supports the transition (status enum includes
 * 'cancelled'); no cancellation timestamp column exists, so the time/reason
 * live in the inventory log + audit trail.
 */
export async function cancelStockTransferHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const orgId = await resolveOrgId(request);
  const transferId = parseIntField(id, 'id', 1, MAX_UINT32);
  const restoredQuantity = await repo.cancelStockTransfer(transferId, orgId, userId);
  recordAudit({
    actorId: userId ?? null,
    action: 'STOCK_TRANSFER.CANCEL',
    entityType: 'stock_transfer',
    entityId: transferId,
    afterState: { status: 'cancelled', restoredQuantity },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true, restored: restoredQuantity > 0, restoredQuantity });
}

// ── Stock Adjustment ──
export async function adjustStockHandler(request: FastifyRequest, reply: FastifyReply) {
  const { variantId } = request.params as any;
  const body = (request.body as any) ?? {};
  const userId = (request as any).userId;
  const orgId = await resolveOrgId(request);

  // R7: strict validation before any connection/transaction. The legacy PUT
  // contract and the frontend POST adapter share this single implementation.
  const variantIdNum = parseIntField(variantId, 'variantId', 1, MAX_UINT32);
  const newQuantity = parseIntField(body.quantity, 'quantity', 0, MAX_UINT32);
  const rawWarehouseId = body.warehouseId;
  const warehouseId = rawWarehouseId === undefined || rawWarehouseId === null || rawWarehouseId === ''
    ? null
    : parseIntField(rawWarehouseId, 'warehouseId', 1, MAX_UINT32);

  const stockBefore = await repo.adjustStock(
    variantIdNum, newQuantity, warehouseId, orgId, userId, body.reason,
  );
  recordAudit({
    actorId: userId ?? null,
    action: 'STOCK.ADJUST',
    entityType: 'product_variant',
    entityId: variantIdNum,
    afterState: { quantityBefore: stockBefore, quantityAfter: newQuantity, reason: body.reason },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ success: true, stockBefore, stockAfter: newQuantity });
}

// ── Inventory Logs ──
export async function getInventoryLogsHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = await resolveOrgId(request);
  const query = request.query as any;
  const pagination = parsePagination(query, 20, 100);
  const { rows, countRows } = await repo.listInventoryLogs(orgId, query, pagination);
  return reply.send({ data: rows, total: Number(countRows[0]?.total ?? 0), page: pagination.page, limit: pagination.limit });
}
