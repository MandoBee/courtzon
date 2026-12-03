import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectRoot } from '../../../infrastructure/migrations/__tests__/migration-guard-test-helper.js';

/**
 * F1-03 — the platform-only reconciliation permission is granted by template
 * rule, never by broad `^financial\.` prefix inheritance.
 *
 * Scope note: these assertions cover the SOURCE templates and the registry. They
 * do not prove that already-provisioned database roles were updated — that
 * requires `sync-ui-registry.js` + `sync-role-permissions.mjs`, which are not
 * executed in this task.
 */

const PLATFORM_KEY = 'financial.platform_reconcile';
const EXISTING_KEY = 'financial.reconcile';

/** Both implementations must agree (rbac.service mirrors the CLI script). */
async function matchers() {
  const ts = await import('../../rbac/application/role-permission-templates.js');
  const mjs = await import('../../../../scripts/role-permission-templates.mjs');
  return [
    ['backend/src/modules/rbac/application/role-permission-templates.ts', ts.permissionMatchesTemplate as (s: string, p: string) => boolean],
    ['backend/scripts/role-permission-templates.mjs', mjs.permissionMatchesTemplate as (s: string, p: string) => boolean],
  ] as const;
}

describe('F1-03 — platform reconcile template grants', () => {
  // Test B — the accountant template really does inherit `financial.reconcile`
  // through `^financial\.` (why the existing endpoint was unsafe) but must NOT
  // inherit the dedicated platform key.
  it('keeps financial.reconcile on the accountant template but denies the platform key', async () => {
    for (const [source, match] of await matchers()) {
      expect(match('accountant', EXISTING_KEY), source).toBe(true);
      expect(match('accountant', PLATFORM_KEY), source).toBe(false);
    }
  });

  // Test D — representative organisation roles never receive the platform key,
  // including roles that hold broad financial prefixes or are global admins.
  it.each([
    'org-admin',
    'branch-mgr',
    'resource-mgr',
    'receptionist',
    'customer-service',
    'court-manager',
    'operations-manager',
    'marketplace-manager',
    'master-admin',
    'auditor',
    'read-only-admin',
    'player',
    'coach',
  ])('denies %s the platform key', async (slug) => {
    for (const [source, match] of await matchers()) {
      expect(match(slug, PLATFORM_KEY), source).toBe(false);
    }
  });

  // Test C — the platform finance template holds it; super_admin always holds all.
  it('grants the platform key to finance-manager and super_admin only', async () => {
    for (const [source, match] of await matchers()) {
      expect(match('finance-manager', PLATFORM_KEY), source).toBe(true);
      expect(match('super_admin', PLATFORM_KEY), source).toBe(true);
    }
  });

  it('does not accidentally grant the platform key to any other template', async () => {
    const allSlugs = [
      'player', 'org-admin', 'branch-mgr', 'resource-mgr', 'shop-admin', 'coach',
      'independent_coach', 'resident_coach', 'referee', 'accountant', 'master-admin',
      'court-manager', 'marketplace-manager', 'receptionist', 'customer-service',
      'finance-manager', 'operations-manager', 'tournament-manager', 'academy-manager',
      'event-manager', 'marketing-manager', 'content-manager', 'support-agent',
      'auditor', 'read-only-admin',
    ];
    for (const [source, match] of await matchers()) {
      const granted = allSlugs.filter((slug) => match(slug, PLATFORM_KEY));
      expect(granted, source).toEqual(['finance-manager']);
    }
  });
});

describe('F1-03 — registry registration', () => {
  it('registers financial.platform_reconcile in the UI permission registry', () => {
    const registry = readFileSync(resolve(projectRoot, 'frontend/src/permissions/registry.ts'), 'utf8');

    expect(registry).toMatch(
      /permissionKey:\s*'financial\.platform_reconcile',\s*moduleSlug:\s*'financial'/,
    );
    // Distinct from the general reconciliation capability.
    const occurrences = registry.match(/financial\.platform_reconcile/g) ?? [];
    expect(occurrences.length).toBe(1);
  });
});
