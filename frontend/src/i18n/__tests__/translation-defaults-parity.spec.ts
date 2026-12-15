import { describe, expect, it } from 'vitest';

import {
  getRegistryDefaultsMap as registryDefaultsMap,
  translationKeysRegistry,
} from '../translation-keys.registry';
import { getGeneratedLocaleDefaults } from '../translation-defaults.generated';
import { getRegistryDefaultsMap as exportedDefaultsMap } from '../index';

describe('P8-02 compact translation defaults parity', () => {
  const locales = ['en', 'ar', 'ar-EG', 'ar-SA', 'fr', ''];

  it('generated defaults match the canonical registry for every locale', () => {
    for (const locale of locales) {
      expect(getGeneratedLocaleDefaults(locale)).toEqual(registryDefaultsMap(locale));
      expect(exportedDefaultsMap(locale)).toEqual(registryDefaultsMap(locale));
    }
  });

  it('generated defaults keep every unique registry key with the registry EN value', () => {
    const en = getGeneratedLocaleDefaults('en');
    const registryEn = registryDefaultsMap('en');
    // The canonical registry has 2927 entries with 16 duplicate keys; the
    // key->value map (last entry wins) is what both implementations expose.
    expect(Object.keys(en)).toHaveLength(Object.keys(registryEn).length);
    expect(Object.keys(en).sort()).toEqual(Object.keys(registryEn).sort());
    for (const entry of translationKeysRegistry) {
      expect(en[entry.key]).toBe(registryEn[entry.key]);
    }
  });

  it('generated defaults keep the Arabic override map identical', () => {
    const en = getGeneratedLocaleDefaults('en');
    const ar = getGeneratedLocaleDefaults('ar');
    const arRegistry = registryDefaultsMap('ar');
    for (const key of Object.keys(en)) {
      expect(ar[key]).toBe(arRegistry[key]);
    }
    expect(ar['landing.nav.faq']).not.toBe(en['landing.nav.faq']);
  });
});
