import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: vi.fn(), query: vi.fn() }),
}));
vi.mock('../../upload/application/upload.service.js', () => ({
  uploadService: { replaceEntityFile: vi.fn() },
}));

import { UpdateAppSettingsSchema } from '../application/app-settings.service.js';

describe('App Settings support_email decoupling', () => {
  it('rejects the retired support_email key on generic App Settings updates', () => {
    expect(
      UpdateAppSettingsSchema.safeParse({
        settings: { site_name: 'CourtZon', support_email: 'legacy@example.com' },
      }).success,
    ).toBe(false);
  });

  it('continues to accept unrelated App Settings keys', () => {
    expect(
      UpdateAppSettingsSchema.safeParse({
        settings: { site_name: 'CourtZon', domain_name: 'courtzon.example' },
      }).success,
    ).toBe(true);
  });
});
