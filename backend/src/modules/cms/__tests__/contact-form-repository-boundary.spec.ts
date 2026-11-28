// P7-03 Wave B — Module 22 (CMS) contact-form data boundary.
// SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
// financial environment is accessed. These specs pin the moved SQL, bind
// order/coercion, empty results, error propagation and service business rules.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ sql: string; params: any[] }> = [];
  let rowsFor: Record<string, any[]> = {};
  let forcedError: Error | null = null;

  const execute = vi.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    if (forcedError) throw forcedError;
    const key = Object.keys(rowsFor).find((k) => sql.includes(k));
    return [key ? rowsFor[key] : [], { insertId: 1, affectedRows: 0 }];
  });
  const pool = { execute };

  return {
    pool,
    calls,
    reset() {
      calls.length = 0;
      rowsFor = {};
      forcedError = null;
      execute.mockClear();
    },
    setRows(map: Record<string, any[]>) {
      rowsFor = map;
    },
    setError(error: Error | null) {
      forcedError = error;
    },
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));

const collabs = vi.hoisted(() => ({
  createContactSubmission: vi.fn(),
  linkContactAttachment: vi.fn(),
  markContactEmailSent: vi.fn(),
  markContactEmailFailed: vi.fn(),
  upload: vi.fn(),
  sendEmail: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../infrastructure/repositories/cms.repository.js', () => ({
  cmsRepository: {
    createContactSubmission: collabs.createContactSubmission,
    linkContactAttachment: collabs.linkContactAttachment,
    markContactEmailSent: collabs.markContactEmailSent,
    markContactEmailFailed: collabs.markContactEmailFailed,
  },
}));
vi.mock('../../upload/application/upload.service.js', () => ({
  uploadService: { upload: collabs.upload },
}));
vi.mock('../../../shared/services/mailer.service.js', () => ({ sendEmail: collabs.sendEmail }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: collabs.recordAudit }));

import { contactFormDataRepository } from '../infrastructure/repositories/contact-form-data.repository.js';
import { contactSubmissionService } from '../application/contact-submission.service.js';

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    fullName: '  Test User  ',
    email: ' tester@example.test ',
    countryId: '7',
    phone: '01012345678',
    subject: 'sport:tennis-club',
    subjectOther: null,
    message: '  Hello, I have a question about courts.  ',
    referralSource: 'google',
    referralOther: null,
    ...overrides,
  } as any;
}

function setHappyRows() {
  h.setRows({
    'FROM app_settings': [{ value: '"help@example.test"' }],
    'FROM sports': [{ name: 'Tennis' }],
    'FROM countries': [{ id: 7, name: 'Egypt' }],
  });
}

beforeEach(() => {
  h.reset();
  Object.values(collabs).forEach((fn) => fn.mockReset());
  collabs.createContactSubmission.mockResolvedValue(4242);
  collabs.linkContactAttachment.mockResolvedValue(undefined);
  collabs.markContactEmailSent.mockResolvedValue(undefined);
  collabs.markContactEmailFailed.mockResolvedValue(undefined);
  collabs.upload.mockResolvedValue({ id: 77, url: '/uploads/contact/doc.png', mimeType: 'image/png' });
  collabs.sendEmail.mockResolvedValue(undefined);
  collabs.recordAudit.mockReturnValue(undefined);
});

describe('Module 22 — contact form data repository (SQL ownership)', () => {
  it('owns app_settings lookup with the exact statement and key bind', async () => {
    const row = { value: '"help@example.test"' };
    h.setRows({ 'FROM app_settings': [row] });

    expect(await contactFormDataRepository.findAppSettingRow('support_email')).toBe(row);
    expect(h.calls).toEqual([{
      sql: 'SELECT value FROM app_settings WHERE setting_key = ? LIMIT 1',
      params: ['support_email'],
    }]);
  });

  it('owns system_settings lookup with the exact statement and key bind', async () => {
    const row = { value: 'backup@example.test' };
    h.setRows({ 'FROM system_settings': [row] });

    expect(await contactFormDataRepository.findSystemSettingRow('platform.support_email')).toBe(row);
    expect(h.calls).toEqual([{
      sql: 'SELECT value FROM system_settings WHERE setting_key = ? LIMIT 1',
      params: ['platform.support_email'],
    }]);
  });

  it('owns sports lookup with exact slug bind', async () => {
    const row = { name: 'Padel' };
    h.setRows({ 'FROM sports': [row] });

    expect(await contactFormDataRepository.findSportBySlug('padel')).toBe(row);
    expect(h.calls).toEqual([{
      sql: 'SELECT name FROM sports WHERE slug = ? LIMIT 1',
      params: ['padel'],
    }]);
  });

  it('owns active-country lookup with tenant-safe scope and coerced id bind', async () => {
    const row = { id: 7, name: 'Egypt' };
    h.setRows({ 'FROM countries': [row] });

    expect(await contactFormDataRepository.findActiveCountryById(7)).toBe(row);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].sql).toBe(
      'SELECT id, name FROM countries WHERE id = ? AND is_active = 1 LIMIT 1',
    );
    expect(h.calls[0].params).toEqual([7]);
  });

  it('returns null for all four lookups on empty result sets', async () => {
    expect(await contactFormDataRepository.findAppSettingRow('support_email')).toBeNull();
    expect(await contactFormDataRepository.findSystemSettingRow('platform.support_email')).toBeNull();
    expect(await contactFormDataRepository.findSportBySlug('missing')).toBeNull();
    expect(await contactFormDataRepository.findActiveCountryById(999)).toBeNull();
    expect(h.calls).toHaveLength(4);
  });

  it('propagates the identical pool error from every lookup', async () => {
    const error = new Error('db unavailable');
    h.setError(error);

    await expect(contactFormDataRepository.findAppSettingRow('support_email')).rejects.toBe(error);
    await expect(contactFormDataRepository.findSystemSettingRow('platform.support_email')).rejects.toBe(error);
    await expect(contactFormDataRepository.findSportBySlug('padel')).rejects.toBe(error);
    await expect(contactFormDataRepository.findActiveCountryById(7)).rejects.toBe(error);
  });
});

describe('Module 22 — contact submission service business rules after extraction', () => {
  it('submits with app setting, sport name and active country, keeping output shape', async () => {
    setHappyRows();

    const result = await contactSubmissionService.submit(validInput(), [], { ip: '127.0.0.1' });

    expect(result).toEqual({ id: 4242, supportEmail: 'help@example.test' });
    expect(h.calls).toEqual([
      { sql: 'SELECT value FROM app_settings WHERE setting_key = ? LIMIT 1', params: ['support_email'] },
      {
        sql: 'SELECT id, name FROM countries WHERE id = ? AND is_active = 1 LIMIT 1',
        params: [7],
      },
      { sql: 'SELECT name FROM sports WHERE slug = ? LIMIT 1', params: ['tennis-club'] },
    ]);
    expect(collabs.createContactSubmission).toHaveBeenCalledWith({
      name: 'Test User',
      email: 'tester@example.test',
      countryId: 7,
      phone: '01012345678',
      subject: 'Tennis',
      subjectOther: null,
      message: 'Hello, I have a question about courts.',
      referralSource: 'google',
      referralOther: null,
    });
    expect(collabs.markContactEmailSent).toHaveBeenCalledWith(4242);
    expect(collabs.markContactEmailFailed).not.toHaveBeenCalled();
    expect(collabs.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CONTACT.SUBMIT',
      entityType: 'contact_submission',
      entityId: 4242,
    }));
  });

  it('falls back from an invalid app setting to the system setting', async () => {
    h.setRows({
      'FROM app_settings': [{ value: '"not-an-email"' }],
      'FROM system_settings': [{ value: '"  backup@example.test  "' }],
      'FROM countries': [{ id: 7, name: 'Egypt' }],
    });

    const result = await contactSubmissionService.submit(
      validInput({ subject: 'bookings' }),
      [],
      { ip: '127.0.0.1' },
    );

    expect(result).toEqual({ id: 4242, supportEmail: 'backup@example.test' });
    expect(h.calls.map((c) => c.sql)).toEqual([
      'SELECT value FROM app_settings WHERE setting_key = ? LIMIT 1',
      'SELECT value FROM system_settings WHERE setting_key = ? LIMIT 1',
      'SELECT id, name FROM countries WHERE id = ? AND is_active = 1 LIMIT 1',
    ]);
    expect(h.calls[1].params).toEqual(['platform.support_email']);
  });

  it('throws SUPPORT_EMAIL_NOT_CONFIGURED on empty settings without touching country data', async () => {
    h.setRows({});

    await expect(contactSubmissionService.submit(validInput(), [], { ip: '127.0.0.1' })).rejects.toMatchObject({
      message: 'Support email is not configured. Please contact the administrator.',
      statusCode: 503,
      errorCode: 'SUPPORT_EMAIL_NOT_CONFIGURED',
    });
    expect(h.calls.map((c) => c.sql)).toEqual([
      'SELECT value FROM app_settings WHERE setting_key = ? LIMIT 1',
      'SELECT value FROM system_settings WHERE setting_key = ? LIMIT 1',
    ]);
    expect(collabs.createContactSubmission).not.toHaveBeenCalled();
  });

  it('rejects an inactive or unknown country with the same 400 error', async () => {
    h.setRows({ 'FROM app_settings': [{ value: '"help@example.test"' }] });

    await expect(contactSubmissionService.submit(validInput(), [], { ip: '127.0.0.1' })).rejects.toMatchObject({
      message: 'Invalid country',
      statusCode: 400,
    });
    expect(h.calls[1].params).toEqual([7]);
    expect(collabs.createContactSubmission).not.toHaveBeenCalled();
  });

  it('keeps the slug-to-label fallback when the sport row is absent', async () => {
    h.setRows({
      'FROM app_settings': [{ value: '"help@example.test"' }],
      'FROM countries': [{ id: 7, name: 'Egypt' }],
    });

    await contactSubmissionService.submit(validInput(), [], { ip: '127.0.0.1' });

    expect(collabs.createContactSubmission).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'tennis club' }),
    );
  });

  it('propagates the identical settings, sport and country query errors', async () => {
    const error = new Error('pool exploded');
    h.setError(error);

    await expect(contactSubmissionService.submit(validInput(), [], { ip: '127.0.0.1' })).rejects.toBe(error);
    expect(h.calls).toHaveLength(1);
    expect(collabs.createContactSubmission).not.toHaveBeenCalled();
  });

  it('uploads and links allowed attachments, then sends them with the email', async () => {
    setHappyRows();
    const file = { buffer: Buffer.from('png'), mimeType: 'image/png', filename: 'court.png' };

    await contactSubmissionService.submit(validInput(), [file], { ip: '127.0.0.1' });

    expect(collabs.upload).toHaveBeenCalledWith(
      file.buffer,
      'image/png',
      'court.png',
      'contact_submission',
      4242,
      'attachment',
      { maxWidth: 2560, maxHeight: 2560, quality: 90 },
    );
    expect(collabs.linkContactAttachment).toHaveBeenCalledWith(4242, 77, 0);
    expect(collabs.sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'help@example.test',
      attachments: [{
        filename: 'court.png',
        path: expect.stringMatching(/uploads[/\\]contact[/\\]doc\.png$/),
        contentType: 'image/png',
      }],
    }));
  });

  it('marks email failure, audits it and throws 502 without changing the DB calls', async () => {
    setHappyRows();
    const error = new Error('smtp down');
    collabs.sendEmail.mockRejectedValue(error);

    await expect(contactSubmissionService.submit(validInput(), [], { ip: '127.0.0.1' })).rejects.toMatchObject({
      message: 'Failed to send your message. Please try again later.',
      statusCode: 502,
      errorCode: 'CONTACT_EMAIL_FAILED',
    });
    expect(collabs.markContactEmailFailed).toHaveBeenCalledWith(4242, 'smtp down');
    expect(collabs.markContactEmailSent).not.toHaveBeenCalled();
    expect(collabs.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CONTACT.EMAIL_FAILED',
      entityId: 4242,
      afterState: { email: 'tester@example.test', error: 'smtp down' },
    }));
    expect(h.calls).toHaveLength(3);
  });
});
