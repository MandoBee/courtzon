import { describe, it, expect } from 'vitest';
import {
  isPlatformOnlyPermission,
  isOrgAssignablePermission,
  canOrgRoleReceivePermission,
  filterOrgAssignablePermissionKeys,
} from '../domain/org-permission-policy.js';
import { ASSIGNABLE_ORG_ROLE_SLUGS } from '../../organisations/domain/org-staff-roles.js';
import { permissionMatchesTemplate } from '../application/role-permission-templates.js';

const REFUND_KEYS = [
  'refunds.view',
  'refunds.request',
  'refunds.approve',
  'refunds.reject',
  'refunds.payout',
  'refunds.payout.confirm',
  'refunds.retry',
  'refunds.export',
] as const;

describe('R4 — organisation permission policy', () => {
  describe('platform-only capabilities are never organisation-assignable', () => {
    const platformKeys = [
      'financial.reconcile',
      'financial.payment.refund',
      'financial.payment.charge',
      'financial.entitlements.cancel',
      'financial.process_payouts',
      'users.view',
      'roles.update',
      'permissions.view',
      'ui-permissions.apply-templates',
      'admin.users',
      'audit.view',
      'accounting.view',
      'reports.view',
      'settlements.admin',
      'subscription.assignments.status',
      'marketplace.admin.orders',
      'marketplace.moderate',
      'marketplace.complaints.approve',
      'marketplace.player.activate',
      'sidebar.withdrawals-queue',
      'files.view',
      'files.delete',
      'player.wallet.view',
      'referee.profile.view',
      'notifications.config.manage',
      'platform-contact.view',
      'platform-contact.edit',
      'platform-contact.edit.support-email',
      'platform-contact.future',
    ];

    it.each(platformKeys)('%s is platform-only and not org-assignable', (key) => {
      expect(isPlatformOnlyPermission(key), key).toBe(true);
      expect(isOrgAssignablePermission(key), key).toBe(false);
    });
  });

  describe('legitimate organisation capabilities remain assignable', () => {
    const orgKeys = [
      'org.staff.manage',
      'org.accounting.view',
      'org.accounting.journal.create',
      'org.finance.view',
      'org.sidebar.accounting',
      'org.settings.edit',
      'branches.edit',
      'branches.edit.financial',
      'resources.manage',
      'bookings.view',
      'bookings.recurring.collect-cash',
      'marketplace.products.manage',
      'membership.manage',
      'academy.manage',
      'academies.enroll',
      'tournament.create',
      'tournaments.awards.grant',
      'league.manage',
      'season.publish',
      'coaches.approve',
      'coach.revenue.view',
      'community.chat.send',
      'profile.edit',
      'matches.result.manage',
      'settlements.view',
      'settlements.request',
      'settlements.pay',
      'settlements.cancel',
      'settlements.export',
      'files.upload',
      'organisations.edit.logo',
      'organisations.storefront.view',
    ];

    it.each(orgKeys)('%s is org-assignable', (key) => {
      expect(isOrgAssignablePermission(key), key).toBe(true);
    });
  });

  it('explicitly blocks organisation identity/platform-finance leaks', () => {
    for (const key of ['organisations.edit.name', 'organisations.edit.country', 'organisations.edit.org-type']) {
      expect(isOrgAssignablePermission(key), key).toBe(false);
    }
  });

  describe('platform-contact namespace is platform-only', () => {
    const CONTACT_KEYS = [
      'platform-contact.view',
      'platform-contact.edit',
      'platform-contact.edit.support-email',
      'platform-contact.edit.phone',
      'platform-contact.edit.address',
      'platform-contact.edit.latitude',
      'platform-contact.edit.longitude',
      'platform-contact.edit.map-url',
      'platform-contact.future-permission',
    ] as const;

    it.each(CONTACT_KEYS)('%s is classified as platform-only and non-org-assignable', (key) => {
      expect(isPlatformOnlyPermission(key), key).toBe(true);
      expect(isOrgAssignablePermission(key), key).toBe(false);
    });

    it('denies every platform-contact permission for every assignable organisation role', () => {
      for (const role of ASSIGNABLE_ORG_ROLE_SLUGS) {
        for (const key of CONTACT_KEYS) {
          expect(canOrgRoleReceivePermission(role, key), `${role}/${key}`).toBe(false);
        }
      }
    });

    it('filterOrgAssignablePermissionKeys rejects the platform-contact namespace', () => {
      const { allowed, rejected } = filterOrgAssignablePermissionKeys([...CONTACT_KEYS, 'bookings.view']);
      expect(allowed).toEqual(['bookings.view']);
      expect(rejected.sort()).toEqual([...CONTACT_KEYS].sort());
    });
  });

  describe('approved Refund Engine organisation permissions', () => {
    it.each(REFUND_KEYS)('%s is organisation-assignable', (key) => {
      expect(isOrgAssignablePermission(key), key).toBe(true);
      expect(isPlatformOnlyPermission(key), key).toBe(false);
    });

    it('keeps unknown future refund keys fail-closed', () => {
      expect(isOrgAssignablePermission('refunds.future')).toBe(false);
      expect(isOrgAssignablePermission('refunds.future.approve')).toBe(false);
    });

    it('keeps the legacy platform payment-refund key non-assignable', () => {
      expect(isOrgAssignablePermission('financial.payment.refund')).toBe(false);
    });

    it('restricts refunds.export to organization admin and accountant roles', () => {
      for (const role of ['org-admin', 'accountant']) {
        expect(canOrgRoleReceivePermission(role, 'refunds.export'), role).toBe(true);
      }
      for (const role of ['branch-mgr', 'resource-mgr', 'shop-admin', 'coach', 'player', '']) {
        expect(canOrgRoleReceivePermission(role, 'refunds.export'), role).toBe(false);
      }
    });

    it('does not role-restrict the other seven refund permissions', () => {
      for (const key of REFUND_KEYS.filter((entry) => entry !== 'refunds.export')) {
        for (const role of ['org-admin', 'accountant', 'branch-mgr', 'shop-admin', 'coach']) {
          expect(canOrgRoleReceivePermission(role, key), `${role}/${key}`).toBe(true);
        }
      }
    });

    it('still rejects platform-only keys for every organization role', () => {
      for (const role of ['org-admin', 'accountant', 'branch-mgr', 'shop-admin', 'coach']) {
        expect(canOrgRoleReceivePermission(role, 'financial.reconcile'), role).toBe(false);
        expect(canOrgRoleReceivePermission(role, 'users.view'), role).toBe(false);
      }
    });
  });

  it('filterOrgAssignablePermissionKeys keeps org keys and drops platform keys', () => {
    const { allowed, rejected } = filterOrgAssignablePermissionKeys([
      'org.accounting.view',
      'bookings.view',
      'financial.reconcile',
      'financial.payment.refund',
      'users.view',
      'settlements.view',
    ]);

    expect(allowed.sort()).toEqual(['bookings.view', 'org.accounting.view', 'settlements.view']);
    expect(rejected.sort()).toEqual([
      'financial.payment.refund',
      'financial.reconcile',
      'users.view',
    ]);
  });

  it('filtering preserves allowed refund permissions and rejects unknown ones', () => {
    const { allowed, rejected } = filterOrgAssignablePermissionKeys([
      ...REFUND_KEYS,
      'refunds.future',
    ]);

    expect(allowed.sort()).toEqual([...REFUND_KEYS].sort());
    expect(rejected).toEqual(['refunds.future']);
  });

  it('role-aware filtering drops refunds.export for non-admin/non-accountant roles', () => {
    const branch = filterOrgAssignablePermissionKeys(REFUND_KEYS, 'branch-mgr');
    expect(branch.allowed).not.toContain('refunds.export');
    expect(branch.allowed).toEqual(
      expect.arrayContaining(REFUND_KEYS.filter((key) => key !== 'refunds.export')),
    );
    expect(branch.rejected).toEqual(['refunds.export']);

    const accountant = filterOrgAssignablePermissionKeys(REFUND_KEYS, 'accountant');
    expect(accountant.rejected).toEqual([]);
    expect(accountant.allowed.sort()).toEqual([...REFUND_KEYS].sort());
  });

  it('treats empty/blank keys as non-assignable (fail closed)', () => {
    expect(isOrgAssignablePermission('')).toBe(false);
    expect(isPlatformOnlyPermission('')).toBe(true);
  });

  // B1 follow-up — marketplace-manager / receptionist are now assignable as
  // organisation staff. Their Inventory capabilities stay matrix-bounded and
  // their platform capabilities stay non-assignable.
  describe('organisation-staff roles added for the Inventory UAT', () => {
    const MM_KEYS = [
      'inventory.warehouses.view',
      'inventory.warehouses.manage',
      'inventory.stock.view',
      'inventory.stock.adjust',
      'inventory.transfers.view',
      'inventory.transfers.create',
      'inventory.transfers.complete',
      'inventory.transfers.cancel',
      'inventory.logs.view',
    ];
    const RECEPTIONIST_KEYS = [
      'inventory.warehouses.view',
      'inventory.stock.view',
      'inventory.transfers.view',
    ];

    it('marketplace-manager receives exactly its organisation Inventory matrix', () => {
      for (const key of MM_KEYS) {
        expect(canOrgRoleReceivePermission('marketplace-manager', key), key).toBe(true);
      }
      for (const key of [
        'inventory.suppliers.view',
        'inventory.purchase-orders.view',
        'inventory.reports.view',
        'inventory.reports.export',
      ]) {
        expect(canOrgRoleReceivePermission('marketplace-manager', key), key).toBe(false);
      }
    });

    it('receptionist receives read-only Inventory capabilities only', () => {
      for (const key of RECEPTIONIST_KEYS) {
        expect(canOrgRoleReceivePermission('receptionist', key), key).toBe(true);
      }
      for (const key of [
        'inventory.stock.adjust',
        'inventory.transfers.create',
        'inventory.transfers.complete',
        'inventory.transfers.cancel',
        'inventory.logs.view',
        'inventory.reports.view',
      ]) {
        expect(canOrgRoleReceivePermission('receptionist', key), key).toBe(false);
      }
    });

    it('never grants platform-wide keys to the two new organisation roles', () => {
      const platformKeys = [
        'platform.admin',
        'users.view',
        'roles.update',
        'permissions.view',
        'financial.reconcile',
        'accounting.view',
        'reports.view',
        'sidebar.marketplace',
        'sidebar.reception',
        'marketplace.admin.products',
        'marketplace.admin.orders',
        'marketplace.moderate',
        'marketplace.complaints.approve',
        'notifications.config.manage',
        'organisations.edit.name',
      ];
      for (const role of ['marketplace-manager', 'receptionist']) {
        for (const key of platformKeys) {
          expect(canOrgRoleReceivePermission(role, key), `${role}/${key}`).toBe(false);
        }
      }
    });

    it('keeps unknown Inventory keys fail-closed for the two new roles', () => {
      for (const role of ['marketplace-manager', 'receptionist']) {
        expect(canOrgRoleReceivePermission(role, 'inventory.future.key'), role).toBe(false);
        expect(canOrgRoleReceivePermission(role, 'inventory.stock.manage'), role).toBe(false);
      }
    });
  });

  // B1 follow-up — the three platform marketplace capabilities must be denied
  // for EVERY assignable organisation role (the list is the single source of
  // truth, so future roles are covered automatically).
  describe('platform marketplace capabilities are denied to all organisation roles', () => {
    const PLATFORM_MARKETPLACE_KEYS = [
      'marketplace.moderate',
      'marketplace.complaints.approve',
      'marketplace.player.activate',
    ] as const;

    it('covers exactly the eight assignable organisation roles', () => {
      expect([...ASSIGNABLE_ORG_ROLE_SLUGS].sort()).toEqual(
        [
          'accountant',
          'branch-mgr',
          'coach',
          'marketplace-manager',
          'org-admin',
          'receptionist',
          'resource-mgr',
          'shop-admin',
        ].sort(),
      );
    });

    it.each(PLATFORM_MARKETPLACE_KEYS)('%s is platform-only and not org-assignable', (key) => {
      expect(isPlatformOnlyPermission(key), key).toBe(true);
      expect(isOrgAssignablePermission(key), key).toBe(false);
    });

    it('denies each platform key for every assignable organisation role', () => {
      for (const role of ASSIGNABLE_ORG_ROLE_SLUGS) {
        for (const key of PLATFORM_MARKETPLACE_KEYS) {
          expect(canOrgRoleReceivePermission(role, key), `${role}/${key}`).toBe(false);
        }
      }
    });

    it('keeps the GLOBAL marketplace-manager template unchanged (platform role)', () => {
      for (const key of PLATFORM_MARKETPLACE_KEYS) {
        expect(permissionMatchesTemplate('marketplace-manager', key), key).toBe(true);
      }
    });

    it('keeps the approved organisation Inventory matrix unchanged', () => {
      expect(canOrgRoleReceivePermission('marketplace-manager', 'inventory.stock.view')).toBe(true);
      expect(canOrgRoleReceivePermission('marketplace-manager', 'inventory.transfers.create')).toBe(true);
      expect(canOrgRoleReceivePermission('receptionist', 'inventory.transfers.view')).toBe(true);
      expect(canOrgRoleReceivePermission('receptionist', 'inventory.transfers.create')).toBe(false);
    });
  });
});
