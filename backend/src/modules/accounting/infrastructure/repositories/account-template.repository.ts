import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface TemplateApplyPolicy {
  validateParent(line: any): Promise<number>;
}

export interface TemplateApplyResult {
  created: number[];
  skipped: { code: string; name: string }[];
}

interface SqlExecutor {
  execute<T = any>(sql: string, params?: any[]): Promise<[T, any]>;
}

async function resolveL3ParentOn(db: SqlExecutor, l3Code: string): Promise<number | null> {
  const [rows] = await db.execute<RowData>(
    `SELECT id FROM chart_of_accounts WHERE code = ? AND organisation_id IS NULL AND is_active = 1 LIMIT 1`,
    [l3Code],
  );
  return rows.length ? (rows as any[])[0].id : null;
}

async function generateOrgCodeOn(db: SqlExecutor, orgId: number, baseCode: string): Promise<string> {
  const [existing] = await db.execute<RowData>(
    `SELECT id FROM chart_of_accounts WHERE organisation_id = ? AND code = ?`, [orgId, baseCode],
  );
  if (!existing.length) return baseCode;
  let suffix = 1;
  let candidate = `${baseCode}-${suffix}`;
  while (true) {
    const [check] = await db.execute<RowData>(
      `SELECT id FROM chart_of_accounts WHERE organisation_id = ? AND code = ?`, [orgId, candidate],
    );
    if (!check.length) return candidate;
    suffix++;
    candidate = `${baseCode}-${suffix}`;
  }
}

async function checkAccountExistsOn(db: SqlExecutor, orgId: number, code: string): Promise<boolean> {
  const [rows] = await db.execute<RowData>(
    `SELECT 1 FROM chart_of_accounts WHERE organisation_id = ? AND code = ? LIMIT 1`,
    [orgId, code],
  );
  return rows.length > 0;
}

export const accountTemplateRepository = {
  async listTemplates(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM account_templates WHERE is_active = 1 ORDER BY scope DESC, name ASC`,
    );
    return rows;
  },

  async getTemplateById(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM account_templates WHERE id = ?`, [id]);
    return rows;
  },

  async getTemplateLines(templateId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM account_template_lines WHERE template_id = ? ORDER BY display_order ASC`,
      [templateId],
    );
    return rows;
  },

  async createTemplateTransaction(body: any, userId: any, validateLine: (line: any) => void): Promise<number> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const organisationId = body.organisationId ? Number(body.organisationId) : null;
      const [tResult] = await conn.execute<RowData>(
        `INSERT INTO account_templates (template_key, name, description, scope, organisation_id, created_by)
         VALUES (?, ?, ?, 'organization', ?, ?)`,
        [body.templateKey, body.name, body.description || null, organisationId, userId],
      );
      const templateId = (tResult as any).insertId;

      for (const line of body.lines) {
        validateLine(line);
        await conn.execute(
          `INSERT INTO account_template_lines (template_id, l3_parent_code, code, name, account_type, normal_side, is_postable, description, display_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [templateId, line.l3_parent_code, line.code, line.name,
            line.account_type, line.normal_side, line.is_postable ?? 1,
            line.description || null, line.display_order || 0],
        );
      }

      await conn.commit();
      return templateId;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async updateTemplate(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE account_templates SET name = COALESCE(?, name), description = COALESCE(?, description) WHERE id = ?`,
      [body.name ?? null, body.description ?? null, id],
    );

    if (body.lines && Array.isArray(body.lines)) {
      await pool.execute(`DELETE FROM account_template_lines WHERE template_id = ?`, [id]);
      for (const line of body.lines) {
        await pool.execute(
          `INSERT INTO account_template_lines (template_id, l3_parent_code, code, name, account_type, normal_side, is_postable, description, display_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, line.l3_parent_code, line.code, line.name,
            line.account_type, line.normal_side, line.is_postable ?? 1,
            line.description || null, line.display_order || 0],
        );
      }
    }
  },

  async deactivateTemplate(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute(`UPDATE account_templates SET is_active = 0 WHERE id = ?`, [id]);
  },

  async resolveL3Parent(l3Code: string): Promise<number | null> {
    const pool = getPool();
    return resolveL3ParentOn(pool, l3Code);
  },

  async generateOrgCode(orgId: number, baseCode: string): Promise<string> {
    const pool = getPool();
    return generateOrgCodeOn(pool, orgId, baseCode);
  },

  async checkAccountExists(orgId: number, code: string): Promise<boolean> {
    const pool = getPool();
    return checkAccountExistsOn(pool, orgId, code);
  },

  async findActiveOrganisation(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM organisations WHERE id = ? AND is_active = 1 AND deleted_at IS NULL`, [orgId],
    );
    return rows;
  },

  async applyTemplateTransaction(
    templateId: number,
    orgId: number,
    lines: any[],
    policy: TemplateApplyPolicy,
  ): Promise<TemplateApplyResult> {
    const pool = getPool();
    const conn = await pool.getConnection();
    const created: number[] = [];
    const skipped: { code: string; name: string }[] = [];
    try {
      await conn.beginTransaction();

      for (const line of lines) {
        const l3ParentId = await policy.validateParent(line);
        const finalCode = await generateOrgCodeOn(conn, orgId, line.code);
        const exists = await checkAccountExistsOn(conn, orgId, finalCode);
        if (exists) {
          skipped.push({ code: finalCode, name: line.name });
          continue;
        }

        const [result] = await conn.execute<RowData>(
          `INSERT INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
           VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`,
          [orgId, finalCode, line.name, line.account_type, line.normal_side,
            l3ParentId, line.description || null],
        );
        created.push((result as any).insertId);
      }

      await conn.commit();
      return { created, skipped };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },
};
