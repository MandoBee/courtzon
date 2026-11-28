import { AppError, NotFoundError, ConflictError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { templateManagementRepository } from '../infrastructure/repositories/template-management.repository.js';

const VARIABLE_CATALOG: Record<string, Array<{ key: string; label: string; description: string }>> = {
  'booking.created': [
    { key: 'bookingId', label: 'Booking ID', description: 'The unique booking identifier' },
    { key: 'startTime', label: 'Start Time', description: 'The booking start time' },
    { key: 'endTime', label: 'End Time', description: 'The booking end time' },
    { key: 'location', label: 'Location', description: 'Venue or court name' },
  ],
  'booking.confirmed': [
    { key: 'bookingId', label: 'Booking ID', description: 'The unique booking identifier' },
    { key: 'startTime', label: 'Start Time', description: 'The booking start time' },
    { key: 'amount', label: 'Amount', description: 'The amount paid' },
  ],
  'booking.cancelled': [
    { key: 'bookingId', label: 'Booking ID', description: 'The unique booking identifier' },
    { key: 'reason', label: 'Cancellation Reason', description: 'Why the booking was cancelled' },
  ],
  'booking.reminder': [
    { key: 'bookingId', label: 'Booking ID', description: 'The unique booking identifier' },
    { key: 'startTime', label: 'Start Time', description: 'When the booking starts' },
    { key: 'location', label: 'Location', description: 'Venue or court name' },
  ],
};

const DEFAULT_CATALOG = [
  { key: 'userName', label: 'User Name', description: 'The full name of the recipient' },
  { key: 'userEmail', label: 'User Email', description: 'The email of the recipient' },
];

function getVariableCatalog(notificationTypeId?: number, eventKey?: string) {
  if (eventKey && VARIABLE_CATALOG[eventKey]) {
    return [...DEFAULT_CATALOG, ...VARIABLE_CATALOG[eventKey]];
  }
  return DEFAULT_CATALOG;
}

export const templateManagementService = {
  async list(filters: {
    q?: string;
    status?: string;
    notification_type_id?: number;
    locale?: string;
    page?: number;
    limit?: number;
    sort_by?: string;
    sort_order?: string;
  }) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const offset = (page - 1) * limit;

    const total = await templateManagementRepository.countByFilters(filters);

    const sortBy = filters.sort_by === 'version' ? 't.version' : 't.created_at';
    const sortOrder = filters.sort_order === 'asc' ? 'ASC' : 'DESC';

    const rows = await templateManagementRepository.listByFilters(
      filters,
      String(limit),
      String(offset),
      sortBy,
      sortOrder,
    );

    return {
      data: rows,
      total,
      page,
      limit,
    };
  },

  async getById(id: number) {
    const rows = await templateManagementRepository.findDetailedById(id);
    if (!rows.length) {
      throw new NotFoundError('NotificationTemplate', ErrorCodes.NOTIFICATION_NOT_FOUND);
    }
    return rows[0];
  },

  async create(
    data: {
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
    },
    userId: number | null,
  ) {
    const existing = await templateManagementRepository.findIdByCode(data.code);
    if (existing.length) {
      throw new ConflictError('A template with this code already exists', ErrorCodes.NOTIFICATION_FAILED, { code: data.code });
    }

    const typeRows = await templateManagementRepository.findTypeById(data.notification_type_id);
    if (!typeRows.length) {
      throw new NotFoundError('NotificationType', ErrorCodes.NOTIFICATION_NOT_FOUND);
    }
    const typeInfo = typeRows[0] as any;

    const templateId = await templateManagementRepository.insertManagedTemplate(data, typeInfo.event_key, userId);

    const template = await this.getById(templateId);
    return template;
  },

  async update(
    id: number,
    data: {
      code?: string;
      name?: string;
      description?: string | null;
      locale?: string;
      title_template?: string;
      body_template?: string | null;
      content_format?: string;
      action_key?: string | null;
      route_pattern?: string | null;
      image_url?: string | null;
      actions?: any;
      variables?: any;
      is_default?: boolean;
    },
    userId: number | null,
  ) {
    const existing = await this.getById(id);

    if (existing.status !== 'draft') {
      throw new AppError('Only draft templates can be updated', 400, 'VALIDATION_ERROR', { code: ErrorCodes.VALIDATION_INVALID_VALUE });
    }

    if (data.code && data.code !== existing.code) {
      const dup = await templateManagementRepository.findDuplicateIdByCode(data.code, id);
      if (dup.length) {
        throw new ConflictError('A template with this code already exists', ErrorCodes.NOTIFICATION_FAILED, { code: data.code });
      }
    }

    const updated = await templateManagementRepository.updateManagedTemplateFields(id, data);
    if (!updated) return existing;

    return this.getById(id);
  },

  async delete(id: number, userId: number | null) {
    const existing = await this.getById(id);

    if (existing.status !== 'draft') {
      throw new AppError('Only draft templates can be deleted', 400, 'VALIDATION_ERROR', { code: ErrorCodes.VALIDATION_INVALID_VALUE });
    }

    await templateManagementRepository.archiveDraft(id);
  },

  async publish(id: number, userId: number | null) {
    const existing = await this.getById(id);

    if (existing.status !== 'draft' && existing.status !== 'published') {
      throw new AppError('Only draft or published templates can be published', 400, 'VALIDATION_ERROR', { code: ErrorCodes.VALIDATION_INVALID_VALUE });
    }

    const maxVersion = await templateManagementRepository.findMaxVersion(
      existing.notification_type_id,
      existing.locale,
    );
    const newVersion = (maxVersion[0] as any).maxVer + 1;

    if (existing.status === 'published') {
      await templateManagementRepository.archiveOtherPublished(
        id,
        existing.notification_type_id,
        existing.locale,
      );
    }

    await templateManagementRepository.publishWithVersion(id, newVersion);

    return this.getById(id);
  },

  async archive(id: number, userId: number | null) {
    const existing = await this.getById(id);

    if (existing.status === 'archived') {
      throw new AppError('Template is already archived', 400, 'VALIDATION_ERROR', { code: ErrorCodes.VALIDATION_INVALID_VALUE });
    }

    await templateManagementRepository.setArchived(id);

    return this.getById(id);
  },

  async duplicate(id: number, userId: number | null) {
    const existing = await this.getById(id);

    const newCode = `${existing.code}_copy_${Date.now()}`;

    const duplicateId = await templateManagementRepository.duplicateTemplate(newCode, userId, id);

    return this.getById(duplicateId);
  },

  async preview(id: number, sampleData: Record<string, any>) {
    const existing = await this.getById(id);
    const variableCatalog = getVariableCatalog(existing.notification_type_id, existing.event_key);

    return {
      title_template: existing.title_template,
      body_template: existing.body_template,
      variables: variableCatalog,
      sample_data: sampleData,
    };
  },

  async getVariables(typeId: number) {
    const typeRows = await templateManagementRepository.findTypeForVariables(typeId);
    if (!typeRows.length) {
      throw new NotFoundError('NotificationType', ErrorCodes.NOTIFICATION_NOT_FOUND);
    }
    const typeInfo = typeRows[0] as any;
    return getVariableCatalog(typeId, typeInfo.event_key);
  },

  async getOptions() {
    const statusRows = await templateManagementRepository.listDistinctStatuses();
    const statuses = statusRows.map((r: any) => r.status);

    const localeRows = await templateManagementRepository.listDistinctLocales();
    const locales = localeRows.map((r: any) => r.locale);

    const contentFormats = ['handlebars', 'text', 'html'];

    return { statuses, locales, content_formats: contentFormats };
  },

  SuccessCodes: {
    CREATED: 'TEMPLATE_CREATED' as const,
    UPDATED: 'TEMPLATE_UPDATED' as const,
    DELETED: 'TEMPLATE_DELETED' as const,
    PUBLISHED: 'TEMPLATE_PUBLISHED' as const,
    ARCHIVED: 'TEMPLATE_ARCHIVED' as const,
    DUPLICATED: 'TEMPLATE_DUPLICATED' as const,
  },
};
