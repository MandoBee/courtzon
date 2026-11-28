import type { FastifyRequest, FastifyReply } from 'fastify';
import { notificationMonitoringRepository } from '../infrastructure/repositories/notification-monitoring.repository.js';

export async function reportClientError(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId || null;

  await notificationMonitoringRepository.recordClientError({
    userId,
    userAgent: request.headers['user-agent'] || null,
    body,
  });

  return reply.send({ received: true });
}

export async function reportWebVitals(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId || null;
  const metrics = body.metrics || [];

  await notificationMonitoringRepository.recordWebVitals(userId, body);

  return reply.send({ received: true, count: metrics.length });
}
