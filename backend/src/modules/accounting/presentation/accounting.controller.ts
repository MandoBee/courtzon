import type { FastifyRequest, FastifyReply } from 'fastify';
import { accountingPresentationRepository } from '../infrastructure/repositories/accounting-presentation.repository.js';
import { recordAudit } from '../../audit-log/index.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import { AppError, NotFoundError, ConflictError, ForbiddenError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { isPlatformAdmin, canAccessOrganisation } from '../../../shared/middleware/org-access.js';
import { getEventConcepts, validateCompleteMapping } from '../../financial/application/accounting-concepts.js';
import { coaValidator } from '../../financial/application/coa-validator.service.js';
import { glProjectionService } from '../../financial/application/gl-projection.service.js';
import { yearClosingService } from '../application/year-closing.service.js';
import { calculateFiscalYearNetIncome } from '../application/year-close.netincome.js';
import { accountingPeriodService } from '../application/accounting-period.service.js';

interface CoaNode {
  id: number;
  code: string;
  name: string;
  type: string;
  normal_side: string | null;
  parent_id: number | null;
  organisation_id: number | null;
  is_system: number;
  children: CoaNode[];
}

interface ReportLine {
  account_id: number;
  code: string;
  name: string;
  type: string;
  normal_side: string | null;
  total_debits: number;
  total_credits: number;
  balance: number;
  level: number;
  parent_id: number | null;
  has_children: boolean;
}

async function buildHierarchicalReport(
  from: any,
  to: any,
  typeFilter: string[] | null,
  organisationId: number | null = null,
): Promise<ReportLine[]> {
  // Data reads and SQL construction are owned by the repository. The unscoped
  // (platform) report still aggregates EVERY ledger row and every active account,
  // including org-owned ones (CZ-P6-001); org-scoped reports remain restricted.
  const { coaRows, glRows } = await accountingPresentationRepository.getHierarchyReportData({
    from,
    to,
    typeFilter,
    organisationId,
  });

  const coaMap = new Map<number, CoaNode>();
  const roots: CoaNode[] = [];
  for (const r of coaRows as any[]) {
    const node: CoaNode = { ...r, children: [] };
    coaMap.set(r.id, node);
  }
  for (const node of coaMap.values()) {
    if (node.parent_id != null && coaMap.has(node.parent_id)) {
      coaMap.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const leafBalances = new Map<number, { debits: number; credits: number }>();
  for (const r of glRows as any[]) {
    leafBalances.set(r.account_id, { debits: Number(r.total_debits), credits: Number(r.total_credits) });
  }

  // 3. Compute balance with normal_side
  function computeBalance(node: CoaNode, debits: number, credits: number): number {
    if (node.normal_side === 'credit') return credits - debits;
    return debits - credits;
  }

  // 4. Recursive aggregation
  function aggregate(node: CoaNode): { debits: number; credits: number } {
    let totalDebits = leafBalances.get(node.id)?.debits ?? 0;
    let totalCredits = leafBalances.get(node.id)?.credits ?? 0;

    for (const child of node.children) {
      const childBal = aggregate(child);
      totalDebits += childBal.debits;
      totalCredits += childBal.credits;
    }

    leafBalances.set(node.id, { debits: totalDebits, credits: totalCredits });
    return { debits: totalDebits, credits: totalCredits };
  }

  for (const root of roots) aggregate(root);

  // 5. Collect all nodes in hierarchy order with level info
  const result: ReportLine[] = [];
  const typeSet = new Set(typeFilter);

  function collect(node: CoaNode, level: number) {
    const bal = leafBalances.get(node.id) ?? { debits: 0, credits: 0 };
    const balance = computeBalance(node, bal.debits, bal.credits);

    // Only include accounts in the type filter (if specified), or all accounts for trial balance
    if (!typeSet.size || typeSet.has(node.type)) {
      result.push({
        account_id: node.id,
        code: node.code,
        name: node.name,
        type: node.type,
        normal_side: node.normal_side,
        total_debits: bal.debits,
        total_credits: bal.credits,
        balance,
        level,
        parent_id: node.parent_id,
        has_children: node.children.length > 0,
      });
    }

    for (const child of node.children) collect(child, level + 1);
  }

  if (typeSet.size) {
    // Filtered report: only collect nodes matching type filter
    for (const root of roots) {
      if (typeSet.has(root.type)) {
        collect(root, 0);
      } else {
        for (const child of root.children) collect(child, 1);
      }
    }
  } else {
    // Trial balance: all nodes
    for (const root of roots) collect(root, 0);
  }

  return result;
}

export async function getDashboardHandler(_request: FastifyRequest, reply: FastifyReply) {
  const counts = await accountingPresentationRepository.getDashboardCounts();

  return reply.send({
    data: {
      total_accounts: Number((counts.coaCount as any).cnt),
      open_periods: Number((counts.openPeriods as any).cnt),
      draft_invoices: Number((counts.draftInvoices as any).cnt),
      issued_invoices: Number((counts.issuedInvoices as any).cnt),
      paid_invoices: Number((counts.paidInvoices as any).cnt),
      cancelled_invoices: Number((counts.cancelledInvoices as any).cnt),
      tax_rates: Number((counts.taxCount as any).cnt),
    },
  });
}

export async function listAccountsHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await accountingPresentationRepository.listAccounts();
  // Compute approximate level from hierarchy
  const levelMap = new Map<number | null, number>();
  for (const r of rows as any[]) {
    r.child_count = Number(r.child_count);
    // Compute level: iterate to root counting levels
    let level = 1;
    let pid = r.parent_id;
    const visited = new Set<number>([r.id]);
    while (pid != null && level < 10) {
      if (visited.has(pid)) break;
      visited.add(pid);
      const parent = (rows as any[]).find((a: any) => a.id === pid);
      if (!parent) break;
      pid = parent.parent_id;
      level++;
    }
    r.level = level;
    r.is_structural = r.child_count > 0;
    r.is_postable = level === 4 && r.child_count === 0 && r.is_active;
  }
  return reply.send({ data: rows });
}

export async function createAccountHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const parentId = body.parent_id ?? body.parentId ?? null;
  const orgId = body.organisation_id ?? body.organisationId ?? null;

  const existing = await accountingPresentationRepository.findAccountByCodeAndOrg(body.code, orgId);
  if (existing.length) {
    throw new ConflictError('Account code already exists', ErrorCodes.ACCOUNT_CODE_EXISTS);
  }

  if (parentId != null) {
    const parent = await accountingPresentationRepository.findAccountParent(parentId);
    if (!(parent as any[]).length) {
      throw new AppError('Parent account does not exist', 400, 'VALIDATION_ERROR');
    }
    if (!(parent as any[])[0].is_active) {
      throw new AppError('Parent account is inactive', 400, 'VALIDATION_ERROR');
    }

    // Enforce maximum depth: org accounts must be L4 under L3
    if (orgId != null) {
      await coaValidator.validateAccountCreation(parentId, orgId, 'Account Creation');
    }
  }

  const normalSide = body.normal_side ?? body.normalSide ?? null;
  const isSystem = body.is_system ?? body.isSystem ?? 0;

  const insertId = await accountingPresentationRepository.insertAccount(body, normalSide, parentId, isSystem, orgId);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.COA.CREATE',
    entityType: 'chart_of_accounts',
    entityId: insertId,
    afterState: { code: body.code, name: body.name, type: body.type, organisationId: orgId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId } });
}

export async function updateAccountHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await accountingPresentationRepository.getAccountById(Number(id));
  if (!existing.length) {
    throw new NotFoundError('Account', ErrorCodes.ACCOUNT_NOT_FOUND);
  }
  const current = (existing as any[])[0];
  const isSystem = current.is_system === 1;
  const wantsNameChange = body.name != null && body.name !== current.name;
  const wantsDeactivate = body.isActive === false && current.is_active === 1;

  // ── System-controlled account protection ──
  // Accounts used by automatic/system accounting (is_system = 1) are protected
  // infrastructure: no rename, no structural change (code / type / normal_side /
  // parent / organisation ownership), no deactivation. This includes CourtZon
  // system accounts AND organization-scoped system accounts (e.g. the
  // auto-provisioned marketplace org-book accounts MKT-SALES / MKT-COMM-EXP /
  // MKT-SHIP-LIAB / org 1161).
  if (isSystem) {
    const structuralFields = ['code', 'type', 'normal_side', 'normalSide', 'parent_id', 'parentId', 'organisation_id', 'organisationId'];
    const structuralAttempt = structuralFields.some((f) => body[f] != null && body[f] !== current[f]);
    if (wantsNameChange || structuralAttempt || wantsDeactivate) {
      throw new AppError(
        'System accounts are protected: rename, code/type/normal_side/parent/ownership changes and deactivation are forbidden',
        403,
        'FORBIDDEN',
      );
    }
  }

  // Never allow deactivating an account that is still referenced by active
  // event mappings — doing so would silently break accounting posting.
  if (wantsDeactivate) {
    const refs = await accountingPresentationRepository.countActiveMappingsForAccount(Number(id));
    if (Number((refs as any[])[0].cnt) > 0) {
      throw new AppError('Account is referenced by active event mappings and cannot be deactivated', 409, 'CONFLICT');
    }
  }

  await accountingPresentationRepository.updateAccount(Number(id), body);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.COA.UPDATE',
    entityType: 'chart_of_accounts',
    entityId: Number(id),
    beforeState: { name: existing[0].name, isActive: existing[0].is_active },
    afterState: { name: body.name, isActive: body.isActive },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id) } });
}

// ── Organisation COA Customization (per-org overlay on global defaults) ──

/**
 * List an organisation's effective chart of accounts:
 *   - global DEFAULT L4 accounts with the organisation's visibility/rename
 *     overlay applied (never mutates the global account)
 *   - the organisation's own org-scoped accounts
 * Used by the admin to configure an organisation's accounting without touching
 * the global catalog or other organisations.
 */
export async function listOrgAccountsHandler(request: FastifyRequest, reply: FastifyReply) {
  const organisationId = request.query && (request.query as any).organisationId
    ? Number((request.query as any).organisationId) : null;
  if (organisationId == null) {
    throw new AppError('organisationId query param is required', 400, 'VALIDATION_ERROR');
  }

  const global = await accountingPresentationRepository.listGlobalAccounts();

  const customs = await accountingPresentationRepository.listCustomizations(organisationId);
  const customMap = new Map<number, any>();
  for (const c of customs as any[]) customMap.set(c.account_id, c);

  const orgAccts = await accountingPresentationRepository.listOrgOwnedAccounts(organisationId);

  const decorate = (rows: any[]) => rows.map((r: any) => {
    const c = customMap.get(r.id);
    return {
      ...r,
      child_count: Number(r.child_count),
      customization: c ? { is_visible: !!c.is_visible, display_name: c.display_name ?? null } : null,
      effective_name: c?.display_name ?? r.name,
    };
  });

  // Compute level + postable status across the combined global + org sets
  // (org accounts hang under global L3 parents).
  const combined = [...(global as any[]), ...(orgAccts as any[])];
  const idToParent = new Map<number, number | null>();
  for (const r of combined) idToParent.set(r.id, r.parent_id);

  const computeLevel = (r: any): number => {
    let level = 1;
    let pid: number | null = r.parent_id;
    const visited = new Set<number>([r.id]);
    while (pid != null && level < 10) {
      if (visited.has(pid)) break;
      visited.add(pid);
      const parent = idToParent.get(pid);
      if (parent === undefined) break;
      pid = parent;
      level++;
    }
    return level;
  };

  const withLevel = (rows: any[]) => rows.map((r: any) => {
    const level = computeLevel(r);
    return {
      ...r,
      level,
      is_postable: level === 4 && Number(r.child_count) === 0 && !!r.is_active,
    };
  });

  const globalDecorated = withLevel(decorate(global as any[]));
  const orgDecorated = withLevel(decorate(orgAccts as any[]));

  return reply.send({ data: { global: globalDecorated, org: orgDecorated } });
}

/** Upsert a per-organisation visibility/rename override for a global L4 account. */
export async function upsertOrgCustomizationHandler(request: FastifyRequest, reply: FastifyReply) {
  const { accountId } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;
  const organisationId = body.organisationId ? Number(body.organisationId) : null;

  if (!organisationId) {
    throw new AppError('organisationId is required', 400, 'VALIDATION_ERROR');
  }

  const acct = await accountingPresentationRepository.getAccountOwnership(Number(accountId));
  if (!(acct as any[]).length) {
    throw new NotFoundError('Account', ErrorCodes.ACCOUNT_NOT_FOUND);
  }
  // Only global default accounts may be customised (org-specific accounts are
  // edited directly; the overlay exists only for shared defaults).
  if ((acct as any[])[0].organisation_id != null) {
    throw new AppError('Only global default accounts can be customised per organisation', 400, 'VALIDATION_ERROR');
  }

  const isVisible = body.isVisible == null ? 1 : (body.isVisible ? 1 : 0);
  const displayName = body.displayName ?? null;

  await accountingPresentationRepository.upsertCustomization(organisationId, Number(accountId), isVisible, displayName);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.COA.ORG_CUSTOMIZE',
    entityType: 'organisation_coa_customizations',
    entityId: Number(accountId),
    afterState: { organisationId, accountId: Number(accountId), isVisible, displayName },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { organisationId, accountId: Number(accountId), isVisible: !!isVisible, displayName } });
}

/** Remove an organisation's override, restoring the global default presentation. */
export async function resetOrgCustomizationHandler(request: FastifyRequest, reply: FastifyReply) {
  const { accountId } = request.params as any;
  const organisationId = (request.query as any).organisationId
    ? Number((request.query as any).organisationId) : null;
  const userId = (request as any).userId;

  if (!organisationId) {
    throw new AppError('organisationId query param is required', 400, 'VALIDATION_ERROR');
  }

  await accountingPresentationRepository.deleteCustomization(organisationId, Number(accountId));

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.COA.ORG_CUSTOMIZE_RESET',
    entityType: 'organisation_coa_customizations',
    entityId: Number(accountId),
    afterState: { organisationId, accountId: Number(accountId) },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { organisationId, accountId: Number(accountId), restored: true } });
}

// ── Organisation-scoped accounting handlers ──
// The route :orgId is authoritative; handlers force organisationId from it so
// an organisation user can never read global/platform data. Membership is
// enforced by requireOrganisationAccess on the route and re-checked here.

function orgIdFromRequest(request: FastifyRequest): number {
  const orgId = Number((request.params as any).orgId);
  if (!orgId || Number.isNaN(orgId)) {
    throw new AppError('Invalid organisation ID', 400, 'VALIDATION_ERROR');
  }
  return orgId;
}

function scopedRequest(request: FastifyRequest): FastifyRequest {
  const organisationId = orgIdFromRequest(request);
  (request as any).query = { ...((request as any).query || {}), organisationId: String(organisationId) };
  return request;
}

export async function orgDashboardHandler(request: FastifyRequest, reply: FastifyReply) {
  const orgId = orgIdFromRequest(request);
  const counts = await accountingPresentationRepository.getOrgDashboardCounts(orgId);

  let netIncome = 0;
  try {
    const ni = await calculateFiscalYearNetIncome(new Date().getFullYear(), orgId);
    netIncome = ni.netIncome;
  } catch { /* no org periods / mappings yet */ }

  return reply.send({
    data: {
      visible_accounts: Number((counts.visibleAccounts as any).cnt),
      draft_invoices: Number((counts.draftInvoices as any).cnt),
      issued_invoices: Number((counts.issuedInvoices as any).cnt),
      paid_invoices: Number((counts.paidInvoices as any).cnt),
      cancelled_invoices: Number((counts.cancelledInvoices as any).cnt),
      net_income: Math.round(netIncome * 100) / 100,
    },
  });
}

export async function orgCoaHandler(request: FastifyRequest, reply: FastifyReply) {
  return listOrgAccountsHandler(scopedRequest(request), reply);
}

export async function orgUpsertCustomizationHandler(request: FastifyRequest, reply: FastifyReply) {
  const organisationId = orgIdFromRequest(request);
  (request.body as any).organisationId = organisationId;
  return upsertOrgCustomizationHandler(request, reply);
}

export async function orgResetCustomizationHandler(request: FastifyRequest, reply: FastifyReply) {
  return resetOrgCustomizationHandler(scopedRequest(request), reply);
}

export async function orgTrialBalanceHandler(request: FastifyRequest, reply: FastifyReply) {
  return getTrialBalanceHandler(scopedRequest(request), reply);
}

export async function orgIncomeStatementHandler(request: FastifyRequest, reply: FastifyReply) {
  return getIncomeStatementHandler(scopedRequest(request), reply);
}

export async function orgBalanceSheetHandler(request: FastifyRequest, reply: FastifyReply) {
  return getBalanceSheetHandler(scopedRequest(request), reply);
}

export async function orgAccountLedgerHandler(request: FastifyRequest, reply: FastifyReply) {
  return getAccountLedgerHandler(scopedRequest(request), reply);
}

export async function orgTaxSummaryHandler(request: FastifyRequest, reply: FastifyReply) {
  return taxSummaryHandler(scopedRequest(request), reply);
}

// ── Organisation-scoped Accounting Periods & Year Close ──
// Org admins manage their OWN accounting periods and year-end closing through
// the same canonical handlers/logic — scopedRequest injects the route :orgId as
// the authoritative organisationId, so an organisation can never see, close, or
// carry balances for another organisation. Platform (Super Admin) behaviour is
// unchanged (no organisationId → platform scope).

export async function orgListPeriodsHandler(request: FastifyRequest, reply: FastifyReply) {
  return listPeriodsHandler(scopedRequest(request), reply);
}

export async function orgGeneratePeriodsHandler(request: FastifyRequest, reply: FastifyReply) {
  return generatePeriodsHandler(scopedRequest(request), reply);
}

export async function orgClosePeriodHandler(request: FastifyRequest, reply: FastifyReply) {
  return closePeriodHandler(scopedRequest(request), reply);
}

export async function orgOpenPeriodHandler(request: FastifyRequest, reply: FastifyReply) {
  return openPeriodHandler(scopedRequest(request), reply);
}

export async function orgYearClosePreviewHandler(request: FastifyRequest, reply: FastifyReply) {
  return yearClosePreviewHandler(scopedRequest(request), reply);
}

export async function orgYearCloseHandler(request: FastifyRequest, reply: FastifyReply) {
  return yearCloseHandler(scopedRequest(request), reply);
}

export async function orgYearCloseHistoryHandler(request: FastifyRequest, reply: FastifyReply) {
  return yearCloseHistoryHandler(scopedRequest(request), reply);
}

export async function orgYearCloseReopenHandler(request: FastifyRequest, reply: FastifyReply) {
  return yearCloseReopenHandler(scopedRequest(request), reply);
}

/**
 * Validate that every journal target account is usable by the organisation:
 * exists, active, belongs to the org (or is a global default that is not
 * hidden by the org's COA customisation), and is an L4 postable account.
 */
async function validateOrgJournalAccounts(organisationId: number, accountIds: number[]): Promise<void> {
  const ids = [...new Set(accountIds.filter((n) => Number.isFinite(n) && n > 0))];
  if (ids.length === 0) {
    throw new AppError('At least one valid account is required', 400, 'VALIDATION_ERROR');
  }
  const rows = await accountingPresentationRepository.findAccountsByIds(ids);
  const found = new Map((rows as any[]).map((r: any) => [r.id, r]));
  for (const id of ids) {
    const acct = found.get(id);
    if (!acct) throw new AppError(`Account ${id} does not exist`, 400, 'VALIDATION_ERROR');
    if (!acct.is_active) throw new AppError(`Account ${id} is inactive`, 400, 'VALIDATION_ERROR');
    if (acct.organisation_id != null && acct.organisation_id !== organisationId) {
      throw new AppError(`Account ${id} belongs to another organisation`, 403, 'FORBIDDEN');
    }
    if (acct.organisation_id == null) {
      const hidden = await accountingPresentationRepository.findHiddenCustomization(organisationId, id);
      if ((hidden as any[]).length) {
        throw new AppError(`Account ${id} is hidden for this organisation`, 400, 'VALIDATION_ERROR');
      }
    }
    await coaValidator.validatePostable(id, 'Organisation Journal');
  }
}

/** Organisation-scoped manual journal creation — :orgId is authoritative. */
export async function orgJournalCreateHandler(request: FastifyRequest, reply: FastifyReply) {
  const organisationId = orgIdFromRequest(request);
  const body = request.body as any;
  if (!body.entries || !Array.isArray(body.entries) || body.entries.length < 2) {
    throw new AppError('Journal entry must have at least 2 lines', 400, 'VALIDATION_ERROR');
  }
  const accountIds = body.entries.map((e: any) => Number(e.accountId));
  await validateOrgJournalAccounts(organisationId, accountIds);

  // Force the organisationId from the route (ignore any spoofed body value) and
  // delegate to the canonical posting logic on the ORIGINAL request object (so
  // Fastify request.ip / request.headers remain intact for the audit trail).
  body.organisationId = organisationId;
  return createJournalEntryHandler(request, reply);
}

/** Organisation-scoped manual journal list (own journals only). */
export async function orgJournalListHandler(request: FastifyRequest, reply: FastifyReply) {
  const organisationId = orgIdFromRequest(request);
  const query = request.query as any;
  const rows = await accountingPresentationRepository.listOrgJournal(organisationId, { from: query.from, to: query.to });
  return reply.send({ data: rows });
}

/**
 * Organisation-scoped Journal Entries — READ-ONLY.
 *
 * Delegates to the SAME canonical grouped journal-entry query used by the Super
 * Admin Journal Entries screen (listJournalEntriesHandler). The :orgId route
 * param is authoritative and is injected as the organisation scope, so an
 * organisation user sees exactly their own general-ledger journal entries —
 * the identical data, entry semantics, lines and debit/credit as the canonical
 * screen — and nothing else.
 */
export async function orgJournalEntriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const organisationId = orgIdFromRequest(request);
  (request as any).query = {
    ...((request as any).query || {}),
    grouped: true,
    organisationId: String(organisationId),
  };
  return listJournalEntriesHandler(request, reply);
}

export async function listPeriodsHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;
  const rows = await accountingPresentationRepository.listPeriods(organisationId);
  return reply.send({ data: rows });
}

export async function generatePeriodsHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body as any) ?? {};
  const query = (request.query as any) ?? {};
  const userId = (request as any).userId;
  const fiscalYear = body.fiscalYear != null ? body.fiscalYear : new Date().getFullYear();
  // Organisation-scoped generation: scopedRequest injects organisationId into
  // the query; the admin path leaves it null (platform periods).
  const organisationId = query.organisationId ? Number(query.organisationId)
    : body.organisationId ? Number(body.organisationId) : null;

  // The fiscal year is always 12 monthly periods (year-close requires exactly
  // 12). `periodCount` is retained only for backwards compatibility: a value of
  // 12 is accepted, any other value is rejected explicitly instead of being
  // silently ignored (the old UI offered quarterly/semi-annual/annual options
  // that the backend never implemented).
  if (body.periodCount !== undefined && Number(body.periodCount) !== 12) {
    throw new AppError(
      'periodCount is not supported: accounting periods are 12 monthly periods derived from the fiscal year',
      400,
      'VALIDATION_ERROR',
    );
  }

  const summary = await accountingPeriodService.generateMissingPeriods({
    fiscalYear,
    organisationId,
  });

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.PERIODS.GENERATE',
    entityType: 'accounting_periods',
    entityId: summary.fiscalYear,
    afterState: {
      fiscalYear: summary.fiscalYear,
      organisationId: summary.organisationId,
      periodsCreated: summary.created,
      periodsExisting: summary.existing,
    },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  // 201 when at least one period was created (backwards compatible with the
  // previous response); 200 for an idempotent no-op.
  return reply
    .status(summary.created > 0 ? 201 : 200)
    .send({ data: summary });
}

export async function closePeriodHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const query = request.query as any;
  const userId = (request as any).userId;
  // Organisation-scoped close: when organisationId is injected (scopedRequest)
  // the period must belong to that organisation — another org's (or a platform)
  // period is never touched.
  const organisationId = query.organisationId ? Number(query.organisationId) : null;

  const existing = await accountingPresentationRepository.findPeriodById(Number(id), organisationId);
  if (!existing.length) {
    throw new NotFoundError('Period', ErrorCodes.PERIOD_NOT_FOUND);
  }
  if (existing[0].status === 'closed' || existing[0].status === 'locked') {
    throw new AppError('Period is already closed', 409, 'CONFLICT', { code: ErrorCodes.PERIOD_ALREADY_CLOSED });
  }

  await accountingPresentationRepository.closePeriod(Number(id), organisationId, userId);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.PERIODS.CLOSE',
    entityType: 'accounting_periods',
    entityId: Number(id),
    beforeState: { status: existing[0].status, organisationId },
    afterState: { status: 'closed', organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'closed' } });
}

export async function openPeriodHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const query = request.query as any;
  const userId = (request as any).userId;
  // Organisation-scoped open: when organisationId is injected (scopedRequest)
  // the period must belong to that organisation.
  const organisationId = query.organisationId ? Number(query.organisationId) : null;

  const existing = await accountingPresentationRepository.findPeriodById(Number(id), organisationId);
  if (!existing.length) {
    throw new NotFoundError('Period', ErrorCodes.PERIOD_NOT_FOUND);
  }
    if (existing[0].status === 'locked') {
    throw new AppError('Locked periods require year-close reopen authorization. Use POST /admin/accounting/year-close/reopen', 403, 'FORBIDDEN');
  }

  await accountingPresentationRepository.openPeriod(Number(id), organisationId);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.PERIODS.OPEN',
    entityType: 'accounting_periods',
    entityId: Number(id),
    beforeState: { status: existing[0].status, organisationId },
    afterState: { status: 'open', organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'open' } });
}

// ── Tax Summary Handler ──
export async function taxSummaryHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;
  const userId = (request as any).userId;
  await validateOrgAccess(userId, organisationId);

  const filter = { organisationId, from: query.from, to: query.to };
  const salesStats = await accountingPresentationRepository.getSalesTaxStats(filter);
  const purchaseStats = await accountingPresentationRepository.getPurchaseTaxStats(filter);

  // Resolve effective tax accounts through the mapping architecture (concepts:
  // tax_liability, input_tax). No hard-coded account codes/names/IDs.
  const { accountingEngineService } = await import('../../financial/application/accounting-engine.service.js');
  const taxAccountIds = await accountingEngineService.resolveTaxAccountIds(organisationId);

  const accountingTax = await accountingPresentationRepository.getAccountingTaxBalances(organisationId, taxAccountIds);

  return reply.send({
    data: {
      salesTaxStats: salesStats,
      purchaseTaxStats: purchaseStats,
      accountingTaxBalances: accountingTax,
    },
  });
}

async function validateOrgAccess(userId: number, orgId: number | null): Promise<void> {
  if (orgId == null) return;

  if (await accountingPresentationRepository.isOrganisationOwner(orgId, userId)) return;
  if (await accountingPresentationRepository.isOrganisationMember(userId, orgId)) return;

  // Org staff assigned through the org portal hold org-scoped roles, not a
  // user_organisations row. Accept them the same way requireOrganisationAccess does.
  if (await accountingPresentationRepository.hasOrganisationRoleScope(userId, orgId)) return;

  throw new AppError('You do not have access to this organisation', 403, 'FORBIDDEN');
}

export async function getTrialBalanceHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;

  await validateOrgAccess(userId, organisationId);

  const rows = await buildHierarchicalReport(query.from, query.to, null, organisationId);
  return reply.send({ data: rows });
}

export async function getIncomeStatementHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;

  await validateOrgAccess(userId, organisationId);

  const rows = await buildHierarchicalReport(query.from, query.to, ['revenue','expense','contra_revenue','contra_expense'], organisationId);

  // Use shared canonical net income calculation when fiscal year is implied (no custom date range)
  let netIncome: number, netRevenue: number, netExpense: number, totalRevenue: number, totalExpense: number, totalContraRevenue: number, totalContraExpense: number;

  if (!query.from && !query.to && query.fiscalYear) {
    const ni = await calculateFiscalYearNetIncome(Number(query.fiscalYear), organisationId);
    totalRevenue = ni.totalRevenue;
    totalContraRevenue = ni.totalContraRevenue;
    totalExpense = ni.totalExpense;
    totalContraExpense = ni.totalContraExpense;
    netRevenue = ni.netRevenue;
    netExpense = ni.netExpense;
    netIncome = ni.netIncome;
  } else if (!query.from && !query.to) {
    // Default to current fiscal year
    const currentFY = new Date().getFullYear();
    const ni = await calculateFiscalYearNetIncome(currentFY, organisationId);
    totalRevenue = ni.totalRevenue;
    totalContraRevenue = ni.totalContraRevenue;
    totalExpense = ni.totalExpense;
    totalContraExpense = ni.totalContraExpense;
    netRevenue = ni.netRevenue;
    netExpense = ni.netExpense;
    netIncome = ni.netIncome;
  } else {
    // Custom date range: use inline calculation (backward compatibility)
    totalRevenue = rows.filter(r => r.type === 'revenue').reduce((sum, r) => sum + r.balance, 0);
    totalContraRevenue = rows.filter(r => r.type === 'contra_revenue').reduce((sum, r) => sum + r.balance, 0);
    totalExpense = rows.filter(r => r.type === 'expense').reduce((sum, r) => sum + r.balance, 0);
    totalContraExpense = rows.filter(r => r.type === 'contra_expense').reduce((sum, r) => sum + r.balance, 0);
    netRevenue = totalRevenue - totalContraRevenue;
    netExpense = totalExpense - totalContraExpense;
    netIncome = netRevenue - netExpense;
  }

  return reply.send({
    data: {
      lines: rows,
      net_income: Math.round(netIncome * 100) / 100,
      net_revenue: Math.round(netRevenue * 100) / 100,
      net_expense: Math.round(netExpense * 100) / 100,
      total_revenue: Math.round(totalRevenue * 100) / 100,
      total_expense: Math.round(totalExpense * 100) / 100,
      contra_revenue: Math.round(totalContraRevenue * 100) / 100,
      contra_expense: Math.round(totalContraExpense * 100) / 100,
    },
  });
}

export async function getBalanceSheetHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;

  await validateOrgAccess(userId, organisationId);

  const rows = await buildHierarchicalReport(undefined, query.asOf, ['asset','liability','equity','contra_asset','contra_liability','contra_equity'], organisationId);
  return reply.send({ data: rows });
}

export async function getAccountLedgerHandler(request: FastifyRequest, reply: FastifyReply) {
  const { accountId } = request.params as any;
  const query = request.query as any;
  const userId = (request as any).userId;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;

  await validateOrgAccess(userId, organisationId);

  const account = await accountingPresentationRepository.getAccountById(Number(accountId));
  if (!account.length) {
    throw new NotFoundError('Account', ErrorCodes.ACCOUNT_NOT_FOUND);
  }

  const rows = await accountingPresentationRepository.getAccountLedgerEntries(Number(accountId), {
    from: query.from,
    to: query.to,
    organisationId,
  });
  return reply.send({ data: { account: account[0], entries: rows } });
}

export async function createJournalEntryHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const organisationId = body.organisationId ? Number(body.organisationId) : null;

  if (organisationId != null) {
    await validateOrgAccess(userId, organisationId);
  }

  if (!body.entries || !Array.isArray(body.entries) || body.entries.length < 2) {
    throw new AppError('Journal entry must have at least 2 lines', 400, 'VALIDATION_ERROR');
  }

  const totalDebits = body.entries.reduce((s: number, e: any) => s + Number(e.debit || 0), 0);
  const totalCredits = body.entries.reduce((s: number, e: any) => s + Number(e.credit || 0), 0);

  if (Math.abs(totalDebits - totalCredits) > 0.001) {
    throw new AppError('Journal entry is not balanced (total debits must equal total credits)', 400, 'VALIDATION_ERROR', { code: ErrorCodes.JOURNAL_UNBALANCED });
  }

  // Validate all target accounts are L4 postable
  for (const entry of body.entries) {
    await coaValidator.validatePostable(Number(entry.accountId), 'Journal Entry');
  }

  // Resolve the posting period organisation-scoped: an organisation's entry
  // uses its OWN period (open required); when the org has no period for the
  // date it falls back to the platform open period. A closed/locked period —
  // platform or organisation — always rejects posting.
  let postingPeriod: { id: number; status: string };
  try {
    postingPeriod = await glProjectionService.resolvePostingPeriod(body.entryDate, organisationId);
  } catch (err: any) {
    if (err?.message?.includes('No accounting period found')) {
      throw new NotFoundError('Accounting period for the given date', ErrorCodes.PERIOD_NOT_FOUND);
    }
    throw err;
  }
  if (postingPeriod.status === 'closed' || postingPeriod.status === 'locked') {
    throw new AppError('Accounting period is closed', 409, 'CONFLICT', { code: ErrorCodes.PERIOD_ALREADY_CLOSED });
  }
  const periodId = postingPeriod.id;

  const transactionId = `journal_${Date.now()}_${userId}`;
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const refType = body.referenceType || 'journal';
  const refId = body.referenceId || null;

  const lines = body.entries.map((entry: any) => {
    const debit = Number(entry.debit || 0);
    const credit = Number(entry.credit || 0);
    return {
      accountId: entry.accountId,
      debit,
      credit,
      side: debit > 0 ? ('debit' as const) : ('credit' as const),
      amount: debit > 0 ? debit : credit,
      description: entry.description || body.description || null,
    };
  });

  // Unique journal source_id, canonical ledger_entries + general_ledger
  // projection, commit/rollback/release and FOR UPDATE-free concurrency guard
  // are all owned by the repository.
  const { entryIds, journalSourceId } = await accountingPresentationRepository.createJournalTransaction({
    transactionId,
    periodId,
    organisationId,
    entryDate: body.entryDate,
    refType,
    refId,
    userId,
    now,
    lines,
  });

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.JOURNAL.CREATE',
    entityType: 'journal_entry',
    entityId: entryIds[0],
    afterState: { entryDate: body.entryDate, lineCount: body.entries.length, totalDebits, totalCredits, organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  // Post-COMMIT realtime signal (same event as the automatic posting path):
  // finance/accounting surfaces may refetch now that the entry is durable.
  // organisationId is null for platform-wide manual entries (admin only) and
  // the org id for organisation manual journals — the socket mapper routes
  // org entries to the organisation room so org views refresh immediately.
  eventBusV2.emit('accounting:entry-recorded', {
    eventType: 'manual_journal',
    sourceType: 'journal',
    sourceId: journalSourceId,
    organisationId,
  });

  return reply.status(201).send({ data: { ids: entryIds } });
}

/**
 * Resolve the canonical journal entity scope from the request query.
 *
 * The canonical ownership mechanism for a journal entry is
 * `general_ledger.organisation_id`:
 *   - NULL    → CourtZon / platform scope (CourtZon book, gateway, subscriptions,
 *               platform manual journals)
 *   - <orgId> → that organisation's ledger (organisation manual journals, booking
 *               economics, marketplace organisation/merchant book, settlement
 *               entries projected to the org GL)
 *
 * Marketplace merchants are organisation sellers (order_items.seller_id →
 * organisations); their entries carry the seller organisation_id in the GL, so a
 * merchant filter is the SAME organisation_id scope, validated against the seller
 * set. This is a server-side, canonical filter — never a text/label/description
 * match.
 *
 * entityType: 'courtzon' | 'organisation' | 'merchant' | 'all' (absent ⇒ all).
 * The supplied org/merchant id must exist (a merchant must be a seller org) and
 * the actor must be a platform admin or have access to the organisation — an
 * arbitrary client-supplied id is never trusted.
 */
export async function resolveJournalEntityScope(
  query: any,
  userId: number,
): Promise<{ condition: string; params: any[] }> {
  const entityType = query.entityType;
  if (!entityType || entityType === 'all') return { condition: '', params: [] };
  if (entityType === 'courtzon') return { condition: 'gl.organisation_id IS NULL', params: [] };

  const entityId = Number(query.entityId);
  if (!Number.isFinite(entityId) || entityId <= 0) {
    throw new AppError('Invalid entity id', 400, 'VALIDATION_ERROR');
  }

  const { result, organisationExists, sellerExists } = await accountingPresentationRepository.resolveJournalEntityScope(entityType, entityId);
  if (!organisationExists) {
    throw new NotFoundError('Organisation', ErrorCodes.ORGANISATION_NOT_FOUND);
  }
  if (entityType === 'merchant' && !sellerExists) {
    throw new NotFoundError('Merchant', ErrorCodes.ORGANISATION_NOT_FOUND);
  }

  if (!(await isPlatformAdmin(userId)) && !(await canAccessOrganisation(userId, entityId))) {
    throw new ForbiddenError('Access to this organisation denied');
  }
  return result;
}

export async function listJournalEntriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;

  // Canonical entity scope (CourtZon / organisation / merchant / all). Validated
  // server-side and applied to the SAME general_ledger organisation_id column.
  // Canonical organisation scoping is applied by the repository as well.
  const entityScope = await resolveJournalEntityScope(query, (request as any).userId);
  const filter = {
    organisationId: query.organisationId,
    entityScope,
    periodId: query.periodId,
    accountId: query.accountId,
    from: query.from,
    to: query.to,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    referenceType: query.referenceType,
    referenceId: query.referenceId,
  };

  const groupKey = (r: any) =>
    `${String(r.entry_date ?? '')}|${r.description ?? ''}|${r.reference_type ?? ''}|${String(r.reference_id ?? '')}|${String(r.organisation_id ?? '')}`;

  if (query.grouped) {
    // Grouping, pagination/sorting and line hydration are owned by the repository.
    const { groupRows, lineRows, total, page, pageSize } =
      await accountingPresentationRepository.listJournalEntriesGrouped(filter, query.page, query.pageSize);

    if (!groupRows.length) {
      return reply.send({ data: [], total, page, pageSize });
    }

    const groupIds = (groupRows as any[]).map((r: any) => Number(r.group_id));

    const groupMap = new Map<number, any>();
    const lineKeyToGroup = new Map<string, number>();
    for (const g of groupRows as any[]) {
      groupMap.set(Number(g.group_id), {
        id: Number(g.group_id),
        entry_date: g.entry_date,
        description: g.description,
        reference_type: g.reference_type,
        reference_id: g.reference_id,
        organisation_id: g.organisation_id,
        lines: [],
      });
      lineKeyToGroup.set(groupKey(g), Number(g.group_id));
    }

    for (const row of lineRows as any[]) {
      const gid = lineKeyToGroup.get(groupKey(row));
      if (gid && groupMap.has(gid)) {
        groupMap.get(gid)!.lines.push({
          account_code: row.account_code,
          account_name: row.account_name,
          debit: Number(row.debit) || 0,
          credit: Number(row.credit) || 0,
        });
      }
    }

    const data = groupIds.map((gid) => groupMap.get(gid)!).filter(Boolean);
    return reply.send({ data, total, page, pageSize });
  }

  const rows = await accountingPresentationRepository.listJournalEntriesFlat(filter);
  return reply.send({ data: rows });
}

/** Read-only CSV export of GL journal entries — same filters, all rows (no LIMIT). */
export async function exportJournalEntriesHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;

  // Canonical entity scope (CourtZon / organisation / merchant / all) — same
  // server-side validation as the list endpoint, so exports honour the filter.
  const entityScope = await resolveJournalEntityScope(query, (request as any).userId);
  const rows = await accountingPresentationRepository.exportJournalEntries({
    entityScope,
    periodId: query.periodId,
    accountId: query.accountId,
    from: query.from,
    to: query.to,
    referenceType: query.referenceType,
    referenceId: query.referenceId,
  });

  const headers = [
    'Entry ID', 'Date', 'Account Code', 'Account Name', 'Organisation ID',
    'Debit', 'Credit', 'Balance', 'Reference Type', 'Reference ID', 'Description',
  ];
  const data = rows.map((r: any) => [
    r.id,
    r.entry_date ? new Date(r.entry_date).toISOString() : '',
    r.account_code ?? '',
    r.account_name ?? '',
    r.organisation_id ?? '',
    r.debit ?? 0,
    r.credit ?? 0,
    r.balance ?? '',
    r.reference_type ?? '',
    r.reference_id ?? '',
    r.description ?? '',
  ]);

  const { toCsv, csvFilename } = await import('../../../shared/utils/csv.js');
  const csv = toCsv(headers, data);
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="${csvFilename('general-ledger')}"`);
  return reply.send(csv);
}

export async function listInvoicesHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const rows = await accountingPresentationRepository.listInvoices({
    status: query.status,
    invoiceType: query.invoiceType,
    organisationId: query.organisationId,
    from: query.from,
    to: query.to,
  });
  return reply.send({ data: rows });
}

export async function createInvoiceHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  if (!body.items || !Array.isArray(body.items) || !body.items.length) {
    throw new AppError('Invoice must have at least one item', 400, 'VALIDATION_ERROR');
  }

  let subtotal = 0;
  let taxAmount = 0;
  const items = body.items.map((item: any) => {
    const qty = Number(item.quantity || 1);
    const price = Number(item.unitPrice || 0);
    const rate = Number(item.taxRate || 0);
    const priceType = item.priceType || 'net';
    const treatment = item.taxTreatment || (rate === 0 ? 'zero_rated' : 'taxable');
    const isFixed = item.taxType === 'fixed';

    let netAmount: number, lineTax: number, lineTotal: number;

    if (treatment === 'exempt' || treatment === 'zero_rated') {
      netAmount = qty * price;
      lineTax = 0;
      lineTotal = netAmount;
    } else if (priceType === 'gross') {
      const grossPrice = qty * price;
      lineTax = isFixed ? rate : Math.round(grossPrice * rate / (100 + rate) * 100) / 100;
      netAmount = Math.round((grossPrice - lineTax) * 100) / 100;
      lineTotal = grossPrice;
    } else {
      netAmount = Math.round(qty * price * 100) / 100;
      lineTax = isFixed ? rate : Math.round(netAmount * rate * 100) / 10000;
      lineTotal = Math.round((netAmount + lineTax) * 100) / 100;
    }

    subtotal += netAmount;
    taxAmount += lineTax;
    return {
      quantity: qty, unitPrice: price, taxRate: rate,
      taxRateId: item.taxRateId || null,
      priceType, taxTreatment: treatment,
      netAmount: Math.round(netAmount * 100) / 100,
      taxAmount: Math.round(lineTax * 100) / 100,
      total: Math.round(lineTotal * 100) / 100,
      description: item.description || '',
    };
  });
  const total = Math.round((subtotal + taxAmount) * 100) / 100;

  const invoiceId = await accountingPresentationRepository.createInvoiceTransaction({
    invoice: body,
    items,
    subtotal,
    taxAmount,
    total,
    userId,
  });

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.INVOICE.CREATE',
    entityType: 'invoices',
    entityId: invoiceId,
    afterState: { invoiceNumber: body.invoiceNumber, total },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: invoiceId } });
}

export async function getInvoiceHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;

  const invoices = await accountingPresentationRepository.getInvoiceById(Number(id));
  if (!invoices.length) {
    throw new NotFoundError('Invoice', ErrorCodes.INVOICE_NOT_FOUND);
  }

  const items = await accountingPresentationRepository.getInvoiceItems(Number(id));

  return reply.send({ data: { ...invoices[0], items } });
}

export async function issueInvoiceHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const invoices = await accountingPresentationRepository.getInvoiceById(Number(id));
  if (!invoices.length) {
    throw new NotFoundError('Invoice', ErrorCodes.INVOICE_NOT_FOUND);
  }
  const inv = invoices[0];
  if (inv.status !== 'draft') {
    throw new AppError('Only draft invoices can be issued', 400, 'VALIDATION_ERROR');
  }

  const periods = await accountingPresentationRepository.findOpenPeriodForDate(inv.issue_date);
  if (!periods.length) {
    throw new AppError('No open accounting period for the invoice date', 400, 'VALIDATION_ERROR');
  }

  // Resolve accounts via concepts-based mapping (no hard-coded IDs)
  const isPurchase = inv.invoice_type === 'purchase';
  let eventType: string;
  if (inv.invoice_type === 'credit_note') {
    eventType = 'invoice_cancel';  // reversal of the original economic effect
  } else if (inv.invoice_type === 'debit_note') {
    eventType = 'invoice_issue';   // increase, similar to issue
  } else if (inv.invoice_type === 'purchase') {
    eventType = 'purchase_invoice_issue';
  } else {
    eventType = 'invoice_issue';
  }
  const orgId: number | null = inv.organisation_id ?? null;
  const { accountingEngineService } = await import('../../financial/application/accounting-engine.service.js');
  const mapping = await accountingEngineService.resolveMapping(eventType, orgId);

  // Build concept→account map from resolved mapping
  const conceptToAccount = new Map<string, number>();
  for (const m of mapping) {
    conceptToAccount.set(m.concept, m.accountId);
  }

  const periodId = periods[0].id;
  const buildEntries = () => {
    const base = { sourceType: 'invoice', sourceId: Number(id), eventType, orgId, periodId, entryDate: inv.issue_date, refType: 'invoice', refId: Number(id), userId };
    if (eventType === 'purchase_invoice_issue') {
      const expenseId = conceptToAccount.get('expense');
      const payableId = conceptToAccount.get('accounts_payable');
      const inputTaxId = conceptToAccount.get('input_tax');
      if (!expenseId || !payableId) {
        throw new AppError('Missing required account mapping for purchase_invoice_issue', 500, 'CONFIG_ERROR');
      }
      const taxAmt = Number(inv.tax_amount) || 0;
      const netAmt = Number(inv.total) - taxAmt;
      // Dr Expense (net) + Dr Input Tax (tax) = Cr Accounts Payable (total).
      // Mirrors the cancel path and the purchase_invoice_issue concept mapping.
      const entries: any[] = [
        { ...base, accountId: expenseId, debit: netAmt, credit: 0, description: `Purchase invoice ${inv.invoice_number} (net)` },
      ];
      if (inputTaxId && inputTaxId !== expenseId && taxAmt > 0) {
        entries.push({ ...base, accountId: inputTaxId, debit: taxAmt, credit: 0, description: `Input tax on purchase invoice ${inv.invoice_number}` });
      }
      entries.push({ ...base, accountId: payableId, debit: 0, credit: Number(inv.total), description: `Purchase invoice ${inv.invoice_number}` });
      return entries;
    }
    const receivableId = conceptToAccount.get('receivable');
    const revenueId = conceptToAccount.get('revenue');
    const taxLiabilityId = conceptToAccount.get('tax_liability');
    if (!receivableId || !revenueId) {
      throw new AppError('Missing required account mapping for invoice_issue', 500, 'CONFIG_ERROR');
    }
    const netRevenue = Number(inv.subtotal || inv.total - inv.tax_amount);
    const entries: any[] = [
      { ...base, accountId: receivableId, debit: Number(inv.total), credit: 0, description: `Invoice ${inv.invoice_number}` },
      { ...base, accountId: revenueId, debit: 0, credit: netRevenue, description: `Invoice ${inv.invoice_number} (net revenue)` },
    ];
    if (taxLiabilityId && Number(inv.tax_amount) > 0) {
      entries.push({ ...base, accountId: taxLiabilityId, debit: 0, credit: Number(inv.tax_amount), description: `Tax on invoice ${inv.invoice_number}` });
    }
    return entries;
  };

  await accountingPresentationRepository.issueInvoiceTransaction(Number(id), periodId, { buildEntries });

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.INVOICE.ISSUE',
    entityType: 'invoices',
    entityId: Number(id),
    afterState: { status: 'issued', invoiceNumber: inv.invoice_number },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'issued' } });
}

export async function recordInvoicePaymentHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const invoices = await accountingPresentationRepository.getInvoiceById(Number(id));
  if (!invoices.length) {
    throw new NotFoundError('Invoice', ErrorCodes.INVOICE_NOT_FOUND);
  }
  const inv = invoices[0];
  const paymentAmount = Number(body.amount || 0);

  if (inv.status === 'cancelled') {
    throw new AppError('Cannot record payment on a cancelled invoice', 400, 'VALIDATION_ERROR');
  }
  if (inv.status === 'paid') {
    throw new AppError('Invoice is already fully paid', 400, 'VALIDATION_ERROR');
  }

  const newPaidAmount = Number(inv.paid_amount) + paymentAmount;
  const newStatus = newPaidAmount >= Number(inv.total) ? 'paid' : 'partially_paid';

  const periods = await accountingPresentationRepository.findOpenPeriodToday();
  if (!periods.length) {
    throw new AppError('No open accounting period for today', 400, 'VALIDATION_ERROR');
  }

  // Resolve accounts via concepts-based mapping
  const eventType = inv.invoice_type === 'purchase' ? 'purchase_invoice_payment' : 'invoice_payment';
  const orgId: number | null = inv.organisation_id ?? null;
  const { accountingEngineService } = await import('../../financial/application/accounting-engine.service.js');
  const mapping = await accountingEngineService.resolveMapping(eventType, orgId);
  const conceptToAccount = new Map<string, number>();
  for (const m of mapping) {
    conceptToAccount.set(m.concept, m.accountId);
  }

  const periodId = periods[0].id;
  const buildEntries = () => {
    const entryDate = new Date().toISOString().slice(0, 10);
    const base = { sourceType: 'invoice', sourceId: Number(id), eventType, orgId, periodId, entryDate, refType: 'invoice_payment', refId: Number(id), userId };
    if (eventType === 'purchase_invoice_payment') {
      const payableId = conceptToAccount.get('accounts_payable');
      const cashBankId = conceptToAccount.get('cash_bank');
      if (!payableId || !cashBankId) {
        throw new AppError('Missing required account mapping for purchase_invoice_payment', 500, 'CONFIG_ERROR');
      }
      return [
        { ...base, accountId: payableId, debit: paymentAmount, credit: 0, description: `Payment for purchase invoice ${inv.invoice_number}` },
        { ...base, accountId: cashBankId, debit: 0, credit: paymentAmount, description: `Payment for purchase invoice ${inv.invoice_number}` },
      ];
    }
    const cashBankId = conceptToAccount.get('cash_bank');
    const receivableId = conceptToAccount.get('receivable');
    if (!cashBankId || !receivableId) {
      throw new AppError('Missing required account mapping for invoice_payment', 500, 'CONFIG_ERROR');
    }
    return [
      { ...base, accountId: cashBankId, debit: paymentAmount, credit: 0, description: `Payment for invoice ${inv.invoice_number}` },
      { ...base, accountId: receivableId, debit: 0, credit: paymentAmount, description: `Payment for invoice ${inv.invoice_number}` },
    ];
  };

  await accountingPresentationRepository.recordInvoicePaymentTransaction(Number(id), newPaidAmount, newStatus, { buildEntries });

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.INVOICE.PAYMENT',
    entityType: 'invoices',
    entityId: Number(id),
    afterState: { paidAmount: newPaidAmount, status: newStatus },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: newStatus, paidAmount: newPaidAmount } });
}

export async function cancelInvoiceHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const userId = (request as any).userId;

  const invoices = await accountingPresentationRepository.getInvoiceById(Number(id));
  if (!invoices.length) {
    throw new NotFoundError('Invoice', ErrorCodes.INVOICE_NOT_FOUND);
  }
  const inv = invoices[0];
  if (inv.status === 'cancelled') {
    throw new AppError('Invoice is already cancelled', 400, 'VALIDATION_ERROR');
  }
  if (inv.status === 'paid') {
    throw new AppError('Cannot cancel a paid invoice', 400, 'VALIDATION_ERROR');
  }

  const periods = await accountingPresentationRepository.findOpenPeriodToday();
  if (!periods.length) {
    throw new AppError('No open accounting period for today', 400, 'VALIDATION_ERROR');
  }

  // Resolve accounts via concepts-based mapping
  const eventType = inv.invoice_type === 'purchase' ? 'purchase_invoice_cancel' : 'invoice_cancel';
  const orgId: number | null = inv.organisation_id ?? null;
  const { accountingEngineService } = await import('../../financial/application/accounting-engine.service.js');
  const mapping = await accountingEngineService.resolveMapping(eventType, orgId);
  const conceptToAccount = new Map<string, number>();
  for (const m of mapping) {
    conceptToAccount.set(m.concept, m.accountId);
  }

  const periodId = periods[0].id;
  const buildEntries = () => {
    const entryDate = new Date().toISOString().slice(0, 10);
    const base = { sourceType: 'invoice', sourceId: Number(id), eventType, orgId, periodId, entryDate, refType: 'invoice_cancel', refId: Number(id), userId };
    if (eventType === 'purchase_invoice_cancel') {
      const payableId = conceptToAccount.get('accounts_payable');
      const expenseId = conceptToAccount.get('expense');
      const inputTaxId = conceptToAccount.get('input_tax');
      if (!payableId || !expenseId) {
        throw new AppError('Missing required account mapping for purchase_invoice_cancel', 500, 'CONFIG_ERROR');
      }
      const taxAmt = Number(inv.tax_amount) || 0;
      const netAmt = Number(inv.total) - taxAmt;
      const description = `Reversal - cancelled purchase invoice ${inv.invoice_number}`;
      const entries: any[] = [
        { ...base, accountId: payableId, debit: Number(inv.total), credit: 0, description },
        { ...base, accountId: expenseId, debit: 0, credit: netAmt, description },
      ];
      // Cr Input Tax (if mapped separately from expense)
      if (inputTaxId && inputTaxId !== expenseId && taxAmt > 0) {
        entries.push({ ...base, accountId: inputTaxId, debit: 0, credit: taxAmt, description });
      }
      return entries;
    }
    const revenueId = conceptToAccount.get('revenue');
    const receivableId = conceptToAccount.get('receivable');
    const taxLiabId = conceptToAccount.get('tax_liability');
    if (!revenueId || !receivableId) {
      throw new AppError('Missing required account mapping for invoice_cancel', 500, 'CONFIG_ERROR');
    }
    const taxAmt = Number(inv.tax_amount) || 0;
    const netAmt = Number(inv.total) - taxAmt;
    const description = `Reversal - cancelled invoice ${inv.invoice_number}`;
    const entries: any[] = [
      { ...base, accountId: receivableId, debit: 0, credit: Number(inv.total), description },
      { ...base, accountId: revenueId, debit: netAmt, credit: 0, description },
    ];
    // Dr Tax Liability (if mapped separately from revenue)
    if (taxLiabId && taxLiabId !== revenueId && taxAmt > 0) {
      entries.push({ ...base, accountId: taxLiabId, debit: taxAmt, credit: 0, description });
    }
    return entries;
  };

  await accountingPresentationRepository.cancelInvoiceTransaction(Number(id), { buildEntries });

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.INVOICE.CANCEL',
    entityType: 'invoices',
    entityId: Number(id),
    afterState: { status: 'cancelled', invoiceNumber: inv.invoice_number },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), status: 'cancelled' } });
}

export async function listTaxRatesHandler(_request: FastifyRequest, reply: FastifyReply) {
  const rows = await accountingPresentationRepository.listTaxRates();
  return reply.send({ data: rows });
}

export async function createTaxRateHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;
  const organisationId = body.organisationId ?? body.organisation_id ?? null;

  if (organisationId != null) {
    await validateOrgAccess(userId, Number(organisationId));
  }

  const rateType = body.rateType ?? body.rate_type ?? body.type ?? 'percentage';
  if (!['percentage', 'fixed'].includes(rateType)) {
    throw new AppError('Invalid rate type. Must be "percentage" or "fixed"', 400, 'VALIDATION_ERROR');
  }
  const taxCategory = body.taxCategory ?? body.tax_category ?? 'vat';
  if (!['sales', 'vat', 'gst', 'withholding', 'other'].includes(taxCategory)) {
    throw new AppError('Invalid tax category', 400, 'VALIDATION_ERROR');
  }
  const rate = Number(body.rate);
  if (isNaN(rate) || rate < 0) {
    throw new AppError('Invalid rate value', 400, 'VALIDATION_ERROR');
  }

  const insertId = await accountingPresentationRepository.insertTaxRate(body, organisationId, rate, rateType, taxCategory, userId);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.TAX_RATE.CREATE',
    entityType: 'tax_rates',
    entityId: insertId,
    afterState: { name: body.name, rate, rateType, taxCategory, organisationId },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.status(201).send({ data: { id: insertId, organisation_id: organisationId, tax_category: taxCategory, type: rateType, rate } });
}

export async function updateTaxRateHandler(request: FastifyRequest, reply: FastifyReply) {
  const { id } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;

  const existing = await accountingPresentationRepository.getTaxRateById(Number(id));
  if (!existing.length) {
    throw new NotFoundError('Tax rate', ErrorCodes.TAX_RATE_NOT_FOUND);
  }
  const current = existing[0];

  // Prevent org users from modifying global rates
  if (current.organisation_id == null) {
    const organisationId = body.organisationId ?? body.organisation_id ?? null;
    if (organisationId != null) {
      await validateOrgAccess(userId, Number(organisationId));
      // Org attempting to modify global rate — only allow if permitted (orgs cannot modify global)
      throw new AppError('Global tax rates are platform-controlled', 403, 'FORBIDDEN');
    }
  } else {
    await validateOrgAccess(userId, Number(current.organisation_id));
  }

  const rateType = body.rateType ?? body.rate_type ?? body.type ?? current.type;
  const taxCategory = body.taxCategory ?? body.tax_category ?? current.tax_category ?? 'vat';
  const rate = body.rate != null ? Number(body.rate) : current.rate;

  await accountingPresentationRepository.updateTaxRate(Number(id), body, rate, rateType, taxCategory);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.TAX_RATE.UPDATE',
    entityType: 'tax_rates',
    entityId: Number(id),
    beforeState: { name: current.name, rate: current.rate, taxCategory: current.tax_category, organisationId: current.organisation_id },
    afterState: { name: body.name, rate, taxCategory, organisationId: current.organisation_id },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { id: Number(id), organisation_id: current.organisation_id, tax_category: taxCategory, type: rateType, rate } });
}

export async function processPendingEventsHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const userId = (request as any).userId;

  const eventsProcessed = 0;

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.PROCESS_EVENTS',
    entityType: 'event_to_journal',
    entityId: 0,
    afterState: { eventsProcessed, source: body.source || 'manual' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { eventsProcessed, message: 'Event-to-journal processing completed. 0 events processed.' } });
}

// ── Accounting Event Mappings ──

export async function listMappingsHandler(request: FastifyRequest, reply: FastifyReply) {
  const { organisationId } = request.query as any;
  const orgId = organisationId ? Number(organisationId) : null;

  const rows = await accountingPresentationRepository.listMappings(orgId);

  const global = new Map<string, Map<string, any>>();
  const orgMappings = new Map<string, Map<string, any>>();
  for (const r of rows as any[]) {
    const map = r.organisation_id === null ? global : orgMappings;
    if (!map.has(r.event_type)) map.set(r.event_type, new Map());
    map.get(r.event_type)!.set(r.concept, r);
  }

  const concepts = getEventConcepts;
  const result: any[] = [];

  // Iterate over the union of global + org event types so events that ONLY
  // have an org override (no global row) are still listed correctly.
  const allEventTypes = new Set<string>([...global.keys(), ...orgMappings.keys()]);
  for (const eventType of allEventTypes) {
    const gMap = global.get(eventType) ?? new Map<string, any>();
    const oMap = orgMappings.get(eventType);
    // Anchor on the required concept set so unmapped concepts still render.
    let conceptNames: string[];
    try {
      conceptNames = concepts(eventType).map(c => c.concept);
    } catch {
      conceptNames = [...new Set([...gMap.keys(), ...(oMap?.keys() ?? [])])];
    }
    for (const conceptName of conceptNames) {
      const gRow = gMap.get(conceptName);
      const orgRow = oMap?.get(conceptName);
      const row = orgRow ?? gRow;
      if (!row) {
        // No mapping at all for this concept — still render as unmapped.
        result.push({
          event_type: eventType,
          organisation_id: orgId,
          concept: conceptName,
          side: concepts(eventType).find(c => c.concept === conceptName)?.side ?? 'debit',
          account_id: null,
          account_code: null,
          account_name: null,
          is_active: false,
          is_global: true,
          is_overridden: false,
        });
        continue;
      }
      result.push({
        event_type: eventType,
        organisation_id: orgRow ? orgId : null,
        concept: conceptName,
        side: concepts(eventType).find(c => c.concept === conceptName)?.side ?? 'debit',
        account_id: orgRow ? orgRow.account_id : row.account_id,
        account_code: orgRow ? orgRow.account_code : row.account_code,
        account_name: orgRow ? orgRow.account_name : row.account_name,
        is_active: orgRow ? !!orgRow.is_active : !!row.is_active,
        is_global: !orgRow,
        is_overridden: !!orgRow,
      });
    }
  }

  return reply.send({ data: result });
}

export async function getMappingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { eventType } = request.params as any;
  const { organisationId } = request.query as any;
  const orgId = organisationId ? Number(organisationId) : null;

  const requiredConcepts = getEventConcepts(eventType);

  const { globalRows: gRows, orgRows } = await accountingPresentationRepository.getMappingRows(eventType, orgId);
  const isOverridden = orgRows.length > 0;

  const conceptMap = new Map<string, any>();
  for (const r of gRows as any[]) conceptMap.set(r.concept, r);

  if (isOverridden) {
    for (const r of orgRows) conceptMap.set(r.concept, r);
  }

  const lines = requiredConcepts.map(c => {
    const m = conceptMap.get(c.concept);
    return {
      concept: c.concept,
      side: c.side,
      account_id: m?.account_id ?? null,
      account_code: m?.account_code ?? null,
      account_name: m?.account_name ?? null,
      account_active: m?.is_active ?? false,
      mapped: !!m,
    };
  });

  return reply.send({
    data: {
      eventType,
      requiredConcepts: lines,
      isOverridden,
      source: isOverridden ? 'organization' : 'global',
      organisationId: orgId,
    },
  });
}

export async function updateMappingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { eventType } = request.params as any;
  const body = request.body as any;
  const userId = (request as any).userId;
  const orgId = body.organisationId ? Number(body.organisationId) : null;

  if (!body.lines || !Array.isArray(body.lines) || body.lines.length === 0) {
    throw new AppError('lines array is required', 400, 'VALIDATION_ERROR');
  }

  const requiredConcepts = getEventConcepts(eventType);
  const submittedConcepts = body.lines.map((l: any) => l.concept);
  const missing = validateCompleteMapping(eventType, submittedConcepts);
  if (missing.length > 0) {
    throw new AppError(`Incomplete mapping. Missing concepts: ${missing.join(', ')}`, 400, 'VALIDATION_ERROR');
  }

  const conceptSet = new Set<string>(submittedConcepts);
  if (conceptSet.size !== submittedConcepts.length) {
    throw new AppError('Duplicate concepts in mapping lines', 400, 'VALIDATION_ERROR');
  }

  const accountIds: number[] = body.lines.map((l: any) => Number(l.accountId));
  const uniqueIds = [...new Set(accountIds)];
  const accounts = await accountingPresentationRepository.findAccountsByIds(uniqueIds);
  const acctMap = new Map((accounts as any[]).map((a: any) => [a.id, a]));
  for (const id of uniqueIds) {
    const acct = acctMap.get(id);
    if (!acct) throw new AppError(`Account ${id} does not exist`, 400, 'VALIDATION_ERROR');
    if (!acct.is_active) throw new AppError(`Account ${id} is inactive`, 400, 'VALIDATION_ERROR');
    if (orgId != null && acct.organisation_id != null && acct.organisation_id !== orgId) {
      throw new AppError(`Account ${id} belongs to org ${acct.organisation_id}, not org ${orgId}`, 400, 'VALIDATION_ERROR');
    }
    await coaValidator.validatePostable(id, 'Event Mapping');
  }

  await accountingPresentationRepository.updateMappingTransaction(eventType, orgId, body.lines);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.MAPPING.UPDATE',
    entityType: 'accounting_event_mapping_lines',
    entityId: 0,
    afterState: { eventType, organisationId: orgId, concepts: body.lines.map((l: any) => l.concept) },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { eventType, organisationId: orgId, message: 'Mapping updated' } });
}

export async function deleteMappingHandler(request: FastifyRequest, reply: FastifyReply) {
  const { eventType } = request.params as any;
  const { organisationId } = request.query as any;
  const userId = (request as any).userId;
  const orgId = organisationId ? Number(organisationId) : null;

  if (orgId == null) {
    throw new AppError('organisationId is required to delete an org override', 400, 'VALIDATION_ERROR');
  }

  if (!(await accountingPresentationRepository.hasOrgMapping(eventType, orgId))) {
    return reply.send({ data: { eventType, organisationId: orgId, message: 'No override to delete — already using global default' } });
  }

  await accountingPresentationRepository.deleteOrgMapping(eventType, orgId);

  recordAudit({
    actorId: userId,
    action: 'ACCOUNTING.MAPPING.DELETE',
    entityType: 'accounting_event_mapping_lines',
    entityId: 0,
    afterState: { eventType, organisationId: orgId, restoredTo: 'global_default' },
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });

  return reply.send({ data: { eventType, organisationId: orgId, message: 'Override deleted — restored to global default' } });
}

// ── Year Close Handlers ──

export async function yearClosePreviewHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const fiscalYear = Number(query.fiscalYear) || new Date().getFullYear();
  const organisationId = query.organisationId ? Number(query.organisationId) : null;
  await validateOrgAccess(userId, organisationId);

  const preview = await yearClosingService.previewClose(fiscalYear, organisationId);
  return reply.send({ data: preview });
}

export async function yearCloseHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const query = request.query as any;
  const userId = (request as any).userId;
  const fiscalYear = Number(body.fiscalYear) || new Date().getFullYear();
  const organisationId = query.organisationId ? Number(query.organisationId)
    : body.organisationId ? Number(body.organisationId) : null;
  await validateOrgAccess(userId, organisationId);

  try {
    const result = await yearClosingService.closeYear(fiscalYear, organisationId, userId);
    return reply.send({ data: result });
  } catch (err: any) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return reply.status(409).send({ error: 'CONFLICT', message: 'Year already closed for this organization/fiscal year' });
    }
    throw err;
  }
}

export async function yearCloseHistoryHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const userId = (request as any).userId;
  const organisationId = query.organisationId ? Number(query.organisationId) : null;
  await validateOrgAccess(userId, organisationId);

  const history = await yearClosingService.getHistory(organisationId);
  return reply.send({ data: history });
}

export async function yearCloseReopenHandler(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as any;
  const query = request.query as any;
  const userId = (request as any).userId;
  const fiscalYear = Number(body.fiscalYear) || new Date().getFullYear();
  const organisationId = query.organisationId ? Number(query.organisationId)
    : body.organisationId ? Number(body.organisationId) : null;
  const reason = body.reason || 'No reason provided';
  await validateOrgAccess(userId, organisationId);

  const result = await yearClosingService.reopenYear(fiscalYear, organisationId, userId, reason);
  return reply.send({ data: result });
}

// ── Fixed openPeriodHandler: reject locked periods ──
// (replaces existing openPeriodHandler with added locked check)


// -- Position Reconciliation (Phase 2 Step 1 � READ-ONLY) ------------------
// Compares financial_entitlements (single authoritative position subledger)
// against GL control accounts (2200/1160 mirror). Pure SELECTs; never mutates.

import { reconciliationService } from '../../financial/application/reconciliation.service.js';
import { positionService } from '../../financial/application/position.service.js';

export async function getPositionReconciliationListHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const limit = Math.min(Number(query?.limit) || 200, 500);
  const { summary, reports } = await reconciliationService.reconcileAll({ limit });
  return reply.send({
    data: {
      summary,
      reports: query?.status === 'drift' ? reports.filter((r) => !r.reconciled) : reports,
    },
  });
}

/** Read-only CSV export of the reconciliation report (canonical reconcileAll). */
export async function exportReconciliationHandler(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as any;
  const limit = Math.min(Number(query?.limit) || 200, 500);
  const { reports } = await reconciliationService.reconcileAll({ limit });
  const filtered = query?.status === 'drift' ? reports.filter((r) => !r.reconciled) : reports;

  const headers = [
    'Organisation ID', 'Organisation Name', 'Entitlement Net', 'GL Net',
    'Difference', 'Direction', 'Reconciled', 'Affected Positions Count',
  ];
  const data = filtered.map((r: any) => [
    r.organisationId,
    r.organisationName ?? '',
    r.entitlements?.net ?? 0,
    r.gl?.net ?? 0,
    r.difference ?? 0,
    r.direction ?? '',
    r.reconciled ? 'true' : 'false',
    r.entitlements?.openCount ?? 0,
  ]);

  const { toCsv, csvFilename } = await import('../../../shared/utils/csv.js');
  const csv = toCsv(headers, data);
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="${csvFilename('reconciliation')}"`);
  return reply.send(csv);
}

export async function getOrgPositionReconciliationHandler(request: FastifyRequest, reply: FastifyReply) {
  const { organisationId } = request.params as any;
  const [report, position] = await Promise.all([
    reconciliationService.reconcileOrganisation(Number(organisationId)),
    positionService.getOrganisationPositionSummary(Number(organisationId)),
  ]);
  return reply.send({ data: { reconciliation: report, position } });
}
