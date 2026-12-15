import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: { data: {} as Record<string, string> } })),
}));

vi.mock('../../services/api', () => ({ default: apiMock }));

import { getRegistryDefaultsMap, t, useI18nStore } from '../index';
import { translationKeysRegistry } from '../translation-keys.registry';

const FAQ_KEY = 'landing.nav.faq';
const FAQ_EN = 'FAQ';
const FAQ_AR = 'الأسئلة الشائعة';

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.get.mockResolvedValue({ data: { data: {} } });
  useI18nStore.setState({ locale: 'en', bundle: {}, loading: false });
});

describe('CZ-LIVE-10 — landing.nav.faq registry defaults', () => {
  it('registers landing.nav.faq in the master translation registry', () => {
    const entry = translationKeysRegistry.find((e) => e.key === FAQ_KEY);

    expect(entry).toBeDefined();
    expect(entry?.defaultValue).toBe(FAQ_EN);
    expect(entry?.moduleSlug).toBe('landing');
    expect(entry?.componentPath).toBe('pages/landing/LandingLayout.tsx');
  });

  it('exposes FAQ in the EN default map and the Arabic label in the AR default map', () => {
    expect(getRegistryDefaultsMap('en')[FAQ_KEY]).toBe(FAQ_EN);
    expect(getRegistryDefaultsMap('ar')[FAQ_KEY]).toBe(FAQ_AR);
    expect(getRegistryDefaultsMap('ar-EG')[FAQ_KEY]).toBe(FAQ_AR);
    expect(getRegistryDefaultsMap()[FAQ_KEY]).toBe(FAQ_EN);
  });

  it('resolves English to FAQ when the DB bundle has no value', async () => {
    await useI18nStore.getState().loadTranslations('en');

    expect(t(FAQ_KEY)).toBe(FAQ_EN);
    expect(t(FAQ_KEY)).not.toBe(FAQ_KEY);
  });

  it('resolves Arabic without any DB translation value', async () => {
    await useI18nStore.getState().loadTranslations('ar');

    expect(t(FAQ_KEY)).toBe(FAQ_AR);
    expect(t(FAQ_KEY)).not.toBe(FAQ_KEY);
  });

  it('keeps a DB-backed translation authoritative over the offline default', async () => {
    apiMock.get.mockResolvedValueOnce({ data: { data: { [FAQ_KEY]: 'DB Arabic FAQ' } } });

    await useI18nStore.getState().loadTranslations('ar');

    expect(t(FAQ_KEY)).toBe('DB Arabic FAQ');
  });
});
