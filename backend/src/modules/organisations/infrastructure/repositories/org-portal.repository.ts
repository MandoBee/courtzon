import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import { ValidationError } from '../../../../shared/errors/app-error.js';
import { buildPagination, paginationClause } from '../../../../shared/utils/pagination.js';
import { ASSIGNABLE_ORG_ROLE_SLUGS } from '../../domain/org-staff-roles.js';

export { ASSIGNABLE_ORG_ROLE_SLUGS };

type RowData = mysql.RowDataPacket[];

export async function getOrgInfo(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT id, name, logo_url, cover_url, description, email, phone, website, is_verified, is_active, access_model
     FROM organisations WHERE id = ? AND deleted_at IS NULL`,
    [orgId]
  );
  return rows[0] || null;
}

export async function getOrgStats(orgId: number) {
  const pool = getPool();
  const [bookingRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM bookings WHERE organisation_id = ?`,
    [orgId]
  );
  const [branchRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM branches WHERE organisation_id = ? AND deleted_at IS NULL`,
    [orgId]
  );
  const [resourceRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM resources r
     JOIN branches b ON b.id = r.branch_id
     WHERE b.organisation_id = ? AND r.deleted_at IS NULL`,
    [orgId]
  );
  const [productRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM products WHERE seller_id = ? AND deleted_at IS NULL`,
    [orgId]
  );
  const [recentBookings] = await pool.execute<RowData>(
    `SELECT b.id, b.booking_status as status, b.start_time, u.full_name as user_name, res.name as resource_name
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN resources res ON res.id = b.resource_id
     WHERE b.organisation_id = ?
     ORDER BY b.created_at DESC LIMIT 5`,
    [orgId]
  );
  return {
    totalBookings: bookingRows[0]?.total || 0,
    totalBranches: branchRows[0]?.total || 0,
    totalResources: resourceRows[0]?.total || 0,
    totalProducts: productRows[0]?.total || 0,
    recentBookings,
  };
}

export async function getOrgBookings(orgId: number, filters?: {
  branchId?: number;
  resourceId?: number;
  date?: string;
  status?: string;
  paymentStatus?: string;
  bookingType?: string;
  page?: number;
  limit?: number;
}): Promise<{ rows: any[]; total: number }> {
  const pool = getPool();
  const conditions: string[] = ['b.organisation_id = ?'];
  const params: any[] = [orgId];

  if (filters?.branchId) { conditions.push('b.branch_id = ?'); params.push(filters.branchId); }
  if (filters?.resourceId) { conditions.push('b.resource_id = ?'); params.push(filters.resourceId); }
  if (filters?.date) { conditions.push('b.booking_date = ?'); params.push(filters.date); }
  if (filters?.status) { conditions.push('b.booking_status = ?'); params.push(filters.status); }
  if (filters?.paymentStatus) { conditions.push('b.payment_status = ?'); params.push(filters.paymentStatus); }
  if (filters?.bookingType) { conditions.push('b.booking_type = ?'); params.push(filters.bookingType); }

  const where = ` WHERE ${conditions.join(' AND ')}`;

  const [countRows] = await pool.execute<RowData>(`SELECT COUNT(*) as total FROM bookings b${where}`, params);
  const total = (countRows[0] as any).total;

  const pag = buildPagination(filters?.page, filters?.limit);

  const [rows] = await pool.execute<RowData>(
    `SELECT b.*,
            u.full_name as user_name, u.phone_number as user_phone,
            res.name as resource_name, br.name as branch_name
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN resources res ON res.id = b.resource_id
     JOIN branches br ON br.id = b.branch_id
     ${where}
     ORDER BY b.created_at DESC${paginationClause(pag)}`,
    params,
  );

  return { rows, total };
}

export async function getOrgResources(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT r.*, b.name as branch_name, s.name as sport_name
     FROM resources r
     JOIN branches b ON b.id = r.branch_id
     LEFT JOIN sports s ON s.id = r.sport_id
     WHERE b.organisation_id = ? AND r.deleted_at IS NULL
     ORDER BY b.name, r.name`,
    [orgId]
  );
  return rows;
}

/** True if the branch exists and belongs to the given organisation. */
export async function branchBelongsToOrg(branchId: number, orgId: number): Promise<boolean> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT 1 FROM branches WHERE id = ? AND organisation_id = ? AND deleted_at IS NULL LIMIT 1`,
    [branchId, orgId]
  );
  return rows.length > 0;
}

/** True if the resource exists and its branch belongs to the given organisation. */
export async function resourceBelongsToOrg(resourceId: number, orgId: number): Promise<boolean> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT 1 FROM resources r JOIN branches b ON b.id = r.branch_id
      WHERE r.id = ? AND b.organisation_id = ? AND r.deleted_at IS NULL LIMIT 1`,
    [resourceId, orgId]
  );
  return rows.length > 0;
}

/** Get the branch ID for a resource, or null. */
export async function getResourceBranchId(resourceId: number): Promise<number | null> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT branch_id FROM resources WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [resourceId]
  );
  return (rows[0]?.branch_id as number) ?? null;
}

export async function listOrgBranches(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT * FROM branches WHERE organisation_id = ? AND deleted_at IS NULL ORDER BY name`,
    [orgId]
  );
  return rows;
}

// ── Org staff management (D5) ──────────────────────────────────────────────

// The allowlist lives in the domain layer so request validation and the runtime
// lookup share one source of truth (see `domain/org-staff-roles.ts`). It is
// imported and re-exported at the top of this module.

export async function getOrgOwnerId(orgId: number): Promise<number | null> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT owner_id FROM organisations WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [orgId]
  );
  return (rows[0]?.owner_id as number) ?? null;
}

/** Staff = users holding an org-scoped role on this organisation. */
export async function listOrgStaff(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT u.id            AS user_id,
            u.full_name,
            u.email,
            u.avatar_url,
            r.id            AS role_id,
            r.slug          AS role_slug,
            r.name          AS role_name,
            ur.id           AS user_role_id,
            ur.assigned_at,
            (o.owner_id = u.id) AS is_owner,
            (SELECT GROUP_CONCAT(scope_id) FROM user_role_scopes
              WHERE user_role_id = ur.id AND scope_type = 'branch') AS branch_ids,
            (SELECT GROUP_CONCAT(scope_id) FROM user_role_scopes
              WHERE user_role_id = ur.id AND scope_type = 'resource') AS resource_ids
     FROM user_role_scopes urs
     JOIN user_roles ur ON ur.id = urs.user_role_id
     JOIN roles r       ON r.id = ur.role_id
     JOIN users u       ON u.id = ur.user_id
     JOIN organisations o ON o.id = urs.scope_id
     WHERE urs.scope_type = 'organisation' AND urs.scope_id = ? AND ur.is_active = TRUE
     ORDER BY u.full_name`,
    [orgId]
  );
  return rows.map((r: any) => ({
    ...r,
    branch_ids: r.branch_ids ? (r.branch_ids as string).split(',').map(Number) : [],
    resource_ids: r.resource_ids ? (r.resource_ids as string).split(',').map(Number) : [],
  }));
}

export async function findUserByEmail(email: string) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT id, full_name, email FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

export async function getAssignableOrgRole(slug: string) {
  if (!ASSIGNABLE_ORG_ROLE_SLUGS.includes(slug as any)) return null;
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT id, slug, name, organisation_id
       FROM roles
      WHERE organisation_id IS NULL
        AND slug = ?
        AND deleted_at IS NULL
      LIMIT 1`,
    [slug]
  );
  return rows[0] || null;
}

/**
 * Add (or re-activate) an org-scoped role for a user. Uses INSERT IGNORE on the
 * scope so it never wipes the user's scopes on OTHER organisations.
 * Optionally scopes to specific branches and/or resources.
 */
export async function addStaffScope(userId: number, roleId: number, orgId: number, assignedBy: number, branchIds?: number[], resourceIds?: number[]) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT INTO user_roles (user_id, role_id, assigned_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE is_active = TRUE, assigned_by = VALUES(assigned_by)`,
      [userId, roleId, assignedBy]
    );
    const [urRows] = await conn.execute<RowData>(
      `SELECT id FROM user_roles WHERE user_id = ? AND role_id = ? LIMIT 1`,
      [userId, roleId]
    );
    const userRoleId = urRows[0]?.id as number;
    await conn.execute(
      `INSERT IGNORE INTO user_role_scopes (user_role_id, scope_type, scope_id)
       VALUES (?, 'organisation', ?)`,
      [userRoleId, orgId]
    );
    // Branch-level scoping
    if (branchIds && branchIds.length > 0) {
      const stmt = `INSERT IGNORE INTO user_role_scopes (user_role_id, scope_type, scope_id) VALUES ${branchIds.map(() => '(?, \'branch\', ?)').join(', ')}`;
      const params: any[] = [];
      for (const bid of branchIds) { params.push(userRoleId, bid); }
      await conn.execute(stmt, params);
    }
    // Resource-level scoping
    if (resourceIds && resourceIds.length > 0) {
      const stmt = `INSERT IGNORE INTO user_role_scopes (user_role_id, scope_type, scope_id) VALUES ${resourceIds.map(() => '(?, \'resource\', ?)').join(', ')}`;
      const params: any[] = [];
      for (const rid of resourceIds) { params.push(userRoleId, rid); }
      await conn.execute(stmt, params);
    }
    await conn.commit();
    return userRoleId;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** Check if a user has a branch-scoped role for a specific branch. */
export async function userHasBranchScope(userId: number, branchId: number): Promise<boolean> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT 1 FROM user_role_scopes urs
     JOIN user_roles ur ON ur.id = urs.user_role_id
     WHERE ur.user_id = ? AND ur.is_active = TRUE
       AND urs.scope_type = 'branch' AND urs.scope_id = ?
     LIMIT 1`,
    [userId, branchId]
  );
  return rows.length > 0;
}

/** Check if a user can act on a specific branch (owner, admin, org-scoped, or branch-scoped). */
export async function assertUserBranchAccess(userId: number, branchId: number, orgId: number) {
  const pool = getPool();
  const [ownerRows] = await pool.execute<RowData>(
    `SELECT 1 FROM organisations WHERE id = ? AND owner_id = ? LIMIT 1`,
    [orgId, userId]
  );
  if (ownerRows.length) return;
  const [adminRows] = await pool.execute<RowData>(
    `SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ? AND ur.is_active = TRUE AND r.slug IN ('super_admin', 'super-admin', 'admin')
      LIMIT 1`,
    [userId]
  );
  if (adminRows.length) return;
  const [orgScopeRows] = await pool.execute<RowData>(
    `SELECT 1 FROM user_role_scopes urs
     JOIN user_roles ur ON ur.id = urs.user_role_id
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ? AND ur.is_active = TRUE
       AND urs.scope_type = 'organisation' AND urs.scope_id = ?
       AND p.permission_key = 'branches.manage'
     LIMIT 1`,
    [userId, orgId]
  );
  if (orgScopeRows.length) return;
  const hasBranch = await userHasBranchScope(userId, branchId);
  if (!hasBranch) throw new ValidationError('Access to this branch denied');
}

/**
 * Predicate matching every scope row that belongs to one organisation.
 *
 * `user_role_scopes.scope_id` is polymorphic: it references organisations for
 * organisation scopes, branches for branch scopes and resources for resource
 * scopes. It must never be compared to an organisation id directly. The only
 * verified relationships are:
 *   branches.organisation_id -> organisations.id
 *   resources.branch_id      -> branches.id
 *
 * `urs` must alias `user_role_scopes`. The SELECT and DELETE in
 * `removeStaffFromOrg` share this predicate so the assignments evaluated for
 * lifecycle changes are exactly the assignments whose scopes are removed.
 */
const ORG_SCOPE_PREDICATE = `
  (
    (urs.scope_type = 'organisation' AND urs.scope_id = ?)
    OR (urs.scope_type = 'branch' AND urs.scope_id IN (
      SELECT b.id FROM branches b WHERE b.organisation_id = ?
    ))
    OR (urs.scope_type = 'resource' AND urs.scope_id IN (
      SELECT r.id FROM resources r
      JOIN branches b ON b.id = r.branch_id
      WHERE b.organisation_id = ?
    ))
  )`;

/**
 * Remove a user from an org: drop the organisation scope plus every branch and
 * resource scope that belongs to that same organisation, then deactivate any
 * user_role left with no remaining scopes so it stops granting access.
 *
 * Scopes belonging to other organisations are preserved by resolving
 * `scope_id` through the schema relationships above. A user_role that still
 * holds another organisation's scope stays active. Repeated calls are no-ops
 * once the target scopes are gone.
 */
export async function removeStaffFromOrg(userId: number, orgId: number) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Serialize with addStaffScope/assignRole, which lock the same user_roles
    // row(s) before touching user_role_scopes. Taking the user_roles lock first
    // establishes one lock order (user_roles -> user_role_scopes), prevents a
    // concurrent scope insert from landing between the COUNT and deactivation,
    // and removes the opposite-order deadlock path.
    //
    // The range lock on the uk_user_role(user_id, role_id) prefix also blocks a
    // concurrent INSERT for the same user under REPEATABLE READ. FORCE INDEX
    // keeps the plan on that unique key so the lock is the intended range lock.
    await conn.execute<RowData>(
      `SELECT id FROM user_roles FORCE INDEX (uk_user_role)
        WHERE user_id = ? FOR UPDATE`,
      [userId]
    );

    // Only assignments that actually hold a scope in this organisation may have
    // their lifecycle touched. Branch-only/resource-only assignments are
    // included even when they have no organisation scope.
    const [urRows] = await conn.execute<RowData>(
      `SELECT DISTINCT ur.id
         FROM user_roles ur
         JOIN user_role_scopes urs ON urs.user_role_id = ur.id
        WHERE ur.user_id = ? AND ${ORG_SCOPE_PREDICATE}`,
      [userId, orgId, orgId, orgId]
    );

    // Delete the target organisation's organisation/branch/resource scopes for
    // this user only. Other organisations' scopes are untouched because the
    // predicate resolves scope_id through the schema relationships above.
    await conn.execute(
      `DELETE urs
         FROM user_role_scopes urs
         JOIN user_roles ur ON ur.id = urs.user_role_id
        WHERE ur.user_id = ? AND ${ORG_SCOPE_PREDICATE}`,
      [userId, orgId, orgId, orgId]
    );

    for (const row of urRows) {
      const [remaining] = await conn.execute<RowData>(
        `SELECT COUNT(*) AS c FROM user_role_scopes WHERE user_role_id = ?`,
        [row.id]
      );
      if ((remaining[0]?.c as number) === 0) {
        await conn.execute(`UPDATE user_roles SET is_active = FALSE WHERE id = ?`, [row.id]);
      }
    }

    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// ── Org coach agreements / invites (D6) ────────────────────────────────────

/** Coach agreements (any status) for an org, with coach + user info. */
export async function listOrgCoaches(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT coa.id, coa.coach_id, coa.coach_split_pct, coa.org_split_pct, coa.hourly_rate,
            coa.is_active, coa.status, coa.initiated_by, coa.created_at, coa.updated_at,
            cp.user_id, u.full_name AS coach_name, u.email AS coach_email,
            pp.rating_avg, ps.price AS coach_global_rate, ps.currency_code
     FROM coach_org_agreements coa
     JOIN coach_profiles cp ON cp.id = coa.coach_id
     LEFT JOIN professional_profiles pp ON pp.user_id = cp.user_id
      LEFT JOIN professional_services ps ON ps.professional_profile_id = pp.id
        AND ps.service_key = 'coach_default' AND ps.is_active = 1
     JOIN users u ON u.id = cp.user_id
     WHERE coa.organisation_id = ?
     ORDER BY coa.created_at DESC`,
    [orgId]
  );
  return rows;
}

/** Approved coaches not yet linked to this org — candidates to invite. */
export async function listInvitableCoaches(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT cp.id AS coach_id, cp.user_id, u.full_name, u.email,
            pp.rating_avg, ps.price AS hourly_rate, ps.currency_code
     FROM coach_profiles cp
     LEFT JOIN professional_profiles pp ON pp.user_id = cp.user_id
      LEFT JOIN professional_services ps ON ps.professional_profile_id = pp.id
        AND ps.service_key = 'coach_default' AND ps.is_active = 1
     JOIN users u ON u.id = cp.user_id
     WHERE cp.deleted_at IS NULL AND cp.status = 'approved'
       AND cp.id NOT IN (
         SELECT coach_id FROM coach_org_agreements
          WHERE organisation_id = ? AND status IN ('pending','accepted')
       )
     ORDER BY pp.rating_avg DESC, u.full_name
     LIMIT 100`,
    [orgId]
  );
  return rows;
}

export async function coachExistsApproved(coachId: number): Promise<boolean> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT 1 FROM coach_profiles WHERE id = ? AND status = 'approved' AND deleted_at IS NULL LIMIT 1`,
    [coachId]
  );
  return rows.length > 0;
}

export async function findCoachUserId(coachId: number): Promise<number | null> {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT user_id FROM coach_profiles WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [coachId]
  );
  return rows.length ? (rows[0] as any).user_id : null;
}

/** Org sends (or re-sends) an invite to a coach. Resets to pending. */
export async function orgInviteCoach(data: {
  coachId: number; orgId: number; coachSplitPct: number; orgSplitPct: number; invitedBy: number; hourlyRate?: number;
}) {
  const pool = getPool();
  await pool.execute(
    `INSERT INTO coach_org_agreements
       (coach_id, organisation_id, coach_split_pct, org_split_pct, hourly_rate, is_active, status, initiated_by, invited_by)
     VALUES (?, ?, ?, ?, ?, FALSE, 'pending', 'org', ?)
     ON DUPLICATE KEY UPDATE
       coach_split_pct = VALUES(coach_split_pct),
       org_split_pct   = VALUES(org_split_pct),
       hourly_rate     = VALUES(hourly_rate),
       is_active       = FALSE,
       status          = 'pending',
       initiated_by    = 'org',
       invited_by      = VALUES(invited_by)`,
    [data.coachId, data.orgId, data.coachSplitPct, data.orgSplitPct, data.hourlyRate ?? null, data.invitedBy]
  );
}

/** Org responds to a coach-initiated pending agreement. Returns affected rows. */
export async function respondToCoachAgreement(orgId: number, coachId: number, accept: boolean): Promise<number> {
  const pool = getPool();
  const [result] = await pool.execute(
    `UPDATE coach_org_agreements
        SET status = ?, is_active = ?
      WHERE organisation_id = ? AND coach_id = ? AND initiated_by = 'coach' AND status = 'pending'`,
    [accept ? 'active' : 'rejected', accept ? 1 : 0, orgId, coachId]
  );
  return (result as any).affectedRows as number;
}

export async function removeOrgCoachAgreement(orgId: number, coachId: number): Promise<boolean> {
  const pool = getPool();
  const [result] = await pool.execute(
    `DELETE FROM coach_org_agreements WHERE organisation_id = ? AND coach_id = ?`,
    [orgId, coachId]
  );
  return (result as any).affectedRows > 0;
}

export async function suspendCoachAgreement(orgId: number, coachId: number): Promise<boolean> {
  const pool = getPool();
  const [result] = await pool.execute(
    `UPDATE coach_org_agreements SET status = 'suspended' WHERE organisation_id = ? AND coach_id = ? AND status = 'active'`,
    [orgId, coachId]
  );
  return (result as any).affectedRows > 0;
}

export async function resumeCoachAgreement(orgId: number, coachId: number): Promise<boolean> {
  const pool = getPool();
  const [result] = await pool.execute(
    `UPDATE coach_org_agreements SET status = 'active' WHERE organisation_id = ? AND coach_id = ? AND status = 'suspended'`,
    [orgId, coachId]
  );
  return (result as any).affectedRows > 0;
}

export async function endCoachAgreement(orgId: number, coachId: number): Promise<boolean> {
  const pool = getPool();
  const [result] = await pool.execute(
    `UPDATE coach_org_agreements SET status = 'ended' WHERE organisation_id = ? AND coach_id = ? AND status IN ('active','suspended')`,
    [orgId, coachId]
  );
  return (result as any).affectedRows > 0;
}

export async function getFeatureUsageCounts(orgId: number): Promise<Record<string, number>> {
  const pool = getPool();

  const [[branchRows], [staffRows], [productRows], [resourceRows], [tournamentRows], [academyRows]] = await Promise.all([
    pool.execute<RowData>('SELECT COUNT(*) as cnt FROM branches WHERE organisation_id = ? AND deleted_at IS NULL', [orgId]),
    pool.execute<RowData>(
      `SELECT COUNT(DISTINCT ur.user_id) as cnt FROM user_role_scopes urs
       JOIN user_roles ur ON ur.id = urs.user_role_id
       WHERE urs.scope_type = 'organisation' AND urs.scope_id = ? AND ur.is_active = TRUE`,
      [orgId],
    ),
    pool.execute<RowData>('SELECT COUNT(*) as cnt FROM products WHERE seller_id = ? AND deleted_at IS NULL AND status != \'sold\'', [orgId]),
    pool.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM resources r JOIN branches b ON b.id = r.branch_id WHERE b.organisation_id = ? AND r.deleted_at IS NULL',
      [orgId],
    ),
    pool.execute<RowData>('SELECT COUNT(*) as cnt FROM tournaments WHERE organisation_id = ? AND deleted_at IS NULL', [orgId]),
    pool.execute<RowData>('SELECT COUNT(*) as cnt FROM academies WHERE organisation_id = ? AND deleted_at IS NULL', [orgId]),
  ]);

  return {
    branches: (branchRows as any[])[0]?.cnt || 0,
    staff: (staffRows as any[])[0]?.cnt || 0,
    products: (productRows as any[])[0]?.cnt || 0,
    resources: (resourceRows as any[])[0]?.cnt || 0,
    tournaments: (tournamentRows as any[])[0]?.cnt || 0,
    academies: (academyRows as any[])[0]?.cnt || 0,
  };
}

export async function getAvailablePlansForOrg(orgId: number) {
  const pool = getPool();
  const [orgRows] = await pool.execute<RowData>(
    'SELECT org_type_id FROM organisations WHERE id = ? AND deleted_at IS NULL',
    [orgId],
  );
  const orgTypeId = (orgRows[0] as any)?.org_type_id ?? null;

  const [plans] = await pool.execute<RowData>(
    `SELECT sp.* FROM subscription_plans sp
     WHERE sp.is_active = TRUE AND sp.is_internal = FALSE
     ORDER BY COALESCE(sp.price_monthly, sp.price_yearly, 0) ASC`,
  );

  if (orgTypeId == null) return plans;

  const { parseApplicableOrgTypes } = await import('../../../../shared/constants/org-registration.js');
  return plans.filter((raw: any) => {
    const applicable = parseApplicableOrgTypes(raw.applicable_org_types);
    if (!applicable.length) return false;
    return applicable.some((t) => String(t) === String(orgTypeId));
  });
}

export async function createSubscriptionRequest(data: {
  organisationId: number;
  requestedBy: number;
  requestedPlanId: number;
  requestType: string;
  currentPlanId?: number | null;
  currentPlanName?: string | null;
  currentPrice?: number | null;
  currentBillingCycle?: string | null;
  requestedPlanName?: string | null;
  requestedPrice?: number | null;
  requestedBillingCycle?: string | null;
  chosenPaymentMethod?: string | null;
  notes?: string;
}) {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO organisation_upgrade_requests
     (organisation_id, requested_by, requested_plan_id, registration_type, request_type,
      current_plan_id, current_plan_name, current_price, current_billing_cycle,
      requested_plan_name, requested_price, requested_billing_cycle, chosen_payment_method, status, notes)
     VALUES (?, ?, ?, 'upgrade', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [data.organisationId, data.requestedBy, data.requestedPlanId, data.requestType,
     data.currentPlanId || null, data.currentPlanName || null, data.currentPrice || null, data.currentBillingCycle || null,
     data.requestedPlanName || null, data.requestedPrice || null, data.requestedBillingCycle || null,
     data.chosenPaymentMethod || null, data.notes || null],
  );
   return (result as any).insertId;
}

/**
 * The scheduled next period for an organisation: a renewal row that was
 * approved/paid but has not started yet (future-dated 'pending').
 */
export async function getUpcomingRenewalForOrg(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT os.id, os.plan_id, os.start_date, os.end_date, os.billing_cycle,
            COALESCE(JSON_UNQUOTE(JSON_EXTRACT(os.plan_snapshot, '$.planName')), sp.plan_name, 'Unknown') as plan_name
     FROM organisation_subscriptions os
     LEFT JOIN subscription_plans sp ON sp.id = os.plan_id
     WHERE os.organisation_id = ? AND os.subscription_status = 'pending'
       AND os.start_date IS NOT NULL AND os.start_date > CURDATE()
     ORDER BY os.start_date ASC
     LIMIT 1`,
    [orgId],
  );
  return rows[0] || null;
}

/**
 * Full subscription history for an organisation — every period row, oldest
 * state preserved. Expired/cancelled rows are history, never hidden.
 *
 * Includes the billing-cycle-matched price and internal-plan flag so the
 * organisation can understand what it paid for each period. All values come
 * from the persisted plan_snapshot (falling back to the live plan table) —
 * the frontend never computes prices itself.
 */
export async function listOrgSubscriptionPeriods(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT os.id, os.plan_id, os.billing_cycle, os.subscription_status,
            os.start_date, os.end_date, os.created_at,
            COALESCE(JSON_UNQUOTE(JSON_EXTRACT(os.plan_snapshot, '$.planName')), sp.plan_name, 'Unknown') as plan_name,
            COALESCE(JSON_UNQUOTE(JSON_EXTRACT(os.plan_snapshot, '$.isUnlimited')), sp.is_unlimited, 0) as is_unlimited,
            COALESCE(sp.is_internal, 0) as is_internal,
            CASE
              WHEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(os.plan_snapshot, '$.isUnlimited')), sp.is_unlimited, 0) = '1'
                THEN 0
              WHEN os.billing_cycle = 'yearly'
                THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(os.plan_snapshot, '$.priceYearly')), sp.price_yearly, 0)
              ELSE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(os.plan_snapshot, '$.priceMonthly')), sp.price_monthly, 0)
            END as price
     FROM organisation_subscriptions os
     LEFT JOIN subscription_plans sp ON sp.id = os.plan_id
     WHERE os.organisation_id = ?
     ORDER BY (os.start_date IS NULL), os.start_date DESC, os.created_at DESC
     LIMIT 100`,
    [orgId],
  );
  return rows;
}


export async function getOrgPendingSubscriptionRequest(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT * FROM organisation_upgrade_requests
     WHERE organisation_id = ? AND status = 'pending'
     ORDER BY created_at DESC
     LIMIT 1`,
    [orgId],
  );
  return rows[0] || null;
}

/**
 * Read-only payment information for the organisation's most recent
 * subscription request (the one that created/activated the current period)
 * and its linked payment transaction. Returns the actual stored
 * chosen_payment_method, the payment amount, and the payment_transactions
 * status when a transaction exists — never derived in the frontend.
 */
export async function getOrgSubscriptionPaymentInfo(orgId: number): Promise<{
  paymentMethod: string | null;
  paymentStatus: string | null;
  paymentAmount: number | null;
}> {
  const pool = getPool();
  const [reqRows] = await pool.execute<RowData>(
    `SELECT id, chosen_payment_method, requested_price, status
     FROM organisation_upgrade_requests
     WHERE organisation_id = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [orgId],
  );
  if (!reqRows.length) return { paymentMethod: null, paymentStatus: null, paymentAmount: null };

  const req = reqRows[0] as any;
  const paymentMethod = req.chosen_payment_method || null;

  const [txRows] = await pool.execute<RowData>(
    `SELECT amount, payment_status
     FROM payment_transactions
     WHERE reference_type = 'subscription' AND reference_id = ?
     ORDER BY id DESC
     LIMIT 1`,
    [req.id],
  );

  if (txRows.length) {
    const tx = txRows[0] as any;
    return {
      paymentMethod,
      paymentStatus: tx.payment_status || null,
      paymentAmount: tx.amount != null ? Number(tx.amount) : (req.requested_price != null ? Number(req.requested_price) : null),
    };
  }

  return {
    paymentMethod,
    paymentStatus: req.status === 'approved' ? 'approved' : req.status,
    paymentAmount: req.requested_price != null ? Number(req.requested_price) : null,
  };
}

export async function listSubscriptionRequests(filters?: {
  status?: string; page?: number; limit?: number;
  type?: string; search?: string; dateFrom?: string; dateTo?: string;
  sortBy?: string; sortDir?: string; orgId?: number;
}) {
  const pool = getPool();
  const conditions: string[] = [];
  const params: any[] = [];
  if (filters?.orgId) {
    conditions.push('our.organisation_id = ?');
    params.push(filters.orgId);
  }
  if (filters?.status && filters.status !== 'all') {
    conditions.push('our.status = ?');
    params.push(filters.status);
  }
  if (filters?.type) {
    conditions.push('our.request_type = ?');
    params.push(filters.type);
  }
  if (filters?.search) {
    conditions.push('(o.name LIKE ? OR our.id = ?)');
    const like = `%${filters.search}%`;
    const idMatch = parseInt(filters.search, 10) || 0;
    params.push(like, idMatch);
  }
  if (filters?.dateFrom) {
    conditions.push('our.created_at >= ?');
    params.push(filters.dateFrom);
  }
  if (filters?.dateTo) {
    conditions.push('our.created_at <= ?');
    params.push(filters.dateTo);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const pag = buildPagination(filters?.page, filters?.limit);

  const allowedSorts = ['created_at', 'status', 'request_type', 'organisation_id'];
  const sortBy = filters?.sortBy && allowedSorts.includes(filters.sortBy) ? filters.sortBy : 'created_at';
  const sortDir = filters?.sortDir === 'asc' ? 'ASC' : 'DESC';

  const [countRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM organisation_upgrade_requests our
     JOIN organisations o ON o.id = our.organisation_id
     ${where}`, params,
  );
  const total = (countRows[0] as any).total;

  const [rows] = await pool.execute<RowData>(
    `SELECT our.*, o.name as org_name, u.full_name as requester_name, u.email as requester_email
     FROM organisation_upgrade_requests our
     JOIN organisations o ON o.id = our.organisation_id
     JOIN users u ON u.id = our.requested_by
     ${where}
     ORDER BY our.${sortBy} ${sortDir}${paginationClause(pag)}`,
    params,
  );
  return { rows, total, page: pag.page, limit: pag.limit };
}

export async function approveSubscriptionRequest(requestId: number, adminId: number | null, approvalNotes?: string) {
  // Delegates to the single authoritative activation mechanism
  // (concurrency-safe transaction + org-active gate + payment gate + idempotency).
  const { tryActivateSubscriptionRequest } = await import('../../application/subscription-activation.service.js');
  return tryActivateSubscriptionRequest(requestId, { adminId, approvalNotes });
}

export async function activatePendingSubscriptionForOrg(orgId: number, adminId: number) {
  const pending = await getOrgPendingSubscriptionRequest(orgId);
  if (!pending) throw new ValidationError('No pending subscription request for this organisation');
  return approveSubscriptionRequest(pending.id, adminId);
}

export async function rejectSubscriptionRequest(requestId: number, adminId: number, reason: string) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [reqRows] = await conn.execute<RowData>(
      'SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = \'pending\' FOR UPDATE',
      [requestId],
    );
    if (!reqRows.length) throw new ValidationError('Subscription request not found or already processed');
    const req = reqRows[0] as any;

    await conn.execute(
      'UPDATE organisation_upgrade_requests SET status = \'rejected\', approved_by = ?, rejection_reason = ?, updated_at = NOW() WHERE id = ?',
      [adminId, reason, requestId],
    );

    // Cancel any registration-created pending subscription for this request.
    // Only targets subscriptions that were created alongside the registration
    // (pending status, no start_date = never activated).
    // Does NOT touch existing active/suspended subscriptions from PLAN_CHANGE requests.
    if (req.requested_plan_id) {
      await conn.execute(
        `UPDATE organisation_subscriptions
         SET subscription_status = 'cancelled', auto_renew = 0, updated_at = NOW()
         WHERE organisation_id = ? AND plan_id = ? AND subscription_status = 'pending' AND start_date IS NULL`,
        [req.organisation_id, req.requested_plan_id],
      );
    }

    await conn.commit();
    return reqRows[0];
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function reopenSubscriptionRequest(requestId: number, adminId: number) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [reqRows] = await conn.execute<RowData>(
      "SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = 'rejected' FOR UPDATE",
      [requestId],
    );
    if (!reqRows.length) throw new ValidationError('Subscription request not found or not rejected');
    const req = reqRows[0] as any;

    await conn.execute(
      `UPDATE organisation_upgrade_requests
       SET status = 'pending', approved_by = NULL, rejection_reason = NULL,
           approved_at = NULL, updated_at = NOW()
       WHERE id = ?`,
      [requestId],
    );

    // Restore the cancelled registration-created subscription if one exists.
    if (req.requested_plan_id) {
      const [subRows] = await conn.execute<RowData>(
        `SELECT id FROM organisation_subscriptions
         WHERE organisation_id = ? AND plan_id = ? AND subscription_status = 'cancelled' AND start_date IS NULL`,
        [req.organisation_id, req.requested_plan_id],
      );
      if (subRows.length) {
        await conn.execute(
          `UPDATE organisation_subscriptions
           SET subscription_status = 'pending', updated_at = NOW()
           WHERE id = ?`,
          [(subRows[0] as any).id],
        );
      }
    }

    await conn.commit();
    return req;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function listOrgSubscriptionRequests(orgId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT our.*, sp.plan_name as requested_plan_name, cp.plan_name as current_plan_name,
            u.full_name as requester_name
     FROM organisation_upgrade_requests our
     LEFT JOIN subscription_plans sp ON sp.id = our.requested_plan_id
     LEFT JOIN subscription_plans cp ON cp.id = our.current_plan_id
     JOIN users u ON u.id = our.requested_by
     WHERE our.organisation_id = ?
     ORDER BY our.created_at DESC
     LIMIT 50`,
    [orgId],
  );
  return rows;
}

export async function getSubscriptionRequestById(requestId: number) {
  const pool = getPool();
  const [rows] = await pool.execute<RowData>(
    `SELECT our.*, o.name as org_name, u.full_name as requester_name, u.email as requester_email,
            adm.full_name as admin_name
     FROM organisation_upgrade_requests our
     JOIN organisations o ON o.id = our.organisation_id
     JOIN users u ON u.id = our.requested_by
     LEFT JOIN users adm ON adm.id = our.approved_by
     WHERE our.id = ?`,
    [requestId],
  );
  return rows[0] || null;
}

export async function getSubscriptionRequestStatusHistory(requestId: number) {
  const pool = getPool();
  const entries: Array<{ timestamp: string; field: string; from: string; to: string; by: string; note: string }> = [];
  const [row] = await pool.execute<RowData>('SELECT * FROM organisation_upgrade_requests WHERE id = ?', [requestId]);
  if (!row.length) return entries;
  const r = row[0] as any;

  if (r.created_at) entries.push({ timestamp: r.created_at, field: 'status', from: '', to: 'pending', by: r.requester_name || '', note: 'Request submitted' });
  if (r.status === 'approved' && r.approved_at) entries.push({ timestamp: r.approved_at, field: 'status', from: 'pending', to: 'approved', by: r.admin_name || '', note: r.approval_notes || 'Approved' });
  if (r.status === 'rejected' && r.approved_at) entries.push({ timestamp: r.approved_at, field: 'status', from: 'pending', to: 'rejected', by: r.admin_name || '', note: r.rejection_reason || 'Rejected' });
  if (r.status === 'cancelled' && r.cancelled_at) entries.push({ timestamp: r.cancelled_at, field: 'status', from: 'pending', to: 'cancelled', by: '', note: r.cancellation_reason || 'Cancelled' });
  return entries;
}

export async function cancelSubscriptionRequest(requestId: number, cancelledBy: number, reason?: string) {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [reqRows] = await conn.execute<RowData>(
      'SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = \'pending\' FOR UPDATE',
      [requestId],
    );
    if (!reqRows.length) throw new ValidationError('Subscription request not found or already processed');
    const req = reqRows[0] as any;

    await conn.execute(
      `UPDATE organisation_upgrade_requests
       SET status = 'cancelled', cancelled_by = ?, cancelled_at = NOW(), cancellation_reason = ?, updated_at = NOW()
       WHERE id = ?`,
      [cancelledBy, reason || null, requestId],
    );

    // Cancel any registration-created pending subscription for this request.
    if (req.requested_plan_id) {
      await conn.execute(
        `UPDATE organisation_subscriptions
         SET subscription_status = 'cancelled', auto_renew = 0, updated_at = NOW()
         WHERE organisation_id = ? AND plan_id = ? AND subscription_status = 'pending' AND start_date IS NULL`,
        [req.organisation_id, req.requested_plan_id],
      );
    }

    await conn.commit();
    return { success: true };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function getOrgProducts(orgId: number, page = 1, limit = 20, sportId?: number, status?: string, branchId?: number) {
  const pool = getPool();
  const pag = buildPagination(page, limit);
  const conditions = ['seller_id = ?', 'deleted_at IS NULL'];
  const params: any[] = [orgId];
  if (sportId) { conditions.push('sport_id = ?'); params.push(sportId); }
  if (status) { conditions.push('status = ?'); params.push(status); }
  if (branchId) { conditions.push('branch_id = ?'); params.push(branchId); }
  const where = conditions.join(' AND ');
  const [rows] = await pool.execute<RowData>(
    `SELECT p.*, pc.name as category_name
     FROM products p
     LEFT JOIN product_categories pc ON pc.id = p.category_id
     WHERE p.${conditions.join(' AND p.')}
     ORDER BY p.created_at DESC${paginationClause(pag)}`,
    params,
  );
  const [countRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM products WHERE ${where}`,
    params
  );
  return { data: rows, total: countRows[0]?.total || 0, page: pag.page, limit: pag.limit };
}

export async function getOrgTransactions(orgId: number, page = 1, limit = 20) {
  const pool = getPool();
  const pag = buildPagination(page, limit);
  const [countRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM transaction_entries te
     JOIN transactions t ON t.id = te.transaction_id
     WHERE t.id IN (
       SELECT DISTINCT transaction_id FROM transaction_entries WHERE organisation_id = ?
     )`,
    [orgId]
  );
  const total = (countRows[0] as any)?.total || 0;
  const [rows] = await pool.execute<RowData>(
    `SELECT te.*, t.type as txn_type, t.status as txn_status, t.created_at as txn_created_at,
            t.source_type, t.source_id,
            b.name as branch_name, o.payment_method
     FROM transaction_entries te
     JOIN transactions t ON t.id = te.transaction_id
     LEFT JOIN branches b ON b.id = te.branch_id
     LEFT JOIN orders o ON t.source_type = 'marketplace' AND t.source_id = o.id
     WHERE t.id IN (
       SELECT DISTINCT transaction_id FROM transaction_entries WHERE organisation_id = ?
     )
     ORDER BY t.created_at DESC, te.id${paginationClause(pag)}`,
    [orgId],
  );
  return { data: rows, total, page: pag.page, limit: pag.limit };
}

export async function getOrgSettlements(orgId: number, page = 1, limit = 20) {
  const pool = getPool();
  const pag = buildPagination(page, limit);
  const [countRows] = await pool.execute<RowData>(
    `SELECT COUNT(*) as total FROM settlements WHERE organisation_id = ?`,
    [orgId]
  );
  const total = (countRows[0] as any)?.total || 0;
  const [rows] = await pool.execute<RowData>(
    `SELECT s.*,
            (SELECT COUNT(*) FROM settlement_orders so WHERE so.settlement_id = s.id) +
            (SELECT COUNT(*) FROM settlement_entitlements se WHERE se.settlement_id = s.id) as item_count
     FROM settlements s
     WHERE s.organisation_id = ?
     ORDER BY s.requested_at DESC${paginationClause(pag)}`,
    [orgId],
  );
  return { data: rows, total, page: pag.page, limit: pag.limit };
}

export async function getOrgSettlementDetail(orgId: number, settlementId: number) {
  const pool = getPool();
  const [settlementRows] = await pool.execute<RowData>(
    `SELECT s.*, COUNT(so.id) as item_count, o.name as organisation_name
     FROM settlements s
     JOIN organisations o ON o.id = s.organisation_id
     LEFT JOIN settlement_orders so ON so.settlement_id = s.id
     WHERE s.id = ? AND s.organisation_id = ?
     GROUP BY s.id`,
    [settlementId, orgId]
  );
  if (!settlementRows.length) return null;
  const settlement = settlementRows[0] as any;

  const [items] = await pool.execute<RowData>(
    `SELECT so.id, so.settlement_id, so.order_id,
            so.products_price, so.shipping_price, so.gross_amount,
            so.courtzon_fee, so.organization_net, so.payment_method,
            o.public_id as order_public_id, o.status as order_status,
            o.created_at as order_date
     FROM settlement_orders so
     JOIN orders o ON o.id = so.order_id
     WHERE so.settlement_id = ?
     ORDER BY so.id`,
    [settlementId]
  );

  // Unified settlements link entitlements (settlement_entitlements) instead of
  // settlement_orders. Return those linked entitlements so the org UI can
  // display unified-created settlements using the authoritative data.
  const [entitlements] = await pool.execute<RowData>(
    `SELECT fe.id, fe.entitlement_type, fe.amount, fe.currency,
            fe.collector, fe.status, fe.source_type, fe.source_id,
            fe.description, fe.settlement_id
     FROM settlement_entitlements se
     JOIN financial_entitlements fe ON fe.id = se.entitlement_id
     WHERE se.settlement_id = ?
     ORDER BY se.id`,
    [settlementId]
  );

  return { ...settlement, items, entitlements };
}
