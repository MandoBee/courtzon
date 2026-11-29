import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: { data: {} as Record<string, string> } })),
}));

vi.mock('../../services/api', () => ({ default: apiMock }));

import { t, useI18nStore } from '../index';

const APPEARANCE_KEY = 'profile.appearance.open_settings';

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.get.mockResolvedValue({ data: { data: {} } });
  useI18nStore.setState({ locale: 'en', bundle: {}, loading: false });
});

describe('CZ-LIVE-09 — DB-backed translations decode literal Unicode escapes', () => {
  it('renders the profile appearance link arrow instead of the raw escape', async () => {
    apiMock.get.mockResolvedValueOnce({
      data: { data: { [APPEARANCE_KEY]: 'Open appearance settings \\u2192' } },
    });

    await useI18nStore.getState().loadTranslations('en');

    expect(t(APPEARANCE_KEY)).toBe('Open appearance settings →');
  });

  it('decodes every escaped sequence in a loaded bundle and keeps parameter substitution', async () => {
    apiMock.get.mockResolvedValueOnce({
      data: {
        data: {
          'profile.coach.setup': 'Set up your coach profile \\u2192',
          'cart.place_order': 'Place Order \\u2014 {amount}',
          plain: 'Nothing to decode',
        },
      },
    });

    await useI18nStore.getState().loadTranslations('en');

    expect(t('profile.coach.setup')).toBe('Set up your coach profile →');
    expect(t('cart.place_order', { amount: 'E£ 10' })).toBe('Place Order — E£ 10');
    expect(t('plain')).toBe('Nothing to decode');
  });

  it('keeps the already-decoded registry default when the bundle is empty', async () => {
    apiMock.get.mockResolvedValueOnce({ data: { data: {} } });

    await useI18nStore.getState().loadTranslations('en');

    expect(t(APPEARANCE_KEY)).toBe('Open appearance settings →');
  });
});
