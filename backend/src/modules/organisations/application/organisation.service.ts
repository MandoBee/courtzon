import type mysql from 'mysql2/promise';
import { getPool } from '../../../database/mysql.js';
import { normalizeCommissionEntity } from '../../../shared/services/commission-mappers.js';
import { organisationRepository } from '../infrastructure/repositories/organisation.repository.js';
import { branchFinancialRepository } from '../infrastructure/repositories/branch-financial.repository.js';
import { branchRepository } from '../infrastructure/repositories/branch.repository.js';
import { resourceRepository } from '../infrastructure/repositories/resource.repository.js';
import { amenityRepository } from '../infrastructure/repositories/amenity.repository.js';
import { countriesRepository } from '../../countries/infrastructure/repositories/countries.repository.js';
import { NotFoundError, ConflictError, ValidationError } from '../../../shared/errors/app-error.js';
import { canAccessOrganisation } from '../../../shared/middleware/org-access.js';
import { resolveOrganisationMedia } from './organisation-media.util.js';
import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { cancelBookingHandler } from '../../booking/commands/cancel-booking.command.js';
import type { Command } from '../../../shared/command/command-base.js';
import { organisationAdminRepository } from '../infrastructure/repositories/organisation-admin.repository.js';
import {
  mapSubscriptionPlanBase,
  resolvePlanPrice,
  type BillingPeriod,
} from '../../../shared/utils/subscription-plan.util.js';
import { getPlanNumericLimit } from './plan-limits.util.js';

async function loadPlanFeatures(
  planIds: number[],
): Promise<Map<number, import('../../../shared/utils/subscription-plan.util.js').PlanFeature[]>> {
  if (!planIds.length) return new Map();
  const rows = await organisationAdminRepository.findPlanFeatures(planIds);
  const featureMap = new Map<number, import('../../../shared/utils/subscription-plan.util.js').PlanFeature[]>();
  for (const row of rows) {
    const r = row as Record<string, unknown>;
    const planId = r.plan_id as number;
    if (!featureMap.has(planId)) featureMap.set(planId, []);
    featureMap.get(planId)!.push({
      featureKey: r.feature_key as string,
      label: r.label as string,
      valueType: r.value_type as 'numeric' | 'boolean' | 'tier' | 'text',
      value: r.value as string,
      unit: r.unit as string | null,
      sortOrder: r.sort_order as number,
    });
  }
  return featureMap;
}

async function buildPlanFromRows(rows: mysql.RowDataPacket[]) {
  const planMap = new Map<number, any>();
  for (const row of rows) {
    const r = row as Record<string, unknown>;
    const id = r.id as number;
    if (!planMap.has(id)) {
      planMap.set(id, {
        ...mapSubscriptionPlanBase(r),
        commissionRates: [],
      });
    }
    if (r.applicable_entity) {
      planMap.get(id).commissionRates.push({
        entity: r.applicable_entity,
        rate: Number(r.commission_rate),
        type: r.rate_type,
      });
    }
  }
  if (planMap.size) {
    const featureMap = await loadPlanFeatures(Array.from(planMap.keys()));
    for (const [planId, plan] of planMap) {
      plan.features = featureMap.get(planId) || null;
    }
  }
  return Array.from(planMap.values());
}

export class OrganisationService {
  async getSports() {
    return organisationRepository.getSports();
  }

  async getMarketplaceSports() {
    return organisationRepository.getMarketplaceSports();
  }

  async getAllSports() {
    return organisationRepository.getAllSports();
  }

  async getSport(id: number) {
    const sport = await organisationRepository.getSportById(id);
    if (!sport) throw new NotFoundError('Sport');
    return sport;
  }

  async createSport(data: { name: string; slug: string; icon?: string; sortOrder?: number }) {
    const id = await organisationRepository.createSport(data);
    return organisationRepository.getSportById(id);
  }

  async updateSport(id: number, data: { name?: string; slug?: string; icon?: string; sortOrder?: number; isActive?: boolean; showInMarketplace?: boolean }) {
    await organisationRepository.updateSport(id, data);
    return organisationRepository.getSportById(id);
  }

  async deleteSport(id: number) {
    const sport = await organisationRepository.getSportById(id);
    if (!sport) throw new NotFoundError('Sport');
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await organisationAdminRepository.deleteSport(conn, id);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async getOrganisationTypes() {
    return organisationRepository.getOrganisationTypes();
  }

  async createOrganisationType(data: { slug: string; name?: string; description?: string; sortOrder?: number }) {
    const id = await organisationRepository.createOrgType(data);
    const types = await organisationRepository.getOrganisationTypes();
    return types.find((t: any) => t.id === id) || { id, ...data };
  }

  async updateOrganisationType(id: number, data: { name?: string; slug?: string; description?: string; isActive?: boolean; sortOrder?: number }) {
    await organisationRepository.updateOrgType(id, data);
    const types = await organisationRepository.getOrganisationTypes();
    return types.find((t: any) => t.id === id) || { id };
  }

  async deleteOrganisationType(id: number) {
    await organisationRepository.deleteOrgType(id);
  }

  async listOrganisations(filters?: { countryId?: number; typeId?: number; ratingMin?: number; verified?: boolean; active?: boolean; page?: number; limit?: number }) {
    const result = await organisationRepository.findAll(
      filters?.countryId, filters?.typeId, filters?.ratingMin, filters?.verified, filters?.active,
      filters?.page || 1, filters?.limit || 20
    );
    const data = await Promise.all(
      result.data.map(async (org: { id: number; logo_url: string | null; cover_url: string | null }) => {
        const media = await resolveOrganisationMedia(org.id, org.logo_url, org.cover_url);
        return { ...org, ...media };
      }),
    );
    return { ...result, data, page: filters?.page || 1, limit: filters?.limit || 20 };
  }

  async getOrganisation(id: number) {
    const org = await organisationRepository.findById(id);
    if (!org) throw new NotFoundError('Organisation');
    const media = await resolveOrganisationMedia(id, org.logo_url, org.cover_url);
    const attributes = await organisationRepository.getOrgTypeAttributes(org.org_type_id);
    return { ...org, ...media, attributes };
  }

  /**
   * Player-facing storefront/profile view of an organisation. Returns only
   * public, non-sensitive fields (no financial details, CR/tax numbers, owner
   * or document data) plus the org's active branches so a player can discover
   * and book the facility.
   */
  async getStorefront(id: number) {
    const org = await organisationRepository.findById(id);
    if (!org || org.is_active === 0 || org.is_active === false) {
      throw new NotFoundError('Organisation');
    }
    const branches = await branchRepository.findByOrg(id);
    const media = await resolveOrganisationMedia(id, org.logo_url, org.cover_url);
    return {
      id: org.id,
      public_id: org.public_id,
      name: org.name,
      slug: org.slug,
      description: org.description,
      logo_url: media.logo_url,
      cover_url: media.cover_url,
      email: org.email,
      phone: org.phone,
      website: org.website,
      org_type_slug: org.org_type_slug,
      org_type_id: org.org_type_id,
      rating_avg: org.rating_avg,
      rating_count: org.rating_count,
      is_verified: org.is_verified,
      branches: branches.map((b: any) => ({
        id: b.id,
        name: b.name,
        slug: b.slug,
        description: b.description,
        city: b.city,
        address_line1: b.address_line1,
        access_type: b.access_type,
        rating_avg: b.rating_avg,
        images: b.images,
        opening_time: b.opening_time,
        closing_time: b.closing_time,
      })),
    };
  }

  async createOrganisation(data: any, ownerId: number) {
    const existing = await organisationRepository.findBySlug(data.slug);
    if (existing) throw new ConflictError('Organisation slug already exists');
    if (data.newCountry && !data.countryId) {
      const found = await countriesRepository.findByIsoCode(data.newCountry.isoCode);
      data.countryId = found ? found.id : await countriesRepository.create(data.newCountry);
    }
    delete data.newCountry;
    const id = await organisationRepository.create(data, ownerId);
    if (data.attributes) {
      await organisationRepository.saveOrgAttributeValues(id, data.attributes);
    }
    return this.getOrganisation(id);
  }

  async updateOrganisation(id: number, data: any, opts: { adminId?: number | null } = {}) {
    const org = await organisationRepository.findById(id);
    if (!org) throw new NotFoundError('Organisation');
    if (data.slug && data.slug !== org.slug) {
      const existing = await organisationRepository.findBySlug(data.slug);
      if (existing) throw new ConflictError('Organisation slug already exists');
    }
    const mapped = { ...data };
    if (mapped.orgTypeId !== undefined) { mapped.org_type_id = mapped.orgTypeId; delete mapped.orgTypeId; }
    if (mapped.isActive !== undefined) { mapped.is_active = mapped.isActive; delete mapped.isActive; }
    if (mapped.isVerified !== undefined) { mapped.is_verified = mapped.isVerified; delete mapped.isVerified; }
    if (mapped.accessModel !== undefined) { mapped.access_model = mapped.accessModel; delete mapped.accessModel; }

    // Activating an unverified organisation is an approval decision: the org
    // portal guard requires verified AND active, so an activation that leaves
    // is_verified=0 would strand the owner in "Awaiting approval" while the
    // admin list shows Active. Manual activation therefore implies approval
    // unless the caller set isVerified explicitly in the same request.
    const approvesByActivation =
      data.isActive === true && !org.is_active && !org.is_verified && mapped.is_verified === undefined;
    if (approvesByActivation) { mapped.is_verified = true; }

    if (mapped.crNumber !== undefined) { mapped.cr_number = mapped.crNumber; delete mapped.crNumber; }
    if (mapped.countryId !== undefined) { mapped.country_id = mapped.countryId; delete mapped.countryId; }
    if (mapped.logoUrl !== undefined) { mapped.logo_url = mapped.logoUrl; delete mapped.logoUrl; }
    if (mapped.coverUrl !== undefined) { mapped.cover_url = mapped.coverUrl; delete mapped.coverUrl; }
    if (mapped.taxId !== undefined) { mapped.tax_id = mapped.taxId; delete mapped.taxId; }
    if (mapped.taxIdType !== undefined) { mapped.tax_id_type = mapped.taxIdType; delete mapped.taxIdType; }
    await organisationRepository.update(id, mapped);

    if (data.isActive !== undefined && Boolean(data.isActive) !== Boolean(org.is_active)) {
      // Realtime: Organisation Status changed — broadcast after the update persisted.
      // userId targets the owner's socket room so their session scopes refresh
      // live and approval guards stop showing "Awaiting approval" immediately.
      eventBusV2.emit('organisation:status-changed', {
        organisationId: id,
        userId: (org as any).owner_id,
        status: data.isActive ? 'active' : 'suspended',
      });
    }

    if (approvesByActivation) {
      // A single activation action must complete the whole registration
      // lifecycle, consistent with the CREDIT CARD and Registration-Approvals
      // flows. Route through the canonical activation so the subscription is
      // activated, the pending upgrade request is marked approved (clearing it
      // from Registration Approvals) and — for Cash — the platform revenue
      // journal entry (Dr 1120 / Cr 4170) is posted, atomically.
      // If no pending request exists (or the canonical engine defers, e.g. an
      // unpaid Card registration) we fall back to the legacy behaviour so the
      // admin's ability to force-activate is preserved unchanged.
      try {
        const { getOrgPendingSubscriptionRequest } = await import('../infrastructure/repositories/org-portal.repository.js');
        const pending = await getOrgPendingSubscriptionRequest(id);
        if (pending && (await this.routeActivationThroughCanonicalEngine(pending.id, opts.adminId))) {
          if (data.attributes) {
            await organisationRepository.saveOrgAttributeValues(id, data.attributes);
          }
          return this.getOrganisation(id);
        }
      } catch {
        // canonical activation failed synchronously — fall back to legacy
      }

      try { await this.activateSubscription(id); } catch {}
      // Same lifecycle event as the approval flow so the owner's session
      // scopes refresh live (route guards stop showing "Awaiting approval")
      // and the notification platform delivers the approved notification.
      eventBusV2.emit('organisation:approved', {
        organisationId: id,
        userId: (org as any).owner_id,
        name: org.name,
      });
    } else if (data.isVerified === true && !org.is_verified) {
      try { await this.activateSubscription(id); } catch {}
    }

    if (data.attributes) {
      await organisationRepository.saveOrgAttributeValues(id, data.attributes);
    }
    return this.getOrganisation(id);
  }

  /**
   * Run the canonical subscription activation for a pending upgrade request and
   * report whether it fully completed (activated or idempotently already
   * processed). A deferred activation (e.g. unpaid Card) returns false so the
   * caller can fall back to the legacy behaviour.
   */
  private async routeActivationThroughCanonicalEngine(requestId: number, adminId?: number | null): Promise<boolean> {
    const { tryActivateSubscriptionRequest } = await import('./subscription-activation.service.js');
    const activation = await tryActivateSubscriptionRequest(requestId, {
      adminId: adminId ?? null,
      approvalNotes: 'Activated from organisation list',
    });
    return activation.activated === true || activation.alreadyProcessed === true;
  }

  async getBranchFinancialDetails(branchId: number) {
    const branch = await branchRepository.findById(branchId);
    if (!branch) throw new NotFoundError('Branch');
    return branchFinancialRepository.getByBranchId(branchId);
  }

  /**
   * Authorize an actor to read/update a branch's financial details. The branch's
   * organisation is resolved server-side; platform admins and users with access
   * to that organisation are allowed, everyone else is denied (non-revealing 404).
   */
  async assertCanManageBranch(branchId: number, actorId: number): Promise<void> {
    if (!actorId) throw new NotFoundError('Branch');
    const branch = await branchRepository.findById(branchId);
    if (!branch) throw new NotFoundError('Branch');
    const allowed = await canAccessOrganisation(actorId, branch.organisation_id);
    if (!allowed) throw new NotFoundError('Branch');
  }

  async upsertBranchFinancialDetails(branchId: number, data: any) {
    const branch = await branchRepository.findById(branchId);
    if (!branch) throw new NotFoundError('Branch');
    await branchFinancialRepository.upsert(branchId, data);
    return branchFinancialRepository.getByBranchId(branchId);
  }

  async upsertMainBranchFinancialDetails(orgId: number, data: any) {
    const branchId = await branchFinancialRepository.findMainBranchIdForOrg(orgId);
    if (!branchId) throw new NotFoundError('Branch');
    return this.upsertBranchFinancialDetails(branchId, data);
  }

  async deleteOrganisation(id: number) {
    const org = await organisationRepository.findById(id);
    if (!org) throw new NotFoundError('Organisation');

    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const orgBookings = await organisationAdminRepository.findCancellableBookingIds(conn, 'organisation', id);
      for (const b of orgBookings as any[]) {
        const cancelCmd: Command = {
          commandId: `CancelBooking-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          commandType: 'CancelBooking',
          aggregateType: 'booking',
          aggregateId: String(b.id),
          payload: { bookingId: b.id, reason: 'Auto-cancelled: organisation deleted' },
          correlationId: `corr_${Date.now()}`,
        };
        const cancelRes = await commandPipeline.execute(cancelCmd, {
          validate: async () => cancelBookingHandler.validate(cancelCmd),
          execute: async (cmd, c) => cancelBookingHandler.execute(cmd, c),
          events: (cmd, res) => cancelBookingHandler.events!(cmd, res),
        });
        if (cancelRes.status === 'error') throw new Error(`CancelBooking failed: ${cancelRes.message}`);
      }
      await organisationAdminRepository.cascadeDeleteOrganisation(conn, id);
      await organisationAdminRepository.softDeleteOrganisation(conn, id);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async listBranches(orgId: number) {
    return branchRepository.findByOrg(orgId);
  }

  async listBranchesBySport(sportId: number, playerId?: number) {
    return branchRepository.findBySport(sportId, playerId);
  }

  async getBranch(id: number) {
    const branch = await branchRepository.findById(id);
    if (!branch) throw new NotFoundError('Branch');
    return branch;
  }

  async createBranch(data: any) {
    if (!data.countryId && data.organisationId) {
      const org = await organisationRepository.findById(data.organisationId);
      if (org?.country_id) data.countryId = org.country_id;
    }
    if (data.organisationId) {
      const limit = await getPlanNumericLimit(data.organisationId, 'branches', 1);
      const existing = await branchRepository.findByOrg(data.organisationId);
      if (existing.length >= limit) {
        throw new ConflictError(
          `Branch limit reached (max ${limit === Infinity ? 'unlimited' : limit}). Upgrade your plan to add more branches.`,
        );
      }
    }
    const id = await branchRepository.create(data);
    return this.getBranch(id);
  }

  async updateBranch(id: number, data: any) {
    const branch = await branchRepository.findById(id);
    if (!branch) throw new NotFoundError('Branch');
    await branchRepository.update(id, data);
    if (data.isActive !== undefined) {
      await resourceRepository.setActiveByBranch(id, data.isActive);
    }
    return this.getBranch(id);
  }

  async deleteBranch(id: number) {
    const branch = await branchRepository.findById(id);
    if (!branch) throw new NotFoundError('Branch');
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const branchBookings = await organisationAdminRepository.findCancellableBookingIds(conn, 'branch', id);
      for (const b of branchBookings as any[]) {
        const cancelCmd: Command = {
          commandId: `CancelBooking-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          commandType: 'CancelBooking',
          aggregateType: 'booking',
          aggregateId: String(b.id),
          payload: { bookingId: b.id, reason: 'Auto-cancelled: branch deleted' },
          correlationId: `corr_${Date.now()}`,
        };
        const cancelRes = await commandPipeline.execute(cancelCmd, {
          validate: async () => cancelBookingHandler.validate(cancelCmd),
          execute: async (cmd, c) => cancelBookingHandler.execute(cmd, c),
          events: (cmd, res) => cancelBookingHandler.events!(cmd, res),
        });
        if (cancelRes.status === 'error') throw new Error(`CancelBooking failed: ${cancelRes.message}`);
      }
      await organisationAdminRepository.rejectPendingBranchAccess(conn, id);
      await organisationAdminRepository.softDeleteBranchResources(conn, id);
      await organisationAdminRepository.softDeleteBranch(conn, id);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async listResources(branchId: number) {
    return resourceRepository.findByBranch(branchId);
  }

  async getResource(id: number) {
    const resource = await resourceRepository.findById(id);
    if (!resource) throw new NotFoundError('Resource');
    return resource;
  }

  async createResource(data: any) {
    if (data.branchId) {
      const orgRows = await organisationAdminRepository.findBranchOrganisation(data.branchId);
      if (orgRows.length) {
        const orgId = (orgRows[0] as any).organisation_id;
        const limit = await getPlanNumericLimit(orgId, 'resources', Infinity);
        const countRows = await organisationAdminRepository.countOrganisationResources(orgId);
        const count = (countRows[0] as any).cnt || 0;
        if (count >= limit) {
          throw new ConflictError(
            `Resource limit reached (max ${limit === Infinity ? 'unlimited' : limit}). Upgrade your plan to add more resources.`,
          );
        }
      }
    }
    const id = await resourceRepository.create(data);
    if (data.attributes) {
      await resourceRepository.saveResourceAttributeValues(id, data.attributes);
    }
    if (data.peakHours) {
      await resourceRepository.upsertPeakHours(id, data.peakHours);
    }
    return this.getResource(id);
  }

  async updateResource(id: number, data: any) {
    const resource = await resourceRepository.findById(id);
    if (!resource) throw new NotFoundError('Resource');
    await resourceRepository.update(id, data);
    if (data.attributes) {
      await resourceRepository.saveResourceAttributeValues(id, data.attributes);
    }
    return this.getResource(id);
  }

  async deleteResource(id: number) {
    const resource = await resourceRepository.findById(id);
    if (!resource) throw new NotFoundError('Resource');
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const resBookings = await organisationAdminRepository.findCancellableBookingIds(conn, 'resource', id);
      for (const b of resBookings as any[]) {
        const cancelCmd: Command = {
          commandId: `CancelBooking-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          commandType: 'CancelBooking',
          aggregateType: 'booking',
          aggregateId: String(b.id),
          payload: { bookingId: b.id, reason: 'Auto-cancelled: resource deleted' },
          correlationId: `corr_${Date.now()}`,
        };
        const cancelRes = await commandPipeline.execute(cancelCmd, {
          validate: async () => cancelBookingHandler.validate(cancelCmd),
          execute: async (cmd, c) => cancelBookingHandler.execute(cmd, c),
          events: (cmd, res) => cancelBookingHandler.events!(cmd, res),
        });
        if (cancelRes.status === 'error') throw new Error(`CancelBooking failed: ${cancelRes.message}`);
      }
      await organisationAdminRepository.deactivateResource(conn, id);
      await organisationAdminRepository.softDeleteResource(conn, id);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async getResourceTypes() {
    return resourceRepository.getResourceTypes();
  }

  async createResourceType(data: any) {
    const id = await resourceRepository.createResourceType(data);
    return { id, ...data };
  }

  async listAmenities() {
    return amenityRepository.findAllActive();
  }

  async getBranchAmenities(branchId: number) {
    return amenityRepository.findByBranch(branchId);
  }

  async setBranchAmenities(branchId: number, amenityIds: number[]) {
    await amenityRepository.bulkAssign(branchId, amenityIds);
    return this.getBranchAmenities(branchId);
  }

  async listAllPlans() {
    const rows = await organisationAdminRepository.listAllPlanRows();
    return buildPlanFromRows(rows);
  }

  async createPlan(data: {
    planName: string;
    priceMonthly?: number | null;
    priceYearly?: number | null;
    isUnlimited?: boolean;
    durationMonths?: number | null;
    isInternal?: boolean;
    sortOrder?: number;
    applicableOrgTypes?: number[];
    commissionRates?: { entity: string; rate: number; type: string }[];
    features?: { featureKey: string; value: string }[];
  }) {
    const durationMonths = data.isUnlimited ? null : (data.durationMonths ?? null);
    if (!data.isUnlimited && durationMonths == null) {
      throw new ValidationError('Duration months (1-12) is required for a finite plan');
    }
    const pool = getPool();
    const conn = await pool.getConnection();
    let committed = false;
    try {
      await conn.beginTransaction();
      const planId = await organisationAdminRepository.insertPlanRow(conn, [
        data.planName,
        data.isUnlimited ? 0 : (data.priceMonthly ?? null),
        data.isUnlimited ? null : (data.priceYearly ?? null),
        data.isUnlimited ? 1 : 0,
        durationMonths,
        data.applicableOrgTypes?.length ? JSON.stringify(data.applicableOrgTypes.filter(t => t != null)) : null,
        data.isInternal ? 1 : 0,
        data.sortOrder ?? 0,
      ]);
      if (data.commissionRates?.length) {
        const values = data.commissionRates.map(r => {
          const entity = normalizeCommissionEntity(r.entity) ?? r.entity;
          return [planId, entity, r.type, r.rate];
        });
        await organisationAdminRepository.insertPlanRates(conn, values);
      }
      if (data.features?.length) {
        const featureKeys = data.features.map(f => f.featureKey);
        const featRows = await organisationAdminRepository.findFeatureIdsByKeys(conn, featureKeys);
        const featMap = new Map<string, number>();
        for (const fr of featRows) featMap.set(fr.feature_key, fr.id);
        const inserts = data.features
          .filter(f => featMap.has(f.featureKey))
          .map(f => [planId, featMap.get(f.featureKey)!, f.value]);
        if (inserts.length) {
          await organisationAdminRepository.insertPlanFeatures(conn, inserts);
        }
      }
      await conn.commit();
      committed = true;
      return this.listAllPlans();
    } catch (err) {
      if (!committed) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async updatePlan(id: number, data: {
    planName?: string;
    priceMonthly?: number | null;
    priceYearly?: number | null;
    isUnlimited?: boolean;
    durationMonths?: number | null;
    isInternal?: boolean;
    sortOrder?: number;
    applicableOrgTypes?: number[];
    commissionRates?: { entity: string; rate: number; type: string }[];
    features?: { featureKey: string; value: string }[];
  }) {
    const existing = await organisationAdminRepository.findPlanId(id);
    if (!existing.length) throw new NotFoundError('Subscription plan');

    const pool = getPool();
    const conn = await pool.getConnection();
    let committed = false;
    try {
      await conn.beginTransaction();
      const patch: import('../infrastructure/repositories/organisation-admin.repository.js').PlanUpdatePatch = {
        planName: data.planName,
        priceMonthly: data.priceMonthly,
        priceYearly: data.priceYearly,
        isUnlimited: data.isUnlimited,
        isInternal: data.isInternal,
        sortOrder: data.sortOrder,
      };
      // Finite plans must keep an explicit 1-12 month duration.
      if (data.durationMonths !== undefined && !data.isUnlimited) {
        const m = Number(data.durationMonths);
        if (data.durationMonths == null || !Number.isInteger(m) || m < 1 || m > 12) {
          throw new ValidationError('Duration months must be an integer between 1 and 12');
        }
        patch.durationMonths = m;
      }
      if (data.applicableOrgTypes !== undefined) patch.applicableOrgTypes = data.applicableOrgTypes;
      await organisationAdminRepository.updatePlanRow(conn, id, patch);
      if (data.commissionRates !== undefined) {
        await organisationAdminRepository.deletePlanRates(conn, id);
        if (data.commissionRates.length) {
          const values = data.commissionRates.map(r => {
            const entity = normalizeCommissionEntity(r.entity) ?? r.entity;
            return [id, entity, r.type, r.rate];
          });
          await organisationAdminRepository.insertPlanRates(conn, values);
        }
      }
      if (data.features !== undefined) {
        await organisationAdminRepository.deletePlanFeatures(conn, id);
        if (data.features.length) {
          const featureKeys = data.features.map(f => f.featureKey);
          const featRows = await organisationAdminRepository.findFeatureIdsByKeys(conn, featureKeys);
          const featMap = new Map<string, number>();
          for (const fr of featRows) featMap.set(fr.feature_key, fr.id);
          const inserts = data.features
            .filter(f => featMap.has(f.featureKey))
            .map(f => [id, featMap.get(f.featureKey)!, f.value]);
          if (inserts.length) {
            await organisationAdminRepository.insertPlanFeatures(conn, inserts);
          }
        }
      }
      await conn.commit();
      committed = true;
      return this.listAllPlans();
    } catch (err) {
      if (!committed) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async deletePlan(id: number) {
    const existing = await organisationAdminRepository.findPlanId(id);
    if (!existing.length) throw new NotFoundError('Subscription plan');
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await organisationAdminRepository.cancelPlanSubscriptions(conn, id);
      await organisationAdminRepository.deletePlanFeatures(conn, id);
      await organisationAdminRepository.deletePlanRates(conn, id);
      await organisationAdminRepository.deletePlan(conn, id);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async togglePlan(id: number) {
    const existing = await organisationAdminRepository.findTogglePlan(id);
    if (!existing.length) throw new NotFoundError('Subscription plan');
    const newActive = existing[0].is_active ? 0 : 1;
    await organisationAdminRepository.togglePlan(id, newActive);
    return { id, isActive: !!newActive };
  }

  async getAccessRequests(branchId: number) {
    return branchRepository.getPlayerAccessRequests(branchId);
  }

  async approveAccess(branchId: number, playerId: number, reviewerId: number) {
    await branchRepository.approveAccess(branchId, playerId, reviewerId);
  }

  async rejectAccess(branchId: number, playerId: number, reviewerId: number, note?: string) {
    await branchRepository.rejectAccess(branchId, playerId, reviewerId, note || null);
  }

  async getAllAccessRequests(filters?: { status?: string; orgId?: number; branchId?: number }) {
    return branchRepository.getAllAccessRequests(filters);
  }

  async requestAccess(branchId: number, playerId: number) {
    await branchRepository.requestAccess(branchId, playerId);
  }

  async getPlayerAccessStatus(branchId: number, playerId: number) {
    return branchRepository.getPlayerAccessStatus(branchId, playerId);
  }

  async updateAccessStatus(branchId: number, playerId: number, status: string, reviewerId: number, note?: string) {
    await branchRepository.updateAccessStatus(branchId, playerId, status, reviewerId, note);
  }

  async getPlan(id: number) {
    const rows = await organisationAdminRepository.findPlanRows(id);
    if (!rows.length) throw new NotFoundError('Subscription plan');
    const plans = await buildPlanFromRows(rows);
    return plans[0];
  }

  async listSubscriptionPlans() {
    const rows = await organisationAdminRepository.listPublicPlanRows();
    return buildPlanFromRows(rows);
  }

  async getOrgSubscription(orgId: number) {
    const { getCurrentSubscription } = await import('./current-subscription.service.js');
    // Display endpoint: surface expired/cancelled rows too so admins see the
    // real state instead of a misleading "no subscription". Entitlement checks
    // elsewhere keep the default validity gate.
    const sub = await getCurrentSubscription(orgId, undefined, { includeInactive: true });

    if (!sub.exists) return { plan: null, status: 'none' };

    const billingCycle = sub.billingCycle as BillingPeriod;
    const priceMonthly = null; // prices not in canonical DTO (plan-snapshot may not have them)
    const priceYearly = null;
    const pricing = { priceMonthly, priceYearly, isUnlimited: false };
    const features = sub.features.length ? sub.features : null;

    return {
      id: sub.subscriptionId,
      planId: sub.planId,
      planName: sub.planName,
      price: 0,
      priceMonthly: null,
      priceYearly: null,
      isUnlimited: false,
      billingCycle,
      features,
      startDate: sub.startDate,
      endDate: sub.endDate,
      status: sub.subscriptionStatus,
      effectiveStatus: sub.effectiveStatus,
      autoRenew: sub.autoRenew,
    };
  }

  async getAllOrganisationSubscriptions(countryId?: number | null) {
    return organisationRepository.getAllOrganisationSubscriptions(countryId);
  }

  async updateOrgSubscription(orgId: number, planId: number, billingCycle: BillingPeriod = 'monthly') {
    const pool = getPool();
    const conn = await pool.getConnection();
    let committed = false;
    try {
      await conn.beginTransaction();

      const plan = await organisationAdminRepository.findPlanForAssignment(conn, planId);
      if (!plan.length) throw new NotFoundError('Subscription plan');
      const p = plan[0];
      if (!p.is_unlimited && billingCycle === 'yearly' && p.price_yearly == null) {
        throw new ValidationError('This plan has no yearly price');
      }
      if (!p.is_unlimited && billingCycle === 'monthly' && p.price_monthly == null) {
        throw new ValidationError('This plan has no monthly price');
      }

      // Build plan snapshot
      const featRows = await organisationAdminRepository.findPlanFeatureRowsForSnapshot(conn, planId);
      const rateRows = await organisationAdminRepository.findPlanRateRowsForSnapshot(conn, planId);
      const planSnapshot = JSON.stringify({
        planName: p.plan_name,
        priceMonthly: p.price_monthly ? Number(p.price_monthly) : null,
        priceYearly: p.price_yearly ? Number(p.price_yearly) : null,
        isUnlimited: !!p.is_unlimited,
        billingCycle,
        features: featRows.map((f: any) => ({ featureKey: f.feature_key, label: f.label, value: String(f.value ?? ''), valueType: f.value_type })),
        commissionRates: rateRows.map((r: any) => ({ entity: r.applicable_entity, amount: Number(r.amount), rateType: r.rate_type })),
      });

      // Single authoritative writer for status + period
      const { writeActiveSubscription } = await import('./subscription-activation.service.js');
      await writeActiveSubscription({
        conn,
        orgId,
        planId,
        billingCycle,
        planSnapshot,
        isUnlimited: !!p.is_unlimited,
      });

      await conn.commit();
      committed = true;
      // Clear resolver cache
      const { clearSubscriptionCache } = await import('./current-subscription.service.js');
      clearSubscriptionCache();
    } catch (e) {
      if (!committed) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw e;
    } finally {
      conn.release();
    }
  }

  async toggleSubscriptionStatus(orgId: number): Promise<{ status: string }> {
    const pool = getPool();
    const conn = await pool.getConnection();
    let committed = false;
    try {
      await conn.beginTransaction();
      const rows = await organisationAdminRepository.findActiveOrSuspendedSubscription(conn, orgId);
      if (!rows.length) throw new NotFoundError('No active or suspended subscription found');

      const sub = rows[0] as any;
      const wasActive = sub.subscription_status === 'active';

      if (wasActive) {
        // Suspend — leaving 'active' is allowed (the single-writer rule protects activation).
        await organisationAdminRepository.suspendSubscription(conn, sub.id);
      } else {
        // Resume — reactivate keeping the existing period via the single authoritative writer.
        const { writeActiveSubscription } = await import('./subscription-activation.service.js');
        await writeActiveSubscription({
          conn,
          orgId,
          planId: sub.plan_id,
          billingCycle: sub.billing_cycle || 'monthly',
          planSnapshot: typeof sub.plan_snapshot === 'string' ? sub.plan_snapshot : (sub.plan_snapshot ? JSON.stringify(sub.plan_snapshot) : '{}'),
          isUnlimited: false,
          keepDates: true,
        });
      }

      await conn.commit();
      committed = true;
      const { clearSubscriptionCache } = await import('./current-subscription.service.js');
      clearSubscriptionCache();

      const newStatus = wasActive ? 'suspended' : 'active';
      // Realtime: broadcast after the change is durably committed.
      // userId targets the owner's socket room (owners are not in the
      // organisation room — user_organisations is never populated).
      eventBusV2.emit('organisation:subscription-status-changed', {
        organisationId: orgId,
        userId: sub.owner_id,
        subscriptionStatus: newStatus,
      });

      return { status: newStatus };
    } catch (e) {
      if (!committed) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw e;
    } finally {
      conn.release();
    }
  }

  async activateSubscription(orgId: number) {
    const pool = getPool();
    const conn = await pool.getConnection();
    let committed = false;
    try {
      await conn.beginTransaction();
      const rows = await organisationAdminRepository.findPendingSubscription(conn, orgId);
      if (!rows.length) throw new NotFoundError('No pending subscription found');

      const sub = rows[0];
      const billingCycle = sub.billing_cycle || 'monthly';

      // Build snapshot + write the active subscription via the single authoritative mechanism
      const { writeActiveSubscription, buildPlanSnapshot } = await import('./subscription-activation.service.js');
      const { isUnlimited, snapshot } = await buildPlanSnapshot(conn, sub.plan_id, billingCycle, sub.plan_name);
      const { startDate, endDate } = await writeActiveSubscription({
        conn,
        orgId,
        planId: sub.plan_id,
        billingCycle,
        planSnapshot: JSON.stringify(snapshot),
        isUnlimited,
      });

      await conn.commit();
      committed = true;
      // Clear resolver cache
      const { clearSubscriptionCache } = await import('./current-subscription.service.js');
      clearSubscriptionCache();

      const prevSubs = await organisationAdminRepository.countOtherSubscriptions(orgId, sub.id);
      const isRenewal = (prevSubs[0] as any).cnt > 0;

      if (isRenewal) {
        eventBusV2.emit('organisation:subscription-renewed', {
          organisationId: orgId,
          planName: sub.plan_name,
          billingCycle,
        });
      }

      return { startDate, endDate, status: 'active' };
    } catch (e) {
      if (!committed) {
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw e;
    } finally {
      conn.release();
    }
  }

  async listSubscriptionFeatures() {
    const rows = await organisationAdminRepository.listSubscriptionFeatureRows();
    return rows.map((r: any) => ({
      id: r.id,
      featureKey: r.feature_key,
      label: r.label,
      valueType: r.value_type,
      unit: r.unit,
      sortOrder: r.sort_order,
    }));
  }

  async getPaymentMethods() {
    const rows = await organisationAdminRepository.listPaymentMethodRows();
    return rows.map((r: any) => ({
      id: r.id, slug: r.slug, name: r.name, icon: r.icon, description: r.description,
      processingFeePct: Number(r.processing_fee_pct), processingFeeFixed: Number(r.processing_fee_fixed),
      requiresApproval: !!r.requires_approval, isActive: !!r.is_active, sortOrder: r.sort_order,
    }));
  }

  async createPaymentMethod(data: any) {
    return organisationAdminRepository.insertPaymentMethod([
      data.slug, data.name, data.icon || null, data.description || null, data.processingFeePct || 0, data.processingFeeFixed || 0, data.requiresApproval ? 1 : 0, data.isActive ? 1 : 0, data.sortOrder || 0,
    ]);
  }

  async updatePaymentMethod(id: number, data: any) {
    await organisationAdminRepository.updatePaymentMethod(id, data);
  }

  async deletePaymentMethod(id: number) {
    await organisationAdminRepository.deletePaymentMethod(id);
  }

  async getGatewayConfigs() {
    return organisationAdminRepository.listGatewayConfigRows();
  }

  async createGatewayConfig(data: any) {
    return organisationAdminRepository.insertGatewayConfig([
      data.paymentMethodId, data.gatewayProvider, data.isActive ? 1 : 0, JSON.stringify(data.config || {}),
    ]);
  }

  async updateGatewayConfig(id: number, data: any) {
    await organisationAdminRepository.updateGatewayConfig(id, data);
  }

  async deleteGatewayConfig(id: number) {
    await organisationAdminRepository.deleteGatewayConfig(id);
  }

  async getBranchHolidays(branchId: number) {
    return branchRepository.getHolidays(branchId);
  }

  async createBranchHoliday(branchId: number, data: any) {
    const id = await branchRepository.createHoliday({ ...data, ownerId: branchId });
    return branchRepository.getHolidays(branchId);
  }

  async updateBranchHoliday(id: number, data: any) {
    await branchRepository.updateHoliday(id, data);
  }

  async deleteBranchHoliday(id: number) {
    await branchRepository.deleteHoliday(id);
  }

  async getResourceMaintenance(resourceId: number) {
    return resourceRepository.getMaintenanceRecords(resourceId);
  }

  async createResourceMaintenance(resourceId: number, data: any, createdBy: number | null = null) {
    // Safe client error when the resource does not exist (NotFoundError → 404).
    await this.getResource(resourceId);
    await resourceRepository.createMaintenance({
      resourceId,
      reason: data.reason,
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
      isActive: data.isActive,
      createdBy,
    });
    return resourceRepository.getMaintenanceRecords(resourceId);
  }

  async updateResourceMaintenance(id: number, data: any) {
    const existing = await resourceRepository.findMaintenanceById(id);
    if (!existing) throw new NotFoundError('Resource maintenance');
    // created_by is deliberately not part of the update.
    await resourceRepository.updateMaintenance(id, {
      reason: data.reason,
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
      isActive: data.isActive,
    });
  }

  async deleteResourceMaintenance(id: number) {
    await resourceRepository.deleteMaintenance(id);
  }

  async upsertResourcePeakHours(resourceId: number, peakHours: any[]) {
    await resourceRepository.upsertPeakHours(resourceId, peakHours);
    return this.getResource(resourceId);
  }

  // ── Admin subscription request management ──

  async listSubscriptionRequests(filters?: {
    status?: string; page?: number; limit?: number;
    type?: string; search?: string; dateFrom?: string; dateTo?: string;
    sortBy?: string; sortDir?: string; orgId?: number;
  }) {
    const { listSubscriptionRequests } = await import('../infrastructure/repositories/org-portal.repository.js');
    return listSubscriptionRequests(filters);
  }

  async approveSubscriptionRequest(requestId: number, adminId: number, approvalNotes?: string) {
    const { approveSubscriptionRequest } = await import('../infrastructure/repositories/org-portal.repository.js');
    return approveSubscriptionRequest(requestId, adminId, approvalNotes);
  }

  async activatePendingSubscriptionForOrg(orgId: number, adminId: number) {
    const { activatePendingSubscriptionForOrg } = await import('../infrastructure/repositories/org-portal.repository.js');
    return activatePendingSubscriptionForOrg(orgId, adminId);
  }

  async getSubscriptionRequestDetail(requestId: number) {
    const { getSubscriptionRequestById, getSubscriptionRequestStatusHistory } = await import('../infrastructure/repositories/org-portal.repository.js');
    const req = await getSubscriptionRequestById(requestId);
    if (!req) return null;
    const timeline = await getSubscriptionRequestStatusHistory(requestId);
    return { ...req, timeline };
  }

  async getSubscriptionRequestStats() {
    const { stats: rows, active: subRows, expiring: expRows } =
      await organisationAdminRepository.getSubscriptionRequestStatsRows();
    const s = rows[0] || {};
    return {
      totalRequests: Number(s.total) || 0,
      pending: Number(s.pending_count) || 0,
      approved: Number(s.approved_count) || 0,
      rejected: Number(s.rejected_count) || 0,
      cancelled: Number(s.cancelled_count) || 0,
      approvedToday: Number(s.approved_today) || 0,
      rejectedToday: Number(s.rejected_today) || 0,
      avgApprovalHours: Number(s.avg_approval_hours) || 0,
      activeSubscriptions: Number(subRows[0]?.active_subs) || 0,
      expiringIn30Days: Number(expRows[0]?.expiring) || 0,
    };
  }

  async rejectSubscriptionRequest(requestId: number, adminId: number, reason: string) {
    const { rejectSubscriptionRequest } = await import('../infrastructure/repositories/org-portal.repository.js');
    return rejectSubscriptionRequest(requestId, adminId, reason);
  }

  async reopenSubscriptionRequest(requestId: number, adminId: number) {
    const { reopenSubscriptionRequest } = await import('../infrastructure/repositories/org-portal.repository.js');
    return reopenSubscriptionRequest(requestId, adminId);
  }
}

export const organisationService = new OrganisationService();
