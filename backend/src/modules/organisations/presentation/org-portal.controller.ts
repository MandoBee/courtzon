import type { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import * as service from '../application/org-portal.service.js';
import * as orgRepo from '../infrastructure/repositories/org-portal.repository.js';
import { organisationService } from '../application/organisation.service.js';
import { resolveBranchAccessPolicy } from '../domain/organisation-access-model.js';
import { BranchFinancialDetailsSchema, CreateBranchSchema, CreateResourceSchema, OrganisationAccessModelSchema, OrgStaffParamsSchema, UpdateStaffPermissionsSchema } from './organisation.dto.js';
import { auditOrganisationMutation } from './organisation-audit.js';
import { cancellationPolicyRepository } from '../infrastructure/repositories/cancellation-policy.repository.js';
import { branchFinancialRepository } from '../infrastructure/repositories/branch-financial.repository.js';
import { rbacRepository } from '../../rbac/infrastructure/repositories/rbac.repository.js';
import { orgPortalPresentationRepository } from '../infrastructure/repositories/org-portal-presentation.repository.js';
import { recordAudit } from '../../audit-log/index.js';
import { positionService } from '../../financial/application/position.service.js';
import { unifiedSettlementService } from '../../settlement/application/unified-settlement.service.js';
import { ASSIGNABLE_ORG_ROLE_SLUGS } from '../domain/org-staff-roles.js';

/**
 * Single source of truth for assignable staff roles.
 *
 * The domain constant is the authoritative allowlist (the repository also uses
 * it for the runtime lookup). Deriving the request schema from it prevents the
 * validation layer from drifting away from the service layer.
 */
const ASSIGNABLE_ROLES = [...ASSIGNABLE_ORG_ROLE_SLUGS] as [string, ...string[]];
// Legacy `/payment-settings` payload keys that this endpoint actually applies.
// Any other key (except the explicit tax_id rejection) is ignored and must not
// be reported as updated in the audit trail.
const PAYMENT_SETTINGS_INPUT_FIELDS = [
  'account_holder_name',
  'account_number',
  'bank_name',
  'iban',
  'swift_code',
] as const;
const AddStaffSchema = z.object({
  email: z.string().email(),
  roleSlug: z.enum(ASSIGNABLE_ROLES),
  branchIds: z.array(z.number().int().positive()).optional(),
  resourceIds: z.array(z.number().int().positive()).optional(),
  permissionIds: z.array(z.number().int().positive()).optional(),
});
const ChangeStaffRoleSchema = z.object({
  roleSlug: z.enum(ASSIGNABLE_ROLES),
  branchIds: z.array(z.number().int().positive()).optional(),
  resourceIds: z.array(z.number().int().positive()).optional(),
});
const InviteCoachSchema = z.object({
  coachId: z.coerce.number().int().positive(),
  coachSplitPct: z.coerce.number().min(0).max(100),
  orgSplitPct: z.coerce.number().min(0).max(100),
  hourlyRate: z.coerce.number().positive().optional(),
});
const UpdateMemberAccessSchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'banned']),
  note: z.string().max(500).optional(),
});

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 200) || 'branch';

export async function getOrgInfoHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const org = await service.getOrgInfo(parseInt(orgId, 10));
  if (!org) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Organisation not found' });
  return reply.send(org);
}

function getUserId(request: FastifyRequest): number { return (request as any).userId; }

function getUserAgent(request: FastifyRequest): string | undefined {
  const ua = request.headers['user-agent'];
  return typeof ua === 'string' ? ua : undefined;
}

export async function getOrgDashboardHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const dashboard = await service.getOrgDashboard(Number(orgId));
  return reply.send(dashboard);
}

export async function getOrgBookingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const { branchId, resourceId, date, status, paymentStatus, bookingType, page, limit } = request.query as any;
  const filters: any = {};
  if (branchId) filters.branchId = Number(branchId);
  if (resourceId) filters.resourceId = Number(resourceId);
  if (date) filters.date = date;
  if (status) filters.status = status;
  if (paymentStatus) filters.paymentStatus = paymentStatus;
  if (bookingType) filters.bookingType = bookingType;
  if (page) filters.page = Number(page);
  if (limit) filters.limit = Number(limit);
  const { rows, total } = await service.getOrgBookings(parseInt(orgId, 10), filters);
  return reply.send({ data: rows, total, page: filters.page || 1, limit: filters.limit || 20 });
}

export async function getOrgResourcesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const resources = await service.getOrgResources(parseInt(orgId, 10));
  return reply.send(resources);
}

export async function getOrgProductsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const { page, limit, sportId, status, branchId } = request.query as any;
  const products = await service.getOrgProducts(parseInt(orgId, 10), Number(page) || 1, Number(limit) || 20, sportId ? Number(sportId) : undefined, status, branchId ? Number(branchId) : undefined);
  return reply.send(products);
}

// ── Org self-service: organisation profile (D4) ──
export async function updateOrgInfoHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const body: Record<string, unknown> = { ...(request.body as any) };
  // G11.22 P0 — strict validation of the org access model (org portal path is
  // not zod-parsed; enforce the enum explicitly so an invalid value returns a
  // standard 400 VALIDATION_ERROR instead of a raw DB enum error).
  if (body.accessModel !== undefined) {
    const parsed = OrganisationAccessModelSchema.safeParse(body.accessModel);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid access model. Use PUBLIC_CLUB or MEMBERSHIP_CLUB.' });
    }
  }
  // Org self-service must NOT be able to self-verify / (de)activate or change ownership.
  for (const k of ['isVerified', 'isActive', 'is_verified', 'is_active', 'ownerId', 'owner_id']) delete body[k];
  // Identity fields (Name / Type / Country) are super-admin managed — org self-service
  // can view them read-only but never change them.
  for (const k of ['name', 'slug', 'orgTypeId', 'org_type_id', 'countryId', 'country_id']) delete body[k];
  const org = await organisationService.updateOrganisation(oid, body);
  auditOrganisationMutation(request, 'ORGANISATION.UPDATE', 'organisation', oid);
  return reply.send(org);
}

// ── Org self-service: Branches ──
export async function listOrgBranchesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const branches = await orgRepo.listOrgBranches(oid);
  // G11.22 P0 — single authoritative branch-policy resolution. Each branch is
  // tagged with its effective access policy (organisation model + branch type),
  // purely additive: existing consumers keep receiving access_type unchanged.
  const org = await orgRepo.getOrgInfo(oid);
  const accessModel = (org as any)?.access_model ?? 'PUBLIC_CLUB';
  for (const branch of branches) {
    (branch as any).effective_access_policy = resolveBranchAccessPolicy(accessModel, (branch as any).access_type);
  }
  return reply.send(branches);
}

export async function createOrgBranchHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const raw = request.body as any;
  const data = CreateBranchSchema.parse({
    ...raw,
    organisationId: oid,
    slug: raw.slug || slugify(raw.name || ''),
  });
  const branch = await organisationService.createBranch(data);
  auditOrganisationMutation(request, 'BRANCH.CREATE', 'branch', (branch as any)?.id, { organisationId: oid });
  return reply.status(201).send(branch);
}

export async function updateOrgBranchHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, branchId } = request.params as { orgId: string; branchId: string };
  const oid = parseInt(orgId, 10);
  const bid = parseInt(branchId, 10);
  if (!(await orgRepo.branchBelongsToOrg(bid, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Branch does not belong to this organisation' });
  }
  try { await orgRepo.assertUserBranchAccess((request as any).userId, bid, oid); }
  catch (e: any) { return reply.status(403).send({ error: 'FORBIDDEN', message: e.message }); }
  const body = CreateBranchSchema.omit({ organisationId: true, slug: true }).partial().parse(request.body);
  const branch = await organisationService.updateBranch(bid, body);
  auditOrganisationMutation(request, 'BRANCH.UPDATE', 'branch', bid);
  return reply.send(branch);
}

export async function deleteOrgBranchHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, branchId } = request.params as { orgId: string; branchId: string };
  const oid = parseInt(orgId, 10);
  const bid = parseInt(branchId, 10);
  if (!(await orgRepo.branchBelongsToOrg(bid, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Branch does not belong to this organisation' });
  }
  try { await orgRepo.assertUserBranchAccess((request as any).userId, bid, oid); }
  catch (e: any) { return reply.status(403).send({ error: 'FORBIDDEN', message: e.message }); }
  await organisationService.deleteBranch(bid);
  auditOrganisationMutation(request, 'BRANCH.DELETE', 'branch', bid);
  return reply.send({ success: true });
}

export async function getOrgBranchFinancialDetailsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, branchId } = request.params as { orgId: string; branchId: string };
  const oid = parseInt(orgId, 10);
  const bid = parseInt(branchId, 10);
  if (!(await orgRepo.branchBelongsToOrg(bid, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Branch does not belong to this organisation' });
  }
  const details = await organisationService.getBranchFinancialDetails(bid);
  return reply.send({ data: details });
}

export async function updateOrgBranchFinancialDetailsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, branchId } = request.params as { orgId: string; branchId: string };
  const oid = parseInt(orgId, 10);
  const bid = parseInt(branchId, 10);
  if (!(await orgRepo.branchBelongsToOrg(bid, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Branch does not belong to this organisation' });
  }
  const body = BranchFinancialDetailsSchema.parse(request.body);
  const details = await organisationService.upsertBranchFinancialDetails(bid, body);
  auditOrganisationMutation(request, 'BRANCH.FINANCIAL.UPDATE', 'branch', bid);
  return reply.send({ data: details });
}

// ── Org self-service: Resources ──
export async function createOrgResourceHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const data = CreateResourceSchema.parse(request.body);
  if (!(await orgRepo.branchBelongsToOrg(data.branchId, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Target branch does not belong to this organisation' });
  }
  try { await orgRepo.assertUserBranchAccess((request as any).userId, data.branchId, oid); }
  catch (e: any) { return reply.status(403).send({ error: 'FORBIDDEN', message: e.message }); }
  const resource = await organisationService.createResource(data);
  auditOrganisationMutation(request, 'RESOURCE.CREATE', 'resource', (resource as any)?.id, { branchId: data.branchId });
  return reply.status(201).send(resource);
}

export async function updateOrgResourceHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, resourceId } = request.params as { orgId: string; resourceId: string };
  const oid = parseInt(orgId, 10);
  const rid = parseInt(resourceId, 10);
  if (!(await orgRepo.resourceBelongsToOrg(rid, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Resource does not belong to this organisation' });
  }
  const branchId = await orgRepo.getResourceBranchId(rid);
  if (branchId) {
    try { await orgRepo.assertUserBranchAccess((request as any).userId, branchId, oid); }
    catch (e: any) { return reply.status(403).send({ error: 'FORBIDDEN', message: e.message }); }
  }
  const body = CreateResourceSchema.omit({ branchId: true, resourceTypeId: true }).partial().parse(request.body);
  const resource = await organisationService.updateResource(rid, body);
  auditOrganisationMutation(request, 'RESOURCE.UPDATE', 'resource', rid);
  return reply.send(resource);
}

export async function deleteOrgResourceHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, resourceId } = request.params as { orgId: string; resourceId: string };
  const oid = parseInt(orgId, 10);
  const rid = parseInt(resourceId, 10);
  if (!(await orgRepo.resourceBelongsToOrg(rid, oid))) {
    return reply.status(403).send({ error: 'FORBIDDEN', message: 'Resource does not belong to this organisation' });
  }
  const branchId = await orgRepo.getResourceBranchId(rid);
  if (branchId) {
    try { await orgRepo.assertUserBranchAccess((request as any).userId, branchId, oid); }
    catch (e: any) { return reply.status(403).send({ error: 'FORBIDDEN', message: e.message }); }
  }
  await organisationService.deleteResource(rid);
  auditOrganisationMutation(request, 'RESOURCE.DELETE', 'resource', rid);
  return reply.send({ success: true });
}

// ── Org self-service: Staff management (D5) ──
export async function listOrgStaffHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  return reply.send({ data: await service.listOrgStaff(parseInt(orgId, 10)) });
}

export async function addOrgStaffHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const { email, roleSlug, branchIds, resourceIds, permissionIds } = AddStaffSchema.parse(request.body);
  const actorId = (request as any).userId;
  const result = await service.addOrgStaff(oid, email, roleSlug, actorId, branchIds, resourceIds, permissionIds);
  auditOrganisationMutation(request, 'ORG_STAFF.ADD', 'organisation', oid, { staffUserId: result.userId, roleSlug, branchIds, resourceIds });
  return reply.status(201).send(result);
}

export async function getTemplateRolePermissionsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { slug } = request.params as { slug: string };
  const role = await orgRepo.getAssignableOrgRole(slug);
  if (!role) throw new Error('Role not found');
  const permissions = await rbacRepository.getRolePermissionsWithLabels(role.id);
  return reply.send({ data: { roleId: role.id, roleSlug: role.slug, roleName: role.name, permissions } });
}

export async function changeOrgStaffRoleHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, userId } = request.params as { orgId: string; userId: string };
  const oid = parseInt(orgId, 10);
  const targetUserId = parseInt(userId, 10);
  const { roleSlug, branchIds, resourceIds } = ChangeStaffRoleSchema.parse(request.body);
  const actorId = (request as any).userId;
  const result = await service.changeOrgStaffRole(oid, targetUserId, roleSlug, actorId, branchIds, resourceIds);
  auditOrganisationMutation(request, 'ORG_STAFF.UPDATE_ROLE', 'organisation', oid, { staffUserId: targetUserId, roleSlug, branchIds, resourceIds });
  return reply.send(result);
}

export async function removeOrgStaffHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, userId } = request.params as { orgId: string; userId: string };
  const oid = parseInt(orgId, 10);
  const targetUserId = parseInt(userId, 10);
  await service.removeOrgStaff(oid, targetUserId);
  auditOrganisationMutation(request, 'ORG_STAFF.REMOVE', 'organisation', oid, { staffUserId: targetUserId });
  return reply.send({ success: true });
}

export async function getStaffPermissionsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, userId } = request.params as { orgId: string; userId: string };
  const oid = parseInt(orgId, 10);
  const targetUserId = parseInt(userId, 10);
  const result = await service.getStaffPermissions(oid, targetUserId);
  return reply.send({ data: result });
}

export async function updateStaffPermissionsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, userId } = OrgStaffParamsSchema.parse(request.params);
  const { permissionIds } = UpdateStaffPermissionsSchema.parse(request.body);
  const actorId = (request as any).userId;
  const result = await service.updateStaffPermissions(orgId, userId, permissionIds, actorId);
  auditOrganisationMutation(request, 'ORG_STAFF.UPDATE_PERMISSIONS', 'organisation', orgId, { staffUserId: userId, permissionIds });
  return reply.send(result);
}

// ── Org self-service: Coach agreements / invites (D6) ──
export async function listOrgCoachesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  return reply.send({ data: await service.listOrgCoaches(parseInt(orgId, 10)) });
}

export async function listInvitableCoachesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  return reply.send({ data: await service.listInvitableCoaches(parseInt(orgId, 10)) });
}

export async function inviteCoachHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const body = InviteCoachSchema.parse(request.body);
  const actorId = (request as any).userId;
  await service.inviteCoach(oid, { ...body, invitedBy: actorId });
  auditOrganisationMutation(request, 'ORG_COACH.INVITE', 'organisation', oid, { coachId: body.coachId, coachSplitPct: body.coachSplitPct, orgSplitPct: body.orgSplitPct, hourlyRate: body.hourlyRate });
  return reply.status(201).send({ message: 'Invite sent' });
}

export async function respondOrgCoachHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, coachId } = request.params as { orgId: string; coachId: string };
  const body = z.object({ accept: z.boolean() }).parse(request.body);
  const oid = parseInt(orgId, 10);
  const cid = parseInt(coachId, 10);
  await service.respondToCoachAgreement(oid, cid, body.accept);
  auditOrganisationMutation(request, 'ORG_COACH.RESPOND', 'organisation', oid, { coachId: cid, accept: body.accept });
  return reply.send({ success: true, status: body.accept ? 'active' : 'rejected' });
}

export async function removeOrgCoachHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, coachId } = request.params as { orgId: string; coachId: string };
  const oid = parseInt(orgId, 10);
  const cid = parseInt(coachId, 10);
  await service.removeCoachAgreement(oid, cid);
  auditOrganisationMutation(request, 'ORG_COACH.REMOVE', 'organisation', oid, { coachId: cid });
  return reply.send({ success: true });
}

export async function suspendOrgCoachHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, coachId } = request.params as any;
  const actorId = (request as any).userId;
  await service.suspendCoachAgreement(Number(orgId), Number(coachId));
  recordAudit({
    actorId,
    action: 'ORG_COACH.SUSPEND',
    entityType: 'coach_org_agreement',
    entityId: Number(coachId),
    afterState: { organisationId: Number(orgId), status: 'suspended' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ data: { status: 'suspended' } });
}

export async function resumeOrgCoachHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, coachId } = request.params as any;
  const actorId = (request as any).userId;
  await service.resumeCoachAgreement(Number(orgId), Number(coachId));
  recordAudit({
    actorId,
    action: 'ORG_COACH.RESUME',
    entityType: 'coach_org_agreement',
    entityId: Number(coachId),
    afterState: { organisationId: Number(orgId), status: 'active' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ data: { status: 'active' } });
}

export async function endOrgCoachHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, coachId } = request.params as any;
  const actorId = (request as any).userId;
  await service.endCoachAgreement(Number(orgId), Number(coachId));
  recordAudit({
    actorId,
    action: 'ORG_COACH.END',
    entityType: 'coach_org_agreement',
    entityId: Number(coachId),
    afterState: { organisationId: Number(orgId), status: 'ended' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
  return reply.send({ data: { status: 'ended' } });
}

// ── Facility members (branch access / membership — D8) ──
export async function listOrgMembersHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const { status, branchId } = request.query as { status?: string; branchId?: string };
  const filters: { status?: string; branchId?: number } = {};
  if (status) filters.status = status;
  if (branchId) filters.branchId = parseInt(branchId, 10);
  const data = await service.listOrgMembers(parseInt(orgId, 10), filters);
  return reply.send({ data });
}

export async function updateOrgMemberAccessHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, branchId, playerId } = request.params as { orgId: string; branchId: string; playerId: string };
  const oid = parseInt(orgId, 10);
  const bid = parseInt(branchId, 10);
  const pid = parseInt(playerId, 10);
  const { status, note } = UpdateMemberAccessSchema.parse(request.body);
  const reviewerId = (request as any).userId;
  await service.updateOrgMemberAccess(oid, bid, pid, status, reviewerId, note);
  auditOrganisationMutation(request, 'BRANCH_ACCESS.UPDATE_STATUS', 'branch', bid, { playerId: pid, status, note });
  return reply.send({ success: true });
}

export async function getOrgPolicySettingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const settings = await cancellationPolicyRepository.getOrgPolicySettings(parseInt(orgId, 10));
  return reply.send(settings || {});
}

export async function updateOrgPolicySettingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const body = request.body as any;
  if (body.policyLevel) {
    await cancellationPolicyRepository.updateOrgPolicyLevel(oid, body.policyLevel);
  }
  await cancellationPolicyRepository.updateOrgPolicySettings(oid, {
    cancellationBeforeHours: body.cancellationBeforeHours,
    cancellationFeePercentage: body.cancellationFeePercentage,
    cancellationFeeFixed: body.cancellationFeeFixed,
  });
  auditOrganisationMutation(request, 'CANCELLATION_SETTINGS.UPDATE', 'organisation', oid, {
    policyLevel: body.policyLevel,
    cancellationBeforeHours: body.cancellationBeforeHours,
    cancellationFeePercentage: body.cancellationFeePercentage,
    cancellationFeeFixed: body.cancellationFeeFixed,
  });
  return reply.send({ success: true });
}

// ── Subscription requests (org self-service) ──

const RequestSubscriptionSchema = z.object({
  planId: z.coerce.number().int().positive(),
  requestType: z.enum(['NEW_SUBSCRIPTION', 'PLAN_CHANGE', 'RENEWAL']),
  billingCycle: z.enum(['monthly', 'yearly']).optional().default('monthly'),
  paymentMethod: z.enum(['card', 'cash']).optional().default('card'),
  notes: z.string().max(500).optional(),
});

export async function getOrgSubscriptionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const sub = await service.getOrgSubscriptionWithUsage(parseInt(orgId, 10));
  return reply.send(sub);
}

export async function getAvailablePlansHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const plans = await service.getAvailablePlansForOrg(parseInt(orgId, 10));
  return reply.send({ data: plans });
}

export async function submitSubscriptionRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const oid = parseInt(orgId, 10);
  const { planId, requestType, billingCycle, paymentMethod, notes } = RequestSubscriptionSchema.parse(request.body);
  const userId = (request as any).userId;
  const result = await service.submitSubscriptionRequest(oid, userId, planId, requestType, notes, billingCycle, paymentMethod);
  auditOrganisationMutation(request, 'SUBSCRIPTION.REQUEST', 'organisation', oid, { planId, requestType, billingCycle, paymentMethod, notes });
  return reply.status(201).send(result);
}

export async function cancelSubscriptionRequestHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, requestId } = request.params as { orgId: string; requestId: string };
  const userId = (request as any).userId;
  const result = await service.cancelMySubscriptionRequest(parseInt(orgId, 10), parseInt(requestId, 10), userId);
  const { clearSubscriptionCache } = await import('../application/current-subscription.service.js');
  clearSubscriptionCache();
  auditOrganisationMutation(request, 'SUBSCRIPTION.REQUEST.CANCEL', 'organisation_upgrade_request', parseInt(requestId, 10), {});
  return reply.send(result);
}

export async function listOrgSubscriptionRequestsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const requests = await service.listOrgSubscriptionRequests(parseInt(orgId, 10));
  return reply.send({ data: requests });
}

export async function listOrgSubscriptionPeriodsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const periods = await orgRepo.listOrgSubscriptionPeriods(parseInt(orgId, 10));
  return reply.send({ data: periods });
}

export async function getOrgTransactionsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const { page = 1, limit = 20 } = request.query as any;
  const result = await service.getOrgTransactions(parseInt(orgId, 10), Number(page), Number(limit));
  return reply.send(result);
}

export async function getOrgSettlementsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const { page = 1, limit = 20 } = request.query as any;
  const result = await service.getOrgSettlements(parseInt(orgId, 10), Number(page), Number(limit));
  return reply.send(result);
}

/**
 * Organisation outstanding/available-to-settle projection.
 *
 * This is the SAME canonical projection the Super Admin "New Unified Settlement"
 * flow uses (unifiedSettlementService.preview → financial_entitlements
 * AVAILABLE + computeSettlementFinancials). The orgId comes exclusively from the
 * route (:orgId), which is already guarded by requireOrganisationAccess — never
 * from client input. The organisation therefore sees exactly what Super Admin
 * sees for its own organisation, scoped and nothing more.
 */
export async function getOrgSettlementsOutstandingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const result = await unifiedSettlementService.preview(parseInt(orgId, 10));
  return reply.send(result);
}

/**
 * Organisation settlement request — scoped view of the SAME canonical create.
 * The orgId is forced from the route (:orgId, guarded by requireOrganisationAccess)
 * and a client-supplied body organisationId is never trusted. The canonical
 * service recomputes financials from the org's AVAILABLE entitlements server-side
 * (no client-supplied amount), reserves them atomically (unique constraint +
 * row reservation) and emits settlement:created on commit.
 */
export async function createOrgSettlementHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const userId = getUserId(request);
  const body = (request.body ?? {}) as any;
  const orgIdNum = parseInt(orgId, 10);
  const detail = await unifiedSettlementService.create({
    orgId: orgIdNum,
    excludeEntitlementIds: body.excludeEntitlementIds,
    selectedEntitlementIds: body.selectedEntitlementIds,
    requestedBy: userId,
    requestedByRole: 'org',
    notes: body.notes,
  });
  recordAudit({
    actorId: userId,
    action: 'SETTLEMENT.CREATE',
    entityType: 'settlement',
    entityId: detail.settlement.id,
    afterState: { orgId: orgIdNum, net: detail.settlement.net_amount, direction: detail.settlement.settlement_direction },
    ipAddress: request.ip,
    userAgent: getUserAgent(request),
  });
  return reply.status(201).send(detail);
}

export async function getOrgSettlementDetailHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId, settlementId } = request.params as { orgId: string; settlementId: string };
  const result = await service.getOrgSettlementDetail(parseInt(orgId, 10), parseInt(settlementId, 10));
  if (!result) return reply.status(404).send({ error: 'Settlement not found' });
  return reply.send(result);
}

// ── Announcements ──

export async function listAnnouncementsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const rows = await orgPortalPresentationRepository.listAnnouncements(Number(orgId));
  return reply.send(rows);
}

export async function createAnnouncementHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { orgId } = request.params as any;
  const body = request.body as any;
  const insertId = await orgPortalPresentationRepository.createAnnouncement(Number(orgId), body, userId);
  recordAudit({
    actorId: userId, action: 'ORG_ANNOUNCEMENT.CREATE', entityType: 'org_announcement',
    entityId: insertId, afterState: { title: body.title },
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(201).send({ id: insertId });
}

export async function updateAnnouncementHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { announcementId } = request.params as any;
  const body = request.body as any;
  await orgPortalPresentationRepository.updateAnnouncement(Number(announcementId), body);
  recordAudit({
    actorId: userId, action: 'ORG_ANNOUNCEMENT.UPDATE', entityType: 'org_announcement',
    entityId: Number(announcementId), afterState: body,
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

export async function deleteAnnouncementHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { announcementId } = request.params as any;
  await orgPortalPresentationRepository.deleteAnnouncement(Number(announcementId));
  recordAudit({
    actorId: userId, action: 'ORG_ANNOUNCEMENT.DELETE', entityType: 'org_announcement',
    entityId: Number(announcementId), ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(204).send();
}

export async function publishAnnouncementHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { announcementId } = request.params as any;
  await orgPortalPresentationRepository.publishAnnouncement(Number(announcementId));
  recordAudit({
    actorId: userId, action: 'ORG_ANNOUNCEMENT.PUBLISH', entityType: 'org_announcement',
    entityId: Number(announcementId), ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── Documents & Gallery ──

export async function listOrgDocumentsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const rows = await orgPortalPresentationRepository.listOrgDocuments(Number(orgId));
  return reply.send(rows);
}

export async function deleteOrgDocumentHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { documentId } = request.params as any;
  await orgPortalPresentationRepository.deleteOrgDocument(Number(documentId));
  recordAudit({
    actorId: userId, action: 'ORG_DOCUMENT.DELETE', entityType: 'upload',
    entityId: Number(documentId), ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(204).send();
}

export async function listOrgGalleryHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const rows = await orgPortalPresentationRepository.listOrgGallery(Number(orgId));
  return reply.send(rows);
}

export async function uploadOrgGalleryHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { orgId } = request.params as any;
  // Delegate to existing upload service
  const { uploadService } = await import('../../upload/application/upload.service.js');
  return reply.status(201).send({ message: 'Gallery upload endpoint ready. Use existing upload routes for file upload.' });
}

export async function deleteOrgGalleryHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { imageId } = request.params as any;
  await orgPortalPresentationRepository.deleteOrgGallery(Number(imageId));
  recordAudit({
    actorId: userId, action: 'ORG_GALLERY.DELETE', entityType: 'upload',
    entityId: Number(imageId), ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.status(204).send();
}

// ── Reports ──

export async function getOrgBookingReportHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const query = request.query as any;
  const from = query.from || new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
  const to = query.to || new Date().toISOString().split('T')[0];
  const { rows, summary } = await orgPortalPresentationRepository.getBookingReport(Number(orgId), from, to);
  return reply.send({ data: rows, summary });
}

export async function getOrgRevenueReportHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const query = request.query as any;
  const from = query.from || new Date(Date.now() - 90 * 86400000).toISOString().split('T')[0];
  const to = query.to || new Date().toISOString().split('T')[0];
  const { dailyRevenue, totals } = await orgPortalPresentationRepository.getRevenueReport(Number(orgId), from, to);
  return reply.send({ daily: dailyRevenue, summary: totals });
}

export async function getOrgMemberReportHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const { byStatus, byBranch, total } = await orgPortalPresentationRepository.getMemberReport(Number(orgId));
  return reply.send({ total_members: total.total, by_status: byStatus, by_branch: byBranch });
}

// ── Club Profile ──

export async function getClubProfileHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const rows = await orgPortalPresentationRepository.getClubProfile(Number(orgId));
  if (!rows[0]) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Organisation not found' });
  return reply.send(rows[0]);
}

export async function updateClubProfileHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { orgId } = request.params as any;
  const body = request.body as any;
  await orgPortalPresentationRepository.updateClubProfile(Number(orgId), body);
  recordAudit({
    actorId: userId, action: 'ORG_PROFILE.UPDATE', entityType: 'organisation',
    entityId: Number(orgId), afterState: body,
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── Branch Management ──

export async function listOrgBranchesManageHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const branches = await orgPortalPresentationRepository.listBranchesManage(Number(orgId));
  return reply.send(branches);
}

export async function getOrgBranchDetailHandler(request: FastifyRequest, reply: FastifyReply) {
  const { branchId } = request.params as any;
  const rows = await orgPortalPresentationRepository.getBranchDetailBase(Number(branchId));
  if (!rows[0]) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Branch not found' });
  const branch = rows[0];
  const { sports, amenities } = await orgPortalPresentationRepository.getBranchDetailExtras(Number(branchId));
  branch.sports = sports;
  branch.amenities = amenities.map((a: any) => a.name);
  return reply.send(branch);
}

// ── Working Hours ──

export async function getOrgWorkingHoursHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const branches = await orgPortalPresentationRepository.getWorkingHours(Number(orgId));
  return reply.send(branches);
}

export async function updateBranchHoursHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { branchId } = request.params as any;
  const body = request.body as any;
  await orgPortalPresentationRepository.updateBranchHours(Number(branchId), body);
  recordAudit({
    actorId: userId, action: 'BRANCH_HOURS.UPDATE', entityType: 'branch',
    entityId: Number(branchId), afterState: body,
    ipAddress: request.ip, userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── Payment Settings ──

export async function getOrgPaymentSettingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const oid = Number(orgId);

  // Branches are already scoped by organisation (and ordered by name).
  const orgBranches = await organisationService.listBranches(oid);

  const branches: any[] = [];
  for (const branch of orgBranches) {
    const details = await branchFinancialRepository.getByBranchId(branch.id);
    branches.push({
      id: branch.id,
      name: branch.name,
      // Preserve the legacy response contract while reading the real columns.
      account_holder_name: details?.bank_account_name ?? null,
      account_number: details?.bank_account_number ?? null,
      bank_name: details?.bank_name ?? null,
      iban: details?.iban ?? null,
      swift_code: details?.swift ?? null,
      // No tax_id column exists on branch_financial_details.
      tax_id: null,
    });
  }

  const paymentMethods = await orgPortalPresentationRepository.listPaymentMethods();
  return reply.send({ branches, paymentMethods });
}

export async function updateOrgPaymentSettingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = getUserId(request);
  const { orgId } = request.params as any;
  const oid = Number(orgId);
  const body = (request.body ?? {}) as any;
  const financialDetails = body.financialDetails;

  if (
    !Number.isInteger(Number(body.branchId)) ||
    Number(body.branchId) <= 0 ||
    !financialDetails ||
    typeof financialDetails !== 'object' ||
    Array.isArray(financialDetails)
  ) {
    return reply.status(400).send({
      error: 'VALIDATION_ERROR',
      message: 'branchId and financialDetails are required',
    });
  }

  const branchId = Number(body.branchId);

  // tax_id has no storage column here; reject rather than silently dropping it.
  if (
    financialDetails.tax_id !== undefined &&
    financialDetails.tax_id !== null &&
    String(financialDetails.tax_id).trim() !== ''
  ) {
    return reply.status(400).send({
      error: 'VALIDATION_ERROR',
      message: 'tax_id is not supported for branch payment settings',
    });
  }

  if (!(await orgRepo.branchBelongsToOrg(branchId, oid))) {
    return reply.status(403).send({
      error: 'FORBIDDEN',
      message: 'Branch does not belong to this organisation',
    });
  }

  const current = await branchFinancialRepository.getByBranchId(branchId);

  // Stored-data safety: an empty stored email is normalised to NULL (the column
  // is nullable). A non-empty stored value that is not a valid email is surfaced
  // explicitly instead of being silently replaced or hidden.
  let billingEmail: string | null = current?.billing_email ?? null;
  if (typeof billingEmail === 'string' && billingEmail.trim() === '') {
    billingEmail = null;
  } else if (typeof billingEmail === 'string' && !z.string().email().max(255).safeParse(billingEmail).success) {
    return reply.status(409).send({
      error: 'STORED_DATA_INVALID',
      message: 'Stored billing email is invalid; correct it via branch financial details before updating payment settings',
    });
  }

  // `!== undefined` (not `??`) so an explicitly supplied empty string can clear
  // a field, while omitted fields keep their stored value.
  const pick = (value: any, fallback: any) => (value !== undefined ? value : fallback);
  const mapped = {
    bankId: current?.bank_id ?? null,
    bankBranchId: current?.bank_branch_id ?? null,
    bankName: pick(financialDetails.bank_name, current?.bank_name ?? null),
    bankAccountName: pick(financialDetails.account_holder_name, current?.bank_account_name ?? null),
    bankAccountNumber: pick(financialDetails.account_number, current?.bank_account_number ?? null),
    iban: pick(financialDetails.iban, current?.iban ?? null),
    swift: pick(financialDetails.swift_code, current?.swift ?? null),
    billingAddress: current?.billing_address ?? null,
    billingEmail,
    payoutSchedule: current?.payout_schedule ?? 'monthly',
    currencyId: current?.currency_id ?? null,
  };

  let parsed;
  try {
    parsed = BranchFinancialDetailsSchema.parse(mapped);
  } catch {
    return reply.status(400).send({
      error: 'VALIDATION_ERROR',
      message: 'Invalid financial details',
    });
  }

  await organisationService.upsertBranchFinancialDetails(branchId, parsed);

  recordAudit({
    actorId: userId,
    action: 'ORG_PAYMENT_SETTINGS.UPDATE',
    entityType: 'organisation',
    entityId: oid,
    // Never persist full account numbers, IBAN/SWIFT values or other financial data.
    afterState: {
      branchId,
      // Only supported fields that were actually applied (undefined = not sent).
      updatedFields: PAYMENT_SETTINGS_INPUT_FIELDS.filter(
        (key) => financialDetails[key] !== undefined,
      ),
    },
    ipAddress: request.ip,
    userAgent: getUserAgent(request),
  });
  return reply.send({ success: true });
}

// ── Reviews ──

export async function getOrgReviewsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const { reviews, avg } = await orgPortalPresentationRepository.getOrgReviews(Number(orgId));
  return reply.send({ reviews, summary: avg });
}

// ── Referees ──

export async function listOrgRefereesHandler(_request: FastifyRequest, reply: FastifyReply) {
  const referees = await orgPortalPresentationRepository.listOrgReferees();
  return reply.send(referees);
}

// ── Academies ──

export async function listOrgAcademiesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const programs = await orgPortalPresentationRepository.listOrgAcademies(Number(orgId));
  return reply.send(programs);
}

// ── Leagues ──

export async function listOrgLeaguesHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const leagues = await orgPortalPresentationRepository.listOrgLeagues(Number(orgId));
  return reply.send(leagues);
}

// ── Financial Position ──

export async function getOrgPositionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as { orgId: string };
  const position = await positionService.getOrganisationPositionSummary(Number(orgId));
  return reply.send({ data: position });
}

// ── Club Verification ──

export async function getOrgVerificationHandler(request: FastifyRequest, reply: FastifyReply) {
  const { orgId } = request.params as any;
  const rows = await orgPortalPresentationRepository.getVerificationOrg(Number(orgId));
  const org = rows[0];
  if (!org) return reply.status(404).send({ error: 'NOT_FOUND', message: 'Organisation not found' });
  const { documents, history } = await orgPortalPresentationRepository.getVerificationDetails(Number(orgId));
  return reply.send({ org, documents, history });
}
