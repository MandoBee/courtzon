import { describe, it, expect } from 'vitest';
import { uiPermissionMap, uiRegistry } from './registry';
import { canAccessAdminPath, getAdminRoutePermission } from './adminRoutePermissions';
import { ADMIN_NAV, ORG_NAV, resolveAdminNav } from '../navigation';

const PLATFORM_CONTACT_PERMISSIONS = [
  ['platform-contact.view', 'page'],
  ['platform-contact.edit', 'button'],
  ['platform-contact.edit.support-email', 'field'],
  ['platform-contact.edit.phone', 'field'],
  ['platform-contact.edit.address', 'field'],
  ['platform-contact.edit.latitude', 'field'],
  ['platform-contact.edit.longitude', 'field'],
  ['platform-contact.edit.map-url', 'field'],
] as const;

function flattenNav(items: any[]): any[] {
  const result: any[] = [];
  for (const item of items) {
    result.push(item);
    if (item.children) result.push(...flattenNav(item.children));
  }
  return result;
}

function findResolvedNav(items: any[], id: string): any | undefined {
  for (const item of items) {
    if (item.id === id) return item;
    if (item.children) {
      const nested = findResolvedNav(item.children, id);
      if (nested) return nested;
    }
  }
  return undefined;
}

describe('Platform Contact frontend permission contract', () => {
  it('registers the canonical eight UI permissions with matching element types', () => {
    const registered = uiRegistry.filter((entry) => entry.permissionKey.startsWith('platform-contact.'));
    expect(registered).toHaveLength(8);

    for (const [key, elementType] of PLATFORM_CONTACT_PERMISSIONS) {
      expect(uiPermissionMap.get(key)).toMatchObject({
        permissionKey: key,
        moduleSlug: 'settings',
        elementType,
        componentPath: 'pages/admin/platform-contact/PlatformContactPage.tsx',
      });
    }
  });

  it('maps /admin/platform-contact to platform-contact.view and rejects generic admin fallbacks', () => {
    expect(getAdminRoutePermission('/admin/platform-contact')).toBe('platform-contact.view');
    expect(canAccessAdminPath('/admin/platform-contact', (p) => p === 'platform-contact.view')).toBe(true);
    expect(canAccessAdminPath('/admin/platform-contact', () => true)).toBe(true);
    expect(canAccessAdminPath('/admin/platform-contact', (p) => p === 'platform.admin')).toBe(false);
    expect(canAccessAdminPath('/admin/platform-contact', () => false)).toBe(false);
  });

  it('has exactly one canonical admin navigation entry and none in organisation navigation', () => {
    const adminMatches = flattenNav(ADMIN_NAV).filter((item) => item.path === '/admin/platform-contact');
    expect(adminMatches).toHaveLength(1);
    expect(adminMatches[0]).toMatchObject({
      id: 'nav.admin.platform-contact',
      permissionKey: 'platform-contact.view',
    });

    const orgMatches = flattenNav(ORG_NAV).filter((item) => item.path === '/admin/platform-contact');
    expect(orgMatches).toHaveLength(0);
  });

  it('shows the Platform Contact navigation only when platform-contact.view is granted', () => {
    const visible = resolveAdminNav(
      (key) => key,
      (permission) => permission === 'platform-contact.view',
      () => true,
    );
    expect(findResolvedNav(visible, 'nav.admin.platform-contact')).toBeDefined();

    const genericAdminOnly = resolveAdminNav(
      (key) => key,
      (permission) => permission === 'platform.admin',
      () => true,
    );
    expect(findResolvedNav(genericAdminOnly, 'nav.admin.platform-contact')).toBeUndefined();

    const denied = resolveAdminNav((key) => key, () => false, () => true);
    expect(findResolvedNav(denied, 'nav.admin.platform-contact')).toBeUndefined();
  });
});
