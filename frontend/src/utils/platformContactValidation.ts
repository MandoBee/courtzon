import type { PlatformContactData } from '../store/platform-contact.store';

export interface PlatformContactFormValues extends PlatformContactData {}

export type PlatformContactField = keyof PlatformContactFormValues;

export type PlatformContactErrors = Partial<Record<PlatformContactField, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d(][\d()\-.\s]{4,39}$/;
const COORDINATE_RE = /^-?\d{1,3}(?:\.\d+)?$/;

function isValidPhone(value: string): boolean {
  if (value === '') return true;
  if (value.length > 40) return false;
  return PHONE_RE.test(value) && (value.match(/\d/g)?.length ?? 0) >= 5;
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (!parsed.hostname) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidCoordinate(raw: string, min: number, max: number): boolean {
  const value = raw.trim();
  if (value === '') return true;
  if (value.length > 32) return false;
  if (!COORDINATE_RE.test(value)) return false;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= min && numeric <= max;
}

export function validatePlatformContactForm(
  values: PlatformContactFormValues,
): PlatformContactErrors {
  const errors: PlatformContactErrors = {};
  const email = values.supportEmail.trim();
  if (!email) {
    errors.supportEmail = 'admin.platform_contact.error.email_required';
  } else if (email.length > 254 || !EMAIL_RE.test(email)) {
    errors.supportEmail = 'admin.platform_contact.error.email_invalid';
  }

  const phone = values.supportPhone.trim();
  if (phone !== '' && !isValidPhone(phone)) {
    errors.supportPhone = 'admin.platform_contact.error.phone_invalid';
  }

  if (values.address.trim().length > 500) {
    errors.address = 'admin.platform_contact.error.address_too_long';
  }

  if (!isValidCoordinate(values.latitude, -90, 90)) {
    errors.latitude = 'admin.platform_contact.error.latitude_invalid';
  }

  if (!isValidCoordinate(values.longitude, -180, 180)) {
    errors.longitude = 'admin.platform_contact.error.longitude_invalid';
  }

  const mapUrl = values.mapUrl.trim();
  if (mapUrl !== '' && (mapUrl.length > 2048 || !isValidHttpUrl(mapUrl))) {
    errors.mapUrl = 'admin.platform_contact.error.map_url_invalid';
  }

  return errors;
}
