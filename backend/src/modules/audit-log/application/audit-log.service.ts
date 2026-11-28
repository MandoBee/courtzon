import { auditLogRepository } from '../infrastructure/audit-log.repository.js';
import type { AuditLogCreate } from '../infrastructure/audit-log.repository.js';
import { executeAuditWrite } from '../infrastructure/audit-failure.observability.js';

class AuditLogService {
  async record(entry: AuditLogCreate): Promise<void> {
    // Best-effort by design (CZ-023B): business mutations continue when the
    // audit row cannot be persisted. The failure is structured + counted.
    await executeAuditWrite(
      () => auditLogRepository.create(entry),
      {
        source: 'audit_log',
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
      },
    );
  }

  async findRecent(limit?: number, offset?: number) {
    return auditLogRepository.findRecent(limit, offset);
  }

  async findByUser(userId: number, limit?: number, offset?: number) {
    return auditLogRepository.findByUser(userId, limit, offset);
  }

  async findByAction(action: string, limit?: number, offset?: number) {
    return auditLogRepository.findByAction(action, limit, offset);
  }

  async findByFilters(filters: {
    entityType?: string;
    action?: string;
    actorId?: number;
    dateFrom?: string;
    dateTo?: string;
    ipAddress?: string;
    limit?: number;
    offset?: number;
  }) {
    return auditLogRepository.findByFilters(filters);
  }
}

export const auditLogService = new AuditLogService();

export function recordAudit(entry: AuditLogCreate): Promise<void> {
  return auditLogService.record(entry);
}
