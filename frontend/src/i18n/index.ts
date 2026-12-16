import { useCallback, type ReactNode } from 'react';
import { create } from 'zustand';
import api from '../services/api';
import { getGeneratedLocaleDefaults } from './translation-defaults.generated';

export type Locale = string;

const registryDefaults = getGeneratedLocaleDefaults('en');
const localeDefaultsCache: Record<string, Record<string, string>> = { en: registryDefaults };

/** Locale-aware offline fallback; DB-backed bundles always take precedence. */
function getLocaleDefaults(locale: string): Record<string, string> {
  if (!localeDefaultsCache[locale]) {
    localeDefaultsCache[locale] = getGeneratedLocaleDefaults(locale);
  }
  return localeDefaultsCache[locale];
}

const fallbackLocale: Locale = 'en';

/**
 * The EN pack is derived from the registry at build time. Older generated packs
 * stored `\u2192`-style sequences as literal text, so the runtime must decode
 * them before rendering. Registry defaults are compiled by TypeScript and are
 * already decoded; only DB-backed bundles need this normalisation.
 */
const UNICODE_ESCAPE_RE = /\\u([0-9a-fA-F]{4})/g;

function normalizeTranslationBundle(data: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      typeof value === 'string'
        ? value.replace(UNICODE_ESCAPE_RE, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)))
        : String(value ?? ''),
    ]),
  );
}

function getInitialLocale(): Locale {
  if (typeof localStorage === 'undefined') return fallbackLocale;
  return localStorage.getItem('locale') || fallbackLocale;
}

function applyDocumentLocale(locale: Locale, isRtl?: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = isRtl !== undefined ? (isRtl ? 'rtl' : 'ltr') : locale === 'ar' ? 'rtl' : 'ltr';
}

interface I18nState {
  locale: Locale;
  bundle: Record<string, string>;
  loading: boolean;
  setLocale: (locale: Locale, isRtl?: boolean) => Promise<void>;
  loadTranslations: (locale?: Locale) => Promise<void>;
}

export const useI18nStore = create<I18nState>((set, get) => ({
  locale: getInitialLocale(),
  bundle: { ...getLocaleDefaults(getInitialLocale()) },
  loading: false,

  loadTranslations: async (localeArg?: Locale) => {
    const locale = localeArg || get().locale;
    const localeDefaults = getLocaleDefaults(locale);
    set({ loading: true });
    try {
      const res = await api.get(`/public/translations/${locale}`);
      const raw = res.data?.data as Record<string, string> | undefined;
      const bundle = raw && Object.keys(raw).length
        ? { ...localeDefaults, ...normalizeTranslationBundle(raw) }
        : { ...localeDefaults };
      set({ bundle, loading: false });
    } catch {
      set({ bundle: { ...localeDefaults }, loading: false });
    }
  },

  setLocale: async (locale: Locale, isRtl?: boolean) => {
    localStorage.setItem('locale', locale);
    applyDocumentLocale(locale, isRtl);
    set({ locale });
    await get().loadTranslations(locale);
  },
}));

export function getLocale(): Locale {
  return useI18nStore.getState().locale;
}

export async function setLocale(locale: Locale, isRtl?: boolean): Promise<void> {
  await useI18nStore.getState().setLocale(locale, isRtl);
}

function resolveTranslation(
  bundle: Record<string, string>,
  key: string,
  defaultValue?: string,
  params?: Record<string, string | number>
): string {
  let value = bundle[key] || registryDefaults[key] || defaultValue || key;
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      const replacement = String(v);
      // ELM-06: support both single-brace ({key}) and legacy double-brace
      // ({{key}}) placeholders, replacing every occurrence. Double braces are
      // processed first so their inner single-brace token is not left behind.
      value = value.split(`{{${k}}}`).join(replacement).split(`{${k}}`).join(replacement);
    });
  }
  return value;
}

type TParams = Record<string, string | number>;

interface TranslateFn {
  (key: string): string;
  (key: string, defaultValue: string): string;
  (key: string, params: TParams): string;
  (key: string, defaultValue: string, params: TParams): string;
}

function makeTranslate(bundle: Record<string, string>): TranslateFn {
  return (key: string, defaultValueOrParams?: string | TParams, params?: TParams): string => {
    if (typeof defaultValueOrParams === 'string') {
      return resolveTranslation(bundle, key, defaultValueOrParams, params);
    }
    return resolveTranslation(bundle, key, undefined, defaultValueOrParams);
  };
}

/** Imperative translate — does not subscribe; prefer `useTranslation()` in components. */
export function t(key: string): string;
export function t(key: string, defaultValue: string): string;
export function t(key: string, params: TParams): string;
export function t(key: string, defaultValue: string, params: TParams): string;
export function t(key: string, defaultValueOrParams?: string | TParams, params?: TParams): string {
  if (typeof defaultValueOrParams === 'string') {
    return resolveTranslation(useI18nStore.getState().bundle, key, defaultValueOrParams, params);
  }
  return resolveTranslation(useI18nStore.getState().bundle, key, undefined, defaultValueOrParams);
}

export function useTranslation() {
  const locale = useI18nStore((s) => s.locale);
  const bundle = useI18nStore((s) => s.bundle);
  const loading = useI18nStore((s) => s.loading);
  const translate = useCallback(makeTranslate(bundle), [bundle]);
  return { t: translate, locale, setLocale, getLocale, loading };
}

/** Subscribes to locale/bundle so children re-render when language changes. */
export function I18nProvider({ children }: { children: ReactNode }) {
  useI18nStore((s) => s.locale);
  useI18nStore((s) => s.bundle);
  return children;
}

/** Registry-compatible helper backed by the compact generated defaults. */
export function getRegistryDefaultsMap(locale = 'en'): Record<string, string> {
  return getGeneratedLocaleDefaults(locale);
}

/** Re-export registry types for tooling (type-only; no runtime bundle impact). */
export type { TranslationKeyEntry } from './translation-keys.registry';

// Bootstrap locale on module load
const initial = getInitialLocale();
applyDocumentLocale(initial);
void useI18nStore.getState().loadTranslations(initial);
