import { getPool } from '../../../database/mysql.js';
import type mysql from 'mysql2/promise';
import { rbacRepository } from '../infrastructure/repositories/rbac.repository.js';
import { permissionMatchesTemplate, TEMPLATE_SLUGS } from './role-permission-templates.js';
import { ratingService } from '../../match-result/application/rating/rating.service.js';
import { AppError, NotFoundError, ConflictError, ValidationError, ForbiddenError } from '../../../shared/errors/app-error.js';
import { isPlatformAdmin, hasGlobalPermission } from '../../../shared/middleware/org-access.js';
import { canOrgRoleReceivePermission } from '../domain/org-permission-policy.js';
import { withTransaction } from '../../../database/database.transaction.js';
import { recordAudit } from '../../audit-log/index.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import { hashPassword } from '../../../shared/utils/password.js';
import { sanitizeUploadUrl } from '../../../shared/utils/upload-url.util.js';
import { stripCredentialFields } from '../../../shared/utils/credentials.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { cancelBookingHandler } from '../../booking/commands/cancel-booking.command.js';
import { CANCELLABLE_BOOKING_STATUSES } from '../../booking/domain/booking-constants.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import type { Command } from '../../../shared/command/command-base.js';

const log = createModuleLogger('rbac');

/**
 * Phase 4B-1 — legacy EventBus facade payload compatibility.
 *
 * The facade injected `eventId`/`timestamp` into every payload before
 * delegating to `eventBusV2`. Realtime (socket-event-mapper reads
 * `payload.timestamp`) and notification consumers expect that shape, so it is
 * preserved verbatim. None of the RBAC payloads below carry a `correlationId`,
 * so the envelope keeps generating one — exactly as the facade did.
 */
function withEventFields(data: Record<string, unknown>): Record<string, unknown> {
  return {
    ...data,
    eventId: (data.eventId as string) || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    timestamp: (data.timestamp as string) || new Date().toISOString(),
  };
}

type RowData = mysql.RowDataPacket[];

/**
 * Strict permission-id normalisation for the platform role editor.
 *
 * Super Admin may clear a role by sending an explicit empty array, but every
 * non-empty payload must contain unique positive integers. Invalid values are
 * rejected, never filtered.
 */
function normalisePermissionIds(
  permissionIds: unknown,
  opts: { allowEmpty: boolean } = { allowEmpty: true },
): number[] {
  if (!Array.isArray(permissionIds)) {
    throw new ValidationError('permissionIds must be an array');
  }
  if (permissionIds.length === 0) {
    if (opts.allowEmpty) return [];
    throw new ValidationError('permissionIds must contain at least one permission id');
  }

  const ids: number[] = [];
  for (const [index, value] of permissionIds.entries()) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
      throw new ValidationError(`permissionIds[${index}] must be a positive integer`);
    }
    ids.push(value);
  }
  if (new Set(ids).size !== ids.length) {
    throw new ValidationError('permissionIds must not contain duplicate ids');
  }
  return ids;
}

export class RBACService {
  async getModules() {
    return rbacRepository.getPermissionModules();
  }

  async getPermissions(moduleId?: number) {
    return rbacRepository.getPermissions(moduleId);
  }

  async createPermission(data: { moduleId: number; permissionKey: string; description?: string }) {
    return rbacRepository.createPermission(data);
  }

  async updatePermission(id: number, data: { moduleId?: number; permissionKey?: string; description?: string }) {
    return rbacRepository.updatePermission(id, data);
  }

  async deletePermission(id: number) {
    return rbacRepository.deletePermission(id);
  }

  // Roles
  async getRoles(organisationId?: number | null, includeDeleted = false, scope?: 'global' | null) {
    return rbacRepository.getRoles(organisationId, includeDeleted, scope);
  }

  async restoreRole(id: number) {
    const role = await rbacRepository.getRoleById(id);
    if (!role) throw new NotFoundError('Role');
    if (!role.deleted_at) return role;
    await rbacRepository.restoreRole(id);
    return this.getRole(id);
  }

  async getRole(id: number) {
    const role = await rbacRepository.getRole(id);
    if (!role) throw new NotFoundError('Role');
    const permissionIds = await rbacRepository.getRolePermissions(id);
    return { ...role, permissionIds };
  }

  async createRole(data: { organisationId?: number | null; name: string; slug: string; description?: string }) {
    const role = await rbacRepository.createRole(data);
    return this.getRole(role);
  }

  async updateRole(id: number, data: any) {
    const role = await rbacRepository.getRole(id);
    if (!role) throw new NotFoundError('Role');
    if (data.isActive !== undefined) { data.is_active = data.isActive; delete data.isActive; }
    await rbacRepository.updateRole(id, data);
    return this.getRole(id);
  }

  async deleteRole(id: number) {
    const role = await rbacRepository.getRole(id);
    if (!role) throw new NotFoundError('Role');
    if (role.is_system) throw new Error('Cannot delete system roles');
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`DELETE FROM user_roles WHERE role_id = ?`, [id]);
      await conn.execute(
        'UPDATE roles SET deleted_at = NOW() WHERE id = ? AND is_system = FALSE',
        [id],
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Shared, transaction-scoped permission replacement.
   *
   * Runs entirely on the caller's transaction connection: permission resolution,
   * organisation policy, before-state read and the DELETE + INSERT. It never
   * writes until every check has passed.
   */
  private async replaceRolePermissionsInTransaction(
    conn: mysql.PoolConnection,
    role: { id: number; organisation_id: number | null; slug: string },
    ids: number[],
  ): Promise<{ before: number[]; records: { id: number; permission_key: string }[] }> {
    const records = ids.length ? await rbacRepository.getPermissionsByIds(ids, conn) : [];
    if (records.length !== ids.length) {
      const known = new Set(records.map((record) => Number(record.id)));
      const unknown = ids.filter((id) => !known.has(id));
      throw new ValidationError(`Unknown permission id(s): ${unknown.join(', ')}`);
    }

    if (role.organisation_id != null) {
      const forbidden = records
        .filter((record) => !canOrgRoleReceivePermission(String(role.slug), record.permission_key))
        .map((record) => record.permission_key);
      if (forbidden.length) {
        throw new ForbiddenError(
          `Permission(s) cannot be granted to organisation role "${role.slug}": ${forbidden.join(', ')}`,
        );
      }
    }

    const before = await rbacRepository.getRolePermissions(Number(role.id), conn);
    await rbacRepository.setRolePermissions(Number(role.id), ids, conn);
    return { before, records };
  }

  async setRolePermissions(roleId: number, permissionIds: number[], actorId?: number) {
    if (!Number.isInteger(roleId) || roleId <= 0) {
      throw new ValidationError('roleId must be a positive integer');
    }
    const ids = normalisePermissionIds(permissionIds, { allowEmpty: true });

    const result = await withTransaction(async (conn) => {
      const role = await rbacRepository.lockRoleById(roleId, conn);
      if (!role || role.deleted_at != null) throw new NotFoundError('Role');

      // Approved policy: organisation-owned roles cannot be cleared through the
      // platform endpoint. Global roles keep the explicit empty-array behavior.
      if (role.organisation_id != null && ids.length === 0) {
        throw new ValidationError('Organisation role permissions cannot be cleared to an empty list');
      }

      const { before, records } = await this.replaceRolePermissionsInTransaction(conn, role, ids);
      return { role, before, records };
    });

    await recordAudit({
      actorId: actorId ?? null,
      action: 'RBAC.ROLE_PERMISSIONS_UPDATED',
      entityType: 'role',
      entityId: roleId,
      beforeState: {
        permissionIds: result.before,
        organisationId: result.role.organisation_id,
      },
      afterState: {
        permissionIds: ids,
        permissionKeys: result.records.map((record) => record.permission_key),
        organisationId: result.role.organisation_id,
      },
    });

    return this.getRole(roleId);
  }

  /**
   * Organisation-safe permission replacement used by `addOrgStaff` and
   * `updateStaffPermissions`.
   *
   * - rejects empty arrays for organisation roles,
   * - locks the role row and verifies `organisation_id` inside the transaction,
   * - resolves IDs and enforces `canOrgRoleReceivePermission` on the same
   *   connection before DELETE,
   * - performs DELETE + INSERT atomically on that connection,
   * - audits only after commit.
   */
  async setOrganisationRolePermissions(
    organisationId: number,
    roleId: number,
    permissionIds: number[],
    actorId?: number,
  ) {
    if (!Number.isInteger(organisationId) || organisationId <= 0) {
      throw new ValidationError('organisationId must be a positive integer');
    }
    if (!Number.isInteger(roleId) || roleId <= 0) {
      throw new ValidationError('roleId must be a positive integer');
    }
    const ids = normalisePermissionIds(permissionIds, { allowEmpty: false });

    const result = await withTransaction(async (conn) => {
      const role = await rbacRepository.lockRoleById(roleId, conn);
      if (!role || role.deleted_at != null) throw new NotFoundError('Role');
      if (role.organisation_id == null || Number(role.organisation_id) !== Number(organisationId)) {
        throw new ForbiddenError('Role does not belong to this organisation');
      }

      const { before, records } = await this.replaceRolePermissionsInTransaction(conn, role, ids);
      return { role, before, records };
    });

    await recordAudit({
      actorId: actorId ?? null,
      action: 'RBAC.ORGANISATION_ROLE_PERMISSIONS_UPDATED',
      entityType: 'role',
      entityId: roleId,
      beforeState: {
        permissionIds: result.before,
        organisationId: result.role.organisation_id,
      },
      afterState: {
        permissionIds: ids,
        permissionKeys: result.records.map((record) => record.permission_key),
        organisationId: result.role.organisation_id,
      },
    });

    return this.getRole(roleId);
  }

  // User-role assignments
  async assignRole(userId: number, roleId: number, assignedBy: number, scopes?: { scopeType: string; scopeId: number }[]) {
    const role = await rbacRepository.getRole(roleId);
    if (!role) throw new NotFoundError('Role');
    const userRoleId = await rbacRepository.assignRole(userId, roleId, assignedBy);
    if (scopes?.length) {
      await rbacRepository.setUserRoleScope(userRoleId, scopes);
    }
    // Referee is an independent actor — provision its identity row so the
    // Referee module never depends on another actor's profile table.
    if (role.slug === 'referee') {
      const pool = getPool();
      await pool.execute(
        `INSERT INTO referees (user_id, status) VALUES (?, 'approved')
         ON DUPLICATE KEY UPDATE status = 'approved', deleted_at = NULL`,
        [userId],
      );
    }
    // Publication is fire-and-forget: it must never fail the assignment, but
    // the returned promise is handled explicitly so a publish failure can never
    // surface as an unhandled rejection.
    eventBusV2.emit(
      'user.role.changed',
      withEventFields({ userId, roleId, roleSlug: role.slug, assignedBy }),
      { aggregateType: 'user.role.changed', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'user.role.changed', userId }, 'rbac.event.publish_failed'));
  }

  async removeUserRole(userId: number, roleId: number) {
    await rbacRepository.removeUserRole(userId, roleId);
    eventBusV2.emit(
      'user.role.changed',
      withEventFields({ userId, roleId, action: 'removed' }),
      { aggregateType: 'user.role.changed', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'user.role.changed', userId }, 'rbac.event.publish_failed'));
  }

  async getUserRoles(userId: number) {
    return rbacRepository.getUserRoles(userId);
  }

  async getUserScopes(userId: number) {
    return rbacRepository.getUserScopes(userId);
  }

  async listUsers(page?: number, limit?: number, filters?: { search?: string; status?: string; country?: string; role?: string; countryId?: number | null }) {
    const result = await rbacRepository.listUsers(page, limit, filters);
    return {
      ...result,
      data: result.data.map((u) => ({
        ...u,
        avatar_url: sanitizeUploadUrl(u.avatar_url),
      })),
    };
  }

  async getUserById(userId: number) {
    const user = await rbacRepository.getUserById(userId);
    if (!user) throw new NotFoundError('User');
    const roles = await rbacRepository.getUserRoles(userId);
    // Fail-closed: admin user payloads are returned by GET and PUT /admin/users/:id,
    // so credential columns must be removed even if a query ever selects them again.
    return stripCredentialFields({ ...user, avatar_url: sanitizeUploadUrl(user.avatar_url), roles });
  }

  /**
   * C8-R2 one-time verification DTO.
   *
   * Read-only: no audit write, no session inspection, no role/permission/membership
   * mutation. The target is treated as opaque and UNVERIFIED until separately
   * confirmed through the approved owner-controlled process.
   */
  async getIdentityVerification(userId: number) {
    const targetRows = await rbacRepository.getIdentityVerificationUser(userId);
    if (targetRows.length !== 1) {
      throw new AppError('Verification target not available', 404, 'NOT_FOUND');
    }

    const target = targetRows[0] as any;
    if (!target.identityLabel || !target.accountStatus) {
      throw new AppError('Verification target not available', 404, 'NOT_FOUND');
    }

    const roleRows = await rbacRepository.getIdentityVerificationRoles(userId);

    // Same strict semantics as requirePlatformAdmin(): global super_admin or a
    // global role carrying platform.admin. No generic cross-role aggregation.
    const effectivePlatformAdmin =
      (await isPlatformAdmin(userId)) || (await hasGlobalPermission(userId, 'platform.admin'));

    const roles = roleRows.map((row: any) => {
      const expiresAt = row.expiresAt ? new Date(row.expiresAt) : null;
      return {
        roleName: String(row.roleName),
        roleSlug: String(row.roleSlug),
        organisationId:
          row.organisationId === null || row.organisationId === undefined
            ? null
            : Number(row.organisationId),
        organisationName:
          row.organisationName === null || row.organisationName === undefined
            ? null
            : String(row.organisationName),
        expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt.toISOString() : null,
      };
    });

    return {
      userId: Number(target.userId),
      identityLabel: String(target.identityLabel),
      accountStatus: String(target.accountStatus),
      isPlatformAdmin: effectivePlatformAdmin,
      roles,
    };
  }

  async updateUser(userId: number, data: any) {
    const user = await rbacRepository.getUserById(userId);
    if (!user) throw new NotFoundError('User');
    const prevStatus = user.account_status;
    const coachChanged = await rbacRepository.updateUser(userId, data);
    if (data.accountStatus && data.accountStatus !== prevStatus) {
      if (data.accountStatus === 'suspended') {
        eventBusV2.emit(
          'user:suspended',
          withEventFields({ userId, reason: 'Admin action' }),
          { aggregateType: 'user', aggregateId: String(userId), aggregateVersion: 1 },
        ).catch((err) => log.error({ err, eventName: 'user:suspended', userId }, 'rbac.event.publish_failed'));
      } else if (data.accountStatus === 'active' && prevStatus === 'suspended') {
        eventBusV2.emit(
          'user:activated',
          withEventFields({ userId }),
          { aggregateType: 'user', aggregateId: String(userId), aggregateVersion: 1 },
        ).catch((err) => log.error({ err, eventName: 'user:activated', userId }, 'rbac.event.publish_failed'));
      }
    }
    // Round 2 (Item 2) — a self-declared level/sport change must immediately
    // recalculate that player's Overall Rating (idempotent; other sports untouched).
    // Round 3 — a rating failure is never silently swallowed: it is logged for
    // observability. This is safe because self-declared evidence is reconciled
    // from the profile on every rating computation, so the next recalculation
    // self-heals; the profile update itself is independent and must not be
    // rolled back by a rating failure.
    if (data.mainLevelId !== undefined || data.mainSportId !== undefined) {
      try {
        await ratingService.recalculateSelfDeclaredForUser(userId);
      } catch (err) {
        log.error({ err, userId, mainLevelId: data.mainLevelId ?? null, mainSportId: data.mainSportId ?? null }, 'self-declared rating recalculation failed after profile update');
      }
    }
    const updated = await this.getUserById(userId);
    return { ...updated, coachChanged };
  }

  async deleteUser(userId: number, actorId: number) {
    if (userId === actorId) {
      throw new ConflictError('You cannot delete your own account');
    }
    const user = await rbacRepository.getUserById(userId);
    if (!user) throw new NotFoundError('User');
    const roles = await rbacRepository.getUserRoles(userId);
    const isSuperAdmin = roles.some(
      (r: { role_slug?: string }) =>
        r.role_slug === 'super_admin' || r.role_slug === 'super-admin'
    );
    if (isSuperAdmin) {
      throw new ConflictError('Cannot delete super admin users');
    }
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [userBookings] = await conn.execute(
        `SELECT id FROM bookings WHERE user_id = ? AND booking_status IN (${CANCELLABLE_BOOKING_STATUSES.map(() => '?').join(',')})`,
        [userId, ...CANCELLABLE_BOOKING_STATUSES],
      );
      for (const b of userBookings as any[]) {
        const cancelCommand: Command = {
          commandId: `CancelBooking-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          commandType: 'CancelBooking',
          aggregateType: 'booking',
          aggregateId: String(b.id),
          payload: { bookingId: b.id, reason: 'Auto-cancelled: user deleted' },
          correlationId: `corr_${Date.now()}`,
        };
        const cancelResult = await commandPipeline.execute(cancelCommand, {
          validate: async () => cancelBookingHandler.validate(cancelCommand),
          execute: async (cmd, c) => cancelBookingHandler.execute(cmd, c),
          events: (cmd, res) => cancelBookingHandler.events!(cmd, res),
        });
        if (cancelResult.status === 'error') throw new Error(`CancelBooking failed: ${cancelResult.message}`);
      }
      await this.#cascadeDeleteUser(userId, conn);
      const [result] = await conn.execute(
        'UPDATE users SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL',
        [userId],
      );
      if (!(result as { affectedRows: number }).affectedRows) {
        throw new NotFoundError('User');
      }
      await conn.commit();
      // Post-commit only: the deletion is already durable, so publication is
      // fire-and-forget and its rejection is logged, never rethrown into the
      // transaction catch below (which would wrongly roll back a committed delete).
      eventBusV2.emit(
        'user:deleted',
        withEventFields({ userId, actorId }),
        { aggregateType: 'user', aggregateId: String(userId), aggregateVersion: 1 },
      ).catch((err) => log.error({ err, eventName: 'user:deleted', userId }, 'rbac.event.publish_failed'));
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return { id: userId, email: user.email, fullName: user.full_name };
  }

  async approveCoachApplication(userId: number, actorId: number) {
    const user = await rbacRepository.getUserById(userId);
    if (!user) throw new NotFoundError('User');
    if (user.coach_status !== 'pending') throw new Error('Coach application is not pending');
    await rbacRepository.updateCoachStatus(userId, 'approved');
    const coach = await rbacRepository.getCoachByUserId(userId);
    eventBusV2.emit(
      'coach:application-approved',
      withEventFields({ userId, coachId: coach?.id }),
      { aggregateType: 'coach', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'coach:application-approved', userId }, 'rbac.event.publish_failed'));
    return this.getUserById(userId);
  }

  async rejectCoachApplication(userId: number, reason: string, actorId: number) {
    const user = await rbacRepository.getUserById(userId);
    if (!user) throw new NotFoundError('User');
    if (user.coach_status !== 'pending') throw new Error('Coach application is not pending');
    await rbacRepository.updateCoachStatus(userId, 'rejected', reason);
    const coach = await rbacRepository.getCoachByUserId(userId);
    eventBusV2.emit(
      'coach:application-rejected',
      withEventFields({ userId, coachId: coach?.id, reason }),
      { aggregateType: 'coach', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'coach:application-rejected', userId }, 'rbac.event.publish_failed'));
    return this.getUserById(userId);
  }

  async suspendCoach(userId: number) {
    await rbacRepository.updateCoachPlatformStatus(userId, 'suspended');
    const coach = await rbacRepository.getCoachByUserId(userId);
    const user = await rbacRepository.getUserById(userId);
    eventBusV2.emit(
      'coach:platform-suspended',
      withEventFields({ userId, coachId: coach?.id, coachName: user?.full_name }),
      { aggregateType: 'coach', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'coach:platform-suspended', userId }, 'rbac.event.publish_failed'));
  }

  async reactivateCoach(userId: number) {
    await rbacRepository.updateCoachPlatformStatus(userId, 'active');
    const coach = await rbacRepository.getCoachByUserId(userId);
    const user = await rbacRepository.getUserById(userId);
    eventBusV2.emit(
      'coach:platform-activated',
      withEventFields({ userId, coachId: coach?.id, coachName: user?.full_name }),
      { aggregateType: 'coach', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'coach:platform-activated', userId }, 'rbac.event.publish_failed'));
  }

  async deactivateCoach(userId: number) {
    await rbacRepository.updateCoachPlatformStatus(userId, 'deactivated');
    const coach = await rbacRepository.getCoachByUserId(userId);
    const user = await rbacRepository.getUserById(userId);
    eventBusV2.emit(
      'coach:platform-deactivated',
      withEventFields({ userId, coachId: coach?.id, coachName: user?.full_name }),
      { aggregateType: 'coach', aggregateId: String(userId), aggregateVersion: 1 },
    ).catch((err) => log.error({ err, eventName: 'coach:platform-deactivated', userId }, 'rbac.event.publish_failed'));
  }

  async getUserBookings(userId: number) {
    return rbacRepository.getUserBookings(userId);
  }

  async getUserCoach(userId: number) {
    const { activitiesRepository } = await import('../../activities/infrastructure/repositories/activities.repository.js');
    const coach = await activitiesRepository.findCoachByUserId(userId);
    if (!coach) return null;
    const coachId = coach.id;
    const [agreements, availability, blackouts, reviews, sessions, summary] = await Promise.all([
      activitiesRepository.listOrgAgreements(coachId),
      activitiesRepository.getCoachAvailability(coachId),
      activitiesRepository.getCoachBlackouts(coachId),
      activitiesRepository.listCoachReviews(coachId),
      activitiesRepository.findCoachSessions({ coachId, page: 1, limit: 500 }),
      activitiesRepository.getCoachSummary(coachId),
    ]);
    return { coach, agreements, availability, blackouts, reviews, sessions, summary };
  }

  async getUserAcademyEnrollments(userId: number) {
    return rbacRepository.getUserAcademyEnrollments(userId);
  }

  async getUserOrders(userId: number) {
    return rbacRepository.getUserOrders(userId);
  }

  async getUserActivity(userId: number, limit?: number) {
    return rbacRepository.getUserActivity(userId, limit);
  }

  async getUserOrganisations(userId: number) {
    return rbacRepository.getUserOrganisations(userId);
  }

  async getUserBranchAccess(userId: number) {
    return rbacRepository.getUserBranchAccess(userId);
  }

  async getPlayerLevels() {
    return rbacRepository.getPlayerLevels();
  }

  async getUserBookingDetail(bookingId: number) {
    const booking = await rbacRepository.getUserBookingDetail(bookingId);
    if (!booking) throw new NotFoundError('Booking');
    return booking;
  }

  async getUserOrderDetail(orderId: number) {
    const order = await rbacRepository.getUserOrderDetail(orderId);
    if (!order) throw new NotFoundError('Order');
    return order;
  }

  async changeUserPassword(userId: number, newPassword: string) {
    const hashed = hashPassword(newPassword);
    await rbacRepository.changeUserPassword(userId, hashed);
  }


  async getFeatureFlags() {
    return rbacRepository.getFeatureFlags();
  }

  async getEnabledFeatureFlags() {
    return rbacRepository.getEnabledFeatureFlags();
  }

  async isFeatureEnabled(flagKey: string) {
    return rbacRepository.isFeatureEnabled(flagKey);
  }

  async createFlag(data: { flagKey: string; label: string; description?: string; module?: string }) {
    const id = await rbacRepository.createFlag(data);
    return { id, ...data };
  }

  async updateFlag(id: number, data: any) {
    await rbacRepository.updateFlag(id, data);
  }

  async toggleFlag(id: number) {
    const flag = await rbacRepository.toggleFlag(id);
    return flag;
  }

  async deleteFlag(id: number) {
    await rbacRepository.deleteFlag(id);
  }

  async getDashboardStats() {
    return rbacRepository.getDashboardStats();
  }

  async getDashboardTrends() {
    return rbacRepository.getDashboardTrends();
  }

  // ── UI Permissions ────────────────────────────────────────────────────

  async getUIPermissionsWithRoles(): Promise<any[]> {
    return rbacRepository.getUIPermissionsWithRoles();
  }

  async getPermissionRoleAssignments(permissionId: number): Promise<any[]> {
    return rbacRepository.getPermissionRoleAssignments(permissionId);
  }

  async getUserPermissionKeys(userId: number): Promise<string[]> {
    return rbacRepository.getUserPermissionKeys(userId);
  }

  async syncUIRegistry(elements: {
    permissionKey: string;
    moduleSlug: string;
    elementType: string;
    elementLabel: string;
    componentPath?: string;
  }[]): Promise<{ inserted: number; updated: number }> {
    let inserted = 0;
    let updated = 0;
    for (const el of elements) {
      let mod = await rbacRepository.getModuleBySlug(el.moduleSlug);
      if (!mod) {
        const modId = await rbacRepository.createModule(el.moduleSlug);
        mod = await rbacRepository.getModuleBySlug(el.moduleSlug);
      }
      await rbacRepository.upsertUIPermission({
        permissionKey: el.permissionKey,
        moduleId: mod!.id,
        elementType: el.elementType,
        elementLabel: el.elementLabel,
        componentPath: el.componentPath,
      });
    }
    return { inserted, updated };
  }

  /**
   * Apply role templates to role_permissions (INSERT-only by default).
   * Super Admin receives every permission in the database.
   * Mirrors backend/scripts/sync-role-permissions.mjs.
   */
  async applyRoleTemplates(prune = false): Promise<{
    granted: number;
    pruned: number;
    roles: { slug: string; organisationId: number | null; target: number; granted: number; pruned: number }[];
  }> {
    const pool = getPool();
    const [permissions] = await pool.execute<RowData>(
      'SELECT id, permission_key FROM permissions ORDER BY permission_key',
    );
    const permByKey = new Map<string, number>();
    for (const p of permissions as any[]) {
      permByKey.set(p.permission_key as string, p.id as number);
    }

    const [roles] = await pool.execute<RowData>(
      `SELECT id, slug, name, organisation_id, is_system
       FROM roles WHERE organisation_id IS NULL AND deleted_at IS NULL ORDER BY id`,
    );

    let totalGranted = 0;
    let totalPruned = 0;
    const summary: { slug: string; organisationId: number | null; target: number; granted: number; pruned: number }[] = [];

    for (const role of roles as any[]) {
      // Defence in depth: platform templates must never touch organisation-owned
      // roles (their permissions are managed through the organisation policy).
      if (role.organisation_id != null) continue;
      const templateSlug: string = role.slug as string;
      const isSuperAdmin = templateSlug === 'super_admin';

      if (!isSuperAdmin && !TEMPLATE_SLUGS.includes(templateSlug)) continue;

      const targetPermIds = new Set<number>();
      for (const p of permissions as any[]) {
        if (isSuperAdmin || permissionMatchesTemplate(templateSlug, p.permission_key as string)) {
          targetPermIds.add(p.id as number);
        }
      }

      const [existing] = await pool.execute<RowData>(
        'SELECT permission_id FROM role_permissions WHERE role_id = ?',
        [role.id],
      );
      const existingIds = new Set<number>((existing as any[]).map((r) => r.permission_id as number));

      let granted = 0;
      for (const permId of targetPermIds) {
        if (!existingIds.has(permId)) {
          await pool.execute(
            'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
            [role.id, permId],
          );
          granted++;
        }
      }

      let pruned = 0;
      if (prune && !isSuperAdmin) {
        for (const permId of existingIds) {
          if (!targetPermIds.has(permId)) {
            await pool.execute(
              'DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?',
              [role.id, permId],
            );
            pruned++;
          }
        }
      }

      totalGranted += granted;
      totalPruned += pruned;
      summary.push({
        slug: templateSlug,
        organisationId: role.organisation_id as number | null,
        target: targetPermIds.size,
        granted,
        pruned,
      });
    }

    // Ensure platform.admin on super_admin (API adminGuard fallback)
    const platformAdminId = permByKey.get('platform.admin');
    if (platformAdminId) {
      const [superRoles] = await pool.execute<RowData>(
        `SELECT id FROM roles
          WHERE slug IN ('super_admin', 'super-admin')
            AND organisation_id IS NULL
            AND deleted_at IS NULL`,
      );
      for (const r of superRoles as any[]) {
        await pool.execute(
          'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
          [r.id, platformAdminId],
        );
      }
    }

    return { granted: totalGranted, pruned: totalPruned, roles: summary };
  }

  async #cascadeDeleteUser(userId: number, conn: any): Promise<void> {
    await conn.execute(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = ? AND is_revoked = FALSE`,
      [userId],
    );
    await conn.execute(
      `UPDATE coach_sessions cs LEFT JOIN coach_profiles cp ON cp.id = cs.coach_id
       SET cs.status = 'cancelled'
       WHERE (cp.user_id = ? OR cs.player_id = ?) AND cs.status IN ('scheduled', 'confirmed', 'in_progress')`,
      [userId, userId],
    );
    await conn.execute(
      `UPDATE coach_org_agreements coa INNER JOIN coach_profiles cp ON cp.id = coa.coach_id
       SET coa.status = 'rejected', coa.is_active = 0
       WHERE cp.user_id = ? AND coa.status = 'pending'`,
      [userId],
    );
    await conn.execute(
      `UPDATE coach_profiles SET deleted_at = NOW(), status = 'rejected'
       WHERE user_id = ? AND deleted_at IS NULL`,
      [userId],
    );
    await conn.execute(
      `UPDATE professional_profiles SET is_available = 0 WHERE user_id = ?`,
      [userId],
    );
    await conn.execute(
      `UPDATE seller_profiles SET deleted_at = NOW() WHERE user_id = ? AND deleted_at IS NULL`,
      [userId],
    );
    await conn.execute(
      `UPDATE referees SET deleted_at = NOW(), status = 'inactive'
       WHERE user_id = ? AND deleted_at IS NULL`,
      [userId],
    );
    await conn.execute(
      `UPDATE branch_player_access SET status = 'rejected', review_note = 'User deleted'
       WHERE player_id = ? AND status = 'pending'`,
      [userId],
    );
    await conn.execute(
      `UPDATE organisation_upgrade_requests
       SET status = 'rejected', notes = CONCAT(COALESCE(notes, ''), ' | Requester deleted')
       WHERE requested_by = ? AND status = 'pending'`,
      [userId],
    );
    await conn.execute(
      `UPDATE withdrawal_requests SET status = 'cancelled' WHERE user_id = ? AND status = 'pending'`,
      [userId],
    );
    await conn.execute(`DELETE FROM user_roles WHERE user_id = ?`, [userId]);
    await conn.execute(
      `UPDATE users SET account_status = 'deleted' WHERE id = ? AND deleted_at IS NULL`,
      [userId],
    );
  }
}

export const rbacService = new RBACService();
