/**
 * Canonical global Platform Contact & Location settings.
 *
 * The six keys live in the existing `system_settings` registry and are protected
 * from generic settings APIs / configuration profiles. Only the dedicated
 * Super Admin platform-contact API may mutate them.
 */
export const PLATFORM_CONTACT_KEYS = {
  supportEmail: 'app.support_email',
  supportPhone: 'app.support_phone',
  address: 'app.contact_address',
  latitude: 'app.map_latitude',
  longitude: 'app.map_longitude',
  mapUrl: 'app.map_url',
} as const;

export type PlatformContactField = keyof typeof PLATFORM_CONTACT_KEYS;

export const PLATFORM_CONTACT_FIELDS: ReadonlyArray<{
  field: PlatformContactField;
  key: (typeof PLATFORM_CONTACT_KEYS)[PlatformContactField];
}> = [
  { field: 'supportEmail', key: PLATFORM_CONTACT_KEYS.supportEmail },
  { field: 'supportPhone', key: PLATFORM_CONTACT_KEYS.supportPhone },
  { field: 'address', key: PLATFORM_CONTACT_KEYS.address },
  { field: 'latitude', key: PLATFORM_CONTACT_KEYS.latitude },
  { field: 'longitude', key: PLATFORM_CONTACT_KEYS.longitude },
  { field: 'mapUrl', key: PLATFORM_CONTACT_KEYS.mapUrl },
];

export const PLATFORM_CONTACT_KEY_LIST: readonly string[] = PLATFORM_CONTACT_FIELDS.map(
  ({ key }) => key,
);

/** Dedicated global permission required to change each Platform Contact field. */
export const PLATFORM_CONTACT_FIELD_PERMISSIONS: Record<PlatformContactField, string> = {
  supportEmail: 'platform-contact.edit.support-email',
  supportPhone: 'platform-contact.edit.phone',
  address: 'platform-contact.edit.address',
  latitude: 'platform-contact.edit.latitude',
  longitude: 'platform-contact.edit.longitude',
  mapUrl: 'platform-contact.edit.map-url',
};

const PROTECTED_KEY_SET = new Set<string>(PLATFORM_CONTACT_KEY_LIST);

/** Public API explicit allowlist (field order is stable for consumers/tests). */
export const PLATFORM_CONTACT_PUBLIC_KEYS: readonly string[] = PLATFORM_CONTACT_KEY_LIST;

export function isPlatformContactKey(key: string): boolean {
  return PROTECTED_KEY_SET.has(key);
}

export interface PlatformContact {
  supportEmail: string;
  supportPhone: string;
  address: string;
  latitude: string;
  longitude: string;
  mapUrl: string;
}

export function emptyPlatformContact(): PlatformContact {
  return {
    supportEmail: '',
    supportPhone: '',
    address: '',
    latitude: '',
    longitude: '',
    mapUrl: '',
  };
}
