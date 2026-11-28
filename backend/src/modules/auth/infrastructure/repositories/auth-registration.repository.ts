import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type Rows<T> = (T & mysql.RowDataPacket)[];

interface OrgTypeRow {
  id: number;
  slug: string;
}

interface SellerPlanRow {
  id: number;
  is_internal: number | boolean | null;
}

interface OrganisationPlanRow {
  id: number;
  plan_name: string;
  applicable_org_types: unknown;
  is_internal: number | boolean | null;
}

/**
 * P7-03 Wave B — Module 14 (auth) business-data access.
 *
 * Owns the SQL previously embedded in auth.service.ts: shop / organisation
 * registration lookups and inserts, subscription + upgrade-request writes, and
 * the active-role lookup used to shape auth responses. Bind order, coercion,
 * row-shape contracts and the `query` vs `execute` choice are preserved exactly;
 * all business decisions remain in AuthService.
 */
export class AuthRegistrationRepository {
  /** Shop org type for seller registration (slug 'shop'). */
  async findShopOrgType(): Promise<Rows<{ id: number }>> {
    const [rows] = await getPool().execute<Rows<{ id: number }>>(
      `SELECT id FROM organisation_types WHERE slug = 'shop' LIMIT 1`
    );
    return rows;
  }

  /** Create the seller's shop organisation; returns the new organisation id. */
  async insertShopOrganisation(input: {
    publicId: string;
    orgTypeId: number;
    ownerId: number;
    name: string;
    slug: string;
    countryId: number;
  }): Promise<number> {
    const [result] = await getPool().execute<mysql.ResultSetHeader>(
      `INSERT INTO organisations (public_id, org_type_id, owner_id, name, slug, country_id, is_verified, is_active)
       VALUES (?, ?, ?, ?, ?, ?, FALSE, FALSE)`,
      [input.publicId, input.orgTypeId, input.ownerId, input.name, input.slug, input.countryId]
    );
    return result.insertId;
  }

  /** Create the mandatory main branch of a newly registered organisation. */
  async insertMainBranch(input: {
    publicId: string;
    organisationId: number;
    slug: string;
    countryId: number;
  }): Promise<void> {
    await getPool().execute(
      `INSERT INTO branches (public_id, organisation_id, name, slug, country_id, access_type, is_active)
       VALUES (?, ?, 'Main Branch', ?, ?, 'open', TRUE)`,
      [input.publicId, input.organisationId, input.slug, input.countryId]
    );
  }

  /** Active plan used by the seller-registration validation branch. */
  async findActiveSellerPlan(planId: number): Promise<Rows<SellerPlanRow>> {
    const [rows] = await getPool().execute<Rows<SellerPlanRow>>(
      'SELECT id, is_internal FROM subscription_plans WHERE id = ? AND is_active = TRUE',
      [planId],
    );
    return rows;
  }

  /** Pending organisation subscription created during either paid registration. */
  async insertOrganisationSubscription(input: {
    organisationId: number;
    planId: number;
    billingCycle: string;
  }): Promise<void> {
    await getPool().execute(
      `INSERT INTO organisation_subscriptions (organisation_id, plan_id, billing_cycle, subscription_status, start_date, end_date, auto_renew)
       VALUES (?, ?, ?, 'pending', NULL, NULL, TRUE)`,
      [input.organisationId, input.planId, input.billingCycle]
    );
  }

  /** Seller registration upgrade request; returns the new request id. */
  async insertSellerUpgradeRequest(input: {
    organisationId: number;
    requestedBy: number;
    requestedPlanId: number | null;
    requestedPlanName: string | null;
    requestedPrice: number | null;
    requestedBillingCycle: string;
    chosenPaymentMethod: string | null;
    metadata: string;
  }): Promise<number> {
    const [result] = await getPool().execute<mysql.ResultSetHeader>(
      `INSERT INTO organisation_upgrade_requests (organisation_id, registration_type, requested_by, requested_plan_id, requested_plan_name, requested_price, requested_billing_cycle, chosen_payment_method, status, metadata)
       VALUES (?, 'seller', ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [input.organisationId, input.requestedBy, input.requestedPlanId, input.requestedPlanName,
       input.requestedPrice, input.requestedBillingCycle, input.chosenPaymentMethod, input.metadata]
    );
    return result.insertId;
  }

  /** Organisation type selected in an organisation registration. */
  async findOrganisationTypeForRegistration(orgTypeId: number): Promise<Rows<OrgTypeRow>> {
    const [rows] = await getPool().execute<Rows<OrgTypeRow>>(
      'SELECT id, slug FROM organisation_types WHERE id = ? AND is_active = TRUE AND deleted_at IS NULL',
      [orgTypeId],
    );
    return rows;
  }

  /** Active plan used by the organisation-registration validation branch. */
  async findOrganisationRegistrationPlan(planId: number): Promise<Rows<OrganisationPlanRow>> {
    const [rows] = await getPool().execute<Rows<OrganisationPlanRow>>(
      'SELECT id, plan_name, applicable_org_types, is_internal FROM subscription_plans WHERE id = ? AND is_active = TRUE',
      [planId],
    );
    return rows;
  }

  /** Active org types used to resolve plan applicability. */
  async findActiveOrganisationTypes(): Promise<Rows<OrgTypeRow>> {
    const [rows] = await getPool().execute<Rows<OrgTypeRow>>(
      'SELECT id, slug FROM organisation_types WHERE is_active = TRUE AND deleted_at IS NULL',
    );
    return rows;
  }

  /** Create the organisation chosen in an organisation registration. */
  async insertOrganisation(input: {
    publicId: string;
    orgTypeId: number;
    ownerId: number;
    name: string;
    slug: string;
    countryId: number;
    website: string | null;
    email: string | null;
  }): Promise<number> {
    const [result] = await getPool().execute<mysql.ResultSetHeader>(
      `INSERT INTO organisations (public_id, org_type_id, owner_id, name, slug, country_id, website, email, is_verified, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, FALSE, FALSE)`,
      [input.publicId, input.orgTypeId, input.ownerId, input.name, input.slug, input.countryId,
       input.website, input.email]
    );
    return result.insertId;
  }

  /** Organisation registration upgrade request; returns the new request id. */
  async insertOrganisationUpgradeRequest(input: {
    organisationId: number;
    requestedBy: number;
    requestedPlanId: number | null;
    requestedOrgTypeId: number;
    requestedPlanName: string | null;
    requestedPrice: number | null;
    requestedBillingCycle: string;
    chosenPaymentMethod: string | null;
    metadata: string;
  }): Promise<number> {
    const [result] = await getPool().execute<mysql.ResultSetHeader>(
      `INSERT INTO organisation_upgrade_requests (organisation_id, registration_type, requested_by, requested_plan_id, requested_org_type_id, requested_plan_name, requested_price, requested_billing_cycle, chosen_payment_method, status, metadata)
       VALUES (?, 'organization', ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [input.organisationId, input.requestedBy, input.requestedPlanId, input.requestedOrgTypeId,
       input.requestedPlanName, input.requestedPrice, input.requestedBillingCycle,
       input.chosenPaymentMethod, input.metadata]
    );
    return result.insertId;
  }

  /**
   * Active role slugs for a user. Kept on `query` (not `execute`) to match the
   * original call exactly; error handling (deny-safe empty roles) stays in the
   * service.
   */
  async findActiveUserRoleSlugs(userId: number): Promise<Rows<{ role_slug: string }>> {
    const [rows] = await getPool().query<Rows<{ role_slug: string }>>(
      `SELECT DISTINCT r.slug as role_slug FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ? AND ur.is_active = TRUE
       AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
       AND r.is_active = TRUE AND r.deleted_at IS NULL`,
      [userId]
    );
    return rows;
  }
}

export const authRegistrationRepository = new AuthRegistrationRepository();
