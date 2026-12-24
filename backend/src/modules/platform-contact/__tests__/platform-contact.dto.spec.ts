import { describe, it, expect } from 'vitest';
import {
  UpdatePlatformContactSchema,
  isSafeMapUrl,
} from '../presentation/platform-contact.dto.js';

const valid = {
  supportEmail: 'support@example.com',
  supportPhone: '',
  address: '',
  latitude: '',
  longitude: '',
  mapUrl: '',
};

function errorFields(result: ReturnType<typeof UpdatePlatformContactSchema.safeParse>): string[] {
  if (result.success) return [];
  return result.error.issues.map((issue) => String(issue.path[0] ?? ''));
}

describe('UpdatePlatformContactSchema', () => {
  it('accepts empty optional fields and trims values', () => {
    const parsed = UpdatePlatformContactSchema.parse({
      ...valid,
      supportEmail: '  support@example.com  ',
      supportPhone: '  +20 100 000 0000 ',
      address: '  123 Example Street  ',
      latitude: ' -90 ',
      longitude: ' 180 ',
      mapUrl: ' https://maps.example.test/place ',
    });
    expect(parsed).toEqual({
      supportEmail: 'support@example.com',
      supportPhone: '+20 100 000 0000',
      address: '123 Example Street',
      latitude: '-90',
      longitude: '180',
      mapUrl: 'https://maps.example.test/place',
    });
    expect(UpdatePlatformContactSchema.parse(valid)).toEqual(valid);
  });

  it('rejects missing or invalid email addresses', () => {
    expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, supportEmail: '' }))).toContain('supportEmail');
    expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, supportEmail: 'not-an-email' }))).toContain('supportEmail');
    expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, supportEmail: 'a@b' }))).toContain('supportEmail');
    expect(UpdatePlatformContactSchema.safeParse({ ...valid, supportEmail: 'a@b.co' }).success).toBe(true);
  });

  it('accepts valid phone values and rejects malformed ones', () => {
    for (const phone of ['', '+20 100 000 0000', '01012345678', '(02) 1234-5678']) {
      expect(UpdatePlatformContactSchema.safeParse({ ...valid, supportPhone: phone }).success).toBe(true);
    }
    for (const phone of ['abc', '1234', '+', '123--abc', '12-34']) {
      expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, supportPhone: phone }))).toContain('supportPhone');
    }
  });

  it('enforces latitude/longitude boundaries', () => {
    expect(UpdatePlatformContactSchema.safeParse({ ...valid, latitude: '-90', longitude: '-180' }).success).toBe(true);
    expect(UpdatePlatformContactSchema.safeParse({ ...valid, latitude: '90', longitude: '180' }).success).toBe(true);
    for (const lat of ['-90.1', '90.1', 'abc', '91', '1e2']) {
      expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, latitude: lat }))).toContain('latitude');
    }
    for (const lng of ['-180.1', '180.1', 'abc', '181']) {
      expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, longitude: lng }))).toContain('longitude');
    }
  });

  it('rejects oversized fractional coordinates while accepting 32-character boundaries', () => {
    const maxLatitude = `90.${'0'.repeat(29)}`;
    const maxLongitude = `180.${'0'.repeat(28)}`;
    const oversizedLatitude = `1.${'0'.repeat(31)}`;
    const oversizedLongitude = `1.${'0'.repeat(31)}`;
    expect(maxLatitude).toHaveLength(32);
    expect(maxLongitude).toHaveLength(32);
    expect(oversizedLatitude).toHaveLength(33);
    expect(oversizedLongitude).toHaveLength(33);

    expect(UpdatePlatformContactSchema.safeParse({ ...valid, latitude: maxLatitude }).success).toBe(true);
    expect(UpdatePlatformContactSchema.safeParse({ ...valid, longitude: maxLongitude }).success).toBe(true);
    expect(
      errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, latitude: oversizedLatitude })),
    ).toContain('latitude');
    expect(
      errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, longitude: oversizedLongitude })),
    ).toContain('longitude');
  });

  it('accepts http(s) map URLs and rejects unsafe or malformed URLs', () => {
    for (const mapUrl of ['', 'https://maps.example.test/place', 'http://example.test/map?id=1']) {
      expect(UpdatePlatformContactSchema.safeParse({ ...valid, mapUrl }).success).toBe(true);
    }
    for (const mapUrl of [
      'javascript:alert(1)',
      'ftp://example.test/map',
      'https://user:pass@example.test/map',
      'not a url',
      'data:text/html,hi',
    ]) {
      expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, mapUrl }))).toContain('mapUrl');
      expect(isSafeMapUrl(mapUrl)).toBe(false);
    }
  });

  it('rejects tenant or organisation fields instead of accepting them', () => {
    for (const extra of [{ orgId: 1 }, { organisationId: 1 }, { tenantId: 1 }, { scope: 'organisation' }]) {
      const result = UpdatePlatformContactSchema.safeParse({ ...valid, ...extra });
      expect(result.success).toBe(false);
    }
  });

  it('rejects overlong address and map URL values', () => {
    expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, address: 'x'.repeat(501) }))).toContain('address');
    expect(UpdatePlatformContactSchema.safeParse({ ...valid, address: 'x'.repeat(500) }).success).toBe(true);
    expect(errorFields(UpdatePlatformContactSchema.safeParse({ ...valid, mapUrl: `https://example.test/${'x'.repeat(2030)}` }))).toContain('mapUrl');
  });
});
