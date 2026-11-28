import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';
import type { FinancialExecutor } from './financial-transaction.repository.js';

type RowData = RowDataPacket[];

export const accountingLookupRepository = {
  async findOrderEconomics(orderId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT o.id, o.subtotal, o.discount_amount, o.shipping_cost, o.total, o.tax_amount, o.commission_amount, o.courtzon_fee, o.payment_method, o.cash_holder
       FROM orders o WHERE o.id = ? LIMIT 1`,
      [orderId],
    );
    return rows;
  },

  async findOrderSellerId(orderId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT DISTINCT seller_id FROM order_items WHERE order_id = ? LIMIT 1`, [orderId],
    );
    return rows;
  },

  async findCheckoutGroupId(orderId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT checkout_group_id FROM orders WHERE id = ? LIMIT 1`,
      [orderId],
    );
    return rows;
  },

  async findCheckoutOrderIds(groupId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM orders WHERE checkout_group_id = ? ORDER BY id`,
      [groupId],
    );
    return rows;
  },

  async findMembershipInstallmentByPayment(paymentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, amount, commission_amount, currency FROM membership_installments WHERE payment_transaction_id = ? LIMIT 1`,
      [paymentId],
    );
    return rows;
  },

  async findMembershipSubscription(subscriptionId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, organisation_id, total_amount, commission_amount, org_net_amount, currency
       FROM membership_subscriptions WHERE id = ? LIMIT 1`,
      [subscriptionId],
    );
    return rows;
  },

  async findMembershipOrganisationId(subscriptionId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT organisation_id FROM membership_subscriptions WHERE id = ? LIMIT 1`,
      [subscriptionId],
    );
    return rows;
  },

  async findBookingOrganisationId(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT organisation_id FROM bookings WHERE id = ?', [bookingId],
    );
    return rows;
  },

  async findOrderOrganisationId(orderId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT DISTINCT oi.seller_id AS organisation_id FROM order_items oi WHERE oi.order_id = ? LIMIT 1',
      [orderId],
    );
    return rows;
  },

  async increaseCoachRecovered(bookingId: number, amount: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE bookings SET coach_recovered_amount = coach_recovered_amount + ?
       WHERE id = ? AND coach_recovered_amount + ? <= coach_settled_amount`,
      [amount, bookingId, amount],
    );
  },

  async increaseOrgRecovered(bookingId: number, amount: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE bookings SET org_recovered_amount = org_recovered_amount + ?
       WHERE id = ? AND org_recovered_amount + ? <= org_settled_amount`,
      [amount, bookingId, amount],
    );
  },

  async findCompletedGatewaySettlement(paymentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1
       FROM gateway_settlement_transactions gst
       JOIN gateway_settlements gs ON gs.id = gst.gateway_settlement_id
       WHERE gst.payment_transaction_id = ?
         AND gs.settlement_status = 'completed'
       LIMIT 1`,
      [paymentId],
    );
    return rows;
  },

  /** Transactional recovery-counter update used by the outer-tx settlement path. */
  async increaseOrgRecoveryCollected(conn: FinancialExecutor, bookingId: number, amount: number): Promise<void> {
    await conn.execute(
      `UPDATE bookings SET org_recovery_collected = LEAST(org_recovered_amount, org_recovery_collected + ?) WHERE id = ?`,
      [amount, bookingId],
    );
  },
};
