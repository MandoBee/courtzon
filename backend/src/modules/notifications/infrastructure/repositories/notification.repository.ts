import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import { buildPagination, paginationClause } from '../../../../shared/utils/pagination.js';

type RowData = RowDataPacket[];

function safeParseJSON(value: string): any {
  try { return JSON.parse(value); } catch { return value; }
}

export class NotificationRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async create(data: {
    userId: number;
    title: string;
    body?: string;
    icon?: string;
    categorySlug?: string;
    actionKey?: string;
    actionPayload?: Record<string, any>;
    type?: string;
    priority?: string;
    organisationId?: number;
    branchId?: number;
    senderId?: number;
    relatedEntityType?: string;
    relatedEntityId?: string;
    eventName?: string;
    actions?: any[];
    imageUrls?: Record<string, string>;
    templateId?: number;
    templateVersion?: number;
    renderedTitle?: string;
    renderedBody?: string;
    isPushed?: boolean;
  }, conn?: mysql.PoolConnection): Promise<number | null> {
    const db: mysql.Pool | mysql.PoolConnection = conn ?? this.pool;
    let categoryId: number | null = null;
    if (data.categorySlug) {
      const [catRows] = await db.execute<RowData>(
        'SELECT id FROM notification_categories WHERE slug = ?', [data.categorySlug]
      );
      categoryId = catRows.length ? (catRows[0] as any).id : null;
    }

    let actionId: number | null = null;
    if (data.actionKey) {
      const [actRows] = await db.execute<RowData>(
        'SELECT id FROM notification_actions WHERE action_key = ?', [data.actionKey]
      );
      if (actRows.length) {
        actionId = (actRows[0] as any).id;
      } else {
        const [ins] = await db.execute<ResultSetHeader>(
          'INSERT INTO notification_actions (action_key) VALUES (?)', [data.actionKey]
        );
        actionId = ins.insertId;
      }
    }

    const [result] = await db.execute<ResultSetHeader>(
      `INSERT INTO notifications
       (user_id, category_id, action_id, action_payload, title, body, icon, type, priority,
        organization_id, branch_id, sender_id, related_entity_type, related_entity_id,
        event_name, actions, image_urls, template_id, template_version,
        rendered_title, rendered_body, is_pushed, is_read, created_at)
       SELECT
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
         FALSE, NOW()
       FROM users
       WHERE id = ?`,
      [
        data.userId, categoryId, actionId,
        data.actionPayload ? JSON.stringify(data.actionPayload) : null,
        data.title, data.body || null, data.icon || null,
        data.type || 'info', data.priority || 'normal',
        data.organisationId || null, data.branchId || null,
        data.senderId || null, data.relatedEntityType || null, data.relatedEntityId || null,
        data.eventName || null,
        data.actions ? JSON.stringify(data.actions) : null,
        data.imageUrls ? JSON.stringify(data.imageUrls) : null,
        data.templateId || null, data.templateVersion || null,
        data.renderedTitle || null, data.renderedBody || null,
        data.isPushed ?? false,
        data.userId,
      ]
    );

    // CZ-001 — the INSERT ... SELECT above atomically requires users.id to
    // exist. A hard-deleted/orphan recipient inserts zero rows, which is the
    // canonical `recipient_missing` outcome. Every other SQL failure still
    // propagates untouched.
    if (result.affectedRows === 0) return null;
    if (result.affectedRows !== undefined && result.affectedRows > 1) {
      throw new Error('Notification insert affected more than one row');
    }
    return result.insertId;
  }

  /**
   * Group 4 — true when a notification for (user, event, related entity) already
   * exists. Used for idempotent delivery of business notifications (e.g.
   * `tournament:registration-open`) so repeated domain events never produce
   * duplicate notifications for the same user + entity.
   */
  async hasExisting(
    userId: number,
    eventName: string,
    relatedEntityType?: string,
    relatedEntityId?: string,
  ): Promise<boolean> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id FROM notifications
       WHERE user_id = ? AND event_name = ?
         AND (related_entity_type = ? OR (? IS NULL AND related_entity_type IS NULL))
         AND (related_entity_id = ? OR (? IS NULL AND related_entity_id IS NULL))
       LIMIT 1`,
      [userId, eventName, relatedEntityType ?? null, relatedEntityType ?? null, relatedEntityId ?? null, relatedEntityId ?? null],
    );
    return rows.length > 0;
  }

  /**
   * CZ-LIVE-11 — authoritative recipient-existence check for notification delivery.
   *
   * `notifications.user_id` has FK `fk_notif_user` -> `users.id`. Dispatching to a
   * hard-deleted/orphan user therefore fails the INSERT and silently loses the
   * notification. Both dispatcher paths call this gate BEFORE any INSERT so a
   * missing recipient is deliberately skipped instead of producing an FK error.
   *
   * Existence-only (no `account_status`/`deleted_at` filter) to preserve the
   * existing behaviour for every recipient whose row is present. The optional
   * connection keeps the CQRS dispatch check inside its command transaction.
   */
  async recipientExists(userId: number, conn?: mysql.PoolConnection): Promise<boolean> {
    const db = conn ?? this.pool;
    const [rows] = await db.execute<RowData>(
      `SELECT id FROM users WHERE id = ? LIMIT 1`,
      [userId],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  /**
   * G9-D5-C — authoritative category-permission check (`user_notification_preferences`).
   *
   * Semantics: a user is ALLOWED when there is no explicit preference row for the
   * category (default ON) or the row has `is_allowed = 1`. ONLY an explicit
   * `is_allowed = 0` suppresses delivery. This is the single shared preference
   * gate used by both dispatcher paths.
   */
  async isCategoryAllowed(userId: number, categorySlug: string, conn?: mysql.PoolConnection): Promise<boolean> {
    const db = conn ?? this.pool;
    const [rows] = await db.execute<RowData>(
      `SELECT un.id FROM user_notification_preferences un
       JOIN notification_categories nc ON nc.id = un.category_id
       WHERE un.user_id = ? AND nc.slug = ? AND un.is_allowed = 0
       LIMIT 1`,
      [userId, categorySlug],
    );
    return !(Array.isArray(rows) && rows.length > 0);
  }

  /**
   * G9-D5-C — filter a recipient set to the users NOT explicitly opted out of a
   * category (bulk dispatch). Users without an explicit row are kept (default ON).
   */
  async filterAllowedUserIds(userIds: number[], categorySlug: string, conn?: mysql.PoolConnection): Promise<number[]> {
    if (!userIds.length) return [];
    const db = conn ?? this.pool;
    const placeholders = userIds.map(() => '?').join(', ');
    const [rows] = await db.execute<RowData>(
      `SELECT un.user_id FROM user_notification_preferences un
       JOIN notification_categories nc ON nc.id = un.category_id
       WHERE nc.slug = ? AND un.is_allowed = 0 AND un.user_id IN (${placeholders})`,
      [categorySlug, ...userIds],
    );
    const optedOut = new Set((Array.isArray(rows) ? rows : []).map((r) => Number((r as any).user_id)));
    return userIds.filter((id) => !optedOut.has(id));
  }

  async findByUser(
    userId: number,
    page = 1,
    limit = 20,
    filters?: { actionKey?: string; type?: string; priority?: string; isRead?: boolean },
  ): Promise<{ data: any[]; total: number }> {
    const pag = buildPagination(page, limit);
    const conditions: string[] = ['n.user_id = ?'];
    const params: any[] = [userId];

    if (filters?.actionKey) {
      conditions.push('na.action_key = ?');
      params.push(filters.actionKey);
    }
    if (filters?.type) {
      conditions.push('n.type = ?');
      params.push(filters.type);
    }
    if (filters?.priority) {
      conditions.push('n.priority = ?');
      params.push(filters.priority);
    }
    if (filters?.isRead !== undefined) {
      conditions.push('n.is_read = ?');
      params.push(filters.isRead ? 1 : 0);
    }

    conditions.push('n.deleted_at IS NULL');

    const where = conditions.join(' AND ');

    const [countRows] = await this.pool.execute<RowData>(
      `SELECT COUNT(*) as total FROM notifications n
       LEFT JOIN notification_actions na ON na.id = n.action_id
       WHERE ${where}`, params
    );
    const total = (countRows[0] as any).total;

    const [rows] = await this.pool.execute<RowData>(
      `SELECT n.*, nc.slug as category_slug, na.action_key
       FROM notifications n
       LEFT JOIN notification_categories nc ON nc.id = n.category_id
       LEFT JOIN notification_actions na ON na.id = n.action_id
       WHERE ${where}
       ORDER BY n.created_at DESC${paginationClause(pag)}`,
      params,
    );

    const parsed = (rows as any[]).map((r) => {
      const ap = typeof r.action_payload === 'string' ? safeParseJSON(r.action_payload) : r.action_payload;
      return {
        ...r,
        action_payload: ap,
        action: ap?.route ? ap : null,
      };
    });
    return { data: parsed, total };
  }

  async getUnreadCount(userId: number): Promise<number> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = FALSE AND deleted_at IS NULL',
      [userId]
    );
    return (rows[0] as any).cnt;
  }

  async markAsRead(id: number, userId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE id = ? AND user_id = ?',
      [id, userId]
    );
  }

  async markAllAsRead(userId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE user_id = ? AND is_read = FALSE AND deleted_at IS NULL',
      [userId]
    );
  }

  async archive(id: number, userId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notifications SET archived_at = NOW() WHERE id = ? AND user_id = ?',
      [id, userId]
    );
  }

  async archiveAll(userId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notifications SET archived_at = NOW() WHERE user_id = ? AND archived_at IS NULL AND deleted_at IS NULL',
      [userId]
    );
  }

  async softDelete(id: number, userId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notifications SET deleted_at = NOW() WHERE id = ? AND user_id = ?',
      [id, userId]
    );
  }

  /**
   * CZ-001 — exact-ID, delivery-aware compensation for a failed bulk enqueue.
   *
   * Deletes the supplied notification ids only when NONE of them has any
   * notification_delivery row. The NOT EXISTS is part of the same DELETE so a
   * delivery insert cannot slip between a separate check and the delete. If any
   * delivery exists for any id, the whole chunk is retained (all-or-nothing).
   * It accepts no user/event/channel filter, so it cannot widen into a broad
   * cleanup query. Callers must pass only ids returned by the current operation.
   */
  async hardDeleteByIdsIfNoDelivery(ids: number[]): Promise<number> {
    if (!ids.length) return 0;
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      throw new Error('hardDeleteByIdsIfNoDelivery requires positive safe integer notification ids');
    }
    const placeholders = ids.map(() => '?').join(', ');
    const [result] = await this.pool.execute<ResultSetHeader>(
      `DELETE FROM notifications
        WHERE id IN (${placeholders})
          AND NOT EXISTS (
            SELECT 1 FROM notification_delivery d
             WHERE d.notification_id IN (${placeholders})
          )`,
      [...ids, ...ids],
    );
    return result.affectedRows;
  }

  async getFilters(userId: number): Promise<{ types: string[]; priorities: string[]; counts: { all: number; unread: number; info: number; success: number; warning: number; error: number } }> {
    const [typeRows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT n.type FROM notifications n
       WHERE n.user_id = ? AND n.type IS NOT NULL AND n.type != '' AND n.deleted_at IS NULL
       ORDER BY n.type`, [userId]
    );
    const [priorityRows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT n.priority FROM notifications n
       WHERE n.user_id = ? AND n.priority IS NOT NULL AND n.deleted_at IS NULL
       ORDER BY FIELD(n.priority, 'critical','high','normal','low')`, [userId]
    );
    const [totalRows] = await this.pool.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND deleted_at IS NULL',
      [userId]
    );
    const allTotal = (totalRows[0] as any).cnt;
    const [unreadRows] = await this.pool.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = FALSE AND deleted_at IS NULL',
      [userId]
    );
    const unreadTotal = (unreadRows[0] as any).cnt;
    const [typeCountRows] = await this.pool.execute<RowData>(
      `SELECT n.type, COUNT(*) as cnt FROM notifications n
       WHERE n.user_id = ? AND n.deleted_at IS NULL AND n.type IS NOT NULL AND n.type != ''
       GROUP BY n.type`,
      [userId]
    );
    const typeCounts: Record<string, number> = {};
    for (const r of typeCountRows as any[]) {
      typeCounts[r.type] = r.cnt;
    }
    return {
      types: (typeRows as any[]).map((r: any) => r.type),
      priorities: (priorityRows as any[]).map((r: any) => r.priority),
      counts: {
        all: allTotal,
        unread: unreadTotal,
        info: typeCounts.info || 0,
        success: typeCounts.success || 0,
        warning: typeCounts.warning || 0,
        error: typeCounts.error || 0,
      },
    };
  }

  async getCategories(): Promise<any[]> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id, slug FROM notification_categories WHERE is_active = TRUE ORDER BY sort_order'
    );
    return rows as any[];
  }

  async getUserPreferences(userId: number): Promise<any[]> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT nc.id as category_id, un.is_allowed as isAllowed, un.push_enabled as pushEnabled,
              un.email_enabled as emailEnabled, un.sms_enabled as smsEnabled
       FROM notification_categories nc
       LEFT JOIN user_notification_preferences un ON un.category_id = nc.id AND un.user_id = ?
       WHERE nc.is_active = TRUE
       ORDER BY nc.sort_order`,
      [userId]
    );
    return (rows as any[]).map((r) => ({
      categoryId: r.category_id,
      categorySlug: r.slug,
      isAllowed: r.isAllowed ?? 1,
      pushEnabled: r.pushEnabled ?? 1,
      emailEnabled: r.emailEnabled ?? 0,
      smsEnabled: r.smsEnabled ?? 0,
    }));
  }

  async upsertPreferences(userId: number, preferences: { categoryId: number; isAllowed: boolean; pushEnabled: boolean; emailEnabled: boolean; smsEnabled: boolean }[]) {
    for (const pref of preferences) {
      await this.pool.execute(
        `INSERT INTO user_notification_preferences (user_id, category_id, is_allowed, push_enabled, email_enabled, sms_enabled)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE is_allowed = VALUES(is_allowed), push_enabled = VALUES(push_enabled),
         email_enabled = VALUES(email_enabled), sms_enabled = VALUES(sms_enabled)`,
        [userId, pref.categoryId, pref.isAllowed, pref.pushEnabled, pref.emailEnabled, pref.smsEnabled]
      );
    }
  }
}

export const notificationRepository = new NotificationRepository();
