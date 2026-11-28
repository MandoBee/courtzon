import type { FastifyRequest, FastifyReply } from 'fastify';
import { notificationConfigPresentationRepository } from '../infrastructure/repositories/notification-config-presentation.repository.js';

// ── Global Settings ──

export async function getGlobalSettingsHandler(_req: FastifyRequest, reply: FastifyReply) {
  const rows = await notificationConfigPresentationRepository.listGlobalSettings();
  return reply.send({ data: rows });
}

export async function updateGlobalSettingHandler(req: FastifyRequest, reply: FastifyReply) {
  const { key } = req.params as any;
  const { value } = req.body as any;
  if (value === undefined) return reply.status(400).send({ error: 'value is required' });
  await notificationConfigPresentationRepository.upsertGlobalSetting(key, value);
  return reply.send({ success: true });
}

// ── Retry Policies ──

export async function getRetryPoliciesHandler(_req: FastifyRequest, reply: FastifyReply) {
  const rows = await notificationConfigPresentationRepository.listRetryPolicies();
  return reply.send({ data: rows });
}

export async function updateRetryPolicyHandler(req: FastifyRequest, reply: FastifyReply) {
  const { id } = req.params as any;
  const body = req.body as any;
  await notificationConfigPresentationRepository.updateRetryPolicy(id, body);
  return reply.send({ success: true });
}

export async function createRetryPolicyHandler(req: FastifyRequest, reply: FastifyReply) {
  const id = await notificationConfigPresentationRepository.createRetryPolicy(req.body as any);
  return reply.status(201).send({ id });
}

export async function deleteRetryPolicyHandler(req: FastifyRequest, reply: FastifyReply) {
  await notificationConfigPresentationRepository.deleteRetryPolicy((req.params as any).id);
  return reply.status(204).send();
}

// ── Notification Rules ──

export async function getRulesHandler(_req: FastifyRequest, reply: FastifyReply) {
  const rules = await notificationConfigPresentationRepository.listRules();
  return reply.send({ data: rules });
}

export async function updateRuleHandler(req: FastifyRequest, reply: FastifyReply) {
  const { id } = req.params as any;
  const body = req.body as any;
  await notificationConfigPresentationRepository.updateRule(id, body);
  return reply.send({ success: true });
}

export async function createRuleHandler(req: FastifyRequest, reply: FastifyReply) {
  const id = await notificationConfigPresentationRepository.createRule(req.body as any);
  return reply.status(201).send({ id });
}

export async function deleteRuleHandler(req: FastifyRequest, reply: FastifyReply) {
  await notificationConfigPresentationRepository.deleteRule((req.params as any).id);
  return reply.status(204).send();
}

// ── Providers ──

export async function getProvidersHandler(_req: FastifyRequest, reply: FastifyReply) {
  const rows = await notificationConfigPresentationRepository.listProviders();
  return reply.send({ data: rows });
}

export async function updateProviderHandler(req: FastifyRequest, reply: FastifyReply) {
  const { id } = req.params as any;
  const body = req.body as any;
  await notificationConfigPresentationRepository.updateProvider(id, body);
  return reply.send({ success: true });
}
