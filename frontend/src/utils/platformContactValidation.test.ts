import { describe, expect, it } from 'vitest';
import {
  isValidCoordinate,
  isValidHttpUrl,
  validatePlatformContactForm,
} from './platformContactValidation';

const valid = {
  supportEmail: 'support@example.com',
  supportPhone: '',
  address: '',
  latitude: '',
  longitude: '',
  mapUrl: '',
};

describe('platformContactValidation', () => {
  it('accepts valid values with empty optional fields', () => {
    expect(validatePlatformContactForm(valid)).toEqual({});
  });

  it('validates support email', () => {
    expect(validatePlatformContactForm({ ...valid, supportEmail: '' })).toEqual({
      supportEmail: 'admin.platform_contact.error.email_required',
    });
    expect(validatePlatformContactForm({ ...valid, supportEmail: 'bad' })).toEqual({
      supportEmail: 'admin.platform_contact.error.email_invalid',
    });
  });

  it('rejects malformed phone values and overlong address', () => {
    expect(validatePlatformContactForm({ ...valid, supportPhone: 'abc' })).toEqual({
      supportPhone: 'admin.platform_contact.error.phone_invalid',
    });
    expect(validatePlatformContactForm({ ...valid, address: 'x'.repeat(501) })).toEqual({
      address: 'admin.platform_contact.error.address_too_long',
    });
    expect(validatePlatformContactForm({ ...valid, supportPhone: '+20 100 000 0000' })).toEqual({});
  });

  it('matches the backend 40-character phone maximum', () => {
    const maxPhone = `+${'1'.repeat(39)}`;
    const oversizedPhone = `+${'1'.repeat(40)}`;
    expect(maxPhone).toHaveLength(40);
    expect(oversizedPhone).toHaveLength(41);

    expect(validatePlatformContactForm({ ...valid, supportPhone: maxPhone })).toEqual({});
    expect(validatePlatformContactForm({ ...valid, supportPhone: oversizedPhone })).toEqual({
      supportPhone: 'admin.platform_contact.error.phone_invalid',
    });
    expect(validatePlatformContactForm({ ...valid, supportPhone: `  ${oversizedPhone}  ` })).toEqual({
      supportPhone: 'admin.platform_contact.error.phone_invalid',
    });
  });

  it('enforces latitude/longitude boundaries', () => {
    expect(isValidCoordinate('-90', -90, 90)).toBe(true);
    expect(isValidCoordinate('90', -90, 90)).toBe(true);
    expect(isValidCoordinate('90.1', -90, 90)).toBe(false);
    expect(isValidCoordinate('-180', -180, 180)).toBe(true);
    expect(isValidCoordinate('180.1', -180, 180)).toBe(false);
    expect(validatePlatformContactForm({ ...valid, latitude: '91', longitude: '-181' })).toEqual({
      latitude: 'admin.platform_contact.error.latitude_invalid',
      longitude: 'admin.platform_contact.error.longitude_invalid',
    });
  });

  it('matches the backend 32-character coordinate maximum and rejects oversized fractional values', () => {
    const maxLatitude = `90.${'0'.repeat(29)}`;
    const maxLongitude = `180.${'0'.repeat(28)}`;
    const oversizedLatitude = `1.${'0'.repeat(31)}`;
    const oversizedLongitude = `1.${'0'.repeat(31)}`;
    expect(maxLatitude).toHaveLength(32);
    expect(maxLongitude).toHaveLength(32);
    expect(oversizedLatitude).toHaveLength(33);
    expect(oversizedLongitude).toHaveLength(33);

    expect(isValidCoordinate(maxLatitude, -90, 90)).toBe(true);
    expect(isValidCoordinate(maxLongitude, -180, 180)).toBe(true);
    expect(isValidCoordinate(oversizedLatitude, -90, 90)).toBe(false);
    expect(isValidCoordinate(oversizedLongitude, -180, 180)).toBe(false);
    expect(validatePlatformContactForm({ ...valid, latitude: oversizedLatitude })).toEqual({
      latitude: 'admin.platform_contact.error.latitude_invalid',
    });
    expect(validatePlatformContactForm({ ...valid, longitude: oversizedLongitude })).toEqual({
      longitude: 'admin.platform_contact.error.longitude_invalid',
    });
  });

  it('accepts only valid http(s) map URLs', () => {
    expect(isValidHttpUrl('https://maps.example.test/place')).toBe(true);
    expect(isValidHttpUrl('http://maps.example.test/place')).toBe(true);
    expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isValidHttpUrl('ftp://maps.example.test/place')).toBe(false);
    expect(isValidHttpUrl('https://user:pass@maps.example.test/place')).toBe(false);
    expect(validatePlatformContactForm({ ...valid, mapUrl: 'javascript:alert(1)' })).toEqual({
      mapUrl: 'admin.platform_contact.error.map_url_invalid',
    });
  });
});
