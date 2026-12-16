import { userRepository } from '../infrastructure/repositories/user.repository.js';
import { sessionRepository } from '../infrastructure/repositories/session.repository.js';
import { paymentRepository } from '../../payment/infrastructure/repositories/payment.repository.js';
import { DeviceRepository } from '../infrastructure/repositories/device.repository.js';
import { hashPassword, verifyPassword } from '../../../shared/utils/password.js';
import { generateSessionToken, generateRefreshToken, generateUUID, hashToken } from '../../../shared/utils/token.js';
import { randomBytes } from 'node:crypto';
import { authRegistrationRepository } from '../infrastructure/repositories/auth-registration.repository.js';
import { queueService } from '../../../infrastructure/queue/queue.service.js';
import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { rbacRepository } from '../../rbac/infrastructure/repositories/rbac.repository.js';
import {
  InvalidCredentialsError,
  PhoneAlreadyRegisteredError,
  EmailAlreadyRegisteredError,
  InvalidRefreshTokenError,
  SessionExpiredError,
  AccountNotActiveError,
} from '../domain/auth.errors.js';
import type { RegisterInput, LoginInput, AuthResponse, CheckUniquenessInput, PlayerRegisterInput, SellerRegisterInput, OrganizationRegisterInput } from '../presentation/auth.dto.js';
import { ValidationError } from '../../../shared/errors/app-error.js';
import { sanitizeUploadUrl } from '../../../shared/utils/upload-url.util.js';
import { recordAudit } from '../../audit-log/index.js';
import {
  isExcludedOrgRegistrationType,
  isInternalSubscriptionPlan,
  isOrganizationRegistrationPlan,
} from '../../../shared/constants/org-registration.js';
import { normalizeSportInterests } from '../domain/sport-interests.js';

function parseDurationMs(value: string | undefined, fallbackMs: number): number {
  if (!value) return fallbackMs;
  const match = value.match(/^(\d+)(m|h|d)$/);
  if (!match) return fallbackMs;
  const num = parseInt(match[1], 10);
  switch (match[2]) {
    case 'm': return num * 60 * 1000;
    case 'h': return num * 60 * 60 * 1000;
    case 'd': return num * 24 * 60 * 60 * 1000;
    default: return fallbackMs;
  }
}

const SESSION_ACCESS_TOKEN_EXPIRY_MS = parseDurationMs(process.env.SESSION_ACCESS_TOKEN_EXPIRY, 15 * 60 * 1000);
const SESSION_REFRESH_TOKEN_EXPIRY_MS = parseDurationMs(process.env.SESSION_REFRESH_TOKEN_EXPIRY, 30 * 24 * 60 * 60 * 1000);
const SESSION_REFRESH_TOKEN_NO_REMEMBER_MS = parseDurationMs(process.env.SESSION_REFRESH_TOKEN_SESSION_EXPIRY, 24 * 60 * 60 * 1000);
const SESSION_MAX_DEVICES = parseInt(process.env.SESSION_MAX_DEVICES || '5', 10);

const SESSION_LIFETIME_MS = SESSION_ACCESS_TOKEN_EXPIRY_MS;
const deviceRepository = new DeviceRepository();

export class AuthService {
  async register(input: RegisterInput, meta: { ip: string; userAgent?: string; deviceFingerprint?: string }): Promise<AuthResponse> {
    const countryPhoneCode = input.countryCode || await userRepository.getCountryPhoneCode(input.countryId);
    if (!countryPhoneCode) {
      throw new Error(`Country ${input.countryId} not found or has no phone code`);
    }
    const fullPhone = `${countryPhoneCode}${input.phoneNumber}`;

    const existingPhone = await userRepository.findByPhone(fullPhone);
    if (existingPhone) {
      throw new PhoneAlreadyRegisteredError();
    }
    const existingEmail = await userRepository.findByEmail(input.email);
    if (existingEmail) {
      throw new EmailAlreadyRegisteredError();
    }

    const publicId = generateUUID();
    const passwordHash = hashPassword(input.password);
    let userId: number;
    try {
      userId = await userRepository.create({
        publicId,
        countryId: input.countryId,
        phoneNumber: input.phoneNumber,
        fullPhone,
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        gender: input.gender,
        birthDate: input.birthDate || null,
        languageId: input.languageId || null,
        timezone: input.timezone || 'UTC',
        darkMode: input.darkMode || 'system',
      });
    } catch (err: any) {
      if (err?.errno === 1062) throw new PhoneAlreadyRegisteredError();
      throw err;
    }

    await userRepository.createPlayerProfile(userId, input.mainSportId || null, input.mainLevelId || null);
    await userRepository.createWallet(userId);
    await userRepository.assignPlayerRole(userId);

    return this.createSession(userId, meta);
  }

  async registerPlayer(input: PlayerRegisterInput, meta: { ip: string; userAgent?: string; deviceFingerprint?: string }): Promise<{ user: any; session: AuthResponse['session']; isApproved: boolean }> {
    const countryPhoneCode = input.countryCode || await userRepository.getCountryPhoneCode(input.countryId);
    if (!countryPhoneCode) throw new Error(`Country ${input.countryId} not found`);

    const fullPhone = `${countryPhoneCode}${input.phoneNumber}`;
    const existingPhone = await userRepository.findByPhone(fullPhone);
    if (existingPhone) throw new PhoneAlreadyRegisteredError();
    const existingEmail = await userRepository.findByEmail(input.email);
    if (existingEmail) throw new EmailAlreadyRegisteredError();

    const publicId = generateUUID();
    const passwordHash = hashPassword(input.password);
    let userId: number;
    try {
      userId = await userRepository.create({
        publicId, countryId: input.countryId, phoneNumber: input.phoneNumber, fullPhone,
        email: input.email, passwordHash, fullName: input.fullName, gender: input.gender,
        birthDate: input.birthDate || null, languageId: input.languageId || null,
        timezone: input.timezone || 'UTC', darkMode: input.darkMode || 'system',
      });
    } catch (err: any) {
      if (err?.errno === 1062) throw new PhoneAlreadyRegisteredError();
      throw err;
    }

    await userRepository.createPlayerProfile(userId, input.mainSportId || null, input.mainLevelId || null);
    await userRepository.createWallet(userId);
    await userRepository.assignPlayerRole(userId);

    // The main sport is always part of the player's sport interests (deduped).
    const interestIds = normalizeSportInterests(input.mainSportId || null, input.interestedSportIds);
    if (interestIds.length) {
      await userRepository.setSportInterestIds(userId, interestIds);
    }

    // Admin realtime surfaces (Users list, dashboards) refresh via the socket
    // publisher — mirror organisation:created so player registrations also
    // invalidate admin caches without a manual browser refresh.
    eventBusV2.emit('user:registered', { userId, name: input.fullName, userType: 'player' });

    // Player registration is self-service (no approval step), so create an
    // authenticated session immediately — same as the base `register` and the
    // seller free/card flows. This lets the frontend land the player directly
    // on their dashboard instead of forcing a second manual login.
    const sessionResult = await this.createSession(userId, meta);
    return { ...sessionResult, isApproved: false };
  }

  async registerSeller(input: SellerRegisterInput, meta: { ip: string; userAgent?: string; deviceFingerprint?: string }): Promise<{ user: any; isApproved: boolean; session?: AuthResponse['session']; payment?: { paymentId: number; clientSecret: string | null } | null; paymentWarning?: string }> {
    const countryPhoneCode = input.countryCode || await userRepository.getCountryPhoneCode(input.countryId);
    if (!countryPhoneCode) throw new Error(`Country ${input.countryId} not found`);

    const fullPhone = `${countryPhoneCode}${input.phoneNumber}`;
    const existingPhone = await userRepository.findByPhone(fullPhone);
    if (existingPhone) throw new PhoneAlreadyRegisteredError();
    const existingEmail = await userRepository.findByEmail(input.email);
    if (existingEmail) throw new EmailAlreadyRegisteredError();

    const publicId = generateUUID();
    const passwordHash = hashPassword(input.password);
    let userId: number;
    try {
      userId = await userRepository.create({
        publicId, countryId: input.countryId, phoneNumber: input.phoneNumber, fullPhone,
        email: input.email, passwordHash, fullName: input.fullName, gender: input.gender,
        birthDate: input.birthDate || null, languageId: input.languageId || null,
        timezone: input.timezone || 'UTC', darkMode: input.darkMode || 'system',
      });
    } catch (err: any) {
      if (err?.errno === 1062) throw new PhoneAlreadyRegisteredError();
      throw err;
    }

    await userRepository.createPlayerProfile(userId, (input as any).mainSportId || null, (input as any).mainLevelId || null);
    await userRepository.createWallet(userId);
    await userRepository.assignPlayerRole(userId);

    // Normalize the optional payment method: free plans omit it entirely, so store explicit
    // SQL NULL (never undefined) in chosen_payment_method. .optional() lets undefined through
    // the DTO, and mysql2 rejects undefined bind values.
    const paymentMethod = input.paymentMethod?.trim() || null;

    // Create Shop org
    const orgTypeRows = await authRegistrationRepository.findShopOrgType();
    const orgTypeId = orgTypeRows[0]?.id || 1;
    const shopSlug = input.shopName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + userId;
    const orgPublicId = generateUUID();
    const orgId = await authRegistrationRepository.insertShopOrganisation({
      publicId: orgPublicId,
      orgTypeId,
      ownerId: userId,
      name: input.shopName,
      slug: shopSlug,
      countryId: input.countryId,
    });

    // Create main branch
    const branchPublicId = generateUUID();
    const branchSlug = `main-branch-${orgId}`;
    await authRegistrationRepository.insertMainBranch({
      publicId: branchPublicId,
      organisationId: orgId,
      slug: branchSlug,
      countryId: input.countryId,
    });

    // Clone shop-admin role for this org and assign to owner
    const templateRole = await rbacRepository.getTemplateRoleBySlug('shop-admin');
    if (!templateRole) throw new Error('Template role shop-admin not found');
    const clonedRoleId = await rbacRepository.cloneRoleForOrg(templateRole.id, orgId);
    const sellerUserRoleId = await rbacRepository.assignRole(userId, clonedRoleId, userId);
    await rbacRepository.setUserRoleScope(sellerUserRoleId, [{ scopeType: 'organisation', scopeId: orgId }]);

    // Subscription
    if (input.planId) {
      const planRows = await authRegistrationRepository.findActiveSellerPlan(input.planId);
      if (!planRows.length || isInternalSubscriptionPlan(planRows[0])) {
        throw new ValidationError('This subscription plan is not available for registration');
      }

      const billingCycle = input.billingCycle === 'yearly' ? 'yearly' : 'monthly';
      await authRegistrationRepository.insertOrganisationSubscription({
        organisationId: orgId,
        planId: input.planId,
        billingCycle,
      });
    }

    // Create upgrade request — persist plan price/cycle/name (see organization flow)
    const sellerBillingCycle = input.billingCycle === 'yearly' ? 'yearly' : 'monthly';
    let sellerRequestedPrice: number | null = null;
    let sellerRequestedPlanName: string | null = null;
    if (input.planId) {
      const planInfo = await paymentRepository.getPlanPrice(input.planId);
      if (planInfo) {
        sellerRequestedPlanName = planInfo.planName;
        sellerRequestedPrice = sellerBillingCycle === 'yearly' ? planInfo.priceYearly : planInfo.priceMonthly;
      }
    }
    const upgradeRequestId = await authRegistrationRepository.insertSellerUpgradeRequest({
      organisationId: orgId,
      requestedBy: userId,
      requestedPlanId: input.planId || null,
      requestedPlanName: sellerRequestedPlanName,
      requestedPrice: sellerRequestedPrice,
      requestedBillingCycle: sellerBillingCycle,
      chosenPaymentMethod: paymentMethod,
      metadata: JSON.stringify({ shopName: input.shopName }),
    });

    // Same realtime contract as the player flow — sellers must appear in the
    // Admin Users list immediately after registration.
    eventBusV2.emit('user:registered', { userId, name: input.fullName, userType: 'seller' });

    // Realtime/notification parity with organization registration: admins see
    // the pending subscription request in their approval queues immediately.
    eventBusV2.emit('subscription:request-submitted', {
      organisationId: orgId,
      userId,
      requestId: upgradeRequestId,
      requestType: 'seller',
    });

    const user = await userRepository.findById(userId);
    const roles = await this.getUserRoles(userId);
    const permissions = await rbacRepository.getUserPermissionKeys(userId);
    const baseUser = this.mapUserResponse(user, roles, permissions);

    // Resolve plan price (0 for free/unlimited plans → no online charge)
    let amount = 0;
    if (input.planId) {
      const plan = await paymentRepository.getPlanPrice(input.planId);
      if (plan) {
        amount = plan.isUnlimited
          ? 0
          : (input.billingCycle === 'yearly' ? plan.priceYearly : plan.priceMonthly);
      }
    }

    const isCardPayment = (paymentMethod || '').toLowerCase() === 'card';

    // Free plan — nothing to charge, approve the seller immediately so they can log in right away.
    // No payment method is required for free plans.
    if (amount <= 0) {
      const sessionResult = await this.createSession(userId, meta);
      const session = sessionResult.session;
      const { approvalService } = await import('../../approvals/application/approval.service.js');
      await approvalService.approveRegistration(userId, upgradeRequestId);
      return { user: baseUser, isApproved: true, session };
    }

    // Paid plan without card — stays pending until an admin approves (cash/bank/offline).
    if (!isCardPayment) {
      return { user: baseUser, isApproved: false };
    }

    // Card flow: the seller pays for the plan online (same Paymob widget used when
    // booking a court). Create a session so the freshly-registered seller can
    // confirm the payment via POST /payments/confirm.
    const sessionResult = await this.createSession(userId, meta);
    const session = sessionResult.session;

    // Paid plan — create a Paymob payment intention linked to the upgrade request.
    const currency = await paymentRepository.getUserDefaultCurrency(userId);

    const { paymentService } = await import('../../payment/application/payment.service.js');
    const gwResult = await (paymentService.createGatewayIntention as any)(userId, {
      referenceType: 'subscription',
      referenceId: upgradeRequestId,
      amount,
      currency,
      paymentMethod: 'card',
      // B38-F1-04 — durable server-derived operation identity: the persisted
      // company/plan upgrade request. A retry of this request can never create a
      // second intention; the gateway is only reached after the reservation.
      idempotencyKey: `auth_company_upgrade_${upgradeRequestId}`,
      customerName: input.fullName,
      customerPhone: fullPhone,
      customerEmail: input.email,
    });

    if (!gwResult.success) {
      return {
        user: baseUser,
        isApproved: false,
        session,
        payment: null,
        paymentWarning: (gwResult as any).errorMessage || 'Payment gateway is unavailable. Your registration is pending review.',
      };
    }

    return {
      user: baseUser,
      isApproved: false,
      session,
      payment: { paymentId: gwResult.paymentId, clientSecret: gwResult.clientSecret || null },
    };
  }

  async registerOrganization(input: OrganizationRegisterInput, meta: { ip: string; userAgent?: string; deviceFingerprint?: string }): Promise<{ user: any; isApproved: boolean; session?: AuthResponse['session']; payment?: { paymentId: number; clientSecret: string | null } | null; paymentWarning?: string }> {
    const countryPhoneCode = input.countryCode || await userRepository.getCountryPhoneCode(input.countryId);
    if (!countryPhoneCode) throw new Error(`Country ${input.countryId} not found`);

    const fullPhone = `${countryPhoneCode}${input.phoneNumber}`;
    const existingPhone = await userRepository.findByPhone(fullPhone);
    if (existingPhone) throw new PhoneAlreadyRegisteredError();
    const existingEmail = await userRepository.findByEmail(input.email);
    if (existingEmail) throw new EmailAlreadyRegisteredError();

    const publicId = generateUUID();
    const passwordHash = hashPassword(input.password);
    let userId: number;
    try {
      userId = await userRepository.create({
        publicId, countryId: input.countryId, phoneNumber: input.phoneNumber, fullPhone,
        email: input.email, passwordHash, fullName: input.fullName, gender: input.gender,
        birthDate: input.birthDate || null, languageId: input.languageId || null,
        timezone: input.timezone || 'UTC', darkMode: input.darkMode || 'system',
      });
    } catch (err: any) {
      if (err?.errno === 1062) throw new PhoneAlreadyRegisteredError();
      throw err;
    }

    await userRepository.createPlayerProfile(userId, (input as any).mainSportId || null, (input as any).mainLevelId || null);
    await userRepository.createWallet(userId);
    await userRepository.assignPlayerRole(userId);

    // Normalize the optional payment method (free plans omit it) to explicit SQL NULL.
    const paymentMethod = input.paymentMethod?.trim() || null;

    const orgTypeRows = await authRegistrationRepository.findOrganisationTypeForRegistration(input.orgTypeId);
    if (!orgTypeRows.length || isExcludedOrgRegistrationType(orgTypeRows[0].slug)) {
      throw new ValidationError('This organization type is not available for organization registration');
    }

    if (input.planId) {
      const planRows = await authRegistrationRepository.findOrganisationRegistrationPlan(input.planId);
      const allOrgTypes = await authRegistrationRepository.findActiveOrganisationTypes();
      if (!planRows.length || !isOrganizationRegistrationPlan(planRows[0], allOrgTypes)) {
        throw new ValidationError('This subscription plan is not available for organization registration');
      }
    }

    // Create Org with chosen type
    const orgSlug = input.orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + userId;
    const orgPublicId = generateUUID();
    const orgId = await authRegistrationRepository.insertOrganisation({
      publicId: orgPublicId,
      orgTypeId: input.orgTypeId,
      ownerId: userId,
      name: input.orgName,
      slug: orgSlug,
      countryId: input.countryId,
      website: input.orgWebsite || null,
      email: input.orgEmail || null,
    });

    // Clone org-admin role for this org and assign to owner
    const templateRole = await rbacRepository.getTemplateRoleBySlug('org-admin');
    if (!templateRole) throw new Error('Template role org-admin not found');
    const clonedRoleId = await rbacRepository.cloneRoleForOrg(templateRole.id, orgId);
    const orgAdminUserRoleId = await rbacRepository.assignRole(userId, clonedRoleId, userId);
    await rbacRepository.setUserRoleScope(orgAdminUserRoleId, [{ scopeType: 'organisation', scopeId: orgId }]);

    // Subscription
    if (input.planId) {
      const billingCycle = input.billingCycle === 'yearly' ? 'yearly' : 'monthly';
      await authRegistrationRepository.insertOrganisationSubscription({
        organisationId: orgId,
        planId: input.planId,
        billingCycle,
      });
    }

    // Create upgrade request — persist the resolved plan price/cycle/name so
    // downstream cash-accounting posting has an explicit amount to work with
    // (a NULL requested_price silently skips the accounting entry).
    const billingCycle = input.billingCycle === 'yearly' ? 'yearly' : 'monthly';
    let requestedPrice: number | null = null;
    let requestedPlanName: string | null = null;
    if (input.planId) {
      const planInfo = await paymentRepository.getPlanPrice(input.planId);
      if (planInfo) {
        requestedPlanName = planInfo.planName;
        requestedPrice = billingCycle === 'yearly' ? planInfo.priceYearly : planInfo.priceMonthly;
      }
    }
    const upgradeRequestId = await authRegistrationRepository.insertOrganisationUpgradeRequest({
      organisationId: orgId,
      requestedBy: userId,
      requestedPlanId: input.planId,
      requestedOrgTypeId: input.orgTypeId,
      requestedPlanName: requestedPlanName,
      requestedPrice: requestedPrice,
      requestedBillingCycle: billingCycle,
      chosenPaymentMethod: paymentMethod,
      metadata: JSON.stringify({ orgName: input.orgName, documents: input.orgDocuments || [] }),
    });

    eventBusV2.emit('organisation:created', { organisationId: orgId, name: input.orgName, userId });

    // The pending request row exists for every registration (free plans get it
    // approved right below), so notify admins that a new registration request
    // needs attention — approval lists/users/roles refresh without a manual reload.
    eventBusV2.emit('subscription:request-submitted', {
      organisationId: orgId,
      userId,
      requestId: upgradeRequestId,
      requestType: 'organization',
    });

    const user = await userRepository.findById(userId);
    const roles = await this.getUserRoles(userId);
    const permissions = await rbacRepository.getUserPermissionKeys(userId);
    const baseUser = this.mapUserResponse(user, roles, permissions);

    // Resolve plan price (0 for free/unlimited plans → no online charge)
    let amount = 0;
    if (input.planId) {
      const plan = await paymentRepository.getPlanPrice(input.planId);
      if (plan) {
        amount = plan.isUnlimited
          ? 0
          : (input.billingCycle === 'yearly' ? plan.priceYearly : plan.priceMonthly);
      }
    }

    const isCardPayment = (paymentMethod || '').toLowerCase() === 'card';

    // Free plan — nothing to charge; approve and activate the organisation immediately
    // (same as the seller free flow) so the owner gets full access right away.
    if (amount <= 0) {
      const sessionResult = await this.createSession(userId, meta);
      const session = sessionResult.session;
      const { approvalService } = await import('../../approvals/application/approval.service.js');
      await approvalService.approveRegistration(userId, upgradeRequestId);
      return { user: baseUser, isApproved: true, session };
    }

    // Paid plan without card — stays pending until an admin approves (cash/bank/offline).
    if (!isCardPayment) {
      return { user: baseUser, isApproved: false };
    }

    // Card flow: create a session so the freshly-registered organisation owner can
    // confirm the Paymob payment via POST /payments/confirm. The payment:succeeded
    // listener activates the organisation + subscription — no manual admin approval.
    const sessionResult = await this.createSession(userId, meta);
    const session = sessionResult.session;

    const currency = await paymentRepository.getUserDefaultCurrency(userId);

    const { paymentService } = await import('../../payment/application/payment.service.js');
    const gwResult = await (paymentService.createGatewayIntention as any)(userId, {
      referenceType: 'subscription',
      referenceId: upgradeRequestId,
      amount,
      currency,
      paymentMethod: 'card',
      // B38-F1-04 — same durable identity rule as the company registration flow.
      idempotencyKey: `auth_org_upgrade_${upgradeRequestId}`,
      customerName: input.fullName,
      customerPhone: fullPhone,
      customerEmail: input.email,
    });

    if (!gwResult.success) {
      return {
        user: baseUser,
        isApproved: false,
        session,
        payment: null,
        paymentWarning: (gwResult as any).errorMessage || 'Payment gateway is unavailable. Your registration is pending review.',
      };
    }

    return {
      user: baseUser,
      isApproved: false,
      session,
      payment: { paymentId: gwResult.paymentId, clientSecret: gwResult.clientSecret || null },
    };
  }

  async login(input: LoginInput, meta: { ip: string; userAgent?: string; deviceFingerprint?: string; rememberMe?: boolean }): Promise<AuthResponse> {
    let fullPhone = input.phoneNumber;
    if (input.countryCode && !input.phoneNumber.startsWith('+')) {
      const code = input.countryCode.startsWith('+') ? input.countryCode : `+${input.countryCode}`;
      const digitsOnly = input.phoneNumber.replace(/\D/g, '');
      fullPhone = `${code}${digitsOnly}`;
    } else if (!input.phoneNumber.startsWith('+')) {
      throw new InvalidCredentialsError();
    }

    const user = await userRepository.findByPhone(fullPhone);
    if (!user) {
      const deletedUser = await userRepository.findByPhoneWithStatus(fullPhone);
      if (deletedUser) {
        throw new AccountNotActiveError(deletedUser.account_status);
      }
      throw new InvalidCredentialsError();
    }
    if (user.account_status !== 'active') {
      throw new AccountNotActiveError(user.account_status);
    }

    const valid = verifyPassword(input.password, user.password_hash);
    if (!valid) {
      throw new InvalidCredentialsError();
    }

    await userRepository.updateLastLogin(user.id, meta.ip || null);
    return this.createSession(user.id, meta, meta.rememberMe);
  }

  async refresh(refreshToken: string): Promise<AuthResponse> {
    const tokenHash = hashToken(refreshToken);
    const session = await sessionRepository.findByRefreshTokenHash(tokenHash);
    if (!session) {
      throw new InvalidRefreshTokenError();
    }
    const refreshExpiry = session.refresh_token_expires_at || session.expires_at;
    if (new Date(refreshExpiry) < new Date()) {
      await sessionRepository.revoke(session.id);
      throw new SessionExpiredError();
    }

    // P4-02 / B5 — the refresh token is a bearer credential, not proof that the
    // account is still entitled to access. Read the PERSISTED user state before
    // rotating. `findById` already filters `deleted_at IS NULL`; a missing user
    // is treated exactly like a non-active one. No token claim is trusted.
    const user = await userRepository.findById(session.user_id);
    if (!user || user.account_status !== 'active') {
      // Consume the presented refresh token so a suspended/deleted account
      // cannot retry rotation with the same cookie. No replacement is issued.
      await sessionRepository.revoke(session.id);
      // Do not echo the persisted status for a deleted/missing user.
      throw new AccountNotActiveError(user?.account_status || 'not active');
    }

    await sessionRepository.revoke(session.id);
    return this.createSession(session.user_id, { ip: '' });
  }

  async logout(refreshToken?: string, allDevices?: boolean, userId?: number): Promise<void> {
    // `/auth/logout` is a public route, so `request.userId` is usually undefined.
    // Resolve the owner from the refresh token before honouring `allDevices`,
    // otherwise "sign out everywhere" silently behaves like a single-device logout.
    let resolvedUserId = userId;
    let session: Awaited<ReturnType<typeof sessionRepository.findByRefreshTokenHash>> = null;
    if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      session = await sessionRepository.findByRefreshTokenHash(tokenHash);
      if (!resolvedUserId && session) resolvedUserId = session.user_id;
    }
    if (allDevices && resolvedUserId) {
      await sessionRepository.revokeAllForUser(resolvedUserId);
      return;
    }
    if (session) {
      await sessionRepository.revoke(session.id);
    }
  }

  async forgotPassword(email: string) {
    const user = await userRepository.findByEmail(email);
    if (!user) {
      return { message: 'If that email is registered, a reset link has been sent.' };
    }

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await userRepository.createResetToken(user.id, token, expiresAt);

    // PLF-01: carry the reset token in the URL fragment (never sent to the
    // server or written to access logs). The frontend reads the hash value.
    const resetLink = `${process.env.APP_URL || 'http://localhost:5173'}/reset-password#token=${encodeURIComponent(token)}`;

    eventBusV2.emit('auth:password-reset', {
      userId: user.id,
      email: user.email,
      resetLink,
    });

    if (process.env.LEGACY_EMAIL_ENABLED === 'true') {
      await queueService.add('send_email', {
        to: user.email,
        subject: 'Reset your CourtZon password',
        body: `Click this link to reset your password: ${resetLink}\n\nThis link expires in 1 hour. If you didn't request this, please ignore this email.`,
        html: `<p>Click the link below to reset your password:</p><p><a href="${resetLink}">${resetLink}</a></p><p>This link expires in 1 hour. If you didn't request this, please ignore this email.</p>`,
      });
    }

    const showToken = process.env.DEBUG_RESET_TOKEN === 'true';
    const response: Record<string, any> = { message: 'If that email is registered, a reset link has been sent.' };
    if (showToken) response.token = token;
    return response;
  }

  async resetPassword(token: string, newPassword: string) {
    const record = await userRepository.findResetToken(token);
    if (!record || record.used_at) {
      throw new Error('Invalid or used reset token');
    }
    if (new Date(record.expires_at) < new Date()) {
      throw new Error('Reset token has expired');
    }

    const passwordHash = hashPassword(newPassword);
    await userRepository.updatePassword(record.user_id, passwordHash);
    await userRepository.markResetTokenUsed(token);
    await sessionRepository.revokeAllForUser(record.user_id);
  }

  async updateProfile(userId: number, input: any) {
    const touchesSports = input.mainSportId !== undefined || input.interestedSportIds !== undefined;
    const current = touchesSports ? await userRepository.findById(userId) : null;
    const previousMainSportId = (current as any)?.main_sport_id ?? null;

    const userData: Record<string, any> = {};
    if (input.fullName !== undefined) userData.full_name = input.fullName;
    if (input.email !== undefined) userData.email = input.email;
    if (input.gender !== undefined) userData.gender = input.gender;
    if (input.birthDate !== undefined) userData.birth_date = input.birthDate;
    if (input.timezone !== undefined) userData.timezone = input.timezone;
    if (input.darkMode !== undefined) userData.dark_mode = input.darkMode;
    if (input.languageId !== undefined) userData.language_id = input.languageId;
    if (input.avatarUrl !== undefined) userData.avatar_url = input.avatarUrl;
    if (input.isPublic !== undefined) userData.is_public = input.isPublic;
    await userRepository.update(userId, userData);

    const profileData: Record<string, any> = {};
    if (input.mainSportId !== undefined) profileData.mainSportId = input.mainSportId;
    if (input.mainLevelId !== undefined) profileData.mainLevelId = input.mainLevelId;
    if (input.playing_hand !== undefined) profileData.playingHand = input.playing_hand;
    if (input.bio !== undefined) profileData.bio = input.bio;

    if (input.emergencyContacts !== undefined) {
      await userRepository.replaceEmergencyContacts(userId, input.emergencyContacts);
      const first = input.emergencyContacts[0];
      profileData.emergencyContactName = first ? first.name ?? null : null;
      profileData.emergencyContactPhone = first ? first.phone ?? null : null;
      profileData.emergencyContactRelation = first ? first.relation ?? null : null;
    } else {
      if (input.emergency_contact_name !== undefined) profileData.emergencyContactName = input.emergency_contact_name;
      if (input.emergency_contact_phone !== undefined) profileData.emergencyContactPhone = input.emergency_contact_phone;
      if (input.emergency_contact_relation !== undefined) profileData.emergencyContactRelation = input.emergency_contact_relation;
      const hasLegacyContact = Object.keys(profileData).some((k) =>
        k.startsWith('emergencyContact') && profileData[k] !== undefined && profileData[k] !== ''
      );
      if (hasLegacyContact) {
        await userRepository.replaceEmergencyContacts(userId, [{
          name: profileData.emergencyContactName ?? '',
          phone: profileData.emergencyContactPhone ?? '',
          relation: profileData.emergencyContactRelation ?? null,
        }]);
      } else if (
        input.emergency_contact_name !== undefined ||
        input.emergency_contact_phone !== undefined ||
        input.emergency_contact_relation !== undefined
      ) {
        await userRepository.replaceEmergencyContacts(userId, []);
      }
    }

    if (input.privacy_show_profile !== undefined) profileData.privacyShowProfile = input.privacy_show_profile;
    if (input.privacy_show_stats !== undefined) profileData.privacyShowStats = input.privacy_show_stats;
    if (input.privacy_show_activity !== undefined) profileData.privacyShowActivity = input.privacy_show_activity;
    if (Object.keys(profileData).length) {
      await userRepository.updatePlayerProfile(userId, profileData);
    }

    // Main-sport/interests invariant: the (possibly new) main sport is always
    // part of the saved interests; the previous main sport's auto-managed entry
    // is dropped on change; explicit secondary selections are preserved.
    if (touchesSports) {
      const effectiveMain = input.mainSportId !== undefined ? input.mainSportId : previousMainSportId;
      const providedIds = input.interestedSportIds !== undefined
        ? input.interestedSportIds
        : await userRepository.getSportInterestIds(userId);
      await userRepository.setSportInterestIds(
        userId,
        normalizeSportInterests(effectiveMain, providedIds, previousMainSportId),
      );
    }

    recordAudit({
      actorId: userId,
      action: 'PROFILE.UPDATE',
      entityType: 'user',
      entityId: userId,
      afterState: { fields: Object.keys(input) },
    });

    return this.getProfile(userId);
  }

  async checkUniqueness(input: CheckUniquenessInput) {
    const countryPhoneCode = input.countryCode || await userRepository.getCountryPhoneCode(input.countryId);
    const fullPhone = countryPhoneCode ? `${countryPhoneCode}${input.phoneNumber}` : null;

    const [phoneRecord, emailRecord] = await Promise.all([
      fullPhone ? userRepository.findByPhoneWithStatus(fullPhone) : Promise.resolve(null),
      userRepository.findByEmailWithStatus(input.email),
    ]);

    const result: Record<string, any> = {
      phoneAvailable: !phoneRecord,
      emailAvailable: !emailRecord,
    };
    if (phoneRecord) {
      result.phoneStatus = phoneRecord.account_status;
      result.phoneDeletedAt = phoneRecord.deleted_at;
    }
    if (emailRecord) {
      result.emailStatus = emailRecord.account_status;
      result.emailDeletedAt = emailRecord.deleted_at;
    }
    return result;
  }

  async requestReactivation(input: { phoneNumber: string; email: string; countryId?: number }): Promise<void> {
    const emailRecord = await userRepository.findByEmailWithStatus(input.email);
    let record = emailRecord;
    if (!record && input.countryId) {
      const countryPhoneCode = await userRepository.getCountryPhoneCode(input.countryId);
      if (countryPhoneCode) {
        const fullPhone = `${countryPhoneCode}${input.phoneNumber}`;
        record = await userRepository.findByPhoneWithStatus(fullPhone);
      }
    }
    if (!record) return;
    if (record.account_status === 'deleted') {
      await userRepository.setAccountSuspended(record.id);
    }
  }

  async getProfile(userId: number) {
    const user = await userRepository.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }
    const roles = await this.getUserRoles(userId);
    const permissions = await rbacRepository.getUserPermissionKeys(userId);
    const interestedSportIds = await userRepository.getSportInterestIds(userId);
    const emergencyContacts = await userRepository.getEmergencyContacts(userId);
    return this.mapUserResponse(user, roles, permissions, interestedSportIds, emergencyContacts);
  }

  private async createSession(userId: number, meta: { ip: string; userAgent?: string; deviceFingerprint?: string }, rememberMe?: boolean): Promise<AuthResponse> {
    const user = await userRepository.findById(userId);
    if (!user || user.account_status !== 'active') {
      // P4-02 / B5 — defence in depth: no session may be created for a
      // deleted/missing or non-active account, regardless of the caller path.
      throw new AccountNotActiveError(user?.account_status || 'not active');
    }

    let deviceId: number | null = null;
    if (meta.deviceFingerprint) {
      deviceId = await deviceRepository.findOrCreate({
        userId,
        fingerprint: meta.deviceFingerprint,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      });
    }

    const sessionToken = generateSessionToken();
    const refreshToken = generateRefreshToken();
    const sessionTokenHash = hashToken(sessionToken);
    const refreshTokenHash = hashToken(refreshToken);
    const sessionExpiresAt = new Date(Date.now() + SESSION_ACCESS_TOKEN_EXPIRY_MS);
    const refreshExpiresAt = new Date(Date.now() + (rememberMe ? SESSION_REFRESH_TOKEN_EXPIRY_MS : SESSION_REFRESH_TOKEN_NO_REMEMBER_MS));

    const created = await sessionRepository.create({
      userId,
      deviceId,
      sessionTokenHash,
      refreshTokenHash,
      ipAddress: meta.ip,
      userAgent: meta.userAgent || null,
      expiresAt: sessionExpiresAt,
      refreshTokenExpiresAt: refreshExpiresAt,
    });
    // The repository's INSERT carries the active-user predicate atomically.
    // Zero rows means the account changed state before the write landed — do
    // not return tokens for a session that was never persisted.
    if (created === false) {
      throw new AccountNotActiveError('not active');
    }

    if (SESSION_MAX_DEVICES > 0) {
      const activeCount = await sessionRepository.countActiveForUser(userId);
      if (activeCount > SESSION_MAX_DEVICES) {
        await sessionRepository.revokeOldestForUser(userId, SESSION_MAX_DEVICES);
      }
    }

    const roles = await this.getUserRoles(userId);
    const permissions = await rbacRepository.getUserPermissionKeys(userId);
    const interestedSportIds = await userRepository.getSportInterestIds(userId);
    const emergencyContacts = await userRepository.getEmergencyContacts(userId);
    return {
      user: this.mapUserResponse(user, roles, permissions, interestedSportIds, emergencyContacts),
      session: {
        sessionToken,
        refreshToken,
        expiresAt: sessionExpiresAt.toISOString(),
        refreshTokenExpiresAt: refreshExpiresAt.toISOString(),
        rememberMe: !!rememberMe,
      },
    };
  }

  private async getUserRoles(userId: number): Promise<string[]> {
    try {
      const rows = await authRegistrationRepository.findActiveUserRoleSlugs(userId);
      return rows.map((r: any) => r.role_slug);
    } catch {
      return [];
    }
  }

  /**
   * Temporary password reset — verify email exists (without revealing).
   * TODO: Replace with email verification flow when email service is enabled.
   */
  async temporaryVerifyEmail(email: string): Promise<{ message: string; email?: string }> {
    const user = await userRepository.findByEmail(email);
    return {
      message: 'If the account exists, you can continue with password reset.',
      ...(user ? { email: user.email } : {}),
    };
  }

  /**
   * Temporary password reset — reset password without email token.
   * TODO: Replace with email verification flow when email service is enabled.
   */
  async temporaryResetPassword(
    email: string,
    newPassword: string,
    meta: { ip: string; userAgent?: string },
  ): Promise<{ message: string }> {
    const user = await userRepository.findByEmail(email);
    if (!user) {
      return { message: 'If the account exists, the password has been reset.' };
    }

    const passwordHash = hashPassword(newPassword);
    await userRepository.updatePassword(user.id, passwordHash);
    await sessionRepository.revokeAllForUser(user.id);

    recordAudit({
      actorId: user.id,
      action: 'USER.PASSWORD_RESET',
      entityType: 'user',
      entityId: user.id,
      afterState: { method: 'temporary_reset', email: user.email },
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
    });

    return { message: 'If the account exists, the password has been reset.' };
  }

  async markWelcomeSeen(userId: number): Promise<void> {
    await userRepository.markWelcomeSeen(userId);
  }

  async getPlayerProfileFull(userId: number) {
    return userRepository.getPlayerProfileFull(userId);
  }

  private mapUserResponse(
    user: any,
    roles: string[] = [],
    permissions: string[] = [],
    interestedSportIds: number[] = [],
    emergencyContacts: { name: string; phone: string; relation: string | null }[] = [],
  ) {
    const contacts = emergencyContacts.length
      ? emergencyContacts
      : user.emergency_contact_name || user.emergency_contact_phone
        ? [{
            name: user.emergency_contact_name || '',
            phone: user.emergency_contact_phone || '',
            relation: user.emergency_contact_relation || null,
          }]
        : [];
    // Legacy rows may predate the main-sport-in-interests invariant — expose
    // the merged view so the profile always shows the main sport as an interest.
    const mergedInterestIds = normalizeSportInterests(user.main_sport_id, interestedSportIds);
    return {
      id: user.id,
      publicId: user.public_id,
      fullName: user.full_name,
      email: user.email,
      phoneNumber: user.phone_number,
      fullPhone: user.full_phone,
      gender: user.gender,
      birthDate: user.birth_date,
      avatarUrl: sanitizeUploadUrl(user.avatar_url),
      languageId: user.language_id,
      languageCode: user.language_code || null,
      timezone: user.timezone,
      darkMode: user.dark_mode,
      isCoach: user.is_coach || false,
      coachStatus: user.coach_status || 'none',
      isSeller: user.is_seller || false,
      isPublic: !!(user.is_public ?? 1),
      mainSportId: user.main_sport_id,
      mainLevelId: user.main_level_id,
      interestedSportIds: mergedInterestIds,
      playing_hand: user.playing_hand || null,
      bio: user.bio || null,
      emergency_contact_name: user.emergency_contact_name || null,
      emergency_contact_phone: user.emergency_contact_phone || null,
      emergency_contact_relation: user.emergency_contact_relation || null,
      emergencyContacts: contacts,
      privacy_show_profile: user.privacy_show_profile !== undefined ? !!user.privacy_show_profile : true,
      privacy_show_stats: user.privacy_show_stats !== undefined ? !!user.privacy_show_stats : true,
      privacy_show_activity: user.privacy_show_activity !== undefined ? !!user.privacy_show_activity : true,
      defaultCurrency: user.default_currency || 'USD',
      defaultCurrencySymbol: user.currency_symbol || null,
      roles,
      permissions,
    };
  }
}

export const authService = new AuthService();
