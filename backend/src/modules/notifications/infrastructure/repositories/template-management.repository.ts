import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface TemplateListFilters {
  q?: string;
  status?: string;
  notification_type_id?: number;
  locale?: string;
}

export interface ManagedTemplateData {
  code: string;
  notification_type_id: number;
  name: string;
  description?: string | null;
  locale: string;
  title_template: string;
  body_template?: string | null;
  content_format?: string;
  action_key?: string | null;
  route_pattern?: string | null;
  image_url?: string | null;
  actions?: any;
  variables?: any;
  is_default?: boolean;
}

export interface SeedTemplate {
  eventName: string;
  locale: string;
  categorySlug: string;
  type: string;
  priority: string;
  titleTemplate: string;
  bodyTemplate: string;
  actionKey: string;
  routePattern: string;
}

function camelToSnake(str: string): string {
  return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/**
 * CZ-LIVE-12 — content equivalence for system-managed tournament templates.
 *
 * Meaningful content/intended state: title, body, category, type, priority,
 * action key, route pattern and the intended active state (the refresh
 * deliberately re-activates these templates).
 * Operational metadata such as `id`, `version` and `updated_at` is excluded:
 * it must never cause, or be advanced by, a no-op startup refresh.
 */
function templateContentMatches(row: RowDataPacket, tpl: SeedTemplate): boolean {
  const stored = (field: string): string => {
    const value = (row as any)[field];
    return value == null ? '' : String(value);
  };
  return Boolean((row as any).is_active)
    && stored('title_template') === tpl.titleTemplate
    && stored('body_template') === tpl.bodyTemplate
    && stored('category_slug') === tpl.categorySlug
    && stored('type') === tpl.type
    && stored('priority') === tpl.priority
    && stored('action_key') === tpl.actionKey
    && stored('route_pattern') === tpl.routePattern;
}

export class TemplateManagementRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findByEventAndLocale(
    eventName: string,
    locale: string,
    conn?: mysql.PoolConnection,
  ): Promise<RowData> {
    const db: mysql.Pool | mysql.PoolConnection = conn ?? this.pool;
    const [rows] = await db.execute<RowData>(
      `SELECT * FROM notification_templates
       WHERE event_name = ? AND locale = ? AND is_active = TRUE
       LIMIT 1`,
      [eventName, locale],
    );
    return rows;
  }

  async findById(templateId: number): Promise<RowData> {
    const [existing] = await this.pool.execute<RowData>(
      'SELECT * FROM notification_templates WHERE id = ?',
      [templateId],
    );
    return existing;
  }

  async insertVersion(
    templateId: number,
    newVersion: number,
    template: any,
    changedBy: number | null,
    changeSummary: string | null,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO notification_template_versions
       (template_id, version, title_template, body_template, action_key, route_pattern, image_url, actions, changed_by, change_summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        templateId,
        newVersion,
        template.title_template,
        template.body_template,
        template.action_key,
        template.route_pattern,
        template.image_url,
        template.actions,
        changedBy,
        changeSummary,
      ],
    );
  }

  async setPublishedVersion(templateId: number, newVersion: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_templates SET version = ?, published_at = NOW() WHERE id = ?',
      [newVersion, templateId],
    );
  }

  async findVersion(templateId: number, targetVersion: number): Promise<RowData> {
    const [version] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_template_versions
       WHERE template_id = ? AND version = ?
       LIMIT 1`,
      [templateId, targetVersion],
    );
    return version;
  }

  async applyVersionToTemplate(templateId: number, version: any): Promise<void> {
    await this.pool.execute(
      `UPDATE notification_templates SET
       title_template = ?, body_template = ?, action_key = ?,
       route_pattern = ?, image_url = ?, actions = ?
       WHERE id = ?`,
      [version.title_template, version.body_template, version.action_key, version.route_pattern, version.image_url, version.actions, templateId],
    );
  }

  async listVersions(templateId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_template_versions
       WHERE template_id = ?
       ORDER BY version DESC`,
      [templateId],
    );
    return rows;
  }

  async updateVersionedTemplateFields(
    templateId: number,
    updates: Record<string, any>,
  ): Promise<boolean> {
    const setParts: string[] = [];
    const params: any[] = [];

    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) continue;
      const col = camelToSnake(key);
      setParts.push(`${col} = ?`);
      params.push(value);
    }

    if (!setParts.length) return false;

    params.push(templateId);
    await this.pool.execute(
      `UPDATE notification_templates SET ${setParts.join(', ')} WHERE id = ?`,
      params,
    );
    return true;
  }

  private buildFilters(filters: TemplateListFilters): { whereClause: string; params: any[] } {
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.q) {
      conditions.push('(t.name LIKE ? OR t.code LIKE ? OR t.event_name LIKE ?)');
      const q = `%${filters.q}%`;
      params.push(q, q, q);
    }
    if (filters.status) {
      conditions.push('t.status = ?');
      params.push(filters.status);
    }
    if (filters.notification_type_id) {
      conditions.push('t.notification_type_id = ?');
      params.push(filters.notification_type_id);
    }
    if (filters.locale) {
      conditions.push('t.locale = ?');
      params.push(filters.locale);
    }

    return { whereClause: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
  }

  async countByFilters(filters: TemplateListFilters): Promise<number> {
    const { whereClause, params } = this.buildFilters(filters);
    const countSql = `SELECT COUNT(*) as total FROM notification_templates t ${whereClause}`;
    const [countRows] = await this.pool.execute<RowData>(countSql, params);
    return (countRows[0] as any).total;
  }

  async listByFilters(
    filters: TemplateListFilters,
    limit: number,
    offset: number,
    sortBy: string,
    sortOrder: string,
  ): Promise<RowData> {
    const { whereClause, params } = this.buildFilters(filters);
    const dataSql = `
      SELECT t.*, nt.code as notification_type_code, nt.name as notification_type_name, nt.event_key
      FROM notification_templates t
      LEFT JOIN notification_types nt ON nt.id = t.notification_type_id
      ${whereClause}
      ORDER BY ${sortBy} ${sortOrder}
      LIMIT ? OFFSET ?
    `;
    // mysql2 formats string placeholders as quoted SQL literals; LIMIT/OFFSET must stay numeric.
    const [rows] = await this.pool.query<RowData>(dataSql, [...params, limit, offset]);
    return rows;
  }

  async findDetailedById(id: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT t.*, nt.code as notification_type_code, nt.name as notification_type_name, nt.event_key
       FROM notification_templates t
       LEFT JOIN notification_types nt ON nt.id = t.notification_type_id
       WHERE t.id = ?`,
      [id],
    );
    return rows;
  }

  async findIdByCode(code: string): Promise<RowData> {
    const [existing] = await this.pool.execute<RowData>(
      'SELECT id FROM notification_templates WHERE code = ?',
      [code],
    );
    return existing;
  }

  async findTypeById(id: number): Promise<RowData> {
    const [typeRows] = await this.pool.execute<RowData>(
      'SELECT id, event_key FROM notification_types WHERE id = ?',
      [id],
    );
    return typeRows;
  }

  async insertManagedTemplate(
    data: ManagedTemplateData,
    eventKey: string,
    createdBy: number | null,
  ): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO notification_templates
       (code, notification_type_id, name, description, event_name, locale, title_template, body_template,
        content_format, action_key, route_pattern, image_url, actions, variables,
        status, is_default, version, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, 1, 1, ?)`,
      [
        data.code,
        data.notification_type_id,
        data.name,
        data.description ?? null,
        eventKey,
        data.locale,
        data.title_template,
        data.body_template ?? null,
        data.content_format ?? 'handlebars',
        data.action_key ?? null,
        data.route_pattern ?? null,
        data.image_url ?? null,
        data.actions ? JSON.stringify(data.actions) : null,
        data.variables ? JSON.stringify(data.variables) : null,
        data.is_default ? 1 : 0,
        createdBy,
      ],
    );
    return result.insertId;
  }

  async findDuplicateIdByCode(code: string, id: number): Promise<RowData> {
    const [dup] = await this.pool.execute<RowData>(
      'SELECT id FROM notification_templates WHERE code = ? AND id != ?',
      [code, id],
    );
    return dup;
  }

  async updateManagedTemplateFields(id: number, data: Record<string, any>): Promise<boolean> {
    const setParts: string[] = [];
    const params: any[] = [];

    const allowedFields: Record<string, string> = {
      code: 'code',
      name: 'name',
      description: 'description',
      locale: 'locale',
      title_template: 'title_template',
      body_template: 'body_template',
      content_format: 'content_format',
      action_key: 'action_key',
      route_pattern: 'route_pattern',
      image_url: 'image_url',
      is_default: 'is_default',
    };

    for (const [key, col] of Object.entries(allowedFields)) {
      if (data[key] !== undefined) {
        setParts.push(`${col} = ?`);
        params.push(data[key]);
      }
    }

    if (data.actions !== undefined) {
      setParts.push('actions = ?');
      params.push(data.actions ? JSON.stringify(data.actions) : null);
    }
    if (data.variables !== undefined) {
      setParts.push('variables = ?');
      params.push(data.variables ? JSON.stringify(data.variables) : null);
    }

    if (!setParts.length) return false;

    params.push(id);
    await this.pool.execute(
      `UPDATE notification_templates SET ${setParts.join(', ')} WHERE id = ?`,
      params,
    );
    return true;
  }

  async archiveDraft(id: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_templates SET is_active = 0, status = "archived" WHERE id = ?',
      [id],
    );
  }

  async findMaxVersion(notificationTypeId: number, locale: string): Promise<RowData> {
    const [maxVersion] = await this.pool.execute<RowData>(
      `SELECT COALESCE(MAX(version), 0) as maxVer FROM notification_templates
       WHERE notification_type_id = ? AND locale = ?`,
      [notificationTypeId, locale],
    );
    return maxVersion;
  }

  async archiveOtherPublished(id: number, notificationTypeId: number, locale: string): Promise<void> {
    await this.pool.execute(
      `UPDATE notification_templates SET status = 'archived' WHERE id != ? AND notification_type_id = ? AND locale = ? AND status = 'published'`,
      [id, notificationTypeId, locale],
    );
  }

  async publishWithVersion(id: number, newVersion: number): Promise<void> {
    await this.pool.execute(
      `UPDATE notification_templates SET status = 'published', version = ?, published_at = NOW() WHERE id = ?`,
      [newVersion, id],
    );
  }

  async setArchived(id: number): Promise<void> {
    await this.pool.execute(
      "UPDATE notification_templates SET status = 'archived' WHERE id = ?",
      [id],
    );
  }

  async duplicateTemplate(newCode: string, createdBy: number | null, sourceId: number): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO notification_templates
       (code, notification_type_id, name, description, event_name, locale, title_template, body_template,
        content_format, action_key, route_pattern, image_url, actions, variables,
        status, is_default, version, is_active, created_by)
       SELECT ?, notification_type_id, CONCAT(name, ' (Copy)'), description, event_name, locale,
              title_template, body_template, content_format, action_key, route_pattern, image_url,
              actions, variables, 'draft', 0, 1, 1, ?
       FROM notification_templates WHERE id = ?`,
      [newCode, createdBy, sourceId],
    );
    return result.insertId;
  }

  async findTypeForVariables(typeId: number): Promise<RowData> {
    const [typeRows] = await this.pool.execute<RowData>(
      'SELECT id, event_key, code FROM notification_types WHERE id = ?',
      [typeId],
    );
    return typeRows;
  }

  async listDistinctStatuses(): Promise<RowData> {
    const [statusRows] = await this.pool.execute<RowData>(
      "SELECT DISTINCT status FROM notification_templates WHERE status IS NOT NULL ORDER BY status",
    );
    return statusRows;
  }

  async listDistinctLocales(): Promise<RowData> {
    const [localeRows] = await this.pool.execute<RowData>(
      "SELECT DISTINCT locale FROM notification_templates WHERE locale IS NOT NULL ORDER BY locale",
    );
    return localeRows;
  }

  async findSeedTemplateId(eventName: string, locale: string): Promise<RowData> {
    const [existing] = await this.pool.execute<RowData>(
      'SELECT id FROM notification_templates WHERE event_name = ? AND locale = ?', [eventName, locale],
    );
    return existing;
  }

  async insertSeedTemplate(tpl: SeedTemplate): Promise<void> {
    await this.pool.execute(
      `INSERT INTO notification_templates
       (event_name, locale, category_slug, type, priority, title_template, body_template, action_key, route_pattern, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
      [tpl.eventName, tpl.locale, tpl.categorySlug, tpl.type, tpl.priority, tpl.titleTemplate, tpl.bodyTemplate, tpl.actionKey, tpl.routePattern],
    );
  }

  /**
   * CZ-LIVE-12 — idempotent refresh of a system-managed tournament template.
   * Returns true only when an UPDATE was actually issued. Identical stored
   * content is skipped so `updated_at` is not refreshed on every startup.
   */
  async refreshTournamentTemplate(tpl: SeedTemplate): Promise<boolean> {
    const [stored] = await this.pool.execute<RowDataPacket[]>(
      `SELECT title_template, body_template, category_slug, type, priority,
              action_key, route_pattern, is_active
       FROM notification_templates
       WHERE event_name = ? AND locale = ?`,
      [tpl.eventName, tpl.locale],
    );
    // Preserve the existing "update all rows for this (event, locale)" behaviour:
    // skip only when every stored row already matches the code-defined copy.
    if (stored.length > 0 && stored.every(row => templateContentMatches(row, tpl))) {
      return false;
    }
    await this.pool.execute(
      `UPDATE notification_templates
       SET title_template = ?, body_template = ?, category_slug = ?, type = ?, priority = ?,
           action_key = ?, route_pattern = ?, is_active = TRUE, updated_at = NOW()
       WHERE event_name = ? AND locale = ?`,
      [tpl.titleTemplate, tpl.bodyTemplate, tpl.categorySlug, tpl.type, tpl.priority, tpl.actionKey, tpl.routePattern, tpl.eventName, tpl.locale],
    );
    return true;
  }
}

export const templateManagementRepository = new TemplateManagementRepository();
