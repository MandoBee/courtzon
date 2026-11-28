import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { CANCELLABLE_BOOKING_STATUSES } from '../../../booking/domain/booking-constants.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface PlanRateRow {
  entity: string;
  rate: number;
  type: string;
}

export interface PlanFeatureInsert {
  planId: number;
  featureId: number;
  value: string;
}

export interface PlanUpdatePatch {
  planName?: string;
  priceMonthly?: number | null;
  priceYearly?: number | null;
  isUnlimited?: boolean;
  durationMonths?: number;
  applicableOrgTypes?: number[];
  isInternal?: boolean;
  sortOrder?: number;
}

export interface PaymentMethodUpdatePatch {
  slug?: string;
  name?: string;
  icon?: string;
  description?: string;
  processingFeePct?: number;
  processingFeeFixed?: number;
  isActive?: boolean;
  sortOrder?: number;
  requiresApproval?: boolean;
}

export interface GatewayConfigUpdatePatch {
  paymentMethodId?: number;
  gatewayProvider?: string;
  isActive?: boolean;
  config?: Record<string, unknown>;
}

/**
 * Business-data repository for the organisation administration surface.
 * Owns every SQL statement previously issued by OrganisationService:
 * sports deletion, cascaded org/branch/resource retirement, plan management,
 * subscription administration and gateway/payment-method configuration.
 */
export const organisationAdminRepository = {
  async findPlanFeatures(planIds: number[]): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT spf.plan_id, sf.feature_key, sf.label, sf.value_type, spf.value, sf.unit, sf.sort_order
       FROM subscription_plan_features spf
       JOIN subscription_features sf ON sf.id = spf.feature_id
       WHERE spf.plan_id IN (${planIds.map(() => '?').join(',')})
       ORDER BY sf.sort_order ASC`,
      planIds,
    );
    return rows;
  },

  // ── Sports ───────────────────────────────────────────────────
  async deleteSport(conn: Executor, id: number): Promise<void> {
    await conn.execute(
      `UPDATE sport_positions SET deleted_at = NOW(), is_active = 0 WHERE sport_id = ? AND deleted_at IS NULL`,
      [id],
    );
    await conn.execute(
      `UPDATE resources SET sport_id = NULL WHERE sport_id = ? AND deleted_at IS NULL`,
      [id],
    );
    await conn.execute(
      `UPDATE products SET sport_id = NULL WHERE sport_id = ? AND deleted_at IS NULL`,
      [id],
    );
    await conn.execute(
      `UPDATE sports SET is_active = 0 WHERE id = ? AND deleted_at IS NULL`,
      [id],
    );
    await conn.execute(
      'UPDATE sports SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL',
      [id],
    );
  },

  // ── Cancellable booking lookup (delete cascades) ─────────────
  async findCancellableBookingIds(
    conn: Executor,
    scope: 'organisation' | 'branch' | 'resource',
    id: number,
  ): Promise<RowData> {
    const column = scope === 'organisation' ? 'organisation_id' : scope === 'branch' ? 'branch_id' : 'resource_id';
    const [rows] = await conn.execute<RowData>(
      `SELECT id FROM bookings WHERE ${column} = ? AND booking_status IN (${CANCELLABLE_BOOKING_STATUSES.map(() => '?').join(',')})`,
      [id, ...CANCELLABLE_BOOKING_STATUSES],
    );
    return rows;
  },

  // ── Organisation / branch / resource retirement ──────────────
  async cascadeDeleteOrganisation(conn: Executor, orgId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'cancelled', auto_renew = 0, updated_at = NOW()
       WHERE organisation_id = ? AND subscription_status IN ('active', 'pending', 'suspended')`,
      [orgId],
    );
    await conn.execute(
      `UPDATE organisation_upgrade_requests SET status = 'rejected',
       notes = CONCAT(COALESCE(notes, ''), ' | Organisation deleted'),
       approved_at = COALESCE(approved_at, NOW())
       WHERE organisation_id = ? AND status = 'pending'`,
      [orgId],
    );
    await conn.execute(
      `UPDATE coach_org_agreements SET status = 'rejected', is_active = 0
       WHERE organisation_id = ? AND status = 'pending'`,
      [orgId],
    );
    await conn.execute(
      `UPDATE resources r INNER JOIN branches b ON b.id = r.branch_id
       SET r.deleted_at = NOW(), r.is_active = 0
       WHERE b.organisation_id = ? AND r.deleted_at IS NULL`,
      [orgId],
    );
    await conn.execute(
      `UPDATE branches SET deleted_at = NOW(), is_active = 0 WHERE organisation_id = ? AND deleted_at IS NULL`,
      [orgId],
    );
    await conn.execute(
      `UPDATE products SET deleted_at = NOW(), is_active = 0 WHERE seller_id = ? AND deleted_at IS NULL`,
      [orgId],
    );
    await conn.execute(
      `UPDATE tournaments SET deleted_at = NOW(), status = 'cancelled' WHERE organisation_id = ? AND deleted_at IS NULL`,
      [orgId],
    );
    await conn.execute(
      `UPDATE academies SET deleted_at = NOW(), is_active = 0 WHERE organisation_id = ? AND deleted_at IS NULL`,
      [orgId],
    );
    await conn.execute(
      `UPDATE organisations SET is_active = 0, is_verified = 0 WHERE id = ? AND deleted_at IS NULL`,
      [orgId],
    );
  },

  async softDeleteOrganisation(conn: Executor, orgId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisations SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL`,
      [orgId],
    );
  },

  async rejectPendingBranchAccess(conn: Executor, branchId: number): Promise<void> {
    await conn.execute(
      `UPDATE branch_player_access SET status = 'rejected', review_note = 'Branch deleted'
       WHERE branch_id = ? AND status = 'pending'`,
      [branchId],
    );
  },

  async softDeleteBranchResources(conn: Executor, branchId: number): Promise<void> {
    await conn.execute(
      `UPDATE resources SET deleted_at = NOW(), is_active = 0 WHERE branch_id = ? AND deleted_at IS NULL`,
      [branchId],
    );
  },

  async softDeleteBranch(conn: Executor, branchId: number): Promise<void> {
    await conn.execute(
      'UPDATE branches SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL',
      [branchId],
    );
  },

  async deactivateResource(conn: Executor, resourceId: number): Promise<void> {
    await conn.execute(
      `UPDATE resources SET is_active = 0 WHERE id = ? AND deleted_at IS NULL`,
      [resourceId],
    );
  },

  async softDeleteResource(conn: Executor, resourceId: number): Promise<void> {
    await conn.execute(
      'UPDATE resources SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL',
      [resourceId],
    );
  },

  // ── Plan limit lookups ───────────────────────────────────────
  async findBranchOrganisation(branchId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT organisation_id FROM branches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [branchId],
    );
    return rows;
  },

  async countOrganisationResources(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM resources r JOIN branches b ON b.id = r.branch_id WHERE b.organisation_id = ? AND r.deleted_at IS NULL',
      [orgId],
    );
    return rows;
  },

  // ── Subscription plans ───────────────────────────────────────
  async listAllPlanRows(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT sp.*, spr.applicable_entity, spr.amount as commission_rate, spr.rate_type
       FROM subscription_plans sp
       LEFT JOIN subscription_plan_rates spr ON spr.plan_id = sp.id
       ORDER BY sp.sort_order ASC, sp.is_active DESC, COALESCE(sp.price_monthly, sp.price_yearly, 0) ASC`,
    );
    return rows;
  },

  async findPlanRows(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT sp.*, spr.applicable_entity, spr.amount as commission_rate, spr.rate_type
       FROM subscription_plans sp
       LEFT JOIN subscription_plan_rates spr ON spr.plan_id = sp.id
       WHERE sp.id = ?`,
      [id],
    );
    return rows;
  },

  async listPublicPlanRows(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT sp.*, spr.applicable_entity, spr.amount as commission_rate, spr.rate_type
       FROM subscription_plans sp
       LEFT JOIN subscription_plan_rates spr ON spr.plan_id = sp.id
       WHERE sp.is_active = TRUE AND sp.is_internal = FALSE
       ORDER BY sp.sort_order ASC, COALESCE(sp.price_monthly, sp.price_yearly, 0) ASC`,
    );
    return rows;
  },

  async insertPlanRow(
    conn: Executor,
    values: [string, number | null, number | null, number, number | null, string | null, number, number],
  ): Promise<number> {
    const [result] = await conn.execute<mysql.ResultSetHeader & RowData>(
      `INSERT INTO subscription_plans (plan_name, price_monthly, price_yearly, is_unlimited, duration_months, applicable_org_types, is_internal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      values,
    );
    return (result as any).insertId;
  },

  async insertPlanRates(conn: Executor, values: unknown[][]): Promise<void> {
    await conn.query(
      `INSERT INTO subscription_plan_rates (plan_id, applicable_entity, rate_type, amount) VALUES ?`,
      [values],
    );
  },

  async findFeatureIdsByKeys(conn: Executor, featureKeys: string[]): Promise<RowData> {
    const [rows] = await conn.query<RowData>(
      `SELECT id, feature_key FROM subscription_features WHERE feature_key IN (${featureKeys.map(() => '?').join(',')})`,
      featureKeys,
    );
    return rows;
  },

  async insertPlanFeatures(conn: Executor, values: unknown[][]): Promise<void> {
    await conn.query(
      `INSERT INTO subscription_plan_features (plan_id, feature_id, value) VALUES ?`,
      [values],
    );
  },

  async findPlanId(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT id FROM subscription_plans WHERE id = ?', [id]);
    return rows;
  },

  async findTogglePlan(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT id, is_active FROM subscription_plans WHERE id = ?', [id]);
    return rows;
  },

  async updatePlanRow(conn: Executor, id: number, patch: PlanUpdatePatch): Promise<void> {
    const fields: string[] = [];
    const params: any[] = [];
    if (patch.planName !== undefined) { fields.push('plan_name = ?'); params.push(patch.planName); }
    if (patch.priceMonthly !== undefined) { fields.push('price_monthly = ?'); params.push(patch.priceMonthly); }
    if (patch.priceYearly !== undefined) { fields.push('price_yearly = ?'); params.push(patch.priceYearly); }
    if (patch.isUnlimited !== undefined) {
      fields.push('is_unlimited = ?');
      params.push(patch.isUnlimited ? 1 : 0);
      if (patch.isUnlimited) {
        fields.push('price_monthly = ?', 'price_yearly = ?', 'duration_months = ?');
        params.push(0, null, null);
      }
    }
    if (patch.durationMonths !== undefined && !patch.isUnlimited) {
      fields.push('duration_months = ?');
      params.push(patch.durationMonths);
    }
    if (patch.applicableOrgTypes !== undefined) {
      fields.push('applicable_org_types = ?');
      params.push(patch.applicableOrgTypes.length ? JSON.stringify(patch.applicableOrgTypes.filter(t => t != null)) : null);
    }
    if (patch.isInternal !== undefined) { fields.push('is_internal = ?'); params.push(patch.isInternal ? 1 : 0); }
    if (patch.sortOrder !== undefined) { fields.push('sort_order = ?'); params.push(patch.sortOrder); }
    if (!fields.length) return;
    params.push(id);
    await conn.execute(`UPDATE subscription_plans SET ${fields.join(', ')} WHERE id = ?`, params);
  },

  async deletePlanRates(conn: Executor, planId: number): Promise<void> {
    await conn.execute('DELETE FROM subscription_plan_rates WHERE plan_id = ?', [planId]);
  },

  async deletePlanFeatures(conn: Executor, planId: number): Promise<void> {
    await conn.execute('DELETE FROM subscription_plan_features WHERE plan_id = ?', [planId]);
  },

  async cancelPlanSubscriptions(conn: Executor, planId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'cancelled', auto_renew = 0, updated_at = NOW()
       WHERE plan_id = ? AND subscription_status IN ('active', 'pending', 'suspended')`,
      [planId],
    );
  },

  async deletePlan(conn: Executor, planId: number): Promise<void> {
    await conn.execute('DELETE FROM subscription_plans WHERE id = ?', [planId]);
  },

  async togglePlan(id: number, newActive: number): Promise<void> {
    const pool = getPool();
    await pool.execute('UPDATE subscription_plans SET is_active = ? WHERE id = ?', [newActive, id]);
  },

  // ── Subscription plan features / payment configuration ───────
  async listSubscriptionFeatureRows(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, feature_key, label, value_type, unit, sort_order FROM subscription_features ORDER BY sort_order ASC',
    );
    return rows;
  },

  async listPaymentMethodRows(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM payment_methods ORDER BY sort_order',
    );
    return rows;
  },

  async insertPaymentMethod(values: any[]): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO payment_methods (slug, name, icon, description, processing_fee_pct, processing_fee_fixed, requires_approval, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      values,
    );
    return (result as any).insertId;
  },

  async updatePaymentMethod(id: number, patch: PaymentMethodUpdatePatch): Promise<void> {
    const pool = getPool();
    const fields: string[] = [];
    const values: any[] = [];
    if (patch.requiresApproval !== undefined) { fields.push('requires_approval = ?'); values.push(patch.requiresApproval ? 1 : 0); }
    const map: Record<string, string> = { slug: 'slug', name: 'name', icon: 'icon', description: 'description', processingFeePct: 'processing_fee_pct', processingFeeFixed: 'processing_fee_fixed', isActive: 'is_active', sortOrder: 'sort_order' };
    for (const [key, col] of Object.entries(map)) {
      const value = (patch as any)[key];
      if (value !== undefined) { fields.push(`${col} = ?`); values.push(value); }
    }
    if (!fields.length) return;
    values.push(id);
    await pool.execute(`UPDATE payment_methods SET ${fields.join(', ')} WHERE id = ?`, values);
  },

  async deletePaymentMethod(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM payment_methods WHERE id = ?', [id]);
  },

  async listGatewayConfigRows(): Promise<RowData> {
    const pool = getPool();
    const sql = `SELECT pgc.*, pm.name as payment_method_name, pm.slug as payment_method_slug
               FROM payment_gateway_config pgc
               LEFT JOIN payment_methods pm ON pm.id = pgc.payment_method_id
               ORDER BY pgc.payment_method_id`;
    const [rows] = await pool.execute<RowData>(sql);
    return rows;
  },

  async insertGatewayConfig(values: any[]): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute(
      `INSERT INTO payment_gateway_config (payment_method_id, gateway_provider, is_active, config)
       VALUES (?, ?, ?, ?)`,
      values,
    );
    return (result as any).insertId;
  },

  async updateGatewayConfig(id: number, patch: GatewayConfigUpdatePatch): Promise<void> {
    const pool = getPool();
    const fields: string[] = [];
    const values: any[] = [];
    if (patch.paymentMethodId !== undefined) { fields.push('payment_method_id = ?'); values.push(patch.paymentMethodId); }
    if (patch.gatewayProvider !== undefined) { fields.push('gateway_provider = ?'); values.push(patch.gatewayProvider); }
    if (patch.isActive !== undefined) { fields.push('is_active = ?'); values.push(patch.isActive ? 1 : 0); }
    if (patch.config !== undefined) { fields.push('config = ?'); values.push(JSON.stringify(patch.config)); }
    if (!fields.length) return;
    values.push(id);
    await pool.execute(`UPDATE payment_gateway_config SET ${fields.join(', ')} WHERE id = ?`, values);
  },

  async deleteGatewayConfig(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM payment_gateway_config WHERE id = ?', [id]);
  },

  // ── Subscription administration ──────────────────────────────
  async getSubscriptionRequestStatsRows(): Promise<{ stats: any[]; active: any[]; expiring: any[] }> {
    const pool = getPool();
    const [stats] = await pool.execute<any[]>(
      `SELECT
         COUNT(*) as total,
         SUM(status = 'pending') as pending_count,
         SUM(status = 'approved') as approved_count,
         SUM(status = 'rejected') as rejected_count,
         SUM(status = 'cancelled') as cancelled_count,
         SUM(status = 'approved' AND DATE(approved_at) = CURDATE()) as approved_today,
         SUM(status = 'rejected' AND DATE(approved_at) = CURDATE()) as rejected_today,
         ROUND(AVG(CASE WHEN status = 'approved' THEN TIMESTAMPDIFF(HOUR, created_at, approved_at) END), 1) as avg_approval_hours
       FROM organisation_upgrade_requests`,
    );
    const [active] = await pool.execute<any[]>(
      `SELECT COUNT(*) as active_subs FROM organisation_subscriptions
       WHERE subscription_status = 'active' AND (end_date IS NULL OR end_date >= CURDATE())`,
    );
    const [expiring] = await pool.execute<any[]>(
      `SELECT COUNT(*) as expiring FROM organisation_subscriptions
       WHERE subscription_status = 'active' AND end_date IS NOT NULL AND end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)`,
    );
    return { stats, active, expiring };
  },

  async findPlanForAssignment(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT id, is_unlimited, price_monthly, price_yearly, plan_name FROM subscription_plans WHERE id = ? AND is_active = TRUE',
      [planId],
    );
    return rows;
  },

  async findPlanFeatureRowsForSnapshot(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT sf.feature_key, sf.label, spf.value, sf.value_type
       FROM subscription_plan_features spf
       JOIN subscription_features sf ON sf.id = spf.feature_id
       WHERE spf.plan_id = ?`, [planId],
    );
    return rows;
  },

  async findPlanRateRowsForSnapshot(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT applicable_entity, amount, rate_type FROM subscription_plan_rates WHERE plan_id = ?', [planId],
    );
    return rows;
  },

  async findActiveOrSuspendedSubscription(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT s.id, s.plan_id, s.billing_cycle, s.plan_snapshot, s.subscription_status, o.owner_id
       FROM organisation_subscriptions s
       JOIN organisations o ON o.id = s.organisation_id
       WHERE s.organisation_id = ? AND s.subscription_status IN ('active', 'suspended')
       ORDER BY s.created_at DESC LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async suspendSubscription(conn: Executor, subscriptionId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'suspended', updated_at = NOW() WHERE id = ?`,
      [subscriptionId],
    );
  },

  async findPendingSubscription(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT os.id, os.billing_cycle, os.plan_id, sp.is_unlimited, sp.plan_name
       FROM organisation_subscriptions os
       JOIN subscription_plans sp ON sp.id = os.plan_id
       WHERE os.organisation_id = ? AND os.subscription_status = 'pending'
       ORDER BY os.created_at DESC LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async countOtherSubscriptions(orgId: number, subscriptionId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM organisation_subscriptions WHERE organisation_id = ? AND id != ?',
      [orgId, subscriptionId],
    );
    return rows;
  },
};
