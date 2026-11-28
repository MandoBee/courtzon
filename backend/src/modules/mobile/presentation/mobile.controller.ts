import type { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../../audit-log/index.js';
import { NotFoundError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import {
  savePushToken,
  removePushToken,
  listPushTokens,
  findPushToken,
} from '../../notifications/application/device.service.js';
import { mobilePresentationRepository } from '../infrastructure/repositories/mobile-presentation.repository.js';

const RegisterPushTokenSchema = z.object({
  token: z.string().trim().min(1).max(500),
  platform: z.enum(['ios', 'android', 'web']),
  deviceName: z.string().max(200).optional(),
});

const UnregisterPushTokenSchema = z.object({
  token: z.string().trim().min(1).max(500),
});

export async function registerPushTokenHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  const parsed = RegisterPushTokenSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({
      error: 'VALIDATION_ERROR',
      message: 'token, platform and deviceName are invalid or missing',
    });
  }

  const { token, platform, deviceName } = parsed.data;
  let tokenId: number;
  try {
    tokenId = await savePushToken(userId, token, platform, { deviceName: deviceName || undefined });
  } catch (err: any) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return reply.status(409).send({
        error: 'CONFLICT',
        message: 'Push token is already registered to another user',
      });
    }
    throw err;
  }

  recordAudit({
    actorId: userId,
    action: 'MOBILE.PUSH.REGISTER',
    entityType: 'push_tokens',
    // Numeric row id — never the token itself.
    entityId: tokenId,
    afterState: { platform, deviceName: deviceName ?? null },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { registered: true } });
}

export async function unregisterPushTokenHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  const parsed = UnregisterPushTokenSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({
      error: 'VALIDATION_ERROR',
      message: 'token is invalid or missing',
    });
  }

  const { token } = parsed.data;
  const existing = await findPushToken(userId, token);
  if (!existing) throw new NotFoundError('Push token', ErrorCodes.PUSH_TOKEN_NOT_FOUND);

  // Scoped by user_id — a token owned by another user is never modified.
  await removePushToken(userId, token);

  recordAudit({
    actorId: userId,
    action: 'MOBILE.PUSH.UNREGISTER',
    entityType: 'push_tokens',
    entityId: existing.id,
    beforeState: { platform: existing.platform, deviceName: existing.device_name },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { unregistered: true } });
}

export async function listPushTokensHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;

  const rows = await listPushTokens(userId);

  // Preserve the legacy response contract; `device_id` has no storage column.
  return reply.send({
    data: rows.map((row) => ({
      id: row.id,
      token: row.token,
      platform: row.platform,
      device_name: row.device_name,
      device_id: null,
      is_active: row.is_active,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })),
  });
}

export async function getLatestVersionHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const platform = query.platform || null;
  const rows = await mobilePresentationRepository.getLatestAppVersion(platform);
  return reply.send({ data: rows.length ? rows[0] : null });
}

export async function listAppVersionsHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await mobilePresentationRepository.listAppVersions();
  return reply.send({ data: rows });
}

export async function createAppVersionHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  const body = request.body as any;

  const insertId = await mobilePresentationRepository.createAppVersion(body);

  recordAudit({
    actorId: userId,
    action: 'MOBILE.VERSION.CREATE',
    entityType: 'app_versions',
    entityId: insertId,
    afterState: { version: body.version, platform: body.platform },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateAppVersionHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const body = request.body as any;

  const existing = await mobilePresentationRepository.findAppVersion(Number(id));
  if (!existing.length) throw new NotFoundError('App version', ErrorCodes.APP_VERSION_NOT_FOUND);

  await mobilePresentationRepository.updateAppVersion(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'MOBILE.VERSION.UPDATE',
    entityType: 'app_versions',
    entityId: Number(id),
    beforeState: { version: existing[0].version },
    afterState: { version: body.version },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function getAppConfigHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const platform = query.platform || null;
  const rows = await mobilePresentationRepository.getAppConfig(platform);
  const config: Record<string, string> = {};
  for (const row of rows) {
    config[row.config_key as string] = row.config_value as string;
  }
  return reply.send({ data: config });
}

export async function listAppConfigHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await mobilePresentationRepository.listAppConfig();
  return reply.send({ data: rows });
}

export async function updateAppConfigHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;
  const body = request.body as any;

  const existing = await mobilePresentationRepository.findAppConfig(Number(id));
  if (!existing.length) throw new NotFoundError('App config', ErrorCodes.APP_VERSION_NOT_FOUND);

  await mobilePresentationRepository.updateAppConfig(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'MOBILE.CONFIG.UPDATE',
    entityType: 'app_config',
    entityId: Number(id),
    beforeState: { key: existing[0].config_key },
    afterState: { key: body.configKey },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

export async function createAppConfigHandler(request: FastifyRequest, reply: FastifyReply) {
  const userId = (request as any).userId;
  const body = request.body as any;

  const insertId = await mobilePresentationRepository.createAppConfig(body);

  recordAudit({
    actorId: userId,
    action: 'MOBILE.CONFIG.CREATE',
    entityType: 'app_config',
    entityId: insertId,
    afterState: { key: body.configKey },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function getPushLogHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const offset = (page - 1) * limit;

  const { rows, total } = await mobilePresentationRepository.getPushLog({
    status: query.status,
    platform: query.platform,
    from: query.from,
    to: query.to,
  }, limit, offset);

  return reply.send({
    data: rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function getMobileDashboardHandler(_request: FastifyRequest, reply: FastifyReply) {
  const data = await mobilePresentationRepository.getDashboard();

  return reply.send({
    data: {
      totalPushTokens: data.totalTokens[0].total,
      platformBreakdown: data.platformBreakdown,
      pushToday: {
        sent: data.pushStats[0].sent || 0,
        delivered: data.pushStats[0].delivered || 0,
        failed: data.pushStats[0].failed || 0,
      },
      totalAppVersions: data.versionCount[0].total,
    },
  });
}
