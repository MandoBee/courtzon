import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/**
 * P7-03 Wave B — wallet application data access.
 *
 * Owns the SQL previously embedded in wallet.service.ts: wallet bootstrap,
 * deposit customer lookup and pending withdrawal-request insertion. Business
 * decisions remain in the service.
 */
export class WalletApplicationRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findUserCurrency(userId: number): Promise<RowData> {
    const db = this.resolve();
    const [rows] = await db.execute<RowData>(
      `SELECT c.default_currency FROM users u
       JOIN countries c ON c.id = u.country_id
       WHERE u.id = ?`,
      [userId]
    );
    return rows;
  }

  async createWallet(userId: number, currency: string): Promise<void> {
    const db = this.resolve();
    await db.execute(
      'INSERT INTO user_wallets (user_id, balance, currency_code, version) VALUES (?, 0, ?, 1)',
      [userId, currency]
    );
  }

  async findDepositCustomer(userId: number): Promise<RowData> {
    const db = this.resolve();
    const [rows] = await db.execute<RowData>(
      'SELECT full_name, email, full_phone FROM users WHERE id = ?',
      [userId],
    );
    return rows;
  }

  async insertPendingWithdrawal(input: {
    userId: number;
    walletId: number;
    amount: number;
    branchFinancialDetailsId?: number;
  }, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO withdrawal_requests (user_id, wallet_id, amount, branch_financial_details_id, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', NOW())`,
      [input.userId, input.walletId, input.amount, input.branchFinancialDetailsId || null]
    );
    return result.insertId;
  }
}

export const walletApplicationRepository = new WalletApplicationRepository();
