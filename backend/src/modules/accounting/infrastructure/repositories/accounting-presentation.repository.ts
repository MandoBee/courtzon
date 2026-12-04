import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';
import type { PoolConnection } from 'mysql2/promise';

type RowData = RowDataPacket[];

export interface JournalEntityScopeResult {
  condition: string;
  params: any[];
}

export interface JournalEntityScopeData {
  result: JournalEntityScopeResult;
  organisationExists: boolean;
  sellerExists: boolean;
}

export interface JournalListFilter {
  organisationId?: any;
  entityScope?: JournalEntityScopeResult;
  periodId?: any;
  accountId?: any;
  from?: any;
  to?: any;
  dateFrom?: any;
  dateTo?: any;
  referenceType?: any;
  referenceId?: any;
}

export interface JournalExportFilter {
  entityScope?: JournalEntityScopeResult;
  periodId?: any;
  accountId?: any;
  from?: any;
  to?: any;
  referenceType?: any;
  referenceId?: any;
}

export interface ReportDataFilter {
  from?: any;
  to?: any;
  typeFilter?: string[] | null;
  organisationId?: number | null;
}

export interface GroupedJournalResult {
  groupRows: RowData;
  lineRows: RowData;
  total: number;
  page: number;
  pageSize: number;
}

export interface JournalLineInput {
  accountId: any;
  debit: number;
  credit: number;
  side: 'debit' | 'credit';
  amount: number;
  description: string | null;
}

export interface DualEntryInput {
  sourceType: string;
  sourceId: number;
  eventType: string;
  orgId: number | null;
  periodId: number;
  accountId: number;
  entryDate: string;
  debit: number;
  credit: number;
  refType: string;
  refId: string | number | null;
  userId: number;
  description?: string | null;
}

export interface JournalTransactionInput {
  transactionId: string;
  periodId: number;
  organisationId: number | null;
  entryDate: any;
  refType: string;
  refId: string | number | null;
  userId: number;
  now: string;
  lines: JournalLineInput[];
}

export interface JournalTransactionResult {
  entryIds: number[];
  journalSourceId: number;
}

export interface InvoiceTransactionInput {
  invoice: any;
  items: any[];
  subtotal: number;
  taxAmount: number;
  total: number;
  userId: number;
}

export interface PostingPolicy {
  buildEntries(): DualEntryInput[];
}

function buildWhere(conditions: string[]): string {
  return conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
}

async function createDualEntry(conn: PoolConnection, p: DualEntryInput): Promise<void> {
  const side: 'debit' | 'credit' = p.debit > 0 ? 'debit' : 'credit';
  const amount = p.debit > 0 ? p.debit : p.credit;
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const desc = p.description || '';

  const [leResult] = await conn.execute<RowData>(
    `INSERT INTO ledger_entries (transaction_id, source_type, source_id, event_type, period_id, organisation_id, chart_account_id, account_type, side, amount, currency, description, reference_id, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'EGP', ?, ?, ?)`,
    [`dual_${p.sourceType}_${p.sourceId}_${Date.now()}`, p.sourceType, p.sourceId,
      p.eventType, p.periodId, p.orgId, p.accountId, side, amount,
      desc, String(p.accountId), now],
  );
  const leId = (leResult as any).insertId;

  await conn.execute(
    `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    [leId, p.orgId, p.periodId, p.accountId, p.entryDate,
      p.debit, p.credit, p.refType, p.refId, desc, p.userId],
  );
}

async function createDualEntries(conn: PoolConnection, entries: DualEntryInput[]): Promise<void> {
  for (const entry of entries) {
    await createDualEntry(conn, entry);
  }
}

export const accountingPresentationRepository = {
  // ── Dashboard / COA catalogue ─────────────────────────────────────────────

  async getDashboardCounts(): Promise<{ coaCount: any; openPeriods: any; draftInvoices: any; issuedInvoices: any; paidInvoices: any; cancelledInvoices: any; taxCount: any }> {
    const pool = getPool();
    const [[coaCount]] = await pool.execute<RowData>('SELECT COUNT(*) AS cnt FROM chart_of_accounts WHERE is_active = 1');
    const [[openPeriods]] = await pool.execute<RowData>("SELECT COUNT(*) AS cnt FROM accounting_periods WHERE status = 'open'");
    const [[draftInvoices]] = await pool.execute<RowData>("SELECT COUNT(*) AS cnt FROM invoices WHERE status = 'draft'");
    const [[issuedInvoices]] = await pool.execute<RowData>("SELECT COUNT(*) AS cnt FROM invoices WHERE status = 'issued'");
    const [[paidInvoices]] = await pool.execute<RowData>("SELECT COUNT(*) AS cnt FROM invoices WHERE status = 'paid'");
    const [[cancelledInvoices]] = await pool.execute<RowData>("SELECT COUNT(*) AS cnt FROM invoices WHERE status = 'cancelled'");
    const [[taxCount]] = await pool.execute<RowData>('SELECT COUNT(*) AS cnt FROM tax_rates WHERE is_active = 1');
    return { coaCount, openPeriods, draftInvoices, issuedInvoices, paidInvoices, cancelledInvoices, taxCount };
  },

  async listAccounts(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT a.*, p.name AS parent_name, p.code AS parent_code,
              (SELECT COUNT(*) FROM chart_of_accounts WHERE parent_id = a.id AND is_active = 1) AS child_count
       FROM chart_of_accounts a
       LEFT JOIN chart_of_accounts p ON p.id = a.parent_id
       WHERE a.is_active = 1
       ORDER BY a.code`,
    );
    return rows;
  },

  async findAccountByCodeAndOrg(code: any, orgId: any): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM chart_of_accounts WHERE code = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
      [code, orgId, orgId],
    );
    return rows;
  },

  async findAccountParent(id: any): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, is_system, is_active FROM chart_of_accounts WHERE id = ?', [id],
    );
    return rows;
  },

  async insertAccount(body: any, normalSide: any, parentId: any, isSystem: any, orgId: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO chart_of_accounts (code, name, type, normal_side, parent_id, is_system, is_active, organisation_id, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [body.code, body.name, body.type, normalSide, parentId, isSystem, body.isActive ?? 1, orgId, body.description || null],
    );
    return (result as any).insertId;
  },

  async getAccountById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM chart_of_accounts WHERE id = ?`, [id]);
    return rows;
  },

  async countActiveMappingsForAccount(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt FROM accounting_event_mapping_lines WHERE account_id = ? AND is_active = 1`,
      [id],
    );
    return rows;
  },

  async updateAccount(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE chart_of_accounts SET name = COALESCE(?, name), description = COALESCE(?, description), is_active = COALESCE(?, is_active) WHERE id = ?`,
      [body.name ?? null, body.description ?? null, body.isActive ?? null, id],
    );
  },

  // ── Organisation COA customisation ────────────────────────────────────────

  async listGlobalAccounts(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT a.*, p.name AS parent_name, p.code AS parent_code,
              (SELECT COUNT(*) FROM chart_of_accounts WHERE parent_id = a.id AND is_active = 1) AS child_count
       FROM chart_of_accounts a
       LEFT JOIN chart_of_accounts p ON p.id = a.parent_id
       WHERE a.organisation_id IS NULL AND a.is_active = 1
       ORDER BY a.code`,
    );
    return rows;
  },

  async listCustomizations(organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT account_id, is_visible, display_name
       FROM organisation_coa_customizations WHERE organisation_id = ?`,
      [organisationId],
    );
    return rows;
  },

  async listOrgOwnedAccounts(organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT a.*, p.name AS parent_name, p.code AS parent_code,
              (SELECT COUNT(*) FROM chart_of_accounts WHERE parent_id = a.id AND is_active = 1) AS child_count
       FROM chart_of_accounts a
       LEFT JOIN chart_of_accounts p ON p.id = a.parent_id
       WHERE a.organisation_id = ? AND a.is_active = 1
       ORDER BY a.code`,
      [organisationId],
    );
    return rows;
  },

  async getAccountOwnership(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, organisation_id FROM chart_of_accounts WHERE id = ?', [id],
    );
    return rows;
  },

  async upsertCustomization(organisationId: number, accountId: number, isVisible: number, displayName: string | null): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `INSERT INTO organisation_coa_customizations (organisation_id, account_id, is_visible, display_name)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE is_visible = VALUES(is_visible), display_name = VALUES(display_name)`,
      [organisationId, accountId, isVisible, displayName],
    );
  },

  async deleteCustomization(organisationId: number, accountId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'DELETE FROM organisation_coa_customizations WHERE organisation_id = ? AND account_id = ?',
      [organisationId, accountId],
    );
  },

  async getOrgDashboardCounts(orgId: number): Promise<{ visibleAccounts: any; draftInvoices: any; issuedInvoices: any; paidInvoices: any; cancelledInvoices: any }> {
    const pool = getPool();
    const [[visibleAccounts]] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt FROM chart_of_accounts a
       WHERE (a.organisation_id = ? AND a.is_active = 1)
          OR (a.organisation_id IS NULL AND a.is_active = 1 AND a.is_system = 1
              AND NOT EXISTS (SELECT 1 FROM organisation_coa_customizations c
                              WHERE c.organisation_id = ? AND c.account_id = a.id AND c.is_visible = 0))`,
      [orgId, orgId],
    );
    const [[draftInvoices]] = await pool.execute<RowData>(`SELECT COUNT(*) AS cnt FROM invoices WHERE organisation_id = ? AND status = 'draft'`, [orgId]);
    const [[issuedInvoices]] = await pool.execute<RowData>(`SELECT COUNT(*) AS cnt FROM invoices WHERE organisation_id = ? AND status = 'issued'`, [orgId]);
    const [[paidInvoices]] = await pool.execute<RowData>(`SELECT COUNT(*) AS cnt FROM invoices WHERE organisation_id = ? AND status = 'paid'`, [orgId]);
    const [[cancelledInvoices]] = await pool.execute<RowData>(`SELECT COUNT(*) AS cnt FROM invoices WHERE organisation_id = ? AND status = 'cancelled'`, [orgId]);
    return { visibleAccounts, draftInvoices, issuedInvoices, paidInvoices, cancelledInvoices };
  },

  async findAccountsByIds(ids: number[]): Promise<RowData> {
    const pool = getPool();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute<RowData>(
      `SELECT id, organisation_id, is_active FROM chart_of_accounts WHERE id IN (${placeholders})`,
      ids,
    );
    return rows;
  },

  async findHiddenCustomization(organisationId: number, accountId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM organisation_coa_customizations WHERE organisation_id = ? AND account_id = ? AND is_visible = 0 LIMIT 1`,
      [organisationId, accountId],
    );
    return rows;
  },

  async listOrgJournal(organisationId: number, filter: { from?: any; to?: any }): Promise<RowData> {
    const pool = getPool();
    const conditions = ['gl.organisation_id = ?', "gl.reference_type = 'journal'"];
    const params: any[] = [organisationId];
    if (filter.from) { conditions.push('gl.entry_date >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('gl.entry_date <= ?'); params.push(filter.to); }
    const [rows] = await pool.execute<RowData>(
      `SELECT gl.*, a.code AS account_code, a.name AS account_name
       FROM general_ledger gl
       JOIN chart_of_accounts a ON a.id = gl.account_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY gl.entry_date DESC, gl.id DESC
       LIMIT 500`,
      params,
    );
    return rows;
  },

  // ── Accounting periods ────────────────────────────────────────────────────

  async listPeriods(organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const orgWhere = organisationId != null ? 'organisation_id = ?' : '1=1';
    const params: any[] = organisationId != null ? [organisationId] : [];
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM accounting_periods WHERE ${orgWhere} ORDER BY fiscal_year DESC, period_number DESC`,
      params,
    );
    return rows;
  },

  /**
   * Exact-scope fiscal-year periods. `organisation_id IS NULL` is the platform
   * scope; an organisation id is that organisation's book. The two are never
   * mixed (a platform generation must not read/overwrite an org period).
   */
  async findPeriodsForFiscalYear(
    fiscalYear: any,
    organisationId: number | null,
    conn?: PoolConnection,
  ): Promise<RowData> {
    const db: any = conn ?? getPool();
    const orgWhere = organisationId != null ? 'organisation_id = ?' : 'organisation_id IS NULL';
    const orgParams: any[] = organisationId != null ? [organisationId] : [];
    const [rows] = await db.execute(
      `SELECT * FROM accounting_periods WHERE fiscal_year = ? AND ${orgWhere} ORDER BY period_number ASC`,
      [fiscalYear, ...orgParams],
    );
    return rows;
  },

  /**
   * ALL periods for one exact scope (any fiscal year) — used for overlap
   * validation. `<=>` is MySQL's NULL-safe equality so the platform scope
   * (`organisation_id IS NULL`) is matched precisely.
   */
  async listPeriodsForScope(
    organisationId: number | null,
    conn?: PoolConnection,
  ): Promise<RowData> {
    const db: any = conn ?? getPool();
    const [rows] = await db.execute(
      `SELECT * FROM accounting_periods WHERE organisation_id <=> ? ORDER BY fiscal_year ASC, period_number ASC`,
      [organisationId],
    );
    return rows;
  },

  /**
   * Serialises period generation per (scope, fiscal year) with a MySQL advisory
   * lock held on ONE connection for the whole check→insert transaction.
   * The `accounting_periods` unique key cannot protect the platform scope
   * (organisation_id NULL is distinct in MySQL unique indexes), so the lock is
   * the concurrency guard there.
   */
  async withPeriodLock<T>(
    lockName: string,
    work: (conn: PoolConnection) => Promise<T>,
  ): Promise<T> {
    const pool = getPool();
    const conn = await pool.getConnection();
    let locked = false;
    try {
      const [rows] = await conn.query<RowData>('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);
      const acquired = Number((rows as any[])[0]?.acquired ?? 0);
      if (acquired !== 1) {
        const err: any = new Error('Timed out waiting for the accounting period generation lock');
        err.code = 'ACCOUNTING_PERIOD_LOCK_TIMEOUT';
        throw err;
      }
      locked = true;
      await conn.beginTransaction();
      const result = await work(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try { await conn.rollback(); } catch { /* preserve the original error */ }
      throw err;
    } finally {
      if (locked) {
        try { await conn.query('SELECT RELEASE_LOCK(?) AS released', [lockName]); } catch { /* connection release below */ }
      }
      conn.release();
    }
  },

  /**
   * Inserts the supplied period rows (as `[scope, fiscalYear, periodNumber,
   * startDate, endDate]`), returning the inserted ids in order. When a
   * connection is supplied the caller owns the transaction; otherwise this
   * opens its own atomic transaction.
   */
  async createAccountingPeriods(periods: any[][], conn?: PoolConnection): Promise<number[]> {
    const insertAll = async (db: any): Promise<number[]> => {
      const ids: number[] = [];
      for (const period of periods) {
        const [result] = await db.execute(
          `INSERT INTO accounting_periods (organisation_id, fiscal_year, period_number, start_date, end_date) VALUES (?, ?, ?, ?, ?)`,
          period,
        );
        ids.push(Number((result as any).insertId));
      }
      return ids;
    };

    if (conn) return insertAll(conn);

    const pool = getPool();
    const local = await pool.getConnection();
    try {
      await local.beginTransaction();
      const ids = await insertAll(local);
      await local.commit();
      return ids;
    } catch (err) {
      try { await local.rollback(); } catch { /* preserve the original error */ }
      throw err;
    } finally {
      local.release();
    }
  },

  async findPeriodById(id: number, organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const orgWhere = organisationId != null ? ' AND organisation_id = ?' : '';
    const orgParams: any[] = organisationId != null ? [organisationId] : [];
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM accounting_periods WHERE id = ?${orgWhere}`, [id, ...orgParams],
    );
    return rows;
  },

  async closePeriod(id: number, organisationId: number | null, userId: number): Promise<void> {
    const pool = getPool();
    const orgWhere = organisationId != null ? ' AND organisation_id = ?' : '';
    const orgParams: any[] = organisationId != null ? [organisationId] : [];
    await pool.execute<RowData>(
      `UPDATE accounting_periods SET status = 'closed', closed_at = NOW(), closed_by = ? WHERE id = ?${orgWhere}`,
      [userId, id, ...orgParams],
    );
  },

  async openPeriod(id: number, organisationId: number | null): Promise<void> {
    const pool = getPool();
    const orgWhere = organisationId != null ? ' AND organisation_id = ?' : '';
    const orgParams: any[] = organisationId != null ? [organisationId] : [];
    await pool.execute<RowData>(
      `UPDATE accounting_periods SET status = 'open', closed_at = NULL, closed_by = NULL WHERE id = ?${orgWhere}`,
      [id, ...orgParams],
    );
  },

  // ── Tax summary ───────────────────────────────────────────────────────────

  async getSalesTaxStats(filter: { organisationId?: any; from?: any; to?: any }): Promise<RowData> {
    const pool = getPool();
    let where = filter.organisationId != null ? 'i.organisation_id = ?' : '1=1';
    const params: any[] = [];
    if (filter.organisationId != null) params.push(filter.organisationId);
    if (filter.from) { where += ' AND i.issue_date >= ?'; params.push(filter.from); }
    if (filter.to) { where += ' AND i.issue_date <= ?'; params.push(filter.to); }
    const [rows] = await pool.execute<RowData>(
      `SELECT ii.tax_treatment, ii.price_type, ii.tax_rate,
              COUNT(DISTINCT i.id) AS invoice_count, SUM(ii.net_amount) AS total_net, SUM(ii.tax_amount) AS total_tax
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.invoice_type = 'sales' AND i.status IN ('issued','paid','partially_paid') AND ${where}
       GROUP BY ii.tax_treatment, ii.price_type, ii.tax_rate ORDER BY ii.tax_rate`,
      params,
    );
    return rows;
  },

  async getPurchaseTaxStats(filter: { organisationId?: any; from?: any; to?: any }): Promise<RowData> {
    const pool = getPool();
    let where = filter.organisationId != null ? 'i.organisation_id = ?' : '1=1';
    const params: any[] = [];
    if (filter.organisationId != null) params.push(filter.organisationId);
    if (filter.from) { where += ' AND i.issue_date >= ?'; params.push(filter.from); }
    if (filter.to) { where += ' AND i.issue_date <= ?'; params.push(filter.to); }
    const [rows] = await pool.execute<RowData>(
      `SELECT ii.tax_treatment, SUM(ii.net_amount) AS total_net, SUM(ii.tax_amount) AS total_tax
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.invoice_type = 'purchase' AND i.status IN ('issued','paid','partially_paid') AND ${where}
       GROUP BY ii.tax_treatment`,
      params,
    );
    return rows;
  },

  async getAccountingTaxBalances(organisationId: number | null, taxAccountIds: number[]): Promise<RowData> {
    if (!taxAccountIds.length) return [];
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT coa.code, coa.name, coa.type,
              COALESCE(SUM(gl.debit), 0) AS total_debits, COALESCE(SUM(gl.credit), 0) AS total_credits
       FROM chart_of_accounts coa
       LEFT JOIN general_ledger gl ON gl.account_id = coa.id ${organisationId != null ? 'AND gl.organisation_id = ?' : ''}
       WHERE coa.id IN (${taxAccountIds.map(() => '?').join(',')})
         AND coa.is_active = 1
       GROUP BY coa.id, coa.code, coa.name, coa.type
       ORDER BY coa.code`,
      organisationId != null ? [organisationId, ...taxAccountIds] : taxAccountIds,
    );
    return rows;
  },

  // ── Tenant access ─────────────────────────────────────────────────────────

  async isOrganisationOwner(orgId: number, userId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM organisations WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1`,
      [orgId, userId],
    );
    return rows.length > 0;
  },

  async isOrganisationMember(userId: number, orgId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_organisations WHERE user_id = ? AND organisation_id = ? LIMIT 1`,
      [userId, orgId],
    );
    return rows.length > 0;
  },

  async hasOrganisationRoleScope(userId: number, orgId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_role_scopes urs
       JOIN user_roles ur ON ur.id = urs.user_role_id
       WHERE ur.user_id = ? AND urs.scope_type = 'organisation' AND urs.scope_id = ? AND ur.is_active = TRUE
       LIMIT 1`,
      [userId, orgId],
    );
    return rows.length > 0;
  },

  // ── Hierarchical reports ──────────────────────────────────────────────────

  async getHierarchyReportData(filter: ReportDataFilter): Promise<{ coaRows: RowData; glRows: RowData }> {
    const pool = getPool();
    const organisationId = filter.organisationId ?? null;
    const coaAllParams: any[] = [];
    let coaWhere = '1=1';
    if (organisationId != null) {
      coaWhere = '(organisation_id IS NULL OR organisation_id = ?)';
      coaAllParams.push(organisationId);
    }
    const [coaRows] = await pool.execute<RowData>(
      `SELECT id, code, name, type, normal_side, parent_id, organisation_id, is_system
       FROM chart_of_accounts
       WHERE ${coaWhere} AND is_active = 1
       ORDER BY code`,
      coaAllParams,
    );

    let dateFilter = '';
    const params: any[] = [];
    if (filter.from) { dateFilter += ' AND gl.entry_date >= ?'; params.push(filter.from); }
    if (filter.to) { dateFilter += ' AND gl.entry_date <= ?'; params.push(filter.to); }

    let typeClause = '';
    if (filter.typeFilter) {
      const placeholders = filter.typeFilter.map(() => '?').join(',');
      typeClause = ` AND a.type IN (${placeholders})`;
      params.push(...filter.typeFilter);
    }

    let orgClause = '';
    if (organisationId != null) {
      orgClause = ' AND gl.organisation_id = ?';
      params.push(organisationId);
    }

    const [glRows] = await pool.execute<RowData>(
      `SELECT gl.account_id, COALESCE(SUM(gl.debit), 0) AS total_debits,
              COALESCE(SUM(gl.credit), 0) AS total_credits
       FROM general_ledger gl
       JOIN chart_of_accounts a ON a.id = gl.account_id
       WHERE 1=1${dateFilter}${typeClause}${orgClause}
       GROUP BY gl.account_id`,
      params,
    );
    return { coaRows, glRows };
  },

  async getAccountLedgerEntries(accountId: number, filter: { from?: any; to?: any; organisationId?: number | null }): Promise<RowData> {
    const pool = getPool();
    let dateFilter = '';
    let orgFilter = '';
    const params: any[] = [accountId];
    if (filter.from) { dateFilter += ' AND entry_date >= ?'; params.push(filter.from); }
    if (filter.to) { dateFilter += ' AND entry_date <= ?'; params.push(filter.to); }
    if (filter.organisationId != null) { orgFilter = ' AND organisation_id = ?'; params.push(filter.organisationId); }
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM general_ledger WHERE account_id = ?${dateFilter}${orgFilter} ORDER BY entry_date ASC, id ASC`,
      params,
    );
    return rows;
  },

  // ── Journal entries ───────────────────────────────────────────────────────

  async resolveJournalEntityScope(entityType: string, entityId: number | null): Promise<JournalEntityScopeData> {
    const pool = getPool();
    if (!entityType || entityType === 'all') {
      return { result: { condition: '', params: [] }, organisationExists: true, sellerExists: true };
    }
    if (entityType === 'courtzon') {
      return { result: { condition: 'gl.organisation_id IS NULL', params: [] }, organisationExists: true, sellerExists: true };
    }
    const [orgRows] = await pool.execute<RowData>(
      `SELECT id FROM organisations WHERE id = ? AND deleted_at IS NULL LIMIT 1`, [entityId],
    );
    const organisationExists = orgRows.length > 0;
    let sellerExists = false;
    if (entityType === 'merchant') {
      const [sellerRows] = await pool.execute<RowData>(
        `SELECT DISTINCT p.seller_id FROM products p
         WHERE p.seller_id = ? AND p.seller_type = 'org' AND p.deleted_at IS NULL LIMIT 1`, [entityId],
      );
      sellerExists = sellerRows.length > 0;
    }
    return {
      result: { condition: 'gl.organisation_id = ?', params: [entityId] },
      organisationExists,
      sellerExists,
    };
  },

  async listJournalEntriesFlat(filter: JournalListFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('gl.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.entityScope?.condition) {
      conditions.push(filter.entityScope.condition);
      params.push(...filter.entityScope.params);
    }
    if (filter.periodId) { conditions.push('gl.period_id = ?'); params.push(Number(filter.periodId)); }
    if (filter.accountId) { conditions.push('gl.account_id = ?'); params.push(Number(filter.accountId)); }
    if (filter.from) { conditions.push('gl.entry_date >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('gl.entry_date <= ?'); params.push(filter.to); }
    if (filter.dateFrom) { conditions.push('gl.entry_date >= ?'); params.push(filter.dateFrom); }
    if (filter.dateTo) { conditions.push('gl.entry_date <= ?'); params.push(filter.dateTo); }
    if (filter.referenceType) { conditions.push('gl.reference_type = ?'); params.push(filter.referenceType); }
    if (filter.referenceId) { conditions.push('gl.reference_id = ?'); params.push(Number(filter.referenceId)); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT gl.*, a.code AS account_code, a.name AS account_name
       FROM general_ledger gl
       JOIN chart_of_accounts a ON a.id = gl.account_id
       ${where}
       ORDER BY gl.entry_date DESC, gl.id DESC
       LIMIT 500`,
      params,
    );
    return rows;
  },

  async listJournalEntriesGrouped(filter: JournalListFilter, rawPage: any, rawPageSize: any): Promise<GroupedJournalResult> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.organisationId) { conditions.push('gl.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.entityScope?.condition) {
      conditions.push(filter.entityScope.condition);
      params.push(...filter.entityScope.params);
    }
    if (filter.periodId) { conditions.push('gl.period_id = ?'); params.push(Number(filter.periodId)); }
    if (filter.accountId) { conditions.push('gl.account_id = ?'); params.push(Number(filter.accountId)); }
    if (filter.from) { conditions.push('gl.entry_date >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('gl.entry_date <= ?'); params.push(filter.to); }
    if (filter.dateFrom) { conditions.push('gl.entry_date >= ?'); params.push(filter.dateFrom); }
    if (filter.dateTo) { conditions.push('gl.entry_date <= ?'); params.push(filter.dateTo); }
    if (filter.referenceType) { conditions.push('gl.reference_type = ?'); params.push(filter.referenceType); }
    if (filter.referenceId) { conditions.push('gl.reference_id = ?'); params.push(Number(filter.referenceId)); }
    const where = buildWhere(conditions);

    const page = Math.max(1, Number(rawPage) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(rawPageSize) || 25));
    const offset = (page - 1) * pageSize;

    const [countResult] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM (
         SELECT 1
         FROM general_ledger gl ${where}
         GROUP BY gl.entry_date, gl.description, gl.reference_type, gl.reference_id, gl.organisation_id
       ) sub`,
      params,
    );
    const total = Number((countResult as any[])[0]?.total || 0);

    const [groupRows] = await pool.query<RowData>(
      `SELECT MIN(gl.id) AS group_id, gl.entry_date, gl.description, gl.reference_type, gl.reference_id, gl.organisation_id
       FROM general_ledger gl ${where}
       GROUP BY gl.entry_date, gl.description, gl.reference_type, gl.reference_id, gl.organisation_id
       ORDER BY gl.entry_date DESC, group_id DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );

    if (!groupRows.length) {
      return { groupRows, lineRows: [], total, page, pageSize };
    }

    const groupKeyConditions: string[] = [];
    const groupKeyParams: any[] = [];
    for (const row of groupRows as any[]) {
      groupKeyConditions.push(
        `(gl.entry_date = ? AND gl.description <=> ? AND gl.reference_type <=> ? AND gl.reference_id <=> ? AND gl.organisation_id <=> ?)`,
      );
      groupKeyParams.push(row.entry_date, row.description ?? null, row.reference_type ?? null, row.reference_id ?? null, row.organisation_id ?? null);
    }

    const [lineRows] = await pool.execute<RowData>(
      `SELECT gl.*, a.code AS account_code, a.name AS account_name
       FROM general_ledger gl
       JOIN chart_of_accounts a ON a.id = gl.account_id
       WHERE (${groupKeyConditions.join(' OR ')})
       ORDER BY gl.entry_date DESC, gl.id ASC`,
      groupKeyParams,
    );
    return { groupRows, lineRows, total, page, pageSize };
  },

  async exportJournalEntries(filter: JournalExportFilter): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.entityScope?.condition) {
      conditions.push(filter.entityScope.condition);
      params.push(...filter.entityScope.params);
    }
    if (filter.periodId) { conditions.push('gl.period_id = ?'); params.push(Number(filter.periodId)); }
    if (filter.accountId) { conditions.push('gl.account_id = ?'); params.push(Number(filter.accountId)); }
    if (filter.from) { conditions.push('gl.entry_date >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('gl.entry_date <= ?'); params.push(filter.to); }
    if (filter.referenceType) { conditions.push('gl.reference_type = ?'); params.push(filter.referenceType); }
    if (filter.referenceId) { conditions.push('gl.reference_id = ?'); params.push(Number(filter.referenceId)); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT gl.*, a.code AS account_code, a.name AS account_name
       FROM general_ledger gl
       JOIN chart_of_accounts a ON a.id = gl.account_id
       ${where}
       ORDER BY gl.entry_date DESC, gl.id DESC`,
      params,
    );
    return rows;
  },

  async createJournalTransaction(input: JournalTransactionInput): Promise<JournalTransactionResult> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [seqRows] = await conn.execute<RowData>(
        `SELECT COALESCE(MAX(source_id), 0) + 1 AS n FROM ledger_entries WHERE source_type = 'journal'`,
      );
      const journalSourceId = Number((seqRows as any[])[0].n);
      const entryIds: number[] = [];
      for (const entry of input.lines) {
        const [leResult] = await conn.execute<RowData>(
          `INSERT INTO ledger_entries (transaction_id, source_type, source_id, event_type, period_id, organisation_id, chart_account_id, account_type, side, amount, currency, description, reference_id, recorded_at)
           VALUES (?, 'journal', ?, 'manual_journal', ?, ?, ?, NULL, ?, ?, 'EGP', ?, ?, ?)`,
          [
            input.transactionId,
            journalSourceId,
            input.periodId,
            input.organisationId,
            entry.accountId,
            entry.side,
            entry.amount,
            entry.description,
            String(journalSourceId),
            input.now,
          ],
        );
        const leId = (leResult as any).insertId;
        entryIds.push(leId);
        await conn.execute(
          `INSERT INTO general_ledger (ledger_entry_id, organisation_id, period_id, account_id, entry_date, debit, credit, balance, reference_type, reference_id, description, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
          [
            leId,
            input.organisationId,
            input.periodId,
            entry.accountId,
            input.entryDate,
            entry.debit,
            entry.credit,
            input.refType,
            input.refId,
            entry.description,
            input.userId,
          ],
        );
      }
      await conn.commit();
      return { entryIds, journalSourceId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  // ── Invoices ──────────────────────────────────────────────────────────────

  async listInvoices(filter: { status?: any; invoiceType?: any; organisationId?: any; from?: any; to?: any }): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];
    if (filter.status) { conditions.push('i.status = ?'); params.push(filter.status); }
    if (filter.invoiceType) { conditions.push('i.invoice_type = ?'); params.push(filter.invoiceType); }
    if (filter.organisationId) { conditions.push('i.organisation_id = ?'); params.push(Number(filter.organisationId)); }
    if (filter.from) { conditions.push('i.issue_date >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('i.issue_date <= ?'); params.push(filter.to); }
    const where = buildWhere(conditions);
    const [rows] = await pool.execute<RowData>(
      `SELECT i.* FROM invoices i ${where} ORDER BY i.created_at DESC LIMIT 500`,
      params,
    );
    return rows;
  },

  async createInvoiceTransaction(input: InvoiceTransactionInput): Promise<number> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const body = input.invoice;
      const [invResult] = await conn.execute<RowData>(
        `INSERT INTO invoices (organisation_id, user_id, invoice_number, invoice_type, status, issue_date, due_date, subtotal, tax_amount, total, notes, reference_type, reference_id, created_by)
         VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          body.organisationId || null,
          body.userId || null,
          body.invoiceNumber,
          body.invoiceType || 'sales',
          body.issueDate,
          body.dueDate || null,
          input.subtotal,
          input.taxAmount,
          input.total,
          body.notes || null,
          body.referenceType || null,
          body.referenceId || null,
          input.userId,
        ],
      );
      const invoiceId = (invResult as any).insertId;
      for (const item of input.items) {
        await conn.execute(
          `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, price_type, tax_treatment, net_amount, tax_rate, tax_amount, tax_rate_id, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [invoiceId, item.description, item.quantity, item.unitPrice,
            item.priceType, item.taxTreatment, item.netAmount,
            item.taxRate, item.taxAmount, item.taxRateId, item.total],
        );
      }
      await conn.commit();
      return invoiceId;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async getInvoiceById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM invoices WHERE id = ?`, [id]);
    return rows;
  },

  async getInvoiceItems(invoiceId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM invoice_items WHERE invoice_id = ?`, [invoiceId]);
    return rows;
  },

  async findOpenPeriodForDate(date: any): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM accounting_periods WHERE ? BETWEEN start_date AND end_date AND status = 'open' LIMIT 1`,
      [date],
    );
    return rows;
  },

  async findOpenPeriodToday(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM accounting_periods WHERE CURDATE() BETWEEN start_date AND end_date AND status = 'open' LIMIT 1`,
    );
    return rows;
  },

  async issueInvoiceTransaction(id: number, periodId: number, policy: PostingPolicy): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`UPDATE invoices SET status = 'issued' WHERE id = ?`, [id]);
      await createDualEntries(conn, policy.buildEntries());
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async recordInvoicePaymentTransaction(id: number, newPaidAmount: number, newStatus: string, policy: PostingPolicy): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?`,
        [newPaidAmount, newStatus, id],
      );
      await createDualEntries(conn, policy.buildEntries());
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async cancelInvoiceTransaction(id: number, policy: PostingPolicy): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`UPDATE invoices SET status = 'cancelled' WHERE id = ?`, [id]);
      await createDualEntries(conn, policy.buildEntries());
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  // ── Tax rates ─────────────────────────────────────────────────────────────

  async listTaxRates(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM tax_rates WHERE is_active = 1 ORDER BY name`,
    );
    return rows;
  },

  async insertTaxRate(body: any, organisationId: any, rate: number, rateType: string, taxCategory: string, userId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO tax_rates (organisation_id, name, rate, type, tax_category, is_active, is_global, country_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [organisationId, body.name, rate, rateType, taxCategory, body.isActive ?? 1, organisationId == null ? 1 : 0, body.countryCode || null],
    );
    return (result as any).insertId;
  },

  async getTaxRateById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM tax_rates WHERE id = ?`, [id]);
    return rows;
  },

  async updateTaxRate(id: number, body: any, rate: any, rateType: string, taxCategory: string): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE tax_rates SET name = COALESCE(?, name), rate = COALESCE(?, rate), type = COALESCE(?, type), tax_category = COALESCE(?, tax_category), is_active = COALESCE(?, is_active), country_code = COALESCE(?, country_code) WHERE id = ?`,
      [body.name ?? null, body.rate != null ? rate : null, rateType, taxCategory, body.isActive ?? null, body.countryCode ?? null, id],
    );
  },

  // ── Accounting event mappings ─────────────────────────────────────────────

  async listMappings(orgId: number | null): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT ael.event_type, ael.organisation_id, ael.concept, ael.account_id,
              ael.is_active, coa.code AS account_code, coa.name AS account_name
       FROM accounting_event_mapping_lines ael
       JOIN chart_of_accounts coa ON coa.id = ael.account_id
       WHERE ael.organisation_id IS NULL
          OR (ael.organisation_id = ?)
       ORDER BY ael.event_type, ael.organisation_id, ael.concept`,
      [orgId],
    );
    return rows;
  },

  async getMappingRows(eventType: string, orgId: number | null): Promise<{ globalRows: RowData; orgRows: RowData }> {
    const pool = getPool();
    const [globalRows] = await pool.execute<RowData>(
      `SELECT ael.concept, ael.account_id, coa.code AS account_code, coa.name AS account_name, coa.is_active
       FROM accounting_event_mapping_lines ael
       JOIN chart_of_accounts coa ON coa.id = ael.account_id
       WHERE ael.event_type = ? AND ael.organisation_id IS NULL AND ael.is_active = 1`,
      [eventType],
    );
    let orgRows: RowData = [];
    if (orgId != null) {
      const [rows] = await pool.execute<RowData>(
        `SELECT ael.concept, ael.account_id, coa.code AS account_code, coa.name AS account_name, coa.is_active
         FROM accounting_event_mapping_lines ael
         JOIN chart_of_accounts coa ON coa.id = ael.account_id
         WHERE ael.event_type = ? AND ael.organisation_id = ? AND ael.is_active = 1`,
        [eventType, orgId],
      );
      orgRows = rows;
    }
    return { globalRows, orgRows };
  },

  async updateMappingTransaction(eventType: string, orgId: number | null, lines: any[]): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        'DELETE FROM accounting_event_mapping_lines WHERE event_type = ? AND organisation_id = ?',
        [eventType, orgId],
      );
      for (const line of lines) {
        await conn.execute(
          `INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          [eventType, orgId, line.concept, Number(line.accountId)],
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async hasOrgMapping(eventType: string, orgId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM accounting_event_mapping_lines WHERE event_type = ? AND organisation_id = ? LIMIT 1',
      [eventType, orgId],
    );
    return rows.length > 0;
  },

  async deleteOrgMapping(eventType: string, orgId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'DELETE FROM accounting_event_mapping_lines WHERE event_type = ? AND organisation_id = ?',
      [eventType, orgId],
    );
  },
};
