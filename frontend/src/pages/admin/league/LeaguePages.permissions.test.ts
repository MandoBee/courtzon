import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { getAdminRoutePermission } from '../../../permissions/adminRoutePermissions';

/**
 * CZ-LIVE-01 — the four League pages must only use permission keys that exist in
 * the UI registry (and therefore in `/auth/me` for Super Admin). The old
 * `admin-leagues.view` / `admin-seasons.view` keys were never registered, so
 * `<Can>` rendered nothing even though the APIs returned 200.
 */
const PAGE_EXPECTED_KEYS: Record<string, string[]> = {
  'LeagueDashboardPage.tsx': ['league.dashboard.view'],
  'LeagueListPage.tsx': ['league.view', 'league.create', 'league.update', 'league.manage', 'league.delete'],
  'SeasonListPage.tsx': ['season.view', 'season.create', 'season.publish', 'season.delete', 'season.update'],
  'DivisionManagePage.tsx': ['league.view', 'league.manage'],
};

const LEGACY_KEYS = [
  'admin-leagues.view',
  'admin-seasons.view',
  'leagues.edit',
  'leagues.create',
  'leagues.delete',
  'seasons.create',
  'seasons.edit',
];

function readSource(fileName: string): string {
  return fs.readFileSync(path.join(__dirname, fileName), 'utf-8');
}

function usedPermissionKeys(source: string): Set<string> {
  const keys = new Set<string>();
  for (const match of source.matchAll(/<Can\b[^>]*\bpermission=["']([^"']+)["']/g)) {
    keys.add(match[1]);
  }
  for (const match of source.matchAll(/\bpermission:\s*['"]([^'"]+)['"]/g)) {
    keys.add(match[1]);
  }
  return keys;
}

const registrySource = fs.readFileSync(path.join(__dirname, '../../../permissions/registry.ts'), 'utf-8');
const registeredKeys = new Set(
  [...registrySource.matchAll(/permissionKey:\s*'([^']+)'/g)].map((match) => match[1]),
);

describe('CZ-LIVE-01 — League permission registry consistency', () => {
  it('uses only registered keys on each of the four affected pages', () => {
    for (const [fileName, expected] of Object.entries(PAGE_EXPECTED_KEYS)) {
      const used = [...usedPermissionKeys(readSource(fileName))].sort();
      expect(used, fileName).toEqual([...expected].sort());
      for (const key of used) {
        expect(registeredKeys.has(key), `${fileName}: ${key}`).toBe(true);
      }
    }
  });

  it('keeps every used key registered exactly once', () => {
    const allUsed = new Set<string>();
    for (const fileName of Object.keys(PAGE_EXPECTED_KEYS)) {
      for (const key of usedPermissionKeys(readSource(fileName))) allUsed.add(key);
    }
    for (const key of allUsed) {
      const occurrences = registrySource.split(`permissionKey: '${key}'`).length - 1;
      expect(occurrences, key).toBe(1);
    }
  });

  it('does not reintroduce the legacy unregistered League/Season keys', () => {
    for (const fileName of Object.keys(PAGE_EXPECTED_KEYS)) {
      const source = readSource(fileName);
      for (const key of LEGACY_KEYS) {
        expect(source.includes(key), `${fileName} still uses ${key}`).toBe(false);
      }
    }
  });

  it('keeps adjacent League, Tournament and Academy route permissions unchanged', () => {
    expect(getAdminRoutePermission('/admin/league/dashboard')).toBe('sidebar.league');
    expect(getAdminRoutePermission('/admin/tournament/list')).toBe('sidebar.tournament');
    expect(getAdminRoutePermission('/admin/academy/programs')).toBe('sidebar.academy');
    for (const key of ['sidebar.league', 'sidebar.tournament', 'sidebar.academy', 'tournament.dashboard.view', 'academy.view']) {
      expect(registeredKeys.has(key), key).toBe(true);
    }
  });
});
