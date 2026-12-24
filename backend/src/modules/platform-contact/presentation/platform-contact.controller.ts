import type { FastifyRequest, FastifyReply } from 'fastify';
import { platformContactService } from '../application/platform-contact.service.js';
import { UpdatePlatformContactSchema } from './platform-contact.dto.js';

function buildMeta(request: FastifyRequest) {
  return { requestId: request.id, timestamp: new Date().toISOString() };
}

function sendSuccess(
  reply: FastifyReply,
  data: unknown,
  meta?: Record<string, unknown>,
) {
  return reply.send({ data, meta: { requestId: meta?.requestId, timestamp: meta?.timestamp } });
}

export async function getAdminPlatformContactHandler(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const contact = await platformContactService.getAdminContact();
  return sendSuccess(reply, contact, buildMeta(request));
}

export async function updateAdminPlatformContactHandler(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const userId = (request as any).userId as number;
  const input = UpdatePlatformContactSchema.parse(request.body);
  const result = await platformContactService.updateContact(input, userId, {
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return sendSuccess(reply, result.after, buildMeta(request));
}

export async function getPublicPlatformContactHandler(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const contact = await platformContactService.getPublicContact();
  return sendSuccess(reply, contact, buildMeta(request));
}
