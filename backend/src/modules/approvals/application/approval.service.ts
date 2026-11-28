import { approvalRequestRepository } from '../infrastructure/repositories/approval-request.repository.js';
import { approvalOrganisationRepository } from '../infrastructure/repositories/approval-organisation.repository.js';
import { rbacRepository } from '../../rbac/infrastructure/repositories/rbac.repository.js';
import {
  NotFoundError,
} from '../../../shared/errors/app-error.js';
import { eventBusV2 } from '../../../shared/event-bus/index.js';

export class ApprovalService {
  async listPendingRegistrations(filters: { status?: string; type?: string; page: number; limit: number }) {
    const total = await approvalRequestRepository.countRegistrationRequests(filters);
    const rows = await approvalRequestRepository.findPendingRegistrationRequests(filters);

    return { data: rows, total, page: filters.page, limit: filters.limit };
  }

  async approveRegistration(adminUserId: number, requestId: number) {
    const requests = await approvalRequestRepository.findPendingRegistrationRequestById(requestId);
    const request = requests[0];
    if (!request) throw new NotFoundError('No pending registration request');

    const { organisation_id: orgId, registration_type: regType, requested_plan_id: planId } = request;

    // 1. For player→seller upgrades: switch role + change org type
    if (regType === 'player' && planId) {
      const shopTypeId = await approvalOrganisationRepository.findOrganisationTypeIdBySlug('shop');
      if (shopTypeId) {
        await approvalOrganisationRepository.updateOrganisationType(shopTypeId, orgId);
      }

      // Clone shop-admin role for this org and assign to owner
      const org = await approvalOrganisationRepository.findOrganisationOwner(orgId);
      if (org) {
        const ownerId = org.owner_id;

        const templateRole = await rbacRepository.getTemplateRoleBySlug('shop-admin');
        if (templateRole) {
          const clonedRoleId = await rbacRepository.cloneRoleForOrg(templateRole.id, orgId);
          const userRoleId = await rbacRepository.assignRole(ownerId, clonedRoleId, ownerId);
          await rbacRepository.setUserRoleScope(userRoleId, [{ scopeType: 'organisation', scopeId: orgId }]);
        }
      }
    }

    // 2. Mark the request approved + activate the subscription through the single authoritative
    //    mechanism. It is idempotent and payment-gated: for card payments that are still pending,
    //    the request stays pending here and the later payment:succeeded event completes it.
    //    Registration requests ('organization'/'seller') also activate (verify) the organisation
    //    inside that transaction — subscription active ⇒ organisation active.
    const { tryActivateSubscriptionRequest } = await import('../../organisations/application/subscription-activation.service.js');
    const activation = await tryActivateSubscriptionRequest(requestId, {
      adminId: adminUserId,
      approvalNotes: 'Approved registration',
    });

    return {
      success: true,
      orgId,
      registrationType: regType,
      activated: activation.activated,
      deferred: activation.deferred,
    };
  }

  async rejectRegistration(adminUserId: number, requestId: number, reason?: string) {
    const requests = await approvalRequestRepository.findPendingRegistrationRequestById(requestId);
    const request = requests[0];
    if (!request) throw new NotFoundError('No pending registration request');

    await approvalRequestRepository.rejectRegistrationRequest(adminUserId, reason || null, requestId);

    // Notify the organisation owner so their UI can reflect the rejected state.
    const owner = await approvalOrganisationRepository.findOrganisationOwner(request.organisation_id);
    const ownerId = owner?.owner_id || null;
    eventBusV2.emit('organisation:rejected', {
      organisationId: request.organisation_id,
      userId: ownerId ?? adminUserId,
      reason,
    });

    return { success: true, orgId: request.organisation_id };
  }
}

export const approvalService = new ApprovalService();
