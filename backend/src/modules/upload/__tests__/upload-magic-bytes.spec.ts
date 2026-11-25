import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';

/**
 * CZ-034 Phase 2 — upload magic-byte validation (unit, no DB/Redis/disk writes).
 *
 * Coverage follows the IMPLEMENTED contract in
 * `backend/src/modules/upload/application/upload.service.ts:37-95`:
 *   - declared MIME allow-list, 20MB service ceiling, blocked extensions,
 *     explicit SVG rejection, then 4-byte magic-prefix verification.
 * The multipart ceiling (6MB) is validated separately with an isolated
 * Fastify harness that mirrors `backend/src/app.ts:432-438`; the full app is
 * NOT imported because it initializes pools, Redis and workers.
 */

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  create: vi.fn(),
  recordAudit: vi.fn(),
  process: vi.fn(),
}));

vi.mock('../infrastructure/sharp-processor.js', () => ({
  SharpProcessor: class {
    async process(input: Buffer) {
      return mocks.process(input);
    }
  },
}));

vi.mock('../infrastructure/storage.factory.js', () => ({
  createStorageProvider: () => ({
    save: mocks.save,
    delete: vi.fn(async () => undefined),
    getUrl: (p: string) => p,
  }),
}));

vi.mock('../infrastructure/upload.repository.js', () => ({
  uploadRepository: { create: mocks.create },
}));

vi.mock('../../audit-log/index.js', () => ({
  recordAudit: mocks.recordAudit,
}));

const { uploadService } = await import('../application/upload.service.js');

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex');
const WEBP = Buffer.from('524946460000000057454250', 'hex');
const GIF = Buffer.from('474946383961', 'hex');
const HEIC = Buffer.from('000000006674797068656963', 'hex');
const HEIF = Buffer.from('00000000667479706d696631', 'hex');
const AVIF = Buffer.from('000000006674797061766966', 'hex');
const PDF = Buffer.from('255044462d312e34', 'hex');

function fakeStored(buffer: Buffer) {
  return { filePath: `/uploads/test/${buffer.length}.bin`, size: buffer.length, mimeType: 'application/octet-stream' };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockImplementation(async (_buf, path: string) => ({ ...fakeStored(PNG), filePath: path }));
  mocks.create.mockImplementation(async (input: any) => ({
    id: 1,
    public_id: 'test-public-id',
    width: 1,
    height: 1,
    mime_type: input.mimeType,
  }));
  mocks.process.mockImplementation(async (input: Buffer) => ({
    buffer: input,
    mimeType: 'image/webp',
    width: 1,
    height: 1,
    hasAlpha: false,
    originalFormat: 'test',
  }));
});

function expectNoPersistence() {
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.recordAudit).not.toHaveBeenCalled();
}

describe('CZ-034 upload magic-byte — accepted signatures (SOURCE-VERIFIED contract)', () => {
  const cases: Array<[string, Buffer, string]> = [
    ['image/jpeg', JPEG, 'image/jpeg'],
    ['image/png', PNG, 'image/png'],
    ['image/webp', WEBP, 'image/webp'],
    ['image/gif', GIF, 'image/gif'],
    ['image/heic', HEIC, 'image/heic'],
    ['image/heif', HEIF, 'image/heif'],
    ['image/avif', AVIF, 'image/avif'],
    ['application/pdf', PDF, 'application/pdf'],
  ];

  it.each(cases)('accepts a valid %s signature', async (declaredMime, buffer, _expected) => {
    const result = await uploadService.upload(buffer, declaredMime, 'fixture.bin', 'user', 1, 'avatar');
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(result.publicId).toBe('test-public-id');
    // PDF is not sent through SharpProcessor (upload.service.ts:127-129).
    if (declaredMime === 'application/pdf') expect(mocks.process).not.toHaveBeenCalled();
    else expect(mocks.process).toHaveBeenCalledTimes(1);
  });
});

describe('CZ-034 upload magic-byte — rejected inputs', () => {
  it('rejects a declared MIME that does not match the actual bytes', async () => {
    await expect(uploadService.upload(JPEG, 'image/png', 'f.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/does not match declared MIME type/);
    expectNoPersistence();
  });

  it('rejects an empty buffer', async () => {
    await expect(uploadService.upload(Buffer.alloc(0), 'image/png', 'f.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/File too small/);
    expectNoPersistence();
  });

  it('rejects a buffer shorter than the 4-byte minimum', async () => {
    await expect(uploadService.upload(Buffer.from([0x89, 0x50, 0x4e]), 'image/png', 'f.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/expected at least 4 bytes/);
    expectNoPersistence();
  });

  it('rejects an unsupported declared MIME type', async () => {
    await expect(uploadService.upload(PNG, 'text/html', 'f.html', 'user', 1, 'avatar'))
      .rejects.toThrow(/Unsupported file type/);
    expectNoPersistence();
  });

  it('rejects an SVG declared MIME type', async () => {
    await expect(uploadService.upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml', 'f.svg', 'user', 1, 'avatar'))
      .rejects.toThrow(/Unsupported file type/);
    expectNoPersistence();
  });

  it('rejects the .svg extension even when the bytes carry a valid PNG signature', async () => {
    await expect(uploadService.upload(PNG, 'image/png', 'disguised.svg', 'user', 1, 'avatar'))
      // D4 fix: extension is already dotted; the message must not double it.
      .rejects.toThrow(/File extension \.svg is not allowed/);
    expectNoPersistence();
  });

  it('rejects the .svgz extension even when the bytes carry a valid PNG signature', async () => {
    await expect(uploadService.upload(PNG, 'image/png', 'disguised.svgz', 'user', 1, 'avatar'))
      // D4 fix: extension is already dotted; the message must not double it.
      .rejects.toThrow(/File extension \.svgz is not allowed/);
    expectNoPersistence();
  });

  it('rejects SVG body disguised with an allowed extension via magic-byte mismatch', async () => {
    await expect(uploadService.upload(Buffer.from('<?xml version="1.0"?><svg/>'), 'image/png', 'disguised.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/does not match declared MIME type/);
    expectNoPersistence();
  });

  it('rejects a blocked executable extension even when the bytes are a valid PNG', async () => {
    await expect(uploadService.upload(PNG, 'image/png', 'payload.exe', 'user', 1, 'avatar'))
      .rejects.toThrow(/File extension \.exe is not allowed/);
    expectNoPersistence();
  });

  it('rejects a malformed/unknown signature for a declared image MIME', async () => {
    await expect(uploadService.upload(Buffer.from('this is not an image at all'), 'image/png', 'broken.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/does not match declared MIME type/);
    expectNoPersistence();
  });

  it('rejects a file above the SERVICE ceiling of 20MB before any persistence', async () => {
    const oversized = Buffer.alloc(20 * 1024 * 1024 + 1, 0x89);
    await expect(uploadService.upload(oversized, 'image/png', 'huge.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/File too large \(max 20MB\)/);
    expectNoPersistence();
  });
});

describe('CZ-034 upload magic-byte — D3 disguised SVG/XML rejection', () => {
  it('rejects the exact Phase 2 characterization payload (PNG prefix + SVG body + .png)', async () => {
    const forged = Buffer.concat([PNG, Buffer.from('<svg onload="alert(1)"/>')]);
    await expect(uploadService.upload(forged, 'image/png', 'forged.png', 'user', 1, 'avatar'))
      .rejects.toThrow(/SVG\/XML content is not allowed/);
    expectNoPersistence();
  });

  it('rejects SVG/XML content with uppercase and whitespace variants under an allowed raster extension', async () => {
    const cases = [
      Buffer.concat([PNG, Buffer.from('<?xml version="1.0"?><svg/>')]),
      Buffer.concat([PNG, Buffer.from(' < SVG xmlns="http://www.w3.org/2000/svg" >')]),
      Buffer.concat([PNG, Buffer.from('<!DOCTYPE svg SYSTEM "x">')]),
    ];
    for (const [index, payload] of cases.entries()) {
      await expect(uploadService.upload(payload, 'image/png', `disguised-${index}.png`, 'user', 1, 'avatar'))
        .rejects.toThrow(/SVG\/XML content is not allowed/);
    }
    expectNoPersistence();
  });

  it('does not regress legitimate raster signatures after the content scan', async () => {
    for (const [mime, buffer] of [
      ['image/jpeg', JPEG],
      ['image/png', PNG],
      ['image/webp', WEBP],
      ['image/gif', GIF],
    ] as Array<[string, Buffer]>) {
      await expect(uploadService.upload(buffer, mime, 'legit.bin', 'user', 1, 'avatar'))
        .resolves.toMatchObject({ publicId: 'test-public-id' });
    }
    expect(mocks.save).toHaveBeenCalledTimes(4);
    expect(mocks.create).toHaveBeenCalledTimes(4);
  });

  it('preserves supported ISO-BMFF and PDF formats not scanned by the SVG rule', async () => {
    for (const [mime, buffer] of [
      ['image/heic', HEIC],
      ['image/heif', HEIF],
      ['image/avif', AVIF],
      ['application/pdf', PDF],
    ] as Array<[string, Buffer]>) {
      await expect(uploadService.upload(buffer, mime, 'legit.bin', 'user', 1, 'avatar'))
        .resolves.toMatchObject({ publicId: 'test-public-id' });
    }
    expect(mocks.save).toHaveBeenCalledTimes(4);
    expect(mocks.create).toHaveBeenCalledTimes(4);
  });
});

describe('CZ-034 multipart ceiling — isolated harness (mirrors app.ts:432-438)', () => {
  it('truncates a file above the MULTIPART ceiling of 6MB (distinct from the 20MB service limit)', async () => {
    const app = Fastify({ logger: false });
    await app.register(multipart, {
      limits: { fileSize: 6 * 1024 * 1024, files: 6, fieldSize: 64 * 1024 },
    });
    // Mirrors the D1-fixed production `readFileBody`: drain the stream, then
    // reject explicitly when the multipart plugin truncated the file.
    app.post('/probe', async (request) => {
      const file = await request.file();
      if (!file) return { ok: false };
      let received = 0;
      for await (const chunk of file.file) received += chunk.length;
      if (file.file.truncated) {
        throw Object.assign(new Error('Uploaded file exceeds the maximum allowed size'), { statusCode: 400 });
      }
      return { ok: true, received, truncated: false };
    });
    await app.ready();

    const boundary = '----courtzon-cz034-boundary';
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="huge.png"\r\nContent-Type: image/png\r\n\r\n`),
      Buffer.alloc(6 * 1024 * 1024 + 1, 0x89),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await app.inject({
      method: 'POST',
      url: '/probe',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    // D1 fix: truncation is detected after draining and rejected as a
    // validation error instead of being persisted as a partial file.
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      statusCode: 400,
      message: 'Uploaded file exceeds the maximum allowed size',
    });
    await app.close();
  });
});

// D1 handler-level regression against the real uploadFileHandler. The handler
// is imported after the mocks above, so no disk/DB/Redis access is possible.
vi.mock('../../organisations/infrastructure/repositories/organisation.repository.js', () => ({
  organisationRepository: { update: vi.fn(async () => undefined) },
}));

const { uploadFileHandler } = await import('../presentation/upload.controller.js');

function multipartRequest(filename: string, mimeType: string, content: Buffer) {
  const boundary = '----courtzon-cz034-d1';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { headers: { 'content-type': `multipart/form-data; boundary=${boundary}` }, payload };
}

async function buildUploadApp() {
  const app = Fastify({ logger: false });
  await app.register(multipart, {
    limits: { fileSize: 6 * 1024 * 1024, files: 6, fieldSize: 64 * 1024 },
  });
  app.addHook('preHandler', async (request) => { (request as any).userId = 1; });
  app.post('/upload/:entityType/:entityId/:fileCategory', uploadFileHandler);
  await app.ready();
  return app;
}

describe('CZ-034 D1 — uploadFileHandler rejects truncated multipart uploads', () => {
  it('rejects a truncated file with VALIDATION_ERROR and no storage/repository/audit side effects', async () => {
    const app = await buildUploadApp();
    const req = multipartRequest('huge.png', 'image/png', Buffer.alloc(6 * 1024 * 1024 + 1, 0x89));
    const res = await app.inject({
      method: 'POST',
      url: '/upload/user/1/avatar',
      headers: req.headers,
      payload: req.payload,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: 'VALIDATION_ERROR',
      message: 'Uploaded file exceeds the maximum allowed size',
    });
    expectNoPersistence();
    await app.close();
  });

  it('keeps the existing successful upload path intact', async () => {
    const app = await buildUploadApp();
    const req = multipartRequest('valid.png', 'image/png', PNG);
    const res = await app.inject({
      method: 'POST',
      url: '/upload/user/1/avatar',
      headers: req.headers,
      payload: req.payload,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ publicId: 'test-public-id' });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    await app.close();
  });
});
