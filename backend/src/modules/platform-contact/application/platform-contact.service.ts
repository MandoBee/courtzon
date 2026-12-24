import { recordAudit } from '../../audit-log/index.js';
import { withTransaction } from '../../../database/database.transaction.js';
import { hasGlobalPermission } from '../../../shared/middleware/org-access.js';
import { systemSettingsService, type SystemSettingsService } from '../../admin/application/system-settings.service.js';
import type { SettingRow } from '../../admin/infrastructure/repositories/system-settings.repository.js';
import {
  PLATFORM_CONTACT_FIELD_PERMISSIONS,
  PLATFORM_CONTACT_FIELDS,
  PLATFORM_CONTACT_KEY_LIST,
  emptyPlatformContact,
  type PlatformContact,
} from '../domain/platform-contact.js';
import type { UpdatePlatformContactInput } from '../presentation/platform-contact.dto.js';

function rowText(row: SettingRow | undefined): string {
  if (!row) return '';
  const value = row.value;
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

function rowIsPublic(row: SettingRow): boolean {
  const raw = row.is_public as unknown;
  return raw === true || Number(raw) === 1;
}

export interface PlatformContactUpdateResult {
  before: PlatformContact;
  after: PlatformContact;
  changedKeys: string[];
}

export interface PlatformContactAuditContext {
  ipAddress?: string;
  userAgent?: string;
}

interface PlannedChange {
  field: keyof PlatformContact;
  key: string;
  value: string;
  oldValue: string;
}

export class PlatformContactService {
  constructor(
    private readonly settings: SystemSettingsService = systemSettingsService,
    private readonly checkPermission: (
      userId: number,
      permissionKey: string,
    ) => Promise<boolean> = hasGlobalPermission,
  ) {}

  private toContact(
    rows: Record<string, SettingRow>,
    publicOnly: boolean,
  ): PlatformContact {
    const contact = emptyPlatformContact();
    for (const { field, key } of PLATFORM_CONTACT_FIELDS) {
      const row = rows[key];
      if (!row) continue;
      if (publicOnly && (row.scope !== 'global' || !rowIsPublic(row))) continue;
      contact[field] = rowText(row);
    }
    return contact;
  }

  async getAdminContact(): Promise<PlatformContact> {
    const rows = await this.settings.getByKeys(PLATFORM_CONTACT_KEY_LIST);
    return this.toContact(rows, false);
  }

  async getPublicContact(): Promise<PlatformContact> {
    const rows = await this.settings.getByKeys(PLATFORM_CONTACT_KEY_LIST);
    return this.toContact(rows, true);
  }

  async updateContact(
    input: UpdatePlatformContactInput,
    userId: number,
    auditContext?: PlatformContactAuditContext,
  ): Promise<PlatformContactUpdateResult> {
    const committed = await withTransaction(async (connection) => {
      const rows = await this.settings.getByKeys(PLATFORM_CONTACT_KEY_LIST, connection);
      const missing = PLATFORM_CONTACT_KEY_LIST.filter((key) => !rows[key]);
      if (missing.length > 0) {
        throw Object.assign(
          new Error('Platform contact settings are not initialized'),
          { statusCode: 500, errorCode: 'PLATFORM_CONTACT_NOT_INITIALIZED' },
        );
      }

      const before = this.toContact(rows, false);
      const changes: PlannedChange[] = [];
      for (const { field, key } of PLATFORM_CONTACT_FIELDS) {
        const nextValue = input[field];
        if (nextValue !== before[field]) {
          changes.push({
            field,
            key,
            value: nextValue,
            oldValue: before[field],
          });
        }
      }

      // Authorize every changed field before any write. A mixed request with
      // even one unauthorized change is rejected as a whole and rolled back.
      for (const change of changes) {
        const requiredPermission = PLATFORM_CONTACT_FIELD_PERMISSIONS[change.field];
        const allowed = await this.checkPermission(userId, requiredPermission);
        if (!allowed) {
          throw Object.assign(
            new Error(
              `Missing permission "${requiredPermission}" to update platform contact field "${change.field}"`,
            ),
            {
              statusCode: 403,
              errorCode: 'PLATFORM_CONTACT_FIELD_FORBIDDEN',
              code: 'PLATFORM_CONTACT_FIELD_FORBIDDEN',
              field: change.field,
              permission: requiredPermission,
            },
          );
        }
      }

      for (const change of changes) {
        await this.settings.updatePlatformContact(change.key, change.value, userId, {
          connection,
          emitEvent: false,
        });
      }

      const afterRows = changes.length > 0
        ? await this.settings.getByKeys(PLATFORM_CONTACT_KEY_LIST, connection)
        : rows;
      const after = this.toContact(afterRows, false);
      const changedKeys = changes.map((change) => change.key);

      if (changes.length > 0) {
        await recordAudit(
          {
            actorId: userId,
            action: 'PLATFORM_CONTACT.UPDATE',
            entityType: 'platform_contact_settings',
            entityId: 'global',
            beforeState: { values: before },
            afterState: { changedKeys, values: after },
            ipAddress: auditContext?.ipAddress,
            userAgent: auditContext?.userAgent,
          },
          connection,
        );
      }

      return { before, after, changedKeys, changes };
    });

    // Settings, history, and the main audit record are committed together.
    // Only after a successful commit do we publish the settings update events.
    if (committed.changes.length > 0) {
      try {
        const { eventBusV2 } = await import('../../../shared/event-bus/index.js');
        for (const change of committed.changes) {
          await eventBusV2.emit('setting:updated' as any, {
            key: change.key,
            oldValue: String(change.oldValue || ''),
            newValue: JSON.stringify(change.value),
            changedBy: userId,
          });
        }
      } catch {
        // Preserve the existing best-effort event behavior. The database
        // mutation and its audit record are already committed.
      }
    }

    return {
      before: committed.before,
      after: committed.after,
      changedKeys: committed.changedKeys,
    };
  }
}

export const platformContactService = new PlatformContactService();
