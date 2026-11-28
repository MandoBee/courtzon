import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/**
 * Business-data repository for canonical subscription activation. All SQL that
 * locks, reads or writes subscription/request state lives here; business gates,
 * cache invalidation, accounting delegation, events and audit stay in the
 * application service.
 */
export const subscriptionActivationRepository = {
  async findPlanPeriod(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT is_unlimited, duration_months FROM subscription_plans WHERE id = ?',
      [planId],
    );
    return rows;
  },

  async findCurrentWritableSubscription(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id, start_date, end_date FROM organisation_subscriptions
       WHERE organisation_id = ? AND subscription_status IN ('pending', 'suspended', 'active')
         AND (start_date IS NULL OR start_date <= CURDATE())
       ORDER BY created_at DESC LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async findFutureRenewal(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id FROM organisation_subscriptions
       WHERE organisation_id = ? AND start_date > CURDATE()
         AND subscription_status IN ('pending', 'active')
       LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async findRenewalAnchor(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT MAX(end_date) AS prev_end FROM organisation_subscriptions
       WHERE organisation_id = ? AND end_date IS NOT NULL AND subscription_status <> 'cancelled'`,
      [orgId],
    );
    return rows;
  },

  async insertRenewalSubscription(
    conn: Executor,
    values: [number, number, string, string, string, string | null, string],
  ): Promise<number> {
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO organisation_subscriptions
        (organisation_id, plan_id, billing_cycle, subscription_status, start_date, end_date, plan_snapshot, auto_renew)
       VALUES (?, ?, ?, ?, ?, ?, ?, FALSE)`,
      values,
    );
    return (result as any).insertId;
  },

  async closeSupersededSubscriptions(conn: Executor, orgId: number, newId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'expired', updated_at = NOW()
       WHERE organisation_id = ? AND id <> ?
         AND subscription_status IN ('active', 'suspended', 'pending')`,
      [orgId, newId],
    );
  },

  async updateExistingSubscription(
    conn: Executor,
    values: [number, string, string, string | null, string, number],
  ): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions
       SET plan_id = ?, billing_cycle = ?, subscription_status = 'active',
           start_date = ?, end_date = ?, plan_snapshot = ?, auto_renew = FALSE, updated_at = NOW()
       WHERE id = ?`,
      values,
    );
  },

  async insertActiveSubscription(
    conn: Executor,
    values: [number, number, string, string, string | null, string],
  ): Promise<number> {
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO organisation_subscriptions (organisation_id, plan_id, billing_cycle, subscription_status, start_date, end_date, plan_snapshot, auto_renew)
       VALUES (?, ?, ?, 'active', ?, ?, ?, FALSE)`,
      values,
    );
    return (result as any).insertId;
  },

  async findPlanSnapshotRows(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT sp.*, GROUP_CONCAT(DISTINCT JSON_OBJECT('feature_key', sf.feature_key, 'label', sf.label, 'value', spf.value, 'value_type', sf.value_type) SEPARATOR '||') as _features
       FROM subscription_plans sp
       LEFT JOIN subscription_plan_features spf ON spf.plan_id = sp.id
       LEFT JOIN subscription_features sf ON sf.id = spf.feature_id
       WHERE sp.id = ?
       GROUP BY sp.id`,
      [planId],
    );
    return rows;
  },

  async findPlanRatesForSnapshot(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT applicable_entity, amount, rate_type FROM subscription_plan_rates WHERE plan_id = ?',
      [planId],
    );
    return rows;
  },

  async findPlanPricing(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT is_unlimited, price_monthly, price_yearly FROM subscription_plans WHERE id = ?',
      [planId],
    );
    return rows;
  },

  async findSubscriptionPayment(conn: Executor, requestId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id, payment_status FROM payment_transactions
       WHERE reference_type = 'subscription' AND reference_id = ?
       ORDER BY id DESC LIMIT 1`,
      [requestId],
    );
    return rows;
  },

  async findPlanPricesForAmount(executor: Executor, planId: number): Promise<RowData> {
    const [rows] = await executor.execute<RowData>(
      'SELECT price_monthly, price_yearly FROM subscription_plans WHERE id = ?',
      [planId],
    );
    return rows;
  },

  async lockUpgradeRequest(conn: Executor, requestId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT * FROM organisation_upgrade_requests WHERE id = ? FOR UPDATE',
      [requestId],
    );
    return rows;
  },

  async lockOrganisation(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT id, name, owner_id, is_verified, is_active, deleted_at FROM organisations WHERE id = ? FOR UPDATE',
      [orgId],
    );
    return rows;
  },

  async findActivePlan(conn: Executor, planId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT id, is_active FROM subscription_plans WHERE id = ?',
      [planId],
    );
    return rows;
  },

  async findOtherPendingRequest(conn: Executor, orgId: number, requestId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id FROM organisation_upgrade_requests
       WHERE organisation_id = ? AND status = 'pending' AND id != ? LIMIT 1`,
      [orgId, requestId],
    );
    return rows;
  },

  async findLatestSubscription(conn: Executor, orgId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id, plan_id, billing_cycle, plan_snapshot FROM organisation_subscriptions
       WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async approveRequest(conn: Executor, adminId: number | null, approvalNotes: string | null, requestId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_upgrade_requests
       SET status = 'approved', approved_by = ?, approved_at = NOW(),
           approval_notes = COALESCE(?, approval_notes), updated_at = NOW()
       WHERE id = ?`,
      [adminId, approvalNotes, requestId],
    );
  },

  async activateOrganisation(conn: Executor, orgId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisations SET is_verified = TRUE, is_active = TRUE WHERE id = ?`,
      [orgId],
    );
  },
};
