import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/** Data access for the daily subscription jobs; transaction control stays in withTransaction. */
export const subscriptionLifecycleRepository = {
  async findDueRenewals(conn: Executor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT s.id, s.organisation_id, s.plan_id, s.start_date, s.end_date,
              o.owner_id,
              COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.plan_snapshot, '$.planName')), 'Unknown') as plan_name
       FROM organisation_subscriptions s
       JOIN organisations o ON o.id = s.organisation_id
       WHERE s.subscription_status = 'pending' AND s.start_date IS NOT NULL AND s.start_date <= CURDATE()
       FOR UPDATE`,
    );
    return rows;
  },

  async activateRenewal(conn: Executor, subscriptionId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'active', updated_at = NOW() WHERE id = ?`,
      [subscriptionId],
    );
  },

  async expireSupersededSubscriptions(conn: Executor, orgId: number, subscriptionId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'expired', updated_at = NOW()
       WHERE organisation_id = ? AND id <> ?
         AND subscription_status IN ('active', 'suspended', 'pending')`,
      [orgId, subscriptionId],
    );
  },

  async findExpiringSubscriptions(conn: Executor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT s.id, s.organisation_id, s.plan_id, s.end_date,
              COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.plan_snapshot, '$.planName')), sp.plan_name, 'Unknown') as plan_name
       FROM organisation_subscriptions s
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       WHERE s.subscription_status = 'active' AND s.end_date IS NOT NULL AND s.end_date > CURDATE()
         -- A scheduled renewal already secures the next period: the expiry
         -- reminders for the current period are no longer actionable.
         AND NOT EXISTS (
           SELECT 1 FROM organisation_subscriptions f
           WHERE f.organisation_id = s.organisation_id
             AND f.id <> s.id
             AND f.subscription_status IN ('pending', 'active')
             AND f.start_date IS NOT NULL AND f.start_date > s.end_date
         )
       FOR UPDATE`,
    );
    return rows;
  },

  async findExpiringSubscriptionReminders(conn: Executor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT s.id, s.organisation_id, s.end_date,
              COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.plan_snapshot, '$.planName')), sp.plan_name, 'Unknown') as plan_name
       FROM organisation_subscriptions s
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       WHERE s.subscription_status = 'active' AND s.end_date IS NOT NULL AND s.end_date > CURDATE()
         -- A scheduled renewal already secures the next period: the expiry
         -- reminders for the current period are no longer actionable.
         AND NOT EXISTS (
           SELECT 1 FROM organisation_subscriptions f
           WHERE f.organisation_id = s.organisation_id
             AND f.id <> s.id
             AND f.subscription_status IN ('pending', 'active')
             AND f.start_date IS NOT NULL AND f.start_date > s.end_date
         )
       FOR UPDATE`,
    );
    return rows;
  },

  async markExpiryReminder(conn: Executor, interval: number, subscriptionId: number, likePattern: string): Promise<mysql.ResultSetHeader> {
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `UPDATE organisation_subscriptions
       SET last_reminder_sent = CONCAT(
         COALESCE(last_reminder_sent, ''),
         CASE WHEN last_reminder_sent IS NULL OR last_reminder_sent = '' THEN ? ELSE CONCAT(',', ?) END
       ), updated_at = NOW()
       WHERE id = ? AND (last_reminder_sent IS NULL OR last_reminder_sent NOT LIKE ?)`,
      [String(interval), String(interval), subscriptionId, likePattern],
    );
    return result;
  },

  async expireSubscription(conn: Executor, subscriptionId: number): Promise<void> {
    await conn.execute(
      `UPDATE organisation_subscriptions SET subscription_status = 'expired', updated_at = NOW() WHERE id = ?`,
      [subscriptionId],
    );
  },
};
