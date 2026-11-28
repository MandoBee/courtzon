import { createModuleLogger } from '../../../shared/utils/logger.js';
import { templateManagementRepository } from '../infrastructure/repositories/template-management.repository.js';
import { clearTemplateCache } from './template.service.js';

const log = createModuleLogger('template-versioning');

export async function publishTemplateVersion(
  templateId: number,
  changedBy?: number,
  changeSummary?: string,
): Promise<void> {
  const existing = await templateManagementRepository.findById(templateId);
  if (!existing.length) throw new Error(`Template ${templateId} not found`);

  const tpl = existing[0] as any;
  const newVersion = (tpl.version || 1) + 1;

  await templateManagementRepository.insertVersion(
    templateId, newVersion, tpl, changedBy || null, changeSummary || null,
  );
  await templateManagementRepository.setPublishedVersion(templateId, newVersion);

  log.info({ templateId, newVersion }, 'Template version published');
}

export async function rollbackTemplate(
  templateId: number,
  targetVersion: number,
  changedBy?: number,
): Promise<void> {
  const version = await templateManagementRepository.findVersion(templateId, targetVersion);
  if (!version.length) throw new Error(`Template version ${templateId}:${targetVersion} not found`);

  const v = version[0] as any;

  await templateManagementRepository.applyVersionToTemplate(templateId, v);

  await publishTemplateVersion(templateId, changedBy, `Rollback to version ${targetVersion}`);
  clearTemplateCache(); // G11.14 — admin rollback visible without a restart
  log.info({ templateId, targetVersion }, 'Template rolled back');
}

export async function getTemplateVersions(templateId: number): Promise<any[]> {
  return await templateManagementRepository.listVersions(templateId);
}

export async function updateTemplate(
  templateId: number,
  updates: {
    titleTemplate?: string;
    bodyTemplate?: string;
    actionKey?: string;
    routePattern?: string;
    imageUrl?: string;
    actions?: any;
  },
  changedBy?: number,
): Promise<void> {
  const changed = await templateManagementRepository.updateVersionedTemplateFields(templateId, updates);
  if (!changed) return;

  await publishTemplateVersion(templateId, changedBy, 'Template updated');
  clearTemplateCache(); // G11.14 — admin template updates visible without a restart
}
