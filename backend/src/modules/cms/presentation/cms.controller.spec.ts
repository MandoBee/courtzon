import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  getBlogBySlug: vi.fn(),
  getOrganisationTypes: vi.fn(),
  processAndSaveImage: vi.fn(),
  getPool: vi.fn(),
  listPublic: vi.fn(),
}));

// Keep every imported collaborator in-memory: no MySQL connection, HTTP
// server, or application singleton is loaded while exercising this handler.
vi.mock('../application/cms.service.js', () => ({
  cmsService: { getBlogBySlug: mocks.getBlogBySlug },
}));
vi.mock('../../organisations/application/organisation.service.js', () => ({
  organisationService: { getOrganisationTypes: mocks.getOrganisationTypes },
}));
vi.mock('../../../shared/services/media.service.js', () => ({
  processAndSaveImage: mocks.processAndSaveImage,
  ALLOWED_MIMES: [] as string[],
}));
vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
vi.mock('../../countries/application/countries.service.js', () => ({
  countriesService: { listPublic: mocks.listPublic },
}));

import { getPublicBlogHandler, getPublicCountriesHandler } from './cms.controller.js';

function makeRequest(params: Record<string, unknown> = {}) {
  return { params, headers: {}, ip: '127.0.0.1' } as any;
}

function makeReply() {
  const send = vi.fn((payload: unknown) => payload);
  const sendStatus = vi.fn((payload: unknown) => payload);
  return {
    send,
    sendStatus,
    status: vi.fn(() => ({ send: sendStatus })),
  } as any;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('cms.controller — Rule 12 Batch 1B-2a public blog detail', () => {
  it('calls cmsService.getBlogBySlug exactly once with the original slug', async () => {
    const slug = '  Mixed-Case_Slug  ';
    mocks.getBlogBySlug.mockResolvedValue({ id: 1, slug });
    const reply = makeReply();

    await getPublicBlogHandler(makeRequest({ slug }), reply);

    expect(mocks.getBlogBySlug).toHaveBeenCalledTimes(1);
    expect(mocks.getBlogBySlug).toHaveBeenCalledWith(slug);
  });

  it('sends the exact blog object with reply.send and no data wrapper', async () => {
    const blog = { id: 7, slug: 'welcome', title: 'Welcome', author_name: 'Author' };
    mocks.getBlogBySlug.mockResolvedValue(blog);
    const reply = makeReply();

    await getPublicBlogHandler(makeRequest({ slug: 'welcome' }), reply);

    expect(reply.send).toHaveBeenCalledTimes(1);
    expect(reply.send.mock.calls[0][0]).toBe(blog);
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.sendStatus).not.toHaveBeenCalled();
  });

  it('preserves the exact 404 response when the service returns null', async () => {
    mocks.getBlogBySlug.mockResolvedValue(null);
    const reply = makeReply();

    await getPublicBlogHandler(makeRequest({ slug: 'missing' }), reply);

    expect(reply.status).toHaveBeenCalledTimes(1);
    expect(reply.status).toHaveBeenCalledWith(404);
    expect(reply.sendStatus).toHaveBeenCalledTimes(1);
    expect(reply.sendStatus).toHaveBeenCalledWith({
      error: 'NOT_FOUND',
      message: 'Blog not found',
    });
    expect(reply.send).not.toHaveBeenCalled();
  });

  it('propagates service rejection unchanged without sending a response', async () => {
    const error = new Error('service down');
    mocks.getBlogBySlug.mockRejectedValue(error);
    const reply = makeReply();

    await expect(getPublicBlogHandler(makeRequest({ slug: 'boom' }), reply)).rejects.toBe(error);

    expect(reply.send).not.toHaveBeenCalled();
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.sendStatus).not.toHaveBeenCalled();
  });
});

describe('cms.controller — Rule 12 Batch 1B-2b public countries', () => {
  it('calls countriesService.listPublic exactly once with no arguments', async () => {
    mocks.listPublic.mockResolvedValue([]);
    const reply = makeReply();

    await getPublicCountriesHandler(makeRequest(), reply);

    expect(mocks.listPublic).toHaveBeenCalledTimes(1);
    expect(mocks.listPublic).toHaveBeenCalledWith();
  });

  it('sends exactly { data: rows } and preserves the rows array identity', async () => {
    const rows = [
      {
        id: 1,
        name: 'Egypt',
        iso_code: 'EG',
        iso_code_3: 'EGY',
        phone_code: '+20',
        flag_emoji: '🇪🇬',
        default_currency: 'EGP',
        currency_symbol: 'E£',
      },
    ];
    mocks.listPublic.mockResolvedValue(rows);
    const reply = makeReply();

    await getPublicCountriesHandler(makeRequest(), reply);

    expect(reply.send).toHaveBeenCalledTimes(1);
    expect(reply.send).toHaveBeenCalledWith({ data: rows });
    expect(reply.send.mock.calls[0][0].data).toBe(rows);
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.sendStatus).not.toHaveBeenCalled();
  });

  it('sends exactly { data: [] } for an empty repository result', async () => {
    mocks.listPublic.mockResolvedValue([]);
    const reply = makeReply();

    await getPublicCountriesHandler(makeRequest(), reply);

    expect(reply.send).toHaveBeenCalledTimes(1);
    expect(reply.send).toHaveBeenCalledWith({ data: [] });
  });

  it('propagates service rejection unchanged and sends no response', async () => {
    const error = new Error('service down');
    mocks.listPublic.mockRejectedValue(error);
    const reply = makeReply();

    await expect(getPublicCountriesHandler(makeRequest(), reply)).rejects.toBe(error);

    expect(reply.send).not.toHaveBeenCalled();
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.sendStatus).not.toHaveBeenCalled();
  });

  it('does not access the database pool directly from the CMS presentation handler', async () => {
    mocks.listPublic.mockResolvedValue([]);

    await getPublicCountriesHandler(makeRequest(), makeReply());

    expect(mocks.listPublic).toHaveBeenCalledTimes(1);
    expect(mocks.getPool).not.toHaveBeenCalled();
  });
});
