import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface OrgAccountDefinition {
  code: string;
  name: string;
  type: string;
  normalSide: 'debit' | 'credit';
  description: string;
}

export const accountingMappingRepository = {
  async findOrgMappings(eventType: string, organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT concept, account_id AS accountId
       FROM accounting_event_mapping_lines
       WHERE event_type = ? AND organisation_id = ? AND is_active = 1
       ORDER BY concept`,
      [eventType, organisationId],
    );
    return rows;
  },

  async findGlobalMappings(eventType: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT concept, account_id AS accountId
       FROM accounting_event_mapping_lines
       WHERE event_type = ? AND organisation_id IS NULL AND is_active = 1
       ORDER BY concept`,
      [eventType],
    );
    return rows;
  },

  /** BY-CONCEPT completeness check for the idempotent org-book fast path. */
  async countProvisionedOrgBook(
    organisationId: number,
    codes: string[],
    requiredPairs: Array<[string, string]>,
  ): Promise<RowData> {
    const pool = getPool();
    const codePh = codes.map(() => '?').join(',');
    const pairPh = requiredPairs.map(() => '(?, ?)').join(',');
    const [rows] = await pool.execute<RowData>(
      `SELECT
         (SELECT COUNT(*) FROM chart_of_accounts WHERE organisation_id = ? AND code IN (${codePh}) AND is_active = 1) AS accounts,
         (SELECT COUNT(*) FROM accounting_event_mapping_lines
          WHERE organisation_id = ? AND is_active = 1 AND (event_type, concept) IN (${pairPh})) AS lineCount`,
      [organisationId, ...codes, organisationId, ...requiredPairs.flat()],
    );
    return rows;
  },

  async findOrgAccountByCode(organisationId: number, code: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM chart_of_accounts WHERE organisation_id = ? AND code = ? LIMIT 1`,
      [organisationId, code],
    );
    return rows;
  },

  async findGlobalParentAccountByCode(code: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM chart_of_accounts WHERE code = ? AND organisation_id IS NULL AND is_active = 1 LIMIT 1`,
      [code],
    );
    return rows;
  },

  async insertOrgAccount(organisationId: number, def: OrgAccountDefinition, parentId: number): Promise<mysql.ResultSetHeader> {
    const pool = getPool();
    const [result] = await pool.execute<mysql.ResultSetHeader>(
      `INSERT IGNORE INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)`,
      [organisationId, def.code, def.name, def.type, def.normalSide, parentId, def.description || null],
    );
    return result;
  },

  async insertOrgMapping(eventType: string, organisationId: number, concept: string, accountId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `INSERT IGNORE INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
       VALUES (?, ?, ?, ?, 1)`,
      [eventType, organisationId, concept, accountId],
    );
  },

  async findGlobalAccountsByCodes(codes: string[]): Promise<RowData> {
    const pool = getPool();
    const placeholders = codes.map(() => '?').join(',');
    const [rows] = await pool.execute<RowData>(
      `SELECT id, code FROM chart_of_accounts
       WHERE code IN (${placeholders}) AND organisation_id IS NULL AND is_active = 1`,
      codes,
    );
    return rows;
  },

  async findTaxAccountIds(organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT DISTINCT account_id
       FROM accounting_event_mapping_lines
       WHERE is_active = 1
         AND concept IN ('tax_liability', 'input_tax')
         AND (
           organisation_id = ?
           OR (
             organisation_id IS NULL
             AND event_type NOT IN (
               SELECT DISTINCT event_type
               FROM accounting_event_mapping_lines
               WHERE organisation_id = ? AND is_active = 1
             )
           )
         )`,
      [organisationId ?? null, organisationId ?? null],
    );
    return rows;
  },

  async findAccountsByIds(ids: number[]): Promise<RowData> {
    const pool = getPool();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute<RowData>(
      `SELECT id, is_active, organisation_id
       FROM chart_of_accounts
       WHERE id IN (${placeholders})`,
      ids,
    );
    return rows;
  },
};
