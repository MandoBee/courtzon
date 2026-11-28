import type { FastifyRequest, FastifyReply } from 'fastify';
import { accountTemplateRepository } from '../infrastructure/repositories/account-template.repository.js';
import { recordAudit } from '../../audit-log/index.js';
import { AppError, NotFoundError } from '../../../shared/errors/app-error.js';
import { coaValidator } from '../../financial/application/coa-validator.service.js';

export async function listTemplatesHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await accountTemplateRepository.listTemplates();
  return reply.send({ data: rows });
}

export async function getTemplateHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const templates = await accountTemplateRepository.getTemplateById(Number(id));
  if (!templates.length) throw new NotFoundError('Template');
  const lines = await accountTemplateRepository.getTemplateLines(Number(id));
  return reply.send({ data: { ...(templates as any[])[0], lines } });
}

export async function createTemplateHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const organisationId = body.organisationId ? Number(body.organisationId) : null;

  if (!body.name || !body.templateKey) {
    throw new AppError('name and templateKey are required', 400, 'VALIDATION_ERROR');
  }
  if (!body.lines || !Array.isArray(body.lines) || body.lines.length === 0) {
    throw new AppError('At least one template line is required', 400, 'VALIDATION_ERROR');
  }

  const validateLine = (line: any) => {
    if (!line.l3_parent_code || !line.code || !line.name || !line.account_type || !line.normal_side) {
      throw new AppError('Each template line requires l3_parent_code, code, name, account_type, and normal_side', 400, 'VALIDATION_ERROR');
    }
  };

  const templateId = await accountTemplateRepository.createTemplateTransaction(body, userId, validateLine);
  recordAudit({ actorId: userId, action: 'ACCOUNTING.TEMPLATE.CREATE', entityType: 'account_templates', entityId: templateId, afterState: { name: body.name, templateKey: body.templateKey }, ipAddress: request.ip, userAgent: request.headers['user-agent'] });
  return reply.status(201).send({ data: { id: templateId } });
}

export async function updateTemplateHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await accountTemplateRepository.getTemplateById(Number(id));
  if (!existing.length) throw new NotFoundError('Template');
  const tmpl = (existing as any[])[0];
  if (tmpl.scope === 'system') {
    throw new AppError('System templates are immutable', 403, 'FORBIDDEN');
  }

  await accountTemplateRepository.updateTemplate(Number(id), body);

  recordAudit({ actorId: userId, action: 'ACCOUNTING.TEMPLATE.UPDATE', entityType: 'account_templates', entityId: Number(id), afterState: { name: body.name }, ipAddress: request.ip, userAgent: request.headers['user-agent'] });
  return reply.send({ data: { id: Number(id) } });
}

export async function deactivateTemplateHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const existing = await accountTemplateRepository.getTemplateById(Number(id));
  if (!existing.length) throw new NotFoundError('Template');
  const tmpl = (existing as any[])[0];
  if (tmpl.scope === 'system') {
    throw new AppError('System templates cannot be deactivated', 403, 'FORBIDDEN');
  }

  await accountTemplateRepository.deactivateTemplate(Number(id));
  recordAudit({ actorId: userId, action: 'ACCOUNTING.TEMPLATE.DEACTIVATE', entityType: 'account_templates', entityId: Number(id), ipAddress: request.ip, userAgent: request.headers['user-agent'] });
  return reply.send({ data: { id: Number(id), is_active: 0 } });
}

export async function previewTemplateHandler(request: FastifyRequest, reply: FastifyReply) {
  const { templateId, organisationId } = request.query as any;
  if (!templateId || !organisationId) {
    throw new AppError('templateId and organisationId query params are required', 400, 'VALIDATION_ERROR');
  }

  const lines = await accountTemplateRepository.getTemplateLines(Number(templateId));
  if (!lines.length) throw new NotFoundError('Template or template lines');

  const orgId = Number(organisationId);
  const preview: any[] = [];
  for (const line of lines as any[]) {
    const l3ParentId = await accountTemplateRepository.resolveL3Parent(line.l3_parent_code);
    const finalCode = await accountTemplateRepository.generateOrgCode(orgId, line.code);
    const exists = await accountTemplateRepository.checkAccountExists(orgId, finalCode);
    preview.push({
      template_line_id: line.id,
      l3_parent_code: line.l3_parent_code,
      l3_parent_id: l3ParentId,
      proposed_code: finalCode,
      name: line.name,
      account_type: line.account_type,
      normal_side: line.normal_side,
      is_postable: !!line.is_postable,
      description: line.description,
      already_exists: exists,
      status: exists ? 'skipped' : 'will_create',
    });
  }
  return reply.send({ data: preview });
}

export async function applyTemplateHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const templateId = Number(body.templateId);
  const orgId = Number(body.organisationId);

  if (!templateId || !orgId) {
    throw new AppError('templateId and organisationId are required', 400, 'VALIDATION_ERROR');
  }

  const orgCheck = await accountTemplateRepository.findActiveOrganisation(orgId);
  if (!orgCheck.length) throw new NotFoundError('Organisation');

  const lines = await accountTemplateRepository.getTemplateLines(templateId);
  if (!lines.length) throw new NotFoundError('Template or template lines');

  const { created, skipped } = await accountTemplateRepository.applyTemplateTransaction(templateId, orgId, lines as any[], {
    validateParent: (line: any) => coaValidator.validateTemplateParent(line.l3_parent_code, 'Template Apply'),
  });

  recordAudit({ actorId: userId, action: 'ACCOUNTING.TEMPLATE.APPLY', entityType: 'account_templates', entityId: templateId, afterState: { organisationId: orgId, created: created.length, skipped: skipped.length }, ipAddress: request.ip, userAgent: request.headers['user-agent'] });
  return reply.send({ data: { created: created.length, skipped: skipped.length, skipped_accounts: skipped, created_ids: created } });
}
