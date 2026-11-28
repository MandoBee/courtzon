import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface ApprovalOrganisationOwner {
  owner_id: number;
}

function resolveExecutor(executor?: Executor): Executor {
  return executor ?? getPool();
}

export const approvalOrganisationRepository = {
  async findOrganisationTypeIdBySlug(slug: string, executor?: Executor): Promise<number | null> {
    const db = resolveExecutor(executor);
    const [rows] = await db.execute<RowData>(
      `SELECT id FROM organisation_types WHERE slug = ? LIMIT 1`,
      [slug],
    );
    return rows[0]?.id || null;
  },

  async updateOrganisationType(orgTypeId: number, organisationId: number, executor?: Executor): Promise<void> {
    const db = resolveExecutor(executor);
    await db.execute(
      `UPDATE organisations SET org_type_id = ? WHERE id = ?`,
      [orgTypeId, organisationId],
    );
  },

  async findOrganisationOwner(organisationId: number, executor?: Executor): Promise<ApprovalOrganisationOwner | null> {
    const db = resolveExecutor(executor);
    const [rows] = await db.execute<RowData>(
      `SELECT owner_id FROM organisations WHERE id = ?`,
      [organisationId],
    );
    return (rows as any[])[0] || null;
  },
};
