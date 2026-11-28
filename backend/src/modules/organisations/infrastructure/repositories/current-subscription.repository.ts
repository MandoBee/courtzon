import type mysql from 'mysql2/promise';
import { nonExpiredSubscriptionCondition } from '../../../../shared/utils/subscription-validator.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/**
 * Data access for the canonical subscription resolver. The executor is injected
 * so callers inside an open transaction keep reading through the same locked
 * connection; the pool is used only when no transaction is active.
 */
export const currentSubscriptionRepository = {
  async findCurrentRows(db: Executor, orgId: number, includeInactive: boolean): Promise<RowData> {
    if (includeInactive) {
      const [effectiveRows] = await db.execute<RowData>(
        `SELECT os.*
         FROM organisation_subscriptions os
         WHERE os.organisation_id = ? AND ${nonExpiredSubscriptionCondition('os')}
         ORDER BY os.created_at DESC
         LIMIT 1`,
        [orgId],
      );
      if (effectiveRows.length) return effectiveRows;
      const [fallbackRows] = await db.execute<RowData>(
        `SELECT os.*
         FROM organisation_subscriptions os
         WHERE os.organisation_id = ?
         ORDER BY os.created_at DESC
         LIMIT 1`,
        [orgId],
      );
      return fallbackRows;
    }

    const [rows] = await db.execute<RowData>(
      `SELECT os.*
       FROM organisation_subscriptions os
       WHERE os.organisation_id = ? AND ${nonExpiredSubscriptionCondition('os')}
       ORDER BY os.created_at DESC
       LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async findPlanIdentity(db: Executor, planId: number): Promise<RowData> {
    const [rows] = await db.execute<RowData>(
      `SELECT sp.plan_name, sp.is_internal FROM subscription_plans sp WHERE sp.id = ?`,
      [planId],
    );
    return rows;
  },

  async findPlanFeatures(db: Executor, planId: number): Promise<RowData> {
    const [rows] = await db.execute<RowData>(
      `SELECT sf.feature_key, sf.label, spf.value, sf.value_type
       FROM subscription_plan_features spf
       JOIN subscription_features sf ON sf.id = spf.feature_id
       WHERE spf.plan_id = ?
       ORDER BY sf.sort_order ASC`,
      [planId],
    );
    return rows;
  },

  async findPlanRates(db: Executor, planId: number): Promise<RowData> {
    const [rows] = await db.execute<RowData>(
      `SELECT applicable_entity, amount, rate_type FROM subscription_plan_rates WHERE plan_id = ?`,
      [planId],
    );
    return rows;
  },
};
