import { tournamentRepository, type BracketTypeRow } from '../infrastructure/repositories/tournament.repository.js';
import { participantDrawRepository } from '../infrastructure/repositories/participant-draw.repository.js';
import { participantMemberRepository } from '../infrastructure/repositories/participant-member.repository.js';
import { competitionRepository } from '../infrastructure/repositories/competition.repository.js';
import { competitionService } from './competition.service.js';
import { isTournamentParticipantProgressionEligible, seededShuffle, ENGINE_EXECUTABLE_FORMATS, BRACKET_SLUG_TO_FORMAT, bracketSlugCapability, bracketTypeCreationAvailable } from '../domain/tournament-aggregate.js';
import { normalizeEligibility } from '../domain/tournament-eligibility.js';
import { resolveAgeCategories } from '../domain/tournament-age-catalog.js';
import type { Tournament, TournamentFormat, TournamentRegistration, TournamentMatch, TournamentStage, TournamentPrizeInput, TournamentPrize, TournamentPrizeType, TournamentVenue, TournamentParticipant, TournamentParticipantMember, TournamentParticipantStatus, TournamentSponsorInput, TournamentSponsor, SponsorSupportType, TournamentStatus } from '../domain/tournament-aggregate.js';
import { validateTournamentTransition, validateRegistrationTransition, getAllowedTournamentTransitions } from '../domain/lifecycle.js';
import { resolveKnockoutPlacements, toKnockoutMatchInput } from '../domain/knockout-placements.js';
import {
  evaluateKnockoutCorrectionBlockReason,
  throwKnockoutCorrectionBlocked,
  type KnockoutCorrectionCase,
  type KnockoutCorrectionDownstreamState,
  type KnockoutCorrectionOutcome,
  type KnockoutCorrectionPlan,
  type KnockoutCorrectionLoserSeat,
} from '../domain/knockout-correction.js';
import { AppError, NotFoundError, ConflictError, ForbiddenError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import type { PoolConnection } from 'mysql2/promise';
import { withTransaction } from '../../../database/database.transaction.js';
import { tournamentTransactionRepository } from '../infrastructure/repositories/tournament-transaction.repository.js';
import { tournamentDescriptionDataRepository } from '../infrastructure/repositories/tournament-description-data.repository.js';
import { tournamentRefereeRepository } from '../infrastructure/repositories/tournament-referee.repository.js';
import { tournamentEligibilityService } from './tournament-eligibility.service.js';
import { mapRegistrationDuplicateError } from './registration-duplicate.js';
import { enforcePlayerEventLimit } from './registration-limit.js';
import { recordAudit } from '../../audit-log/index.js';
import { matchResultRepository } from '../../match-result/infrastructure/match-result.repository.js';
import { formatSportRules } from '../../match-result/application/rules/format-rules.js';
import type { MatchFormatSnapshot } from '../../match/domain/match.types.js';
import type { RawMatchResultPayload } from '../../match-result/domain/match-result.types.js';
import { getCommissionRate } from '../../organisations/application/current-subscription.service.js';
import { resolveOrganisationCurrency } from '../../organisations/application/organisation-currency.service.js';
import { branchRepository } from '../../organisations/infrastructure/repositories/branch.repository.js';
import { isPaymentMethodAllowedInContext } from '../../../shared/constants/payment-methods.js';
import { composeTournamentDescription } from './tournament-description.service.js';

/**
 * Group 3 — canonical, deterministic order for the Tournament registration
 * payment-method allowlist. Valid configurations are ['cash'], ['card'],
 * ['cash','card'] (cash before card). Wallet is NEVER valid — CourtZon's
 * global payment policy has Wallet disabled as a payment method (refund-only).
 */
export const REGISTRATION_PAYMENT_METHODS_ORDER = ['cash', 'card'] as const;
export type RegistrationPaymentMethod = (typeof REGISTRATION_PAYMENT_METHODS_ORDER)[number];

/** Group 3 — the backward-compatible default when no per-tournament config exists. */
export const DEFAULT_REGISTRATION_PAYMENT_METHODS: string[] = ['cash', 'card'];

/** Group 5B — draw-time provenance persisted in `tournament_matches.progression_meta`. */
export interface BracketProgressionMeta {
  /** Bracket-family slot (knockout wiring applies) vs round-robin/group row. */
  is_bracket: boolean;
  /** True for draw-time padding slots that receive no opponent (round 1). */
  bye?: boolean;
  /** GSK-3C — TRUE for the dedicated third-place playoff slot (never a final). */
  is_third_place?: boolean;
  /** Where this slot's winner advances (KO only; null = final round). */
  target_round?: number | null;
  target_bracket_position?: number | null;
  /** Which participant this slot's winner fills on the target slot. */
  target_side?: 'player1' | 'player2';
  /** GSK-3C — where this slot's LOSER advances (semifinals feeding third place). */
  loser_target_round?: number | null;
  loser_target_bracket_position?: number | null;
  /** Which participant this slot's loser fills on the target slot. */
  loser_target_side?: 'player1' | 'player2' | null;
}

/**
 * Group 5B-SR — engine-capable bracket-type slugs (for create/update selection).
 *
 * DERIVED from the single slug→format map + the executable-format registry so
 * this can never drift from `bracketSlugCapability`: every slug whose mapped
 * format is engine-executable is "supported". `group_stage_knockout` has no
 * slug (it is a composite riding the single-elimination substrate) and is
 * therefore deliberately absent here.
 */
export const ENGINE_SUPPORTED_BRACKET_SLUGS = Object.keys(BRACKET_SLUG_TO_FORMAT).filter(
  (slug) => (ENGINE_EXECUTABLE_FORMATS as readonly string[]).includes(
    BRACKET_SLUG_TO_FORMAT[slug as keyof typeof BRACKET_SLUG_TO_FORMAT],
  ),
) as readonly string[];

/**
 * G11 Phase 3 (LOCKED PRODUCT RULE) — the CourtZon PLATFORM must never create,
 * own, fund, or financially recognise a tournament. Only an ORGANISATION may
 * create and own one, so `community` is the ONLY `tournaments.tournament_type`
 * and `platform` no longer exists (the DB enum was narrowed in migration 183).
 * The type is DERIVED server-side and can never be supplied by a client.
 */
export const ORGANISATION_TOURNAMENT_TYPE = 'community';

/**
 * Phase 4 Step 2 — a planned competition created atomically with the tournament
 * (one per eligible group; validated at the DTO boundary by `CompetitionSeedSchema`).
 */
export interface TournamentCompetitionSeed {
  /**
   * Step 4A — stable client-side key addressing this planned competition, so a
   * prize can target it (`competition_key`) before its persisted id exists. Never
   * persisted itself.
   */
  key?: string;
  competition_type?: 'singles' | 'doubles' | 'team';
  name: string;
  age_mode?: 'open' | 'categories' | null;
  age_category_ids?: number[] | null;
  gender_categories?: ('male' | 'female' | 'mixed')[] | null;
  level_ids?: number[] | null;
}

export class TournamentService {
  async create(data: Partial<Tournament> & { competitions?: TournamentCompetitionSeed[]; generate_competitions?: boolean }, creatorId: number): Promise<Tournament> {
    // G11 Phase 3 (LOCKED PRODUCT RULE) — the CourtZon PLATFORM must never
    // create, own, fund, or financially recognise a tournament. Only an
    // ORGANISATION may create and own one. The organisation id is injected
    // server-side by the organisation-scoped controller
    // (`POST /org/:orgId/tournaments` forces it from `:orgId`), so a client
    // payload can never produce an org-less tournament. Fail closed here — the
    // single authoritative creation capability — before anything else runs.
    if (data.organisation_id == null) {
      throw new AppError(
        'Tournament creation requires an owning organisation — CourtZon as a platform never owns a tournament',
        422,
        ErrorCodes.TOURNAMENT_ORGANISATION_REQUIRED,
        { code: ErrorCodes.TOURNAMENT_ORGANISATION_REQUIRED, details: { organisationId: null } },
      );
    }
    // Captured once so every downstream derivation (commission, currency) is
    // bound to the authoritative owning organisation for the whole create.
    const owningOrgId: number = data.organisation_id;
    if (data.code) {
      const existing = await tournamentRepository.findByCode(data.code);
      if (existing) throw new ConflictError('Tournament code already exists', ErrorCodes.ACADEMY_PROGRAM_CODE_EXISTS);
    }
    // Group 5A — a tournament that declares a Match Format but no Rule Set, or
    // vice versa, is rejected at creation: generated Matches must freeze both.
    if ((data.match_format_id == null) !== (data.rule_set_id == null)) {
      throw new ConflictError('Tournament must configure both a Match Format and a Rule Set, or neither', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    if (data.match_format_id != null && data.rule_set_id != null) {
      await this.assertMatchFormatRuleSetPair(data.match_format_id, data.rule_set_id);
      await this.assertFormatBelongsToSport(data.sport_id, data.match_format_id);
    }
    // Group 5B-SR — the selected bracket type must exist, be active, and be
    // actually supported by the current engine. Deferred types (double
    // elimination, swiss) are config-visible but unavailable for creation.
    await this.assertBracketTypeAvailable(data.bracket_type_id);
    // Step 3B-5C (promoted) — `group_stage_knockout` is now a genuinely
    // executable format included in ENGINE_EXECUTABLE_FORMATS; its creation is
    // additionally validated against `gsk_config` + the single-elimination
    // bracket substrate below. The reserved future formats (double_elimination,
    // swiss, league, custom, mixed) are still rejected at creation.
    const CREATION_SUPPORTED_FORMATS = ENGINE_EXECUTABLE_FORMATS as readonly string[];
    if (data.format != null && !CREATION_SUPPORTED_FORMATS.includes(data.format)) {
      throw new AppError(
        `Tournament format "${data.format}" is not supported by the current engine — supported: ${ENGINE_EXECUTABLE_FORMATS.join(', ')}`,
        422,
        ErrorCodes.TOURNAMENT_FORMAT_NOT_SUPPORTED,
        { details: { received: data.format, supported: [...ENGINE_EXECUTABLE_FORMATS] } },
      );
    }
    const bracketCtx = await this.resolveBracketContext(data.bracket_type_id);
    if (data.format !== 'group_stage_knockout' && bracketCtx?.slug != null && (ENGINE_EXECUTABLE_FORMATS as readonly string[]).includes(this.engineFormatForBracketSlug(bracketCtx.slug))) {
      // Overwrite with the authoritative derived format (the engine branches on
      // `t.format`; the bracket type is the product's selectable driver).
      data = { ...data, format: this.engineFormatForBracketSlug(bracketCtx.slug) as TournamentFormat };
    }
    // Step 3B-5A — GSK substrate + configuration guard at the service boundary.
    if (data.format === 'group_stage_knockout') {
      const gskConfig = (data as any).gsk_config;
      if (!gskConfig || gskConfig.format !== 'group_stage_knockout') {
        throw new ConflictError('group_stage_knockout requires a valid gsk_config', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      }
      if (bracketCtx?.slug !== 'single-elimination') {
        throw new ConflictError('group_stage_knockout requires the single-elimination bracket substrate (its knockout stage is single elimination)', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      }
    }
    // Group 5B-SR — commission is derived from the organisation's authoritative
    // active subscription/plan. The client can never supply it.
    const commissionRate = await this.resolveCommissionRate(owningOrgId, data.entry_fee);
    // G11 Phase 3 — `community` is the ONLY tournament_type. The CourtZon
    // platform never owns a tournament, so `platform` no longer exists: the type
    // is derived server-side and can never be supplied or overridden by a client.
    const effectiveType = ORGANISATION_TOURNAMENT_TYPE;
    // Group 1A — authoritative currency is resolved server-side for
    // organisation tournaments (branch currency → organisation country
    // default). A client-supplied currency_code is never trusted as
    // authoritative for an org-owned tournament.
    const effectiveData = { ...data };
    {
      const resolvedCurrency = await resolveOrganisationCurrency(owningOrgId, data.branch_id);
      if (resolvedCurrency) effectiveData.currency_code = resolvedCurrency;
    }
    // Group 2 — validate + normalise structured prizes against the authoritative
    // tournament currency BEFORE persisting anything.
    const prizes = data.prizes ? this.normalisePrizes(data.prizes, effectiveData.currency_code) : [];
    // Simple sponsors — strict server-side validation (cash amount>0; in-kind
    // descriptive only): record-only, no GL/accounting in this phase.
    const sponsors = data.sponsors ? this.normaliseSponsors(data.sponsors) : [];
    // Group 3 — the allowed registration payment methods are normalised
    // (validated + deduped + deterministic order) server-side. Missing config
    // falls back to both methods (backward-compatible default) — an existing
    // flow must never become unpayable.
    effectiveData.registration_payment_methods = this.normaliseRegistrationPaymentMethods(data.registration_payment_methods);
    // Group 4 — validate + normalise the schedule configuration (registration
    // deadline before start date, daily playing window + branch operating
    // hours) BEFORE persisting anything.
    await this.normaliseSchedule(effectiveData);
    // G11.18 Phase 3 — venue handling: org-court ownership + external venue
    // validation (location data auto-captured by the map picker; map URL always
    // derived server-side; an external venue never uses an org branch).
    Object.assign(effectiveData, await this.normaliseVenueContext(effectiveData, owningOrgId));
    // Deterministic draw seed: default to creation timestamp (stable, not random).
    const drawSeed = data.draw_seed ?? Date.now();
    // Group 1 — the human-readable Tournament Rules snapshot is ALWAYS derived
    // server-side from the authoritative Bracket Type + Match Format + Rule Set
    // (explicit, or the sport's default resolution). A client-supplied `rules`
    // string is never trusted as authoritative. When no valid format/rule-set
    // can be resolved, the rules stay empty rather than inventing a value.
    const rulesSnapshot = await this.resolveRulesSnapshot(effectiveData.sport_id, effectiveData.match_format_id, effectiveData.rule_set_id, effectiveData.bracket_type_id);
    // Phase 4 Step 2B — requested competition splitting must NEVER silently fall
    // back to the legacy default. The client signals an explicit split request
    // (`generate_competitions: true`); an empty/absent competition list then
    // FAILS here (before ANY insert) instead of creating a broad default that
    // would merge groups and broaden eligibility. Legacy clients that omit the
    // flag keep the current behavior (non-empty `competitions` wins; otherwise
    // the default competition is created).
    const plannedCompetitions = Array.isArray(data.competitions) ? data.competitions : [];
    if (data.generate_competitions === true && plannedCompetitions.length === 0) {
      throw new AppError(
        'Competition splitting was requested, but no competitions could be generated for the configured eligibility',
        422,
        ErrorCodes.TOURNAMENT_COMPETITION_REQUIRED,
        { code: ErrorCodes.TOURNAMENT_COMPETITION_REQUIRED },
      );
    }
    // Phase 4 Step 4A — PRIZE → COMPETITION TARGET PRE-FLIGHT.
    // Every prize that targets a competition must do so EXPLICITLY; the target is
    // validated BEFORE any persistent write so a bad payload can never leave a
    // partial tournament. Two failure modes are closed here:
    //   * an unknown `competition_key` — never a silent fallback to the default;
    //   * a split tournament (multiple planned competitions) where a prize omits
    //     its target entirely — ambiguous, so it is rejected. The legacy single
    //     default is the ONLY case where omission is allowed.
    // Duplicate seed keys are also rejected: keys are the addressing scheme and
    // must uniquely identify exactly one planned competition.
    {
      const seedKeyList = plannedCompetitions
        .map((s) => s.key)
        .filter((k): k is string => typeof k === 'string' && k.length > 0);
      const seedKeys = new Set(seedKeyList);
      if (seedKeys.size !== seedKeyList.length) {
        throw new AppError(
          'Competition keys must be unique within a single create request',
          422,
          ErrorCodes.VALIDATION_INVALID_VALUE,
          { code: ErrorCodes.VALIDATION_INVALID_VALUE, details: { keys: seedKeyList } },
        );
      }
      for (const p of prizes) {
        if (p.competition_key != null) {
          if (!seedKeys.has(p.competition_key)) {
            throw new AppError(
              'Prize targets a competition that is not part of this tournament',
              422,
              ErrorCodes.TOURNAMENT_COMPETITION_NOT_FOUND,
              { code: ErrorCodes.TOURNAMENT_COMPETITION_NOT_FOUND, details: { competitionKey: p.competition_key } },
            );
          }
        } else if (p.competition_id == null && plannedCompetitions.length > 1) {
          throw new AppError(
            'This tournament creates multiple competition categories — select the target competition for every prize',
            422,
            ErrorCodes.TOURNAMENT_COMPETITION_REQUIRED,
            { code: ErrorCodes.TOURNAMENT_COMPETITION_REQUIRED, details: { competitions: seedKeyList } },
          );
        }
      }
    }
    // G11.18 Phase 1 — every tournament automatically receives competitions that
    // mirror its configuration (format, fee, currency, capacity, eligibility,
    // bracket). The BEFORE-INSERT triggers scope all legacy descendant writes
    // (registrations/participants/matches/prizes) to the default competition,
    // preserving current single-competition behavior.
    //
    // Phase 4 Step 2 — when the client supplies `competitions` (one per eligible
    // gender × age/level group), those are created INSTEAD of the legacy default:
    //   * each competition carries its OWN eligibility (gender, age band or
    //     level) so every group is isolated in its own draw;
    //   * NO broad default competition exists, so registrations can never
    //     silently merge different groups into one draw;
    //   * is_default stays 0 for all — with ≥1 competition, an omitted
    //     competition id at registration fails closed (competition required).
    //
    // Resolved BEFORE the transaction: this is a reference-table read
    // (sport_formats) that is not part of the atomic write set.
    const defaultFormat = effectiveData.match_format_id != null
      ? await matchResultRepository.findFormatById(effectiveData.match_format_id)
      : (effectiveData.sport_id != null ? await matchResultRepository.resolveDefaultFormatForSport(effectiveData.sport_id) : null);
    // Step 2A — a seed without an explicit competition type INHERITS the same
    // resolved default format the legacy default-competition path uses
    // (never a silent 'singles'). Explicit seeds still win.
    const resolveSeededType = (t: 'singles' | 'doubles' | 'team' | undefined): 'singles' | 'doubles' | 'team' =>
      t ?? (defaultFormat?.formatType === 'team' ? 'team' : defaultFormat?.formatType === 'doubles' ? 'doubles' : 'singles');
    // Phase 4 Step 4A — the WHOLE create (tournament + competitions + GSK stage +
    // prizes + sponsors + generated description) is ONE atomic unit. Any
    // validation or insert failure rolls EVERYTHING back, so a failed create can
    // never leave an orphaned tournament, a half-generated competition set, or
    // stray prize/sponsor rows. Side effects that must only happen once the write
    // is durable (the realtime event) run AFTER the transaction commits.
    const keyToId = new Map<string, number>();
    const keyCompetitions: Array<{ key: string; id: number; name: string }> = [];
    const id = await withTransaction(async (conn) => {
      const tid = await tournamentRepository.create({
        ...effectiveData, creator_id: creatorId, draw_seed: drawSeed, commission_rate: commissionRate,
        tournament_type: effectiveType,
        rules: rulesSnapshot ?? undefined,
      }, conn);
      let firstGeneratedCompetitionId: number | null = null;
      if (plannedCompetitions.length > 0) {
        for (const seed of plannedCompetitions) {
          const seededCompetitionId = await competitionRepository.create({
            tournament_id: tid,
            competition_type: resolveSeededType(seed.competition_type),
            name: seed.name,
            match_format_id: effectiveData.match_format_id ?? null,
            rule_set_id: effectiveData.rule_set_id ?? null,
            bracket_type_id: effectiveData.bracket_type_id ?? null,
            sport_id: effectiveData.sport_id ?? null,
            entry_fee: effectiveData.entry_fee ?? 0,
            registration_fee: effectiveData.registration_fee ?? 0,
            currency_code: effectiveData.currency_code ?? 'EGP',
            price_type: (effectiveData.price_type ?? 'FIXED') as 'FREE' | 'FIXED' | 'MEMBERS_ONLY',
            max_participants: effectiveData.max_participants ?? null,
            min_participants: effectiveData.min_participants ?? 2,
            registration_payment_methods: effectiveData.registration_payment_methods,
            waitlist_enabled: Boolean(Number(effectiveData.waitlist_enabled ?? 0)),
            age_mode: seed.age_mode ?? null,
            age_category_ids: seed.age_category_ids ?? null,
            gender_categories: seed.gender_categories ?? null,
            level_ids: seed.level_ids ?? null,
            conn,
          });
          if (seed.key) {
            keyToId.set(seed.key, seededCompetitionId);
            keyCompetitions.push({ key: seed.key, id: seededCompetitionId, name: seed.name });
          }
          if (firstGeneratedCompetitionId == null) firstGeneratedCompetitionId = seededCompetitionId;
        }
      } else {
        await competitionRepository.createDefault({
          tournament_id: tid,
          competition_type: defaultFormat?.formatType === 'team' ? 'team' : defaultFormat?.formatType === 'doubles' ? 'doubles' : 'singles',
          match_format_id: effectiveData.match_format_id ?? null,
          rule_set_id: effectiveData.rule_set_id ?? null,
          bracket_type_id: effectiveData.bracket_type_id ?? null,
          sport_id: effectiveData.sport_id ?? null,
          entry_fee: effectiveData.entry_fee ?? 0,
          registration_fee: effectiveData.registration_fee ?? 0,
          currency_code: effectiveData.currency_code ?? 'EGP',
          price_type: effectiveData.price_type ?? null,
          max_participants: effectiveData.max_participants ?? null,
          min_participants: effectiveData.min_participants ?? 2,
          registration_payment_methods: effectiveData.registration_payment_methods,
          waitlist_enabled: effectiveData.waitlist_enabled ?? false,
          age_mode: effectiveData.age_mode ?? null,
          age_category_ids: effectiveData.age_category_ids,
          gender_categories: effectiveData.gender_categories,
          level_ids: effectiveData.level_ids,
          conn,
        });
      }
      // Step 3B-5A — GSK tournaments receive their Group Stage skeleton at
      // creation (stage_order 1, round-robin, validated GSK config). NO groups or
      // matches are generated here — those stay explicit prepare/generate steps.
      if (data.format === 'group_stage_knockout' && (data as any).gsk_config) {
        // Phase 4 Step 2 — with generated competitions there is no default row, so
        // the GSK stage anchors on the FIRST generated competition instead of the
        // legacy default (multiple competitions make the omitted-id fallback fail).
        // Step 4A — resolved through the SAME connection so it sees the
        // just-created (uncommitted) competitions.
        const stageCompetitionId = firstGeneratedCompetitionId
          ?? (await competitionService.resolveRegistrationCompetition(tid, null, conn))?.id ?? null;
        if (stageCompetitionId == null) {
          throw new ConflictError('A competition context is required for GSK stage creation', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
        }
        await tournamentRepository.createStage({
          tournament_id: tid,
          competition_id: Number(stageCompetitionId),
          stage_order: 1,
          name: 'Group Stage',
          progression_format: 'round_robin',
          match_format_id: effectiveData.match_format_id,
          rule_set_id: effectiveData.rule_set_id,
          advance_count: Number((data as any).gsk_config.groupStage.qualification.topPerGroup),
          status: 'pending',
          config: (data as any).gsk_config as unknown as Record<string, unknown>,
        }, conn);
      }
      if (prizes.length > 0) {
        // Step 4A — target validation + key→id resolution + per-competition cash
        // uniqueness, all inside the transaction and against the SAME connection.
        const scopedPrizes = await this.assertPrizeCompetitions(tid, prizes, keyToId, conn);
        await tournamentRepository.replacePrizes(tid, scopedPrizes, conn);
      }
      if (sponsors.length > 0) {
        await tournamentRepository.replaceSponsors(tid, sponsors, conn);
      }
      // Phase 2 (H2) — auto-generate ONLY when the user supplied no description;
      // an explicit user description is preserved exactly.
      if (!(data.description ?? '').trim()) {
        const generated = await this.generateTournamentDescription(tid, conn);
        await tournamentRepository.update(tid, { description: generated }, conn);
      }
      return tid;
    });
    // ── Post-commit: read the durable row + emit realtime events ──
    const tournament = await tournamentRepository.findById(id);
    // Step 3B-5A — the create response must not falsely report competition
    // readiness: for GSK it carries the validated config and an explicit
    // `competition_prepared=false` (groups/knockout are generated later).
    if (data.format === 'group_stage_knockout' && (data as any).gsk_config) {
      (tournament as any).gsk_config = (data as any).gsk_config;
      (tournament as any).competition_prepared = false;
    }
    // Step 4A — expose the generated competitions (stable key → persisted id) so
    // the client can reconcile the prize targets it submitted by key.
    if (keyCompetitions.length > 0) {
      (tournament as any).competitions = keyCompetitions;
    }
    eventBusV2.emit('tournament:created', { tournamentId: id, name: data.name, format: data.format, ...this.tournamentRealtimeScope(tournament!) } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
    });
    return tournament!;
  }

  /**
   * Group 2 — validate + normalise a structured prize list against the
   * authoritative tournament currency. Rules:
   *  * prize_type must be a supported type (DTO already enforces the enum).
   *  * cash prizes REQUIRE an amount (> 0) and MUST use the authoritative
   *    tournament currency — a mismatched currency is rejected, and an omitted
   *    currency is filled with the authoritative one. Never hardcoded.
   *  * non-cash prizes must NOT carry amount or currency (both are normalised
   *    to null) — no accidental monetary/currency contamination.
   *  * placement: nullable positive int (NULL = special/non-ranked prize).
   *  * display_order is deterministic (array index) unless explicitly supplied.
   */
  private normalisePrizes(prizes: TournamentPrizeInput[], authoritativeCurrency?: string): TournamentPrizeInput[] {
    // G11.15 + R2-a — one CASH prize per ranked placement PER competition
    // (mirrors migration 185's `uk_tprize_cash_competition_placement` unique
    // index, keyed by tournament+competition+ranked placement, so the API
    // returns a meaningful validation error instead of a raw duplicate-key
    // failure). `competition_id` is used AS SUPPLIED here (null = "default"
    // bucket); the service-level `assertPrizeCompetitions` re-checks against
    // the resolved default competition once the tournament exists. Non-cash
    // prizes and non-ranked (placement NULL) cash prizes may repeat exactly as
    // before.
    const cashSeen = new Map<string, void>();
    for (const p of prizes) {
      if (p.prize_type === 'cash' && p.placement != null) {
        // Step 4A — the uniqueness bucket is the RESOLVED competition identity.
        // A generated competition may be addressed by `competition_key` before
        // its id exists, so the key is part of the bucket: two cash prizes at the
        // same placement in the SAME target still conflict here, while the same
        // placement in two DIFFERENT targets is legitimately allowed.
        const key = `${p.competition_id ?? p.competition_key ?? 'default'}:${p.placement}`;
        if (cashSeen.has(key)) {
          throw new ConflictError(`Multiple cash prizes configured for placement ${p.placement}${p.competition_id != null ? ` in competition #${p.competition_id}` : (p.competition_key != null ? ` in competition ${p.competition_key}` : '')}`, ErrorCodes.TOURNAMENT_INVALID_PRIZE);
        }
        cashSeen.set(key, undefined);
      }
    }
    return prizes.map((p, i) => {
      const prizeType = p.prize_type as TournamentPrizeType;
      // Step 4A — carry the stable competition key through normalisation so
      // `assertPrizeCompetitions` can resolve it to the persisted id (the key is
      // never written to the DB; only `competition_id` is).
      const competitionKey = p.competition_key ?? null;
      if (prizeType === 'cash') {
        const amount = p.amount;
        if (amount == null || amount <= 0) {
          throw new ConflictError('Cash prize requires a positive amount', ErrorCodes.TOURNAMENT_INVALID_PRIZE);
        }
        if (p.currency_code != null && authoritativeCurrency != null && p.currency_code !== authoritativeCurrency) {
          throw new ConflictError(
            `Cash prize currency ${p.currency_code} does not match the tournament currency ${authoritativeCurrency}`,
            ErrorCodes.TOURNAMENT_INVALID_PRIZE,
          );
        }
        return {
          placement: p.placement ?? null,
          competition_id: p.competition_id != null ? Number(p.competition_id) : null,
          competition_key: competitionKey,
          prize_type: prizeType,
          description: p.description ?? null,
          amount,
          currency_code: authoritativeCurrency ?? p.currency_code ?? null,
          display_order: p.display_order ?? i,
        };
      }
      return {
        placement: p.placement ?? null,
        competition_id: p.competition_id != null ? Number(p.competition_id) : null,
        competition_key: competitionKey,
        prize_type: prizeType,
        description: p.description ?? null,
        amount: null,
        currency_code: null,
        display_order: p.display_order ?? i,
      };
    });
  }

  /**
   * R2-a + Step 4A — competition-scoped prize validation, run once the tournament
   * id exists (right before the prize rows are persisted).
   *   * a `competition_key` (Step 4A) is resolved through `competitionKeyToId`
   *     (built while the generated competitions were created in the SAME
   *     transaction); an unknown key is a fail-closed 422 — never a silent
   *     fallback to the default;
   *   * an explicitly supplied `competition_id` MUST belong to this tournament
   *     (fail-closed 422, never a raw FK/database error);
   *   * an OMITTED target resolves to the tournament's DEFAULT competition
   *     (legacy behavior preserved) when one exists; with exactly one
   *     (non-default) competition it resolves to that single unambiguous row;
   *     with MULTIPLE competitions and no default it is rejected (422) — never a
   *     silent pick;
   *   * one cash prize per ranked placement per EFFECTIVE competition — mirrors
   *     `uk_tprize_cash_competition_placement` exactly.
   * Returns the prize set with each resolvable target written as an explicit
   * `competition_id` (the stable key is not persisted). Prizes that legitimately
   * fall back to the legacy default keep the omitted column so the DB trigger
   * assigns the same default.
   */
  private async assertPrizeCompetitions(
    tournamentId: number,
    prizes: TournamentPrizeInput[],
    competitionKeyToId?: Map<string, number>,
    conn?: PoolConnection,
  ): Promise<TournamentPrizeInput[]> {
    if (prizes.length === 0) return prizes;
    const defaultComp = await competitionRepository.findDefaultByTournament(tournamentId, conn);
    const defaultId = defaultComp?.id != null ? Number(defaultComp.id) : null;
    // Loaded lazily — only needed when a prize omits its target and there is no
    // default competition to fall back to.
    let allCompetitions: Awaited<ReturnType<typeof competitionRepository.findByTournament>> | null = null;
    const loadCompetitions = async () => {
      if (allCompetitions == null) allCompetitions = await competitionRepository.findByTournament(tournamentId, conn);
      return allCompetitions;
    };
    const cashSeen = new Map<string, boolean>();
    const resolved: TournamentPrizeInput[] = [];
    for (const p of prizes) {
      let effectiveCompId = defaultId;
      // Whether the resolved target must be written EXPLICITLY (no default row
      // exists for the trigger to fill in).
      let writeExplicit = false;
      if (p.competition_key != null) {
        const mapped = competitionKeyToId?.get(p.competition_key);
        if (mapped == null) {
          throw new AppError(
            'Prize targets a competition that is not part of this tournament',
            422,
            ErrorCodes.TOURNAMENT_COMPETITION_NOT_FOUND,
            { code: ErrorCodes.TOURNAMENT_COMPETITION_NOT_FOUND, details: { competitionKey: p.competition_key } },
          );
        }
        effectiveCompId = mapped;
        writeExplicit = true;
      } else if (p.competition_id != null) {
        const competition = await competitionRepository.findById(Number(p.competition_id), conn);
        if (!competition || Number(competition.tournament_id) !== Number(tournamentId)) {
          throw new AppError(
            'Competition does not belong to this tournament',
            422,
            ErrorCodes.TOURNAMENT_COMPETITION_NOT_FOUND,
            { code: ErrorCodes.TOURNAMENT_COMPETITION_NOT_FOUND, details: { competitionId: Number(p.competition_id) } },
          );
        }
        effectiveCompId = Number(competition.id) ?? effectiveCompId;
        // Explicitly supplied ids are already written verbatim by replacePrizes.
      } else if (defaultId == null) {
        const competitions = await loadCompetitions();
        if (competitions.length === 1) {
          effectiveCompId = Number(competitions[0].id);
          // No default row exists — the trigger has nothing to fill, so write the
          // single unambiguous competition explicitly.
          writeExplicit = true;
        } else if (competitions.length > 1) {
          throw new AppError(
            'This tournament creates multiple competition categories — select the target competition for every prize',
            422,
            ErrorCodes.TOURNAMENT_COMPETITION_REQUIRED,
            { code: ErrorCodes.TOURNAMENT_COMPETITION_REQUIRED, details: { competitions: competitions.map((c) => Number(c.id)) } },
          );
        }
      }
      if (p.prize_type === 'cash' && p.placement != null) {
        const key = `${effectiveCompId ?? 'default'}:${p.placement}`;
        if (cashSeen.has(key)) {
          throw new ConflictError(
            `Multiple cash prizes configured for placement ${p.placement}${effectiveCompId != null ? ` in competition #${effectiveCompId}` : ''}`,
            ErrorCodes.TOURNAMENT_INVALID_PRIZE,
          );
        }
        cashSeen.set(key, true);
      }
      resolved.push(
        writeExplicit && effectiveCompId != null
          ? { ...p, competition_id: effectiveCompId }
          : p,
      );
    }
    return resolved;
  }

  /**
   * Simple tournament-level sponsor normalisation — strict, SERVER-authoritative
   * (never only the frontend):
   *  * name must be non-empty (trimmed).
   *  * CASH ⇒ amount is REQUIRED and > 0; description optional.
   *  * IN-KIND ⇒ amount MUST be absent (rejected, never silently dropped) and
   *    description REQUIRED (descriptive only — no monetary value is stored).
   *  * display_order is deterministic (array index) unless explicitly supplied.
   */
  private normaliseSponsors(sponsors: TournamentSponsorInput[]): TournamentSponsorInput[] {
    return sponsors.map((s, i) => {
      const name = String(s.name ?? '').trim();
      if (!name) {
        throw new ConflictError('Sponsor name is required', ErrorCodes.TOURNAMENT_INVALID_SPONSOR);
      }
      const type = s.support_type as SponsorSupportType;
      if (type === 'cash') {
        const amount = Number(s.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new ConflictError('Cash sponsor requires a positive amount', ErrorCodes.TOURNAMENT_INVALID_SPONSOR);
        }
        return {
          name,
          support_type: 'cash',
          amount,
          description: s.description ?? null,
          display_order: s.display_order ?? i,
        };
      }
      if (s.amount != null) {
        throw new ConflictError('In-kind sponsor must not carry an amount', ErrorCodes.TOURNAMENT_INVALID_SPONSOR);
      }
      const description = String(s.description ?? '').trim();
      if (!description) {
        throw new ConflictError('In-kind sponsor requires a description', ErrorCodes.TOURNAMENT_INVALID_SPONSOR);
      }
      return {
        name,
        support_type: 'inkind',
        amount: null,
        description,
        display_order: s.display_order ?? i,
      };
    });
  }

  /**
   * Phase 2 — deterministic description regeneration from CURRENT structured
   * data (H2). Reads through `getById` so eligibility arrays + payment methods
   * are normalized; the Rules snapshot (`tournaments.rules`) is untouched.
   * Never assigns monetary value to IN-KIND prizes/sponsors and never includes
   * cash amounts (keeps the composed text safe for public detail pages).
   */
  private async generateTournamentDescription(id: number, conn?: PoolConnection): Promise<string> {
    const t = await this.getById(id, conn);
    const prizes = await tournamentRepository.findPrizesByTournament(id, conn);
    const sponsors = await tournamentRepository.findSponsorsByTournament(id, conn);
    const input = await this.buildDescriptionInput(t, prizes, sponsors);
    return composeTournamentDescription(input);
  }

  /** Resolve display labels for the composer from authoritative reference tables. */
  private async buildDescriptionInput(
    t: Tournament,
    prizes: TournamentPrize[],
    sponsors: TournamentSponsor[],
  ) {
    const sport = t.sport_id ? await tournamentDescriptionDataRepository.findSport(t.sport_id) : null;
    const bracket = t.bracket_type_id ? await tournamentDescriptionDataRepository.findBracketType(t.bracket_type_id) : null;
    const fmt = t.match_format_id ? await tournamentDescriptionDataRepository.findMatchFormat(t.match_format_id) : null;
    const branch = t.branch_id ? await tournamentDescriptionDataRepository.findBranch(t.branch_id) : null;

    const ageLabel = t.age_category_ids?.length
      ? resolveAgeCategories(t.age_category_ids as number[]).map((c) => c.label_en).join(', ') || null
      : null;

    const levelLabel = t.level_ids?.length
      ? await tournamentDescriptionDataRepository.findPlayerLevelLabel(t.level_ids as number[])
      : null;

    return {
      name: t.name,
      sport: sport?.name ?? null,
      bracketType: bracket?.name ?? null,
      format: t.format ?? null,
      matchFormat: fmt?.name ?? null,
      matchFormatType: fmt?.format_type ?? null,
      gender: t.gender_categories ?? null,
      ageLabel: typeof ageLabel === 'string' ? ageLabel : null,
      levelLabel: typeof levelLabel === 'string' ? levelLabel : null,
      category: t.category ?? null,
      season: t.season ?? null,
      startDate: t.start_date ?? null,
      endDate: t.end_date ?? null,
      venueName: branch?.name ?? null,
      entryFee: t.entry_fee != null ? Number(t.entry_fee) : null,
      isFree: !t.entry_fee || Number(t.entry_fee) === 0,
      currency: t.currency_code ?? null,
      minParticipants: t.min_participants != null ? Number(t.min_participants) : null,
      maxParticipants: t.max_participants != null ? Number(t.max_participants) : null,
      maxTeams: t.max_teams != null ? Number(t.max_teams) : null,
      prizes: (prizes ?? []).map((p) => ({ placement: p.placement ?? null, type: p.prize_type, description: p.description ?? null })),
      sponsors: (sponsors ?? []).map((s) => ({ name: s.name, type: s.support_type, description: s.description ?? null })),
    };
  }

  /**
   * Group 3 — validate + normalise the Tournament registration payment-method
   * allowlist. Rules:
   *   * each method must be one of {cash, card} — anything else (wallet,
   *     bank_transfer, e-wallet, unknown strings) is rejected server-side.
   *   * the list must not be empty (a Tournament cannot be unpayable).
   *   * duplicates are collapsed and order is normalised deterministically
   *     (cash before card), regardless of the storage format.
   *   * undefined/null → backward-compatible default ['cash','card'].
   */
  private normaliseRegistrationPaymentMethods(methods?: string[] | string | null): string[] {
    if (methods == null) return [...DEFAULT_REGISTRATION_PAYMENT_METHODS];
    let arr: unknown[] = Array.isArray(methods) ? methods : [];
    if (typeof methods === 'string' && methods.trim()) {
      try {
        const parsed = JSON.parse(methods);
        if (Array.isArray(parsed)) arr = parsed;
      } catch {
        arr = [methods.trim()];
      }
    }
    if (!Array.isArray(arr) || arr.length === 0) {
      throw new ConflictError(
        'At least one registration payment method is required (cash and/or card)',
        ErrorCodes.TOURNAMENT_INVALID_PAYMENT_METHOD,
      );
    }
    const selected = new Set<string>();
    for (const m of arr) {
      const s = String(m).trim().toLowerCase();
      if (s !== 'cash' && s !== 'card') {
        throw new ConflictError(
          `Unsupported registration payment method "${m}" — only cash and card are accepted`,
          ErrorCodes.TOURNAMENT_INVALID_PAYMENT_METHOD,
        );
      }
      selected.add(s);
    }
    return REGISTRATION_PAYMENT_METHODS_ORDER.filter((m) => selected.has(m));
  }

  /**
   * Group 3 — read the persisted allowlist (JSON string, array or legacy NULL)
   * into a normalised array. Invalid persisted payloads fail safe to the
   * backward-compatible default rather than making the Tournament unpayable.
   */
  private readRegistrationPaymentMethods(raw?: string | string[] | null): string[] {
    if (Array.isArray(raw)) return this.normaliseRegistrationPaymentMethods(raw);
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return this.normaliseRegistrationPaymentMethods(parsed);
      } catch {
        // fall through to default
      }
    }
    return [...DEFAULT_REGISTRATION_PAYMENT_METHODS];
  }

  /**
   * Group 3 — the EFFECTIVE registration payment methods a player may use:
   *
   *   configured allowlist
   *     ∩ global/system-supported methods (isPaymentMethodAllowedInContext —
   *       the shared CourtZon payment policy; card+cash active, wallet banned)
   *     ∩ organisation-supported methods (the org's active
   *       payment_gateway_config rows) when the Tournament is org-owned
   *
   * A Tournament configuration can NEVER activate a method the global policy
   * (or the org) does not support. Empty org config = no org-level restriction.
   */
  async resolveEffectiveRegistrationPaymentMethods(tournament: Pick<Tournament, 'organisation_id'> & { registration_payment_methods?: string[] | string | null }): Promise<string[]> {
    const configured = this.readRegistrationPaymentMethods(tournament.registration_payment_methods);
    // Global policy — the shared single source of truth for active methods.
    const globallyAllowed = configured.filter((m) => isPaymentMethodAllowedInContext(m, 'checkout'));
    if (globallyAllowed.length === 0) return [];
    if (tournament.organisation_id == null) return globallyAllowed;
    // Org policy — reuse the organisation's OWN payment configuration (the
    // existing payment_gateway_config allowlist). Defensive: a lookup failure
    // (or a test double without the method) falls back to the global policy.
    try {
      const orgSlugs = await tournamentRepository.getOrgActivePaymentMethodSlugs(tournament.organisation_id);
      if (orgSlugs.length === 0) return globallyAllowed;
      return globallyAllowed.filter((m) => orgSlugs.includes(m));
    } catch {
      return globallyAllowed;
    }
  }

  /**
   * G11.18 Phase 3 — server-authoritative venue normalization for create/update.
   *   ORGANISATION_COURTS: cross-org branch/resources fail closed; external
   *                        venue fields are never persisted.
   *   EXTERNAL_VENUE:      validated location data (auto-captured by the map
   *                        picker); maps_url is derived server-side only.
   */
  private async normaliseVenueContext(
    data: Partial<Tournament>,
    owningOrgId: number | null,
    current?: Tournament,
  ): Promise<Partial<Tournament>> {
    const mode = data.venue_type ?? current?.venue_type ?? 'ORGANISATION_COURTS';
    if (mode === 'EXTERNAL_VENUE') {
      competitionService.validateExternalVenue({
        venueName: data.venue_name,
        address: data.venue_address,
        city: data.venue_city,
        country: data.venue_country,
        latitude: data.latitude,
        longitude: data.longitude,
        placeId: data.place_id,
        venueContact: data.venue_contact,
      });
      return {
        ...data,
        venue_type: 'EXTERNAL_VENUE',
        maps_url: competitionService.mapsUrlFrom(data.latitude ?? null, data.longitude ?? null),
        branch_id: undefined,
      };
    }
    // ORGANISATION_COURTS (default) — strip any external venue data.
    const stripped: Partial<Tournament> = {
      ...data,
      venue_type: 'ORGANISATION_COURTS',
      venue_name: null, venue_address: null, venue_city: null, venue_country: null,
      latitude: null, longitude: null, place_id: null, venue_contact: null, maps_url: null,
    };
    if (stripped.branch_id != null && owningOrgId != null) {
      const branch = await branchRepository.findById(Number(stripped.branch_id)).catch(() => null);
      // Fail closed ONLY on a PROVEN cross-organisation mismatch. A branch without
      // an organisation (legacy/unit row) is not treated as belonging elsewhere.
      if (branch != null && branch.organisation_id != null && Number(branch.organisation_id) !== Number(owningOrgId)) {
        throw new ForbiddenError(
          'Selected branch does not belong to the tournament organisation',
          ErrorCodes.TOURNAMENT_COURT_NOT_ELIGIBLE,
        );
      }
    }
    return stripped;
  }

  /**
   * Group 4 — validate + normalise the Tournament schedule configuration.
   * Rules (server-side, the ONLY source of truth — frontend validation alone is
   * insufficient):
   *   * registration_deadline (`registration_closes`) must be BEFORE the
   *     tournament start date (a deadline on/after the start is rejected).
   *   * the daily playing window is either fully configured or absent (both or
   *     neither); when configured, start < end.
   *   * when the Tournament has a venue branch, the daily window must fall
   *     INSIDE the branch's operating hours (opening_time .. closing_time) —
   *     reusing the existing branch schedule model, never a second mechanism.
   * Uses the effective (merged) configuration so partial updates validate
   * against the resulting row, not just the delta.
   */
  private async normaliseSchedule(data: Partial<Tournament>, current?: Tournament): Promise<Partial<Tournament>> {
    // API callers commonly send ISO-8601 timestamps (e.g. `2026-12-31T23:59:59Z`).
    // MySQL DATETIME columns reject the `T`/`Z` suffix, so normalise to the
    // canonical `YYYY-MM-DD HH:MM:SS` UTC form before validation and persistence.
    const normaliseDateTime = (value: string | undefined | null): string | undefined | null => {
      if (value == null) return value;
      const raw = String(value).trim();
      if (!raw) return value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
      if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw)) return raw.replace('T', ' ');
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        throw new ConflictError('Invalid date/time format', ErrorCodes.TOURNAMENT_INVALID_SCHEDULE);
      }
      return parsed.toISOString().slice(0, 19).replace('T', ' ');
    };
    if (data.registration_opens !== undefined) {
      data.registration_opens = normaliseDateTime(data.registration_opens) as any;
    }
    if (data.registration_closes !== undefined) {
      data.registration_closes = normaliseDateTime(data.registration_closes) as any;
    }
    const dateOnly = (value: unknown): string => {
      if (value instanceof Date) return value.toISOString().slice(0, 10);
      const raw = String(value ?? '').trim();
      const isoDate = raw.match(/^(\d{4}-\d{2}-\d{2})/);
      if (isoDate) return isoDate[1];
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
      return raw.slice(0, 10);
    };
    if (data.start_date !== undefined) data.start_date = dateOnly(data.start_date) as any;
    if (data.end_date !== undefined) data.end_date = dateOnly(data.end_date) as any;
    const effective = {
      start_date: data.start_date ?? current?.start_date,
      registration_closes: data.registration_closes ?? current?.registration_closes,
      branch_id: data.branch_id ?? current?.branch_id,
      daily_start_time: data.daily_start_time ?? current?.daily_start_time,
      daily_end_time: data.daily_end_time ?? current?.daily_end_time,
    };

    // ── Registration deadline must precede the tournament start date ──
    if (effective.registration_closes != null && effective.start_date != null) {
      const rawCloses: unknown = effective.registration_closes;
      const closes = rawCloses instanceof Date ? rawCloses : new Date(String(rawCloses));
      const start = new Date(`${dateOnly(effective.start_date)}T00:00:00`);
      if (Number.isNaN(closes.getTime()) || Number.isNaN(start.getTime())) {
        throw new ConflictError('Invalid registration deadline or start date', ErrorCodes.TOURNAMENT_INVALID_SCHEDULE);
      }
      if (closes.getTime() >= start.getTime()) {
        throw new ConflictError(
          'Registration deadline must be before the tournament start date',
          ErrorCodes.TOURNAMENT_INVALID_SCHEDULE,
        );
      }
    }

    // ── Daily playing window: both or neither, start < end ──
    const start = effective.daily_start_time ?? null;
    const end = effective.daily_end_time ?? null;
    if ((start == null) !== (end == null)) {
      throw new ConflictError(
        'Daily playing window must configure both a start time and an end time',
        ErrorCodes.TOURNAMENT_INVALID_SCHEDULE,
      );
    }
    if (start != null && end != null) {
      if (start >= end) {
        throw new ConflictError(
          'Daily playing window start time must be before the end time',
          ErrorCodes.TOURNAMENT_INVALID_SCHEDULE,
        );
      }
      // ── Window must fit inside the branch operating hours when a venue exists ──
      if (effective.branch_id != null) {
        await this.assertDailyWindowWithinBranchHours(effective.branch_id, start, end);
      }
    }

    return data;
  }

  /** Group 4 — validate the daily window against the venue branch's operating hours. */
  private async assertDailyWindowWithinBranchHours(branchId: number, start: string, end: string): Promise<void> {
    let branch: { opening_time?: string | null; closing_time?: string | null } | null = null;
    try {
      branch = await branchRepository.findById(branchId);
    } catch {
      branch = null;
    }
    if (!branch) return; // branch gone/missing → no schedule to validate against
    const open = branch.opening_time ?? null;
    const close = branch.closing_time ?? null;
    if (open == null || close == null) return; // no operating hours configured
    // Minute-of-day comparison; a window/close at 00:00 is the NEXT day's end.
    const toMin = (t: string): number => {
      const [h, m] = t.split(':').map(Number);
      return (h ?? 0) * 60 + (m ?? 0);
    };
    const startMin = toMin(start);
    const endMin = toMin(end) === 0 ? 1440 : toMin(end);
    const openMin = toMin(open);
    const closeMin = toMin(close) === 0 ? 1440 : toMin(close);
    let within: boolean;
    if (openMin < closeMin) {
      // Normal hours (e.g. 08:00–22:00): window must sit inside.
      within = startMin >= openMin && endMin <= closeMin;
    } else {
      // Overnight hours (e.g. 13:00–01:00): open..24:00 OR 00:00..close.
      within = startMin >= openMin || endMin <= closeMin;
    }
    if (!within) {
      throw new ConflictError(
        `Daily playing window ${start}–${end} is outside the venue operating hours ${open}–${close}`,
        ErrorCodes.TOURNAMENT_INVALID_SCHEDULE,
      );
    }
  }

  /**
   * Group 4 — build the venue object for the authoritative detail shape from
   * the branch columns resolved by `findByIdDetailed`. `mapsUrl` is built ONLY
   * from real branch data (lat/lng preferred, else the text address) and is
   * null when neither exists — coordinates/addresses are never invented.
   */
  private buildVenue(row: any): TournamentVenue | null {
    const mode = row?.venue_type ?? 'ORGANISATION_COURTS';
    // G11.18 Phase 3 — EXTERNAL_VENUE: informational location data captured by
    // the map picker (branches never used; maps_url derived server-side).
    if (mode === 'EXTERNAL_VENUE') {
      const extLat = row.latitude != null ? Number(row.latitude) : null;
      const extLng = row.longitude != null ? Number(row.longitude) : null;
      return {
        venueMode: 'EXTERNAL_VENUE',
        branchId: null,
        name: row.venue_name ?? 'External Venue',
        addressLine1: row.venue_address ?? null,
        city: row.venue_city ?? null,
        country: row.venue_country ?? null,
        latitude: extLat,
        longitude: extLng,
        placeId: row.place_id ?? null,
        venueContact: row.venue_contact ?? null,
        mapsUrl: row.maps_url ?? (extLat != null && extLng != null
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${extLat},${extLng}`)}`
          : null),
      };
    }
    const branchId = Number(row?.branch_id);
    if (!branchId || row?.branch_name == null) return null;
    const lat = row.branch_latitude != null ? Number(row.branch_latitude) : null;
    const lng = row.branch_longitude != null ? Number(row.branch_longitude) : null;
    const addressLine1 = row.branch_address_line1 ?? null;
    const city = row.branch_city ?? null;
    let mapsUrl: string | null = null;
    if (lat != null && lng != null && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
    } else {
      const query = [addressLine1, city].filter(Boolean).join(', ').trim();
      if (query) mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    }
    return {
      venueMode: 'ORGANISATION_COURTS',
      branchId,
      name: row.branch_name,
      addressLine1,
      addressLine2: row.branch_address_line2 ?? null,
      city,
      state: row.branch_state ?? null,
      postalCode: row.branch_postal_code ?? null,
      countryId: row.branch_country_id != null ? Number(row.branch_country_id) : null,
      latitude: lat,
      longitude: lng,
      timezone: row.branch_timezone ?? null,
      openingTime: row.branch_opening_time ?? null,
      closingTime: row.branch_closing_time ?? null,
      mapsUrl,
    };
  }

  /**
   * Group 4 — notify players whose PRIMARY sport equals the tournament sport OR
   * who listed that sport in their interests. Reuses the SHARED Notifications
   * capability by emitting the `tournament:registration-open` domain event per
   * audience member (the notification engine maps it to the template + dispatch
   * + channel preferences). Deduplication is enforced by the notification
   * engine (per user/event/entity) so repeated publish/update events never
   * produce duplicate notifications. Sport-dynamic — never hardcoded.
   */
  private async emitRegistrationOpenNotifications(t: Tournament): Promise<void> {
    if (t.sport_id == null || t.id == null) return;
    // Group 7-C — visibility: private/unlisted tournaments never emit discovery
    // notifications (tenant/public isolation preserved).
    if (Number(t.is_public ?? 1) !== 1) return;
    let userIds: number[] = [];
    try {
      // Sport → age (YEAR-only) → gender → branch (when set). LEVEL excluded.
      userIds = await tournamentRepository.findEligibleDiscoveryAudience(t);
    } catch (err) {
      // Notification emission is non-fatal; tournament lifecycle already persisted.
      console.error('emitRegistrationOpenNotifications audience resolution failed', err);
      return;
    }
    // Additive eligibility context for traceability (never sensitive player data).
    const eligibilityContext = (() => {
      const eligibility = normalizeEligibility(t);
      return {
        ageMode: eligibility.ageMode,
        ageCategoryIds: eligibility.ageCategoryIds,
        genderCategories: eligibility.genderCategories,
        branchId: t.branch_id ?? null,
      };
    })();
    for (const userId of userIds) {
      eventBusV2.emit('tournament:registration-open', {
        tournamentId: t.id,
        userId,
        name: t.name,
        ...this.tournamentRealtimeScope(t),
        ...eligibilityContext,
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
      });
    }
  }

  private tournamentRealtimeScope(t: Tournament, participantIds: ReadonlyArray<number | null | undefined> = []): Record<string, unknown> {
    return {
      organisationId: t.organisation_id ?? null,
      branchId: t.branch_id ?? null,
      creatorId: t.creator_id,
      participantUserIds: participantIds
        .filter((id): id is number => id != null)
        .filter((id, index, all) => all.indexOf(id) === index),
    };
  }

  /**
   * G8-C — deterministic bracket-type slug → competition format mapping.
   * Consumes the SINGLE `BRACKET_SLUG_TO_FORMAT` map (the only slug→format
   * identity). Unknown slugs keep the legacy `knockout` fallback for backward
   * compatibility (create/update never reach them — `assertBracketTypeAvailable`
   * rejects unsupported slugs earlier). GSK is composite and has no slug.
   */
  private engineFormatForBracketSlug(slug: string): TournamentFormat {
    return BRACKET_SLUG_TO_FORMAT[slug as keyof typeof BRACKET_SLUG_TO_FORMAT] ?? 'knockout';
  }

  /**
   * Group 5B-SR — the selected bracket type must exist, be active, and be
   * engine-supported. Prevents a config-visible-but-deferred type from
   * generating an invalid tournament.
   */
  private async assertBracketTypeAvailable(bracketTypeId: number | undefined): Promise<void> {
    if (bracketTypeId == null) {
      throw new ConflictError('A bracket type is required', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    const bt = await tournamentRepository.findBracketTypeById(bracketTypeId);
    if (!bt) throw new ConflictError('Bracket type not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    if (!Number(bt.is_active)) {
      throw new ConflictError(`Bracket type "${bt.name}" is inactive and cannot be used for new tournaments`, ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    if (!(ENGINE_SUPPORTED_BRACKET_SLUGS as readonly string[]).includes(bt.slug)) {
      throw new ConflictError(
        `Bracket type "${bt.name}" is configuration-visible but its engine is not yet supported (deferred capability)`,
        ErrorCodes.TOURNAMENT_INVALID_FORMAT,
      );
    }
  }

  /**
   * Group 5B-SR — resolve the tournament commission rate from the
   * organisation's active subscription/plan. When no subscription rate is
   * configured the tournament is created with 0 (historical snapshot stays 0).
   *
   * G11 Phase 3 — there is no org-less branch any more: `create()` already
   * rejected a missing `organisation_id` with TOURNAMENT_ORGANISATION_REQUIRED,
   * so a commission is ALWAYS derived from a real organisation.
   */
  private async resolveCommissionRate(organisationId: number, _entryFee?: number): Promise<number> {
    const rate = await getCommissionRate(organisationId, 'tournament');
    return rate?.rate ?? 0;
  }

  async list(filters: {
    page?: number; limit?: number; search?: string; status?: string; format?: string; category?: string; sport_id?: number;
    /** G11.14 — optional tenant scope for the platform list (never weakens admin). */
    organisationId?: number;
  }) {
    return tournamentRepository.list(filters);
  }

  // ── G11.16 — Public / anonymous tournament discovery (NON-FINANCIAL) ───────
  // Read-only surface for is_public=1 tournaments. No auth, no money. Projects
  // ONLY safe discovery fields; private tournaments behave as not-found.

  async listPublic(): Promise<Array<Record<string, unknown>>> {
    return tournamentRepository.listPublic();
  }

  /** Safe public detail — private/non-discoverable tournaments are indistinguishable from 404. */
  async getPublicTournament(id: number): Promise<Record<string, unknown>> {
    const t = await tournamentRepository.findById(id);
    const isDiscoverable = t != null
      && t.deleted_at == null
      && Number(t.is_public ?? 1) === 1
      && !['draft', 'cancelled', 'archived'].includes(String(t.status));
    if (!isDiscoverable) {
      throw new NotFoundError('Tournament', ErrorCodes.TOURNAMENT_NOT_FOUND);
    }
    const detail = (await tournamentRepository.findByIdDetailed(id)) ?? t;
    const d: Record<string, unknown> = {
      id: detail.id,
      public_id: detail.public_id,
      name: detail.name,
      code: detail.code,
      description: detail.description,
      format: detail.format,
      tournament_type: detail.tournament_type,
      category: detail.category,
      season: detail.season,
      status: detail.status,
      is_public: 1,
      sport: detail.sport_id != null ? { id: detail.sport_id, name: detail.sport_name ?? null, icon: detail.sport_icon ?? null } : null,
      bracket_type: detail.bracket_type_name ?? null,
      organisation: detail.organisation_name ?? null,
      venue: this.buildVenue(detail),
      start_date: detail.start_date,
      end_date: detail.end_date,
      daily_start_time: detail.daily_start_time,
      daily_end_time: detail.daily_end_time,
      registration_opens: detail.registration_opens,
      registration_closes: detail.registration_closes,
      max_participants: detail.max_participants,
      min_participants: detail.min_participants,
      max_teams: detail.max_teams,
    };

    // Public bracket + standings ONLY when legitimately available (never forced).
    const matches = await tournamentRepository.findMatchesDetailed(id);
    if (matches && matches.length) {
      d.bracket = matches.map((m) => ({
        round: m.round,
        round_name: m.round_name ?? null,
        match_number: m.match_number,
        bracket_position: m.bracket_position ?? null,
        // Step 4D — additive GSK discriminator: which stage/group a match belongs
        // to. `group_id` distinguishes GROUP-STAGE matches from KNOCKOUT matches
        // (knockout rows have no group); `stage_id` identifies the stage. These
        // are competition identifiers, never user/private identity.
        stage_id: m.stage_id ?? null,
        group_id: m.group_id ?? null,
        participant1_name: m.participant1_name ?? null,
        participant2_name: m.participant2_name ?? null,
        status: m.status,
        progression_state: m.progression_state ?? null,
        score_summary: m.score_summary ?? null,
        start_time: m.start_time ?? null,
      }));
    }
    const standings = await tournamentRepository.getStandings(id);
    if (standings && standings.length) {
      d.standings = standings.map((s) => ({
        rank_position: s.rank_position,
        // Step 4D — additive: the group a standing row belongs to (GSK group
        // stage). NULL for non-grouped standings (round-robin / knockout).
        group_id: (s as any).group_id ?? null,
        player_name: (s as any).player_name ?? null,
        points: s.points,
        wins: s.wins,
        losses: s.losses,
        draws: s.draws,
        games_won: s.games_won,
        games_lost: s.games_lost,
        sets_won: s.sets_won,
        sets_lost: s.sets_lost,
      }));
    }

    // Step 4D — Public GSK read-model (additive + optional; non-GSK behaviour is
    // untouched). A group stage match/standing is meaningless without its group
    // label, so expose the MINIMUM public group representation.
    const groups = await tournamentRepository.findGroups(id);
    if (groups && groups.length) {
      d.groups = groups.map((g) => ({ id: g.id ?? null, name: g.name ?? null }));
    }
    // Stage progression + a public-safe GSK configuration subset, so the public
    // view can identify the knockout stage and show the qualification rule
    // WITHOUT inference. Organizer-only seeding/bye/play-in flags are excluded.
    const stages = await tournamentRepository.findStages(id);
    if (stages && stages.length) {
      d.stages = stages.map((s) => ({
        id: s.id ?? null,
        name: s.name ?? null,
        stage_order: s.stage_order ?? null,
        progression_format: s.progression_format ?? null,
        config: this.buildPublicStageConfig(s.config),
      }));
    }
    return d;
  }

  /**
   * Step 4D — public-safe projection of a persisted stage config.
   *
   * Whitelists ONLY the competition fields the public GSK view needs
   * (groupCount, participantsPerGroup, the qualification rule and the knockout
   * starting round). Organizer-only configuration (seeding strategy, bye /
   * play-in flags, same-group-rematch prevention, rule-set internals) is NEVER
   * exposed. Returns `null` when the stage carries no public configuration.
   */
  private buildPublicStageConfig(config: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
    if (!config || typeof config !== 'object') return null;
    const out: Record<string, unknown> = {};
    const gs = (config as any).groupStage;
    if (gs && typeof gs === 'object') {
      const safeGs: Record<string, unknown> = {};
      if (typeof gs.groupCount === 'number') safeGs.groupCount = gs.groupCount;
      if (typeof gs.participantsPerGroup === 'number') safeGs.participantsPerGroup = gs.participantsPerGroup;
      const q = gs.qualification;
      if (q && typeof q === 'object') {
        const safeQ: Record<string, unknown> = {};
        if (typeof q.topPerGroup === 'number') safeQ.topPerGroup = q.topPerGroup;
        if (typeof q.bestThirdPlaces === 'number') safeQ.bestThirdPlaces = q.bestThirdPlaces;
        if (typeof q.ordering === 'string') safeQ.ordering = q.ordering;
        if (Object.keys(safeQ).length) safeGs.qualification = safeQ;
      }
      if (Object.keys(safeGs).length) out.groupStage = safeGs;
    }
    const ko = (config as any).knockout;
    if (ko && typeof ko === 'object' && typeof ko.startingRound === 'string') {
      out.knockout = { startingRound: ko.startingRound };
    }
    return Object.keys(out).length ? out : null;
  }

  async getById(id: number, conn?: PoolConnection): Promise<Tournament> {
    const t = await tournamentRepository.findById(id, conn);
    if (!t) throw new NotFoundError('Tournament', ErrorCodes.TOURNAMENT_NOT_FOUND);
    // Group 3 — the persisted JSON allowlist is exposed as a normalised array
    // (legacy NULL rows → backward-compatible default both methods).
    (t as any).registration_payment_methods = this.readRegistrationPaymentMethods((t as any).registration_payment_methods);
    // Group 7-A — structured eligibility always exposed as normalized domain
    // arrays; legacy rows resolve to Open Age / No restriction / Open level.
    this.attachEligibility(t as any);
    return t;
  }

  /** Management detail — the shared Admin/Org display shape (sport_name, organisation_name, max_players, type, …). */
  async getByIdDetailed(id: number) {
    const t = await tournamentRepository.findByIdDetailed(id);
    if (!t) throw new NotFoundError('Tournament', ErrorCodes.TOURNAMENT_NOT_FOUND);
    // Group 2 — attach structured prizes (authoritative when present; the
    // frontend falls back to legacy prize_description when the array is empty).
    t.prizes = await tournamentRepository.findPrizesByTournament(id);
    // Simple sponsors — attached on the authoritative detail shape (read-only;
    // record-only, no financial posting in this phase).
    t.sponsors = await tournamentRepository.findSponsorsByTournament(id);
    // Group 3 — expose the normalised configured allowlist AND the effective
    // methods (config ∩ global policy ∩ org policy) to the player/management
    // surfaces. Wallet can never appear (global policy excludes it).
    const configured = this.readRegistrationPaymentMethods((t as any).registration_payment_methods);
    t.registration_payment_methods = configured;
    // Group 7-A — structured eligibility on the management/player shape.
    this.attachEligibility(t as any);
    t.effective_registration_payment_methods = await this.resolveEffectiveRegistrationPaymentMethods({
      ...t,
      registration_payment_methods: configured,
    });
    // Group 4 — attach the resolved venue (branch) + sport icon so the player
    // surface can render venue name/address/map and the sport icon.
    t.venue = this.buildVenue(t);
    t.sport_icon = t.sport_icon ?? null;
    return t;
  }

  async getByCode(code: string): Promise<Tournament | null> {
    return tournamentRepository.findByCode(code);
  }

  /**
   * Group 7-A — expose stored eligibility as canonical domain arrays. Legacy
   * rows (all NULL) resolve to Open Age / No gender restriction / Open level.
   */
  private attachEligibility(t: {
    age_mode?: unknown;
    age_category_ids?: unknown;
    gender_categories?: unknown;
    level_ids?: unknown;
  }): void {
    const eligibility = normalizeEligibility(t);
    (t as any).age_mode = eligibility.ageMode;
    (t as any).age_category_ids = eligibility.ageCategoryIds;
    (t as any).gender_categories = eligibility.genderCategories;
    (t as any).level_ids = eligibility.levelIds;
  }

  /** Group 7-B — eligibility lock: immutable once the first registration exists. */
  private async assertEligibilityChangeAllowed(id: number, current: Tournament, data: Partial<Tournament>): Promise<void> {
    const touched =
      data.age_mode !== undefined || data.age_category_ids !== undefined
      || data.gender_categories !== undefined || data.level_ids !== undefined;
    if (!touched) return;

    const registrations = await tournamentRepository.findRegistrationsByTournament(id);
    if (registrations.length === 0) return;

    const before = normalizeEligibility(current);
    const after = normalizeEligibility({
      age_mode: data.age_mode ?? current.age_mode,
      age_category_ids: data.age_category_ids ?? current.age_category_ids,
      gender_categories: data.gender_categories ?? current.gender_categories,
      level_ids: data.level_ids ?? current.level_ids,
    });
    const same =
      before.ageMode === after.ageMode
      && this.sameIds(before.ageCategoryIds, after.ageCategoryIds)
      && before.genderCategories.length === after.genderCategories.length
      && before.genderCategories.every((g) => after.genderCategories.includes(g))
      && this.sameIds(before.levelIds, after.levelIds);

    if (!same) {
      throw new AppError(
        'Tournament eligibility is locked once the first registration exists',
        409,
        ErrorCodes.TOURNAMENT_ELIGIBILITY_LOCKED,
      );
    }
  }

  private sameIds(a: number[], b: number[]): boolean {
    return a.length === b.length && a.every((id) => b.includes(id));
  }

  // ── Group 5B-SR — Bracket type configuration ──

  /** All bracket types (management view) or only active ones (create form). */
  async listBracketTypes(includeInactive = false): Promise<BracketTypeRow[]> {
    return tournamentRepository.listBracketTypes(!includeInactive);
  }

  /**
   * Step 5B — authoritative reference-option payload for the CREATE WIZARD.
   * Surfaces the ALREADY-EXISTING capability/creation data (same helpers the
   * admin management list uses) so the wizard never re-implements engine
   * capability logic. `data` = active rows enriched with `engine_capability` +
   * `creation_available`; `registry` = the GSK composite entry (no DB row).
   * Additive — existing fields/shape preserved.
   */
  async listBracketTypeOptions(): Promise<{
    data: Array<Record<string, unknown>>;
    registry: Array<Record<string, unknown>>;
  }> {
    const types = await tournamentRepository.listBracketTypes(true);
    const data = types.map((bt) => ({
      ...bt,
      is_active: Number(bt.is_active) === 1,
      engine_capability: bracketSlugCapability(bt.slug),
      creation_available: bracketTypeCreationAvailable(bt.slug, Number(bt.is_active)),
    }));
    const seActive = data.some((t) => t.slug === 'single-elimination' && t.is_active === true);
    const registry: Array<Record<string, unknown>> = [{
      format: 'group_stage_knockout',
      name: 'Group Stage + Knockout',
      type: 'composite',
      source: 'engine_registry',
      engine_capability: 'ready',
      creation_available: seActive,
      toggleable: false,
      substrate: 'single-elimination',
      description: 'Composite format — group stage (round-robin) + single-elimination knockout. Rides the single-elimination bracket substrate; configuration via gsk_config / tournament stage config.',
    }];
    return { data, registry };
  }

  /**
   * Group 5B-SR — toggle a bracket type active/inactive. Deactivation is the
   * preferred lifecycle: referenced types are never destructively deleted.
   *
   * SAFETY (backend-authoritative):
   *  - ACTIVATION is rejected for any slug whose engine is not executable
   *    (`bracketSlugCapability !== 'ready'`) → DE/Swiss/unknown can never be
   *    offered at creation no matter what the admin screen does.
   *  - DEACTIVATION of a READY type (single-elimination, round-robin) is
   *    rejected while ACTIVE/FUTURE tournaments still depend on it. This guards
   *    GSK too: GSK tournaments reference the single-elimination substrate, so
   *    deactivating single-elimination with GSK tournaments live is blocked.
   *    Historical (completed/cancelled/archived / soft-deleted) tournaments
   *    never block.
   *  - Deactivating a PLANNED/UNSUPPORTED row is allowed (it only reflects the
   *    operational status; creation is engine-blocked regardless).
   */
  async updateBracketTypeActive(id: number, isActive: boolean, actorId: number): Promise<BracketTypeRow> {
    const bt = await tournamentRepository.findBracketTypeById(id);
    if (!bt) throw new NotFoundError('Bracket type', ErrorCodes.TOURNAMENT_NOT_FOUND);
    const capability = bracketSlugCapability(bt.slug);

    if (isActive && capability !== 'ready') {
      throw new ConflictError(
        `Bracket type "${bt.name}" (${bt.slug}) cannot be activated — its engine is not executable (capability: ${capability})`,
        ErrorCodes.TOURNAMENT_BRACKET_ENGINE_UNSUPPORTED,
      );
    }

    if (!isActive && capability === 'ready') {
      const activeRefs = await tournamentRepository.countActiveTournamentReferences(id);
      if (activeRefs > 0) {
        throw new ConflictError(
          bt.slug === 'single-elimination'
            ? `Bracket type "${bt.name}" cannot be deactivated — ${activeRefs} active/future tournament(s) still depend on it (including Group Stage + Knockout, which uses this as its substrate)`
            : `Bracket type "${bt.name}" cannot be deactivated — ${activeRefs} active/future tournament(s) still depend on it`,
          ErrorCodes.TOURNAMENT_BRACKET_ENGINE_DEPENDENCY,
        );
      }
    }

    await tournamentRepository.setBracketTypeActive(id, isActive);
    recordAudit({
      actorId, action: 'TOURNAMENT.BRACKET_TYPE_UPDATE', entityType: 'tournament_bracket_type', entityId: id,
      beforeState: { is_active: bt.is_active, slug: bt.slug },
      afterState: { is_active: isActive, slug: bt.slug, capability },
    });
    const updated = await tournamentRepository.findBracketTypeById(id);
    return updated!;
  }

  /**
   * Group 5B-SR — guarded destructive delete. Never exposed via routes: bracket
   * types referenced by historical tournaments cannot be deleted (deactivation
   * is preferred). Provided as a defensive guard for future use + tests.
   */
  /**
   * Group 5B-SR — CREATE bracket-type definition (Step 2B-1).
   *
   * ENGINE SAFETY (backend authoritative — a DB row cannot invent an engine):
   *  - slug is normalized (trim + lowercase) and must match the registered
   *    hyphenated slug convention, otherwise rejected.
   *  - `group-stage-knockout` / `group_stage_knockout` are rejected explicitly:
   *    GSK is a COMPOSITE engine format and must NEVER exist as a DB row.
   *  - capability comes from the Step 1 registry: `unsupported` slugs are
   *    rejected outright; `planned` slugs may be registered (kept inactive,
   *    non-creatable until the engine exists); `ready` slugs are the canonical
   *    engine identities (single-elimination, round-robin) and duplicates are
   *    rejected (one canonical definition per slug; UNIQUE(slug) is the DB
   *    backstop).
   *  - New definitions default to INACTIVE (is_active = 0) — a brand new format
   *    is brought online only via explicit, engine-gated activation.
   *  - config_schema is a STORED definition blob (the engine does not read it);
   *    it must be valid JSON but is presented as stored schema, never as engine
   *    behavior.
   */
  async createBracketType(
    input: { name: string; slug: string; config_schema?: string | null },
    actorId: number,
  ): Promise<BracketTypeRow> {
    const name = input.name.trim();
    const slug = input.slug.trim().toLowerCase();

    if (slug === 'group-stage-knockout' || slug === 'group_stage_knockout') {
      throw new ConflictError(
        'Group Stage + Knockout is a composite engine format and cannot be created as a DB bracket type',
        ErrorCodes.TOURNAMENT_INVALID_FORMAT,
      );
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new ConflictError(
        `Invalid bracket type slug "${slug}" — use lowercase letters, digits and hyphens`,
        ErrorCodes.TOURNAMENT_INVALID_FORMAT,
      );
    }
    const capability = bracketSlugCapability(slug);
    if (capability === 'unsupported') {
      throw new ConflictError(
        `Bracket type slug "${slug}" does not map to a supported engine identity`,
        ErrorCodes.TOURNAMENT_BRACKET_ENGINE_UNSUPPORTED,
      );
    }
    const existing = await tournamentRepository.findBracketTypeBySlug(slug);
    if (existing) {
      throw new ConflictError(
        `A bracket type with slug "${slug}" already exists — one canonical definition per engine slug`,
        ErrorCodes.TOURNAMENT_BRACKET_DUPLICATE,
      );
    }
    if (input.config_schema != null) this.assertJsonConfigSchema(input.config_schema);

    const isActive = 0; // inactive until explicitly activated (activation is engine-gated)
    const id = await tournamentRepository.createBracketType({
      name,
      slug,
      is_active: isActive,
      config_schema: input.config_schema ?? null,
    });
    recordAudit({
      actorId, action: 'TOURNAMENT.BRACKET_TYPE_CREATE', entityType: 'tournament_bracket_type', entityId: id,
      afterState: { name, slug, is_active: isActive, capability },
    });
    const created = await tournamentRepository.findBracketTypeById(id);
    return created!;
  }

  /**
   * Group 5B-SR — GET bracket-type detail with the SAME capability/predicate
   * used by the list endpoint, plus active/future and historical usage split
   * (derived from existing dependency helpers — never new queries with new
   * semantics). GSK is registry-level and deliberately NOT resolvable by id.
   */
  async getBracketTypeDetail(id: number): Promise<Record<string, unknown>> {
    const bt = await tournamentRepository.findBracketTypeById(id);
    if (!bt) throw new NotFoundError('Bracket type', ErrorCodes.TOURNAMENT_NOT_FOUND);
    const referencedCount = await tournamentRepository.countBracketTypeReferences(id);
    const activeReferences = await tournamentRepository.countActiveTournamentReferences(id);
    return {
      id: bt.id,
      name: bt.name,
      slug: bt.slug,
      is_active: Number(bt.is_active) === 1,
      config_schema: bt.config_schema,
      created_at: bt.created_at,
      referenced_count: referencedCount,
      active_references: activeReferences,
      historical_references: Math.max(0, referencedCount - activeReferences),
      engine_capability: bracketSlugCapability(bt.slug),
      creation_available: bracketTypeCreationAvailable(bt.slug, Number(bt.is_active)),
    };
  }

  /**
   * Group 5B-SR — metadata-only UPDATE (name / stored config_schema). Slug is
   * IMMUTABLE (no update field exists). config_schema edits are blocked on
   * READY rows while active/future tournaments depend on them; planned and
   * zero-reference rows remain editable. Historical-only references never
   * block. is_active toggles go through `updateBracketTypeActive` (Step 1
   * guards).
   */
  async updateBracketTypeMetadata(
    id: number,
    data: { name?: string; config_schema?: string },
    actorId: number,
  ): Promise<BracketTypeRow> {
    const bt = await tournamentRepository.findBracketTypeById(id);
    if (!bt) throw new NotFoundError('Bracket type', ErrorCodes.TOURNAMENT_NOT_FOUND);
    const capability = bracketSlugCapability(bt.slug);
    const updates: { name?: string; config_schema?: string } = {};

    if (data.name !== undefined) {
      const name = data.name.trim();
      if (!name) {
        throw new ConflictError('Bracket type name cannot be empty', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      }
      updates.name = name;
    }
    if (data.config_schema !== undefined) {
      this.assertJsonConfigSchema(data.config_schema);
      if (capability === 'ready') {
        const activeRefs = await tournamentRepository.countActiveTournamentReferences(id);
        if (activeRefs > 0) {
          throw new ConflictError(
            `Stored schema of executable format "${bt.name}" cannot be changed while ${activeRefs} active/future tournament(s) depend on it`,
            ErrorCodes.TOURNAMENT_BRACKET_IN_USE,
          );
        }
      }
      updates.config_schema = data.config_schema;
    }

    if (Object.keys(updates).length === 0) return bt;
    await tournamentRepository.updateBracketType(id, updates);
    recordAudit({
      actorId, action: 'TOURNAMENT.BRACKET_TYPE_UPDATE', entityType: 'tournament_bracket_type', entityId: id,
      beforeState: { name: bt.name, config_schema: bt.config_schema ?? null },
      afterState: { ...updates, capability },
    });
    const updated = await tournamentRepository.findBracketTypeById(id);
    return updated!;
  }

  private assertJsonConfigSchema(configSchema: string): void {
    try {
      JSON.parse(configSchema);
    } catch {
      throw new ConflictError('config_schema must be valid JSON', ErrorCodes.TOURNAMENT_BRACKET_INVALID_CONFIG);
    }
  }

  /**
   * Group 5B-SR — DELETE (Step 2B-1) exposing the established soft-delete
   * lifecycle (deactivate): guarded by reference count first (existing
   * semantics preserved) then by CANONICAL status. Canonical engine substrates
   * (single-elimination — GSK depends on it — and round-robin) can never be
   * deleted. GSK has no DB row to delete. The FK RESTRICT is the DB backstop.
   */
  async deleteBracketType(id: number, actorId: number): Promise<void> {
    const bt = await tournamentRepository.findBracketTypeById(id);
    if (!bt) throw new NotFoundError('Bracket type', ErrorCodes.TOURNAMENT_NOT_FOUND);
    const refs = await tournamentRepository.countBracketTypeReferences(id);
    if (refs > 0) {
      throw new ConflictError(
        `Bracket type "${bt.name}" is referenced by ${refs} tournament(s) and cannot be deleted — deactivate it instead`,
        ErrorCodes.TOURNAMENT_INVALID_FORMAT,
      );
    }
    if ((ENGINE_SUPPORTED_BRACKET_SLUGS as readonly string[]).includes(bt.slug)) {
      throw new ConflictError(
        `Bracket type "${bt.name}" (${bt.slug}) is a canonical engine substrate (Group Stage + Knockout uses single-elimination) and cannot be deleted`,
        ErrorCodes.TOURNAMENT_BRACKET_CANONICAL,
      );
    }
    await tournamentRepository.setBracketTypeActive(id, false);
    recordAudit({
      actorId, action: 'TOURNAMENT.BRACKET_TYPE_DELETE', entityType: 'tournament_bracket_type', entityId: id,
      afterState: { slug: bt.slug, is_active: false },
    });
  }

  /**
   * Group 5B-SR — the organisation's authoritative tournament commission
   * configuration, derived from its active subscription/plan. Used by the
   * create screen to display the locked read-only rate.
   *
   * Group 1A — also exposes the organisation's authoritative currency so the
   * create screen can display it (single server-side source of truth).
   */
  async getOrgCommissionConfig(orgId: number): Promise<{ commissionRate: number; planName: string | null; currencyCode: string | null }> {
    const { getCurrentSubscription } = await import('../../organisations/application/current-subscription.service.js');
    const sub = await getCurrentSubscription(orgId);
    const rate = sub.exists ? await getCommissionRate(orgId, 'tournament') : null;
    const currencyCode = await resolveOrganisationCurrency(orgId, undefined);
    return { commissionRate: rate?.rate ?? 0, planName: sub.exists ? sub.planName : null, currencyCode };
  }

  /**
   * Group 5B-SR — sport → match format → rule set cascade for the create form.
   * Reuses the authoritative match-result resolution so the UI never invents
   * arbitrary formats/rule sets.
   *
   * Group 1 — each rule-set option additionally exposes a `humanReadable`
   * field derived server-side from the SAME shared formatter that produces the
   * Tournament Rules snapshot. The frontend renders this value; it never
   * interprets the rules JSON itself (single source of truth).
   *
   * Group 1A — when a bracket type is supplied, the humanReadable also
   * includes the bracket so the create-screen preview matches the persisted
   * snapshot ("Single Elimination — Padel Standard — Doubles.").
   */
  async listSportFormatsCascade(sportId: number, bracketTypeId?: number) {
    const bracket = await this.resolveBracketContext(bracketTypeId);
    const cascade = await matchResultRepository.listRuleSetsBySport(sportId, true);
    return cascade.map(({ format, ruleSets }) => ({
      format,
      ruleSets: ruleSets.map((rs) => ({
        ...rs,
        humanReadable: formatSportRules(rs.rules as any, {
          bracket,
          format: { name: format.name, formatType: format.formatType, playersPerSide: format.playersPerSide, description: format.description ?? null },
          ruleSet: { name: rs.name, version: rs.version },
        }),
      })),
    }));
  }

  /**
   * Group 1 — resolve the authoritative human-readable Tournament Rules from
   * the selected Bracket Type + Match Format + Rule Set. Explicit
   * format/rule-set wins; when absent, falls back to the sport's authoritative
   * default (is_default) resolution. Returns `null` when no valid
   * format/rule-set can be resolved — the caller never invents a fallback
   * string.
   */
  private async resolveRulesSnapshot(sportId: number | undefined, matchFormatId: number | undefined, ruleSetId: number | undefined, bracketTypeId: number | undefined): Promise<string | null> {
    const bracket = await this.resolveBracketContext(bracketTypeId);
    if (matchFormatId != null && ruleSetId != null) {
      const fmt = await matchResultRepository.findFormatById(matchFormatId);
      if (!fmt) throw new ConflictError('Configured Match Format not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      const ruleSet = await matchResultRepository.findRuleSetById(ruleSetId);
      if (!ruleSet) throw new ConflictError('Configured Rule Set not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      return formatSportRules(ruleSet.rules as any, {
        bracket,
        format: { name: fmt.name, formatType: fmt.formatType, playersPerSide: fmt.playersPerSide, description: null },
        ruleSet: { name: null, version: ruleSet.version },
      });
    }
    // Sport default resolution — authoritative is_default mechanism, never
    // arbitrary rows (formats[0] / ruleSets[0]).
    if (sportId == null) return null;
    const def = await matchResultRepository.resolveDefaultFormatForSport(sportId);
    if (!def) return null;
    const ruleSet = await matchResultRepository.findActiveRuleSetForFormat(def.formatId);
    if (!ruleSet) return null;
    return formatSportRules(ruleSet.rules as any, {
      bracket,
      format: { name: def.name, formatType: def.formatType, playersPerSide: def.playersPerSide, description: null },
      ruleSet: { name: null, version: ruleSet.version },
    });
  }

  /** Group 1A — resolve the bracket context from the authoritative bracket type. */
  private async resolveBracketContext(bracketTypeId: number | undefined): Promise<{ name: string | null; slug: string | null } | null> {
    if (bracketTypeId == null) return null;
    const bt = await tournamentRepository.findBracketTypeById(bracketTypeId);
    if (!bt) return null;
    return { name: bt.name, slug: bt.slug };
  }

  async assertFormatBelongsToSport(sportId: number | undefined, formatId: number): Promise<void> {
    if (sportId == null) return;
    const fmt = await matchResultRepository.findFormatById(formatId);
    if (!fmt) throw new ConflictError('Match Format not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    if (fmt.sportId !== sportId) {
      throw new ConflictError('Match Format does not belong to the selected Sport', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
  }

  async update(id: number, data: Partial<Tournament>): Promise<Tournament> {
    const current = await this.getById(id);
    // Phase 2 (H2) — the description is NEVER silently overwritten. Explicit
    // regeneration is an opt-in flag; it is stripped before repository.update.
    const regenerateDescription = (data as any).regenerate_description === true;
    delete (data as any).regenerate_description;
    // Group 7-B — eligibility LOCK: once the first registration exists the
    // eligibility settings (age mode/categories, gender categories, level ids)
    // are immutable. A no-op (same canonical values) update is allowed; a real
    // eligibility change after registrations is rejected.
    await this.assertEligibilityChangeAllowed(id, current, data);
    if (data.code) {
      const existing = await tournamentRepository.findByCode(data.code);
      if (existing && existing.id !== id) throw new ConflictError('Tournament code already exists', ErrorCodes.ACADEMY_PROGRAM_CODE_EXISTS);
    }
    // G11 Phase 3 — the owning organisation and the competition type are FIXED at
    // creation and can never be changed. `tournament_type` and `organisation_id`
    // are stripped from ANY inbound payload (the DTO already rejects them, and
    // the repository update allowlist excludes them) so a hostile or legacy
    // caller can neither re-label a tournament as a platform one nor move it
    // between organisations. The currency is still re-resolved server-side from
    // the owning organisation/branch whenever the branch or a currency is
    // supplied.
    {
      const { tournament_type: _ignoredType, organisation_id: _ignoredOrg, ...safeUpdate } = data as Partial<Tournament>;
      data = safeUpdate;
    }
    const effectiveOrgId = current.organisation_id ?? undefined;
    // G11.18 Phase 3 — venue normalization on update (org-court ownership +
    // external venue validation; N/A for the fixed org).
    data = await this.normaliseVenueContext(data, effectiveOrgId ?? null, current);
    // Group 1A — authoritative currency for organisation tournaments. When the
    // branch changes (or a client supplies a currency), re-resolve server-side
    // from the effective org/branch. A client-supplied currency_code is never
    // trusted as authoritative for an org-owned tournament.
    if (effectiveOrgId != null && (data.branch_id !== undefined || data.currency_code !== undefined)) {
      const effectiveBranchId = data.branch_id ?? current.branch_id;
      const resolvedCurrency = await resolveOrganisationCurrency(effectiveOrgId, effectiveBranchId);
      if (resolvedCurrency) data = { ...data, currency_code: resolvedCurrency };
    }
    // Group 2 — structured prizes: when supplied, validate + normalise against
    // the authoritative tournament currency and replace the whole set.
    if (data.prizes !== undefined) {
      const effectiveCurrency = data.currency_code ?? current.currency_code;
      const prizes = this.normalisePrizes(data.prizes, effectiveCurrency);
      const scopedPrizes = await this.assertPrizeCompetitions(id, prizes);
      await tournamentRepository.replacePrizes(id, scopedPrizes);
      eventBusV2.emit('tournament:prizes-updated', { tournamentId: id, prizeCount: scopedPrizes.length, ...this.tournamentRealtimeScope(current) } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
      });
      delete (data as any).prizes;
    }
    // Simple sponsors — one authoritative replace-set operation (idempotent:
    // retries converge to the submitted set; record-only, no GL/accounting).
    if (data.sponsors !== undefined) {
      const sponsors = this.normaliseSponsors(data.sponsors);
      await tournamentRepository.replaceSponsors(id, sponsors);
      eventBusV2.emit('tournament:sponsors-updated', { tournamentId: id, sponsorCount: sponsors.length, ...this.tournamentRealtimeScope(current) } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
      });
      delete (data as any).sponsors;
    }
    // Group 3 — registration payment-method configuration is mutable
    // Tournament state. When supplied, normalise (validate + dedupe + order)
    // and persist; a change emits the authoritative realtime event so the
    // admin/org workbenches refresh without a manual reload.
    let paymentMethodsChanged = false;
    if (data.registration_payment_methods !== undefined) {
      const before = this.readRegistrationPaymentMethods((current as any).registration_payment_methods);
      const after = this.normaliseRegistrationPaymentMethods(data.registration_payment_methods);
      data = { ...data, registration_payment_methods: after };
      paymentMethodsChanged = before.join(',') !== after.join(',');
    }
    if (paymentMethodsChanged) {
      eventBusV2.emit('tournament:registration-payment-methods-updated', {
        tournamentId: id,
        organisationId: current.organisation_id ?? null,
        methods: this.normaliseRegistrationPaymentMethods(data.registration_payment_methods),
        ...this.tournamentRealtimeScope(current),
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
      });
    }
    // Group 4 — mutable schedule configuration (registration deadline, venue
    // branch, daily playing window, tournament dates) is validated against the
    // resulting row and, when it actually changes, announced through the
    // authoritative realtime channel (EventBusV2 → SocketPublisher).
    const scheduleTouched =
      data.registration_closes !== undefined || data.registration_opens !== undefined
      || data.branch_id !== undefined || data.daily_start_time !== undefined
      || data.daily_end_time !== undefined || data.start_date !== undefined
      || data.end_date !== undefined;
    if (scheduleTouched) {
      await this.normaliseSchedule(data, current);
      const before = `${current.start_date ?? ''}|${current.registration_closes ?? ''}|${current.branch_id ?? ''}|${current.daily_start_time ?? ''}|${current.daily_end_time ?? ''}`;
      const after = `${data.start_date ?? current.start_date ?? ''}|${data.registration_closes ?? current.registration_closes ?? ''}|${data.branch_id ?? current.branch_id ?? ''}|${data.daily_start_time ?? current.daily_start_time ?? ''}|${data.daily_end_time ?? current.daily_end_time ?? ''}`;
      if (before !== after) {
        eventBusV2.emit('tournament:schedule-updated', {
          tournamentId: id,
          organisationId: current.organisation_id ?? null,
          startDate: data.start_date ?? current.start_date ?? null,
          endDate: data.end_date ?? current.end_date ?? null,
          registrationCloses: data.registration_closes ?? current.registration_closes ?? null,
          branchId: data.branch_id ?? current.branch_id ?? null,
          dailyStartTime: data.daily_start_time ?? current.daily_start_time ?? null,
          dailyEndTime: data.daily_end_time ?? current.daily_end_time ?? null,
          ...this.tournamentRealtimeScope(current),
        } as Record<string, unknown>, {
          aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
        });
        // G11.12 R5 — when the START instant moved (start_date / daily_start_time),
        // explicitly remove the old reminder and add the new one (same jobId).
        const startBefore = `${current.start_date ?? ''}|${current.daily_start_time ?? ''}`;
        const startAfter = `${data.start_date ?? current.start_date ?? ''}|${data.daily_start_time ?? current.daily_start_time ?? ''}`;
        if (startBefore !== startAfter) {
          void this.rescheduleStartReminders(current, {
            start_date: data.start_date ?? current.start_date ?? null,
            daily_start_time: data.daily_start_time ?? current.daily_start_time ?? null,
          } as any).catch((err: any) =>
            console.error({ err, tournamentId: id }, 'update: reschedule start reminders failed'));
        }
      }
    }
    // Group 1 — whenever the rules-affecting configuration changes (sport_id,
    // match_format_id, rule_set_id, bracket_type_id), regenerate the
    // human-readable Rules snapshot server-side. A client-supplied `rules`
    // string is never trusted as authoritative when a valid format/rule-set
    // exists; the server-derived value wins.
    // G8-C — a bracket change re-validates engine support AND re-derives the
    // authoritative `format` from the bracket type (a client can never store an
    // engine-unsupported format through an update).
    if (data.bracket_type_id !== undefined) {
      await this.assertBracketTypeAvailable(data.bracket_type_id);
      if (data.format != null && !(ENGINE_EXECUTABLE_FORMATS as readonly string[]).includes(data.format)) {
        throw new AppError(
          `Tournament format "${data.format}" is not supported by the current engine — supported: ${ENGINE_EXECUTABLE_FORMATS.join(', ')}`,
          422,
          ErrorCodes.TOURNAMENT_FORMAT_NOT_SUPPORTED,
          { details: { received: data.format, supported: [...ENGINE_EXECUTABLE_FORMATS] } },
        );
      }
      const bracketCtx = await this.resolveBracketContext(data.bracket_type_id);
      if (bracketCtx?.slug != null) {
        data = { ...data, format: this.engineFormatForBracketSlug(bracketCtx.slug) as TournamentFormat };
      }
    } else if (data.format != null) {
      // Format passed WITHOUT a bracket change — still gate engine capability.
      if (!(ENGINE_EXECUTABLE_FORMATS as readonly string[]).includes(data.format)) {
        throw new AppError(
          `Tournament format "${data.format}" is not supported by the current engine — supported: ${ENGINE_EXECUTABLE_FORMATS.join(', ')}`,
          422,
          ErrorCodes.TOURNAMENT_FORMAT_NOT_SUPPORTED,
          { details: { received: data.format, supported: [...ENGINE_EXECUTABLE_FORMATS] } },
        );
      }
    }
    const configChanged = data.sport_id !== undefined || data.match_format_id !== undefined || data.rule_set_id !== undefined || data.bracket_type_id !== undefined;
    if (configChanged) {
      // Merge the update into the current row so regeneration reflects the
      // effective (resulting) configuration, not just the delta.
      const effective = {
        sport_id: data.sport_id ?? current.sport_id,
        match_format_id: data.match_format_id ?? current.match_format_id,
        rule_set_id: data.rule_set_id ?? current.rule_set_id,
        bracket_type_id: data.bracket_type_id ?? current.bracket_type_id,
      };
      if ((effective.match_format_id == null) !== (effective.rule_set_id == null)) {
        throw new ConflictError('Tournament must configure both a Match Format and a Rule Set, or neither', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      }
      if (effective.match_format_id != null && effective.rule_set_id != null) {
        await this.assertMatchFormatRuleSetPair(effective.match_format_id, effective.rule_set_id);
        await this.assertFormatBelongsToSport(effective.sport_id, effective.match_format_id);
      }
      const rulesSnapshot = await this.resolveRulesSnapshot(effective.sport_id, effective.match_format_id, effective.rule_set_id, effective.bracket_type_id);
      data = { ...data, rules: rulesSnapshot ?? undefined };
    } else if (data.rules !== undefined) {
      // Client attempted to supply free-text rules without changing the
      // config — server-derived value wins; never accept raw client text.
      const rulesSnapshot = await this.resolveRulesSnapshot(current.sport_id, current.match_format_id, current.rule_set_id, current.bracket_type_id);
      if (rulesSnapshot != null) {
        data = { ...data, rules: rulesSnapshot };
      } else {
        delete (data as any).rules;
      }
    }
    await tournamentRepository.update(id, data);
    // Phase 2 (H2) — explicit regeneration only; deterministic from current data.
    if (regenerateDescription) {
      const generated = await this.generateTournamentDescription(id);
      await tournamentRepository.update(id, { description: generated });
    }
    // G7-E — eligibility-only edits have no other lifecycle event, so a generic
    // tournament.updated is emitted (scoped to tenants/operators) so connected
    // detail screens reconcile instead of showing stale eligibility.
    const eligibilityTouched = (['age_mode', 'age_category_ids', 'gender_categories', 'level_ids'] as const).some((k) => data[k as keyof Tournament] !== undefined);
    if (eligibilityTouched) {
      const merged = normalizeEligibility({
        age_mode: data.age_mode ?? current.age_mode,
        age_category_ids: data.age_category_ids ?? current.age_category_ids,
        gender_categories: data.gender_categories ?? current.gender_categories,
        level_ids: data.level_ids ?? current.level_ids,
      });
      eventBusV2.emit('tournament:updated', {
        tournamentId: id,
        ...this.tournamentRealtimeScope(current),
        ageMode: merged.ageMode,
        ageCategoryIds: merged.ageCategoryIds,
        genderCategories: merged.genderCategories,
        levelIds: merged.levelIds,
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
      });
    }
    return this.getById(id);
  }

  async updateStatus(id: number, status: string): Promise<Tournament> {
    const t = await this.getById(id);
    validateTournamentTransition(t.status, status as any);
    // G11.14 — optimistic-concurrency guard: the repository refuses to overwrite
    // a status that changed between the read above and this write.
    await tournamentRepository.updateStatus(id, status, undefined, t.status);
    return this.getById(id);
  }

  async publish(id: number) {
    const t = await this.updateStatus(id, 'published');
    // Group 4 — notify players whose primary sport / interests match the
    // tournament sport (idempotent via the notification engine dedup).
    await this.emitRegistrationOpenNotifications(t);
    // G11.12 — (re)arm start reminders for any already-active participants.
    void this.scheduleStartRemindersForTournament(t).catch((err: any) =>
      console.error({ err, tournamentId: id }, 'publish: schedule start reminders failed'));
    return t;
  }
  async openRegistration(id: number) {
    const t = await this.updateStatus(id, 'registration_open');
    // Group 4 — same audience as publish; repeated events are deduped by the
    // notification engine so players never receive duplicates.
    await this.emitRegistrationOpenNotifications(t);
    // G11.12 — (re)arm start reminders for any already-active participants.
    void this.scheduleStartRemindersForTournament(t).catch((err: any) =>
      console.error({ err, tournamentId: id }, 'openRegistration: schedule start reminders failed'));
    return t;
  }
  async closeRegistration(id: number) {
    // G11.10 D4 — the ONCE-missing lifecycle emitter. `updateStatus` validates
    // the transition (validateTournamentTransition), so this only fires on a
    // valid registration-close transition. The notification engine maps this
    // event to registered players + org staff/admins (already-existing template).
    const t = await this.updateStatus(id, 'registration_closed');
    eventBusV2.emit('tournament:registration-closed', {
      tournamentId: id,
      name: t?.name ?? '',
      ...this.tournamentRealtimeScope(t),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
    });
    return t;
  }
  async startTournament(id: number) {
    // G11.14 — startTournament now goes through the SAME validated lifecycle
    // transition as every other status write and emits `tournament:started`
    // EXACTLY ONCE (updateStatus throws on a concurrent transition, and the
    // event fires only after the guarded write commits). Audience mirrors the
    // completed-event model: notification engine → active participants + org
    // staff + admins (tenant-scoped, deduped).
    const t = await this.updateStatus(id, 'running');
    eventBusV2.emit('tournament:started', {
      tournamentId: id,
      name: t?.name ?? '',
      ...this.tournamentRealtimeScope(t),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
    });
    // G11.14 — a started tournament's 24h start reminders are moot; remove them.
    void this.removeStartRemindersForTournament(t).catch((err: any) =>
      console.error({ err, tournamentId: id }, 'startTournament: remove start reminders failed'));
    return t;
  }
  async complete(id: number): Promise<Tournament> {
    // G8-D — Round Robin completion contract: NO auto-completion; operator-driven
    // ONLY. The operator may complete when all REQUIRED matches are terminal.
    // Backend guard is authoritative (admin + org both funnel through this).
    // Scope: round_robin only — knockout keeps its engine auto-completion paths
    // (final-round / max-order stage) completely unchanged.
    const t = await this.getById(id);
    // G8-D + multi-competition — the operator may complete ONLY when every
    // REQUIRED match across ALL competitions is resolved (the count is
    // tournament-wide). Round-robin keeps its original contract; knockout/
    // bracket now shares the SAME guard so a tournament can never be closed
    // while a sibling competition still has an unresolved final.
    const unresolved = await tournamentRepository.countUnresolvedRequiredMatches(id);
    if (unresolved > 0) {
      throw new ConflictError(
        `Tournament cannot be completed: ${unresolved} required match(es) are still unresolved (scheduled, in progress or disputed)`,
        ErrorCodes.TOURNAMENT_MATCHES_UNRESOLVED,
      );
    }
    const updated = await this.updateStatus(id, 'completed');
    // G11.14 — terminal cleanup: a completed tournament must never deliver a
    // start reminder, and knockout/round-robin outcomes are captured without
    // operator assertion (fail-closed resolver; zero financial impact).
    void this.removeStartRemindersForTournament(t).catch((err: any) =>
      console.error({ err, tournamentId: id }, 'complete: remove start reminders failed'));
    if (t.format !== 'round_robin') {
      await this.captureBracketPlacements(id);
    }
    // G11.5 — standings-finalization signal for standings-backed (round-robin)
    // tournaments: the operator's Complete action locks the final rankings,
    // which is when the prize obligation binds (Q1b). The prize-award listener
    // binds winner prizes idempotently from the finalized standings. RR emits
    // nothing today, so this emission is purely additive; bracket tournaments
    // continue to surface through tournament:completed (they materialize no
    // standings rows → no auto awards; manual grant covers them — Phase-1 gap).
    if (t.format === 'round_robin') {
      eventBusV2.emit('tournament:standings-finalized', {
        tournamentId: id,
        name: t.name,
        organisationId: t.organisation_id ?? null,
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
      });
    } else {
      // G11.11 X2 — operator-driven completion of bracket/knockout tournaments
      // previously emitted NOTHING (only the progression engine auto-path did).
      // Emit tournament:completed with the realtime scope. G11.13 X2 — resolve
      // the ACTUAL champion from the persisted final bracket slot (same
      // progression_meta semantics as the engine) and pass winnerId through the
      // EXISTING event so the existing prize-award listener binds the placement-1
      // prize. If the champion cannot be uniquely determined, the operator
      // completion still succeeds WITHOUT winnerId (behavior B: never fabricate,
      // never block a legitimate force-completion) → the listener fail-closes.
      const championUserId = await this.resolveBracketChampionUserId(id);
      eventBusV2.emit('tournament:completed', {
        tournamentId: id,
        name: t.name,
        operatorCompleted: true,
        ...(championUserId != null ? { winnerId: championUserId } : {}),
        ...this.tournamentRealtimeScope(t),
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
      });
    }
    return updated;
  }
  async cancel(id: number) {
    // G11.11 — terminal lifecycle emission. updateStatus validates the
    // transition (running → cancelled per lifecycle.ts) — this only fires on a
    // valid cancellation. The notification engine reaches active participants,
    // org staff and admins (tenant-scoped, deduped).
    const t = await this.updateStatus(id, 'cancelled');
    eventBusV2.emit('tournament:cancelled', {
      tournamentId: id,
      name: t?.name ?? '',
      ...this.tournamentRealtimeScope(t),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
    });
    // G11.12 R5 — a cancelled tournament must never deliver a start reminder.
    void this.removeStartRemindersForTournament(t).catch((err: any) =>
      console.error({ err, tournamentId: id }, 'cancel: remove start reminders failed'));
    return t;
  }
  async archive(id: number) {
    // G11.11 X1 — archival is administrative: notification audience is org
    // staff + admins only (the engine handler never notifies players).
    const t = await this.updateStatus(id, 'archived');
    eventBusV2.emit('tournament:archived', {
      tournamentId: id,
      name: t?.name ?? '',
      ...this.tournamentRealtimeScope(t),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(id), aggregateVersion: 1,
    });
    // G11.12 R5 — an archived tournament must never deliver a start reminder.
    void this.removeStartRemindersForTournament(t).catch((err: any) =>
      console.error({ err, tournamentId: id }, 'archive: remove start reminders failed'));
    return t;
  }

  async getOpenTournaments() {
    return tournamentRepository.findOpen();
  }

  // ── G11.12 — Tournament start reminders (24h before the UTC start instant). ──
  // Queue operations are fire-and-forget + caught so they can never break the
  // authoritative lifecycle transaction; failures only surface in logs.

  private async scheduleStartReminders(participantUserIds: number[], t: Tournament): Promise<void> {
    const { tournamentStartUtc, scheduleTournamentStartReminder } = await import('../../notifications/application/scheduler.service.js');
    const startUtc = tournamentStartUtc(t.start_date as any, t.daily_start_time ?? null);
    if (!startUtc) return;
    for (const uid of [...new Set(participantUserIds.map((u) => Number(u)).filter((u) => u > 0))]) {
      try {
        await scheduleTournamentStartReminder(Number(t.id), startUtc, uid, t.name ?? '');
      } catch (err: any) {
        console.error({ err, tournamentId: t.id, userId: uid }, 'Failed to schedule tournament start reminder');
      }
    }
  }

  private async scheduleStartRemindersForTournament(t: Tournament): Promise<void> {
    await this.scheduleStartReminders(await this.activeParticipantUserIds(Number(t.id)), t);
  }

  private async removeStartRemindersForTournament(t: Tournament): Promise<void> {
    const { removeTournamentStartReminder } = await import('../../notifications/application/scheduler.service.js');
    for (const uid of await this.activeParticipantUserIds(Number(t.id))) {
      try {
        await removeTournamentStartReminder(Number(t.id), uid);
      } catch (err: any) {
        console.error({ err, tournamentId: t.id, userId: uid }, 'Failed to remove tournament start reminder');
      }
    }
  }

  /** Explicit remove-then-add reschedule on a start-time change (R5). */
  private async rescheduleStartReminders(
    current: Tournament,
    effective: { start_date: any; daily_start_time?: string | null },
  ): Promise<void> {
    const scheduler = await import('../../notifications/application/scheduler.service.js');
    const startUtc = scheduler.tournamentStartUtc(effective.start_date, effective.daily_start_time ?? null);
    if (!startUtc) return;
    for (const uid of await this.activeParticipantUserIds(Number(current.id))) {
      try {
        await scheduler.removeTournamentStartReminder(Number(current.id), uid);
        await scheduler.scheduleTournamentStartReminder(Number(current.id), startUtc, uid, current.name ?? '');
      } catch (err: any) {
        console.error({ err, tournamentId: current.id, userId: uid }, 'Tournament start reminder reschedule failed');
      }
    }
  }

  /** Authoritative active-participant member user ids (individual/team). */
  private async activeParticipantUserIds(tournamentId: number): Promise<number[]> {
    const participants = await participantDrawRepository.listParticipantsByTournament(tournamentId);
    const ids: number[] = [];
    for (const p of participants) {
      const uids = Array.isArray(p.member_user_ids) ? p.member_user_ids : [];
      for (const uid of uids) if (uid != null) ids.push(Number(uid));
    }
    return [...new Set(ids)];
  }

  /**
   * G11.13 — Resolve the CHAMPION (primary member user id) of an operator-completed
   * bracket/knockout tournament from PERSISTED match data only. Reuses the engine's
   * own progression semantics: a bracket slot with NO `target_round`/`target_bracket_position`
   * in its progression_meta IS the final round (`progressFromApprovedResult`, tournament.service).
   * Fail-closed — returns null unless exactly one non-bye final slot exists AND it is
   * terminally resolved (`status='completed'`, `progression_state='completed'`) with a
   * winner recorded (the winning participant's primary member user id, the SAME contract
   * `bindAwardsForBracket` expects). No side effects; idempotent; never guesses.
   */
  private async resolveBracketChampionUserId(tournamentId: number): Promise<number | null> {
    const matches = await tournamentRepository.findMatches(tournamentId);
    if (!matches || matches.length === 0) return null;

    const finalSlots: TournamentMatch[] = [];
    for (const m of matches) {
      const meta = this.parseProgressionMeta(m);
      if (!meta || meta.is_bracket !== true || meta.bye === true) continue;
      // GSK-3C — the dedicated third-place slot is terminal for PLAY but is NOT a
      // championship final; it must never be counted as a terminal slot. Mirrors
      // knockout-placements.isTerminalSlot. Without this the third-place slot is
      // collected alongside the real final, making `finalSlots.length !== 1` and
      // forcing the champion to resolve to null.
      if (meta.is_third_place === true) continue;
      if (meta.target_round == null && meta.target_bracket_position == null) {
        finalSlots.push(m);
      }
    }
    if (finalSlots.length !== 1) return null; // 0 or ambiguous → fail closed
    const finalSlot = finalSlots[0];
    if (String(finalSlot.status) !== 'completed' || String(finalSlot.progression_state) !== 'completed') return null;
    if (finalSlot.winner_id == null) return null;
    return Number(finalSlot.winner_id);
  }

  /**
   * G11.14 — capture the authoritative knockout placements from PERSISTED
   * bracket data ONLY (fail-closed resolver). Idempotent (delete-all + insert).
   * Ambiguous / incomplete graphs produce NO placements — completion is never
   * blocked, none is ever fabricated. NOT financial: no ledger, no entitlement.
   *
   * Multi-competition: each competition's bracket is resolved INDEPENDENTLY
   * (grouped by `competition_id`) and every placement is persisted with its own
   * `competition_id` — the tournament-wide "single terminal slot" assumption is
   * NOT applied across competitions. A competition whose bracket is genuinely
   * ambiguous/incomplete contributes NO placements (fail-closed, per competition).
   */
  private async captureBracketPlacements(tournamentId: number): Promise<void> {
    const matches = await tournamentRepository.findMatches(tournamentId);
    if (!matches || matches.length === 0) return;

    const byCompetition = new Map<number | null, TournamentMatch[]>();
    for (const m of matches) {
      const cid = m.competition_id != null ? Number(m.competition_id) : null;
      const list = byCompetition.get(cid) ?? [];
      list.push(m);
      byCompetition.set(cid, list);
    }

    const placements: Array<{ competition_id: number | null; placement: number; participant_id: number | null; user_id: number | null; source: string }> = [];
    for (const [competitionId, compMatches] of byCompetition) {
      const outcome = resolveKnockoutPlacements(compMatches.map((m) => toKnockoutMatchInput(m)));
      if (outcome.status !== 'resolved') {
        console.warn({ tournamentId, competitionId, status: outcome.status, reason: (outcome as any).reason }, 'captureBracketPlacements: competition fail-closed (no placements written)');
        continue;
      }
      for (const p of outcome.placements) {
        placements.push({
          competition_id: competitionId,
          placement: p.placement,
          participant_id: p.participantId,
          user_id: p.userId,
          source: p.source,
        });
      }
    }

    if (placements.length === 0) {
      console.warn({ tournamentId }, 'captureBracketPlacements: no resolvable competition placements');
      return;
    }
    await tournamentRepository.replacePlacements(tournamentId, placements);
  }

  async register(
    tournamentId: number,
    userId: number,
    teamId?: number,
    paymentMethod?: string,
    options?: { operatorBypass?: boolean; competitionId?: number | null },
  ): Promise<TournamentRegistration & { payment?: Record<string, unknown> | null }> {
    const t = await this.getById(tournamentId);
    if (t.status !== 'registration_open' && t.status !== 'published') {
      throw new ConflictError('Registration is not open for this tournament', ErrorCodes.TOURNAMENT_REGISTRATION_CLOSED);
    }

    // Group 4 — server-side registration deadline enforcement. The deadline is
    // `registration_closes` (timestamp); players must not register after it.
    // Frontend validation alone is insufficient — this is authoritative.
    if (t.registration_closes) {
      const deadline = new Date(t.registration_closes);
      if (!Number.isNaN(deadline.getTime()) && Date.now() >= deadline.getTime()) {
        throw new ConflictError(
          'Registration has closed for this tournament',
          ErrorCodes.TOURNAMENT_REGISTRATION_CLOSED,
        );
      }
    }

    // G11.18 Phase 2 — resolve the competition for THIS registration.
    //   * explicit competitionId must belong to the tournament (fail closed);
    //   * omitted → the single/default competition (backward compatibility);
    //   * multiple competitions + omitted id → clear validation error;
    //   * null = legacy fallback (a row without competitions — the DB trigger
    //     assigns the default competition on insert and every value stays at
    //     tournament scope, identical to pre-Phase-2 behavior).
    const competition = await competitionService.resolveRegistrationCompetition(tournamentId, options?.competitionId ?? null);
    const inCompetition = (r: TournamentRegistration): boolean =>
      competition == null || Number(r.competition_id) === Number(competition.id);

    const existing = await tournamentRepository.findRegistrationsByTournament(tournamentId);
    if (existing.some((r) => inCompetition(r) && r.player_id === userId)) {
      throw new ConflictError(
        competition ? 'Already registered in this competition' : 'Already registered in this tournament',
        ErrorCodes.TOURNAMENT_REGISTRATION_EXISTS,
      );
    }

    // Group 7-B — server-authoritative eligibility BEFORE capacity/waitlist/
    // payment/participant materialisation. An ineligible registration never
    // consumes a slot, never enters the waitlist and never starts a payment.
    // Eligibility is competition-scoped (the default competition mirrors the
    // tournament, so legacy behavior is byte-identical).
    // Operator/admin bypass is ONLY possible when the caller holds the
    // privileged registration permission (resolved by the controller).
    const bypass = options?.operatorBypass === true;
    const eligibilityView = competition ? competitionService.eligibilityView(t, competition) : t;
    const eligibility = await tournamentEligibilityService.assertCanRegister(eligibilityView, [userId], {
      allowBypass: bypass,
      ...(bypass ? { bypassReason: 'operator registration' } : {}),
    });

    const cap = competition ? competitionService.maxParticipants(competition, t) : (t.max_participants || 0);
    const confirmedCount = existing.filter((r) => (competition == null ? true : Number(r.competition_id) === Number(competition.id)) && r.status === 'confirmed').length;
    const isFull = cap > 0 && confirmedCount >= cap;
    const waitlistEnabled = competition
      ? competitionService.waitlistEnabled(competition, t)
      : Boolean(Number((t as any).waitlist_enabled ?? 0));
    if (isFull) {
      // Group 6 — real FIFO waitlist: when enabled, the registration enters the
      // waiting state (NO payment, NO entitlement) instead of erroring. Only
      // ELIGIBLE registrations may enter the waitlist (checked above).
      if (!waitlistEnabled) {
        throw new ConflictError('Tournament is at full capacity', ErrorCodes.TOURNAMENT_CAPACITY_FULL);
      }
      const waitingOrder = await participantDrawRepository.getNextWaitingOrderByTournament(tournamentId);
      let id: number = 0;
      try {
        await tournamentTransactionRepository.runInProvidedTransaction(async (conn) => {
          id = await tournamentRepository.createRegistration({
            tournament_id: tournamentId,
            competition_id: competition?.id ?? null,
            user_id: userId,
            player_id: userId,
            team_id: teamId,
            status: 'waiting',
            payment_status: 'unpaid',
            waiting_order: waitingOrder,
            eligibility_snapshot: eligibility.snapshot as unknown as Record<string, unknown>,
          }, conn);
          const participantId = await participantDrawRepository.createParticipant({
            tournament_id: tournamentId,
            competition_id: competition?.id ?? null,
            registration_id: id,
            participant_type: 'individual',
            status: 'waiting',
            member_user_ids: [userId],
            waiting_order: waitingOrder,
          }, conn);
          // Step 3C — materialize the authoritative singleton member row with the
          // participant (same transaction). Group 7 `tournament_participant_members`
          // is the source of truth for result progression; `member_user_ids` above is
          // only a SQL cache. A waiting entry promoted later already owns its roster.
          await participantMemberRepository.addMember({
            tournament_id: tournamentId,
            participant_id: participantId,
            user_id: userId,
            member_order: 0,
            conn,
          });
        });
      } catch (err) {
        // Phase 2 — a concurrent duplicate that passed the pre-check is caught by
        // uk_player_competition here; surface the SAME user-safe 409 instead of a
        // raw ER_DUP_ENTRY. Everything else rethrows untouched.
        mapRegistrationDuplicateError(err, competition ? 'Already registered in this competition' : 'Already registered in this tournament');
      }
      eventBusV2.emit('registration.received', { tournamentId, userId, registrationId: id, status: 'waiting', paymentRequired: false } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(tournamentId), aggregateVersion: 1,
      });
      eventBusV2.emit('tournament:waitlist-updated', { tournamentId, ...this.tournamentRealtimeScope(t, [userId]) } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(tournamentId), aggregateVersion: 1,
      });
      const waiting = await tournamentRepository.getRegistrationById(id!);
      return { ...waiting!, payment: null };
    }

    // Group 3 — when the player declares a payment method it MUST be one of the
    // EFFECTIVE allowed methods (config ∩ global policy ∩ org policy). Wallet
    // can never be offered or accepted. When no method is supplied (legacy
    // callers) the registration is created 'registered'/'unpaid' exactly as
    // before — backward compatible.
    // G11.18 Phase 2 — the registration amount, currency and allowed methods
    // come from the RESOLVED COMPETITION (competition-first, tournament
    // fallback). The shared payment topology is untouched.
    const entryFeeForPayment = competition ? competitionService.entryFee(competition, t) : Number(t.entry_fee ?? 0);
    const currencyForPayment = competition ? competitionService.currency(competition, t) : (t.currency_code ?? 'EGP');
    const paymentRequired = entryFeeForPayment > 0;
    if (paymentMethod) {
      const effective = await this.resolveEffectiveRegistrationPaymentMethods({
        organisation_id: t.organisation_id,
        registration_payment_methods: competition
          ? competitionService.registrationPaymentMethods(competition, t)
          : t.registration_payment_methods,
      });
      if (!effective.includes(paymentMethod)) {
        throw new ConflictError(
          `Payment method "${paymentMethod}" is not accepted for this tournament`,
          ErrorCodes.TOURNAMENT_INVALID_PAYMENT_METHOD,
        );
      }
    }

    const status = paymentRequired ? 'registered' : 'registered';
    const seed = existing.length + 1;
    let id: number = 0;
    try {
      // Group 6/7-B — registration + participant + eligibility snapshot are
      // atomic in ONE transaction: rollback leaves no registration, no
      // participant and no snapshot. Payments run AFTER the commit below.
      await tournamentTransactionRepository.runInProvidedTransactionWithTournamentLock(tournamentId, async (conn) => {
        // Phase 3 — the repository has already serialized this tournament, so
        // the per-player event limit is enforced inside the same locked tx.
        await enforcePlayerEventLimit(t, tournamentId, conn, [userId]);
        id = await tournamentRepository.createRegistration({
          tournament_id: tournamentId,
          competition_id: competition?.id ?? null,
          user_id: userId,
          player_id: userId,
          team_id: teamId,
          seed,
          status,
          payment_status: 'unpaid',
          eligibility_snapshot: eligibility.snapshot as unknown as Record<string, unknown>,
        }, conn);
        const participantId = await participantDrawRepository.createParticipant({
          tournament_id: tournamentId,
          competition_id: competition?.id ?? null,
          registration_id: id,
          participant_type: 'individual',
          status: 'active',
          member_user_ids: [userId],
        }, conn);
        // Step 3C — the authoritative singleton member row is created atomically
        // with the participant/registration. Result progression resolves the winner
        // through this roster (`resolveParticipantEntity`); relying on the
        // `member_user_ids` JSON cache alone left every registered individual
        // without a member row, so approved results could never advance them.
        // Idempotency/duplicates are guarded by uk_member_participant_user and by
        // the registration uniqueness check above.
        await participantMemberRepository.addMember({
          tournament_id: tournamentId,
          participant_id: participantId,
          user_id: userId,
          member_order: 0,
          conn,
        });
      });
    } catch (err) {
      // Phase 2 — concurrent duplicate passed the pre-check → uk_player_competition.
      // Map to the same user-safe 409; unrelated DB errors rethrow untouched.
      mapRegistrationDuplicateError(err, competition ? 'Already registered in this competition' : 'Already registered in this tournament');
    }

    // ── Group 3 — registration-payment routing through the SHARED Payment
    // capability (payment_transactions + PaymentService.charge). No
    // tournament-specific transaction system exists: the shared service owns
    // the gateway abstraction, idempotency and lifecycle.
    let payment: Record<string, unknown> | null = null;
    if (paymentRequired && paymentMethod === 'cash') {
      // Cash/Offline — reuse the existing offline-cash record path (a PAID
      // payment_transactions row, reference_type='tournament', deterministic
      // idempotency key) and mark the registration paid durably. The
      // payment:succeeded event runs the shared pipeline (listener re-marks
      // idempotently; tournament accounting is intentionally not posted yet).
      const amount = Math.round(entryFeeForPayment * 100) / 100;
      const paymentId = await tournamentRepository.createCashPaymentTransaction({
        userId,
        registrationId: id,
        amount,
        currency: currencyForPayment,
      });
      await tournamentRepository.updateRegistrationPaymentStatus(id, 'paid');
      eventBusV2.emit('payment:succeeded', {
        paymentId,
        referenceType: 'tournament',
        referenceId: id,
        amount,
        metadata: { paymentMethod: 'cash', currency: currencyForPayment, userId },
      } as Record<string, unknown>);
      payment = { method: 'cash', status: 'paid', paymentId };
    } else if (paymentRequired && paymentMethod === 'card') {
      // Card/Gateway — the Tournament domain provides the reference, amount and
      // authoritative currency; the SHARED PaymentService owns the gateway
      // intention + pending payment_transactions row. Confirmation flows
      // through the existing webhook/confirm → payment:succeeded → the
      // tournament payment listener marks the registration paid.
      const { paymentService } = await import('../../payment/application/payment.service.js');
      const gwResult: any = await paymentService.charge(userId, {
        referenceType: 'tournament' as any,
        referenceId: id,
        amount: Math.round(entryFeeForPayment * 100) / 100,
        currency: currencyForPayment,
        paymentMethod: 'card',
        // B38 — stable per-registration operation key.
        idempotencyKey: `tournament_reg_${id}`,
      });
      if (!gwResult?.success) {
        throw new ConflictError(
          (gwResult?.errorMessage as string) || 'Payment gateway rejected the transaction',
          ErrorCodes.TOURNAMENT_INVALID_PAYMENT_METHOD,
        );
      }
      payment = {
        method: 'card',
        status: gwResult.status ?? 'pending',
        paymentId: gwResult.paymentId ?? null,
        paymentUrl: gwResult.paymentUrl ?? null,
        clientSecret: gwResult.clientSecret ?? null,
        intentionId: gwResult.intentionId ?? null,
      };
    }

    eventBusV2.emit('registration.received', { tournamentId, userId, registrationId: id, status, paymentRequired } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(tournamentId), aggregateVersion: 1,
    });

    const created = await tournamentRepository.getRegistrationById(id);
    // G11.12 — the registering player is now an ACTIVE participant; arm their
    // 24h start reminder (no-op when the reminder time is already in the past).
    // Waiting-list registrations return earlier and never reach this point.
    void this.scheduleStartReminders([userId], t).catch((err: any) =>
      console.error({ err, tournamentId, userId }, 'register: schedule start reminder failed'));
    return { ...created!, payment };
  }

  /** Group 5A — record that an entry fee was settled via the shared Payment capability. */
  async markRegistrationPaid(regId: number, actorId: number): Promise<void> {
    const reg = await tournamentRepository.getRegistrationById(regId);
    if (!reg) throw new NotFoundError('Registration', ErrorCodes.TOURNAMENT_REGISTRATION_NOT_FOUND);
    await tournamentRepository.updateRegistrationPaymentStatus(regId, 'paid');
    await recordAudit({ actorId, action: 'tournament.registration.paid', entityType: 'tournament_registration', entityId: regId, afterState: { payment_status: 'paid' } });
  }

  async cancelRegistration(regId: number): Promise<void> {
    const reg = await tournamentRepository.getRegistrationById(regId);
    if (!reg) throw new NotFoundError('Registration', ErrorCodes.TOURNAMENT_REGISTRATION_NOT_FOUND);
    validateRegistrationTransition(reg.status, 'withdrawn');
    await tournamentRepository.updateRegistrationStatus(regId, 'withdrawn');
    this.emitRegistrationStateChanged(reg, 'withdrawn');
  }

  async confirmRegistration(regId: number): Promise<void> {
    const reg = await tournamentRepository.getRegistrationById(regId);
    if (!reg) throw new NotFoundError('Registration', ErrorCodes.TOURNAMENT_REGISTRATION_NOT_FOUND);
    validateRegistrationTransition(reg.status, 'confirmed');
    const t = await this.getById(reg.tournament_id);
    // Entry-fee tournaments require settlement (shared payment) before confirmation.
    if (Number(t.entry_fee ?? 0) > 0 && reg.payment_status !== 'paid') {
      throw new ConflictError('Entry fee must be paid before confirmation', ErrorCodes.TOURNAMENT_REGISTRATION_CLOSED);
    }
    await tournamentRepository.updateRegistrationStatus(regId, 'confirmed');
    this.emitRegistrationStateChanged(reg, 'confirmed');
  }

  /** G7-E — registration lifecycle changes reuse the existing `registration.received` realtime event. */
  private emitRegistrationStateChanged(reg: TournamentRegistration, status: TournamentRegistration['status']): void {
    eventBusV2.emit('registration.received', {
      tournamentId: reg.tournament_id,
      registrationId: reg.id,
      userId: reg.player_id ?? reg.user_id,
      status,
      paymentRequired: false,
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(reg.tournament_id), aggregateVersion: 1,
    });
  }

  async generateGroups(tournamentId: number, groupSize: number, advanceCount: number, competitionId?: number | null): Promise<void> {
    const t = await this.getById(tournamentId);
    // G11.18 Phase 3 — groups are COMPETITION-scoped: confirmed registrations are
    // filtered to the selected competition so Singles/Doubles/Teams never share a
    // group namespace.
    const competition = await competitionService.resolveRegistrationCompetition(tournamentId, competitionId ?? null);
    const registrations = await tournamentRepository.findRegistrationsByTournament(tournamentId);
    const confirmed = registrations.filter(
      (r) => (competition == null || Number(r.competition_id) === Number(competition.id)) && r.status === 'confirmed',
    );
    if (confirmed.length === 0) throw new ConflictError('No confirmed registrations in this competition', ErrorCodes.TOURNAMENT_CAPACITY_EXCEEDED);

    const numGroups = Math.ceil(confirmed.length / groupSize);
    // Group 5A — deterministic seeded shuffle (draw_seed), not Math.random().
    const seed = t.draw_seed ?? Date.now();
    const shuffled = seededShuffle(confirmed, seed);

    for (let g = 0; g < numGroups; g++) {
      const groupName = String.fromCharCode(65 + g);
      const groupId = await tournamentRepository.createGroup({
        tournament_id: tournamentId,
        competition_id: competition?.id ?? null,
        name: groupName,
        advance_count: advanceCount,
      });
      const members = shuffled.slice(g * groupSize, (g + 1) * groupSize);
      for (let s = 0; s < members.length; s++) {
        await tournamentRepository.addGroupMember({
          group_id: groupId,
          registration_id: members[s].id,
          seed: s + 1,
        });
      }
    }
  }

  async resolveMatchFormatContext(t: Tournament): Promise<{ formatId: number; ruleSetId: number; formatSnapshot: MatchFormatSnapshot; ruleSnapshot: Record<string, unknown> }> {
    if (t.match_format_id != null && t.rule_set_id != null) {
      const fmt = await matchResultRepository.findFormatById(t.match_format_id);
      if (!fmt) throw new ConflictError('Configured Match Format not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      const ruleSet = await matchResultRepository.findRuleSetById(t.rule_set_id);
      if (!ruleSet) throw new ConflictError('Configured Rule Set not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
      return {
        formatId: fmt.formatId,
        ruleSetId: t.rule_set_id,
        formatSnapshot: { formatId: fmt.formatId, formatType: fmt.formatType, playersPerSide: fmt.playersPerSide, name: fmt.name },
        ruleSnapshot: (typeof ruleSet.rules === 'string' ? JSON.parse(ruleSet.rules) : ruleSet.rules) as Record<string, unknown>,
      };
    }
    // Fallback: the sport's default active format + its active rule set.
    const sportId = t.sport_id;
    if (sportId == null) throw new ConflictError('Tournament has no sport configured', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    const def = await matchResultRepository.resolveDefaultFormatForSport(sportId);
    if (!def) throw new ConflictError('No active sport format configured', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    const ruleSet = await matchResultRepository.findActiveRuleSetForFormat(def.formatId);
    if (!ruleSet) throw new ConflictError('No active rule set configured', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    return {
      formatId: def.formatId,
      ruleSetId: ruleSet.ruleSetId,
      formatSnapshot: { formatId: def.formatId, formatType: def.formatType, playersPerSide: def.playersPerSide, name: def.name },
      ruleSnapshot: (typeof ruleSet.rules === 'string' ? JSON.parse(ruleSet.rules) : ruleSet.rules) as Record<string, unknown>,
    };
  }

/** Group 5A — validate that the Rule Set belongs to the selected Match Format. */
  private async assertMatchFormatRuleSetPair(matchFormatId: number, ruleSetId: number): Promise<void> {
    const fmt = await matchResultRepository.findFormatById(matchFormatId);
    if (!fmt) throw new ConflictError('Match Format not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    const ruleSet = await matchResultRepository.findRuleSetById(ruleSetId);
    if (!ruleSet) throw new ConflictError('Rule Set not found', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    if (ruleSet.formatId !== fmt.formatId) {
      throw new ConflictError('Match Format and Rule Set must belong to the same sport configuration', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
  }

  // ── Group 5B: Progression engine ──────────────────────────────────────────

  /** Parse the draw-time progression provenance of a bracket slot. */
  private parseProgressionMeta(match: TournamentMatch | null | undefined): BracketProgressionMeta | null {
    if (!match) return null;
    const raw = match.progression_meta;
    if (raw == null) return null;
    try {
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (typeof obj !== 'object' || obj === null) return null;
      return obj as BracketProgressionMeta;
    } catch {
      return null;
    }
  }

  /**
   * Group 5B — propagate draw-time byes and padding slots (fixpoint).
   *
   * A bracket padded to the next power of two has two kinds of automatic slots:
   *   * Empty padding byes (no participant) — finalise in place.
   *   * Lone slots (one real participant, other side never arrives) — the
   *     participant advances when the missing feed is a finalised empty bye.
   * Runs once at draw time. During live play every real slot is resolved by
   * progressFromApprovedResult — never by this loop.
   */
  async advanceByes(tournamentId: number): Promise<{ advanced: number }> {
    let advanced = 0;
    let changed = true;
    let guard = 0;
    while (changed && guard < 100) {
      changed = false;
      guard += 1;
      const matches = await tournamentRepository.findMatches(tournamentId);
      if (!matches || matches.length === 0) break;
      const ordered = [...matches].sort((a, b) => a.round - b.round);
      for (const slot of ordered) {
        if (slot.progression_state === 'bye' || slot.progression_state === 'completed' || slot.progression_state === 'cancelled') continue;
        const meta = this.parseProgressionMeta(slot);
        if (meta == null || meta.is_bracket !== true) continue;
        const p1 = slot.player1_id ?? null;
        const p2 = slot.player2_id ?? null;
        const absent = p1 == null && p2 == null;
        const lone = (p1 != null) !== (p2 != null);

        if (meta.bye === true) {
          if (absent) {
            // Padding empty bye — finalise in place, nothing propagates.
            await tournamentRepository.updateMatch(slot.id!, { status: 'completed', progression_state: 'bye' });
            changed = true;
            advanced += 1;
          } else if (lone) {
            // Round-1 bye with a real participant — the player advances.
            const winner = p1 != null ? p1 : p2!;
            await this.seatBracketWinner(slot, winner);
            changed = true;
            advanced += 1;
          }
          continue;
        }

        if (lone) {
          // Virtual-bye cascade: a later slot with one participant whose missing
          // feed is a finalised empty bye must advance the present player.
          const missingSide = p1 != null ? 'player2' : 'player1';
          const j = slot.bracket_position ?? 0;
          const missingPos = missingSide === 'player1' ? j * 2 : j * 2 + 1;
          const feed = await tournamentRepository.findBracketSlot(tournamentId, Number(slot.competition_id), slot.round - 1, missingPos);
          if (feed && feed.progression_state === 'bye' && feed.winner_id == null) {
            const winner = p1 != null ? p1 : p2!;
            await this.seatBracketWinner(slot, winner);
            changed = true;
            advanced += 1;
          }
        }
      }
    }
    return { advanced };
  }

  /**
   * Group 5B — finalise a resolved slot and seat its winner in the target slot.
   * Shared helper for draw-time byes and live progression.
   *
   * G9-B — the winner is the winning TOURNAMENT PARTICIPANT (resolved from the
   * slot's authoritative participant identity, or from the winning member user
   * ids via tournament_participant_members). The target slot receives BOTH the
   * authoritative participant id (participant1_id/participant2_id) and the
   * legacy primary-member user id (player1_id/player2_id).
   *
   * G9-D2 — delegates to seatParticipantWinner with the explicitly resolved
   * participant, so a caller that already knows the winner (e.g. the eligibility-
   * aware post-start withdrawal resolver) never has the winner re-resolved from
   * an ambiguous slot.
   */
  private async seatBracketWinner(slot: TournamentMatch, winnerUserId: number): Promise<TournamentMatch | null> {
    const slotParticipantId = slot.participant1_id != null
      ? Number(slot.participant1_id)
      : slot.participant2_id != null ? Number(slot.participant2_id) : null;
    const resolved = await this.resolveParticipantEntity(slot.tournament_id, slotParticipantId, [winnerUserId]);
    if (!resolved) {
      // A bye winner is always the slot's own participant; an unresolved state is
      // data corruption — never seat an arbitrary user. Leave the slot pending so
      // the operator can inspect (draw-time byes must never break generation).
      console.error('seatBracketWinner: bye winner participant unresolved', { slotId: slot.id, tournamentId: slot.tournament_id, winnerUserId });
      return null;
    }
    return this.seatParticipantWinner(slot, resolved.participant.id!, resolved.primaryUserId);
  }

  /**
   * G9-D2 — finalise a resolved slot and seat an EXPLICIT winning participant in
   * the target slot. The participant id is authoritative (never guessed from the
   * slot's sides); the caller is responsible for eligibility. Used by the
   * post-start withdrawal lone-slot resolution and the M5×M10 winner handling.
   *
   * M10 (G9-D3) — the authoritative ACTIVE-only gate: a participant whose status
   * is NOT 'active' is never advanced as the future progressing participant. This
   * is a defensive check at the persistence boundary (races are re-checked here,
   * close to the write).
   */
  private async seatParticipantWinner(slot: TournamentMatch, winnerParticipantId: number, primaryUserId: number): Promise<TournamentMatch | null> {
    const winner = await participantDrawRepository.findParticipantById(winnerParticipantId);
    if (!winner || !isTournamentParticipantProgressionEligible(winner.status)) {
      console.error('seatParticipantWinner: ineligible participant not advanced', { slotId: slot.id, tournamentId: slot.tournament_id, winnerParticipantId, status: winner?.status ?? null });
      return null;
    }
    const meta = this.parseProgressionMeta(slot);
    await tournamentRepository.updateMatch(slot.id!, { winner_id: primaryUserId, status: 'completed', progression_state: 'completed' });
    if (!meta || meta.target_round == null || meta.target_bracket_position == null) {
      return null;
    }
    const target = await tournamentRepository.findBracketSlot(slot.tournament_id, Number(slot.competition_id), meta.target_round, meta.target_bracket_position);
    if (!target) return null;
    const slotSide = meta.target_side === 'player2' ? 'player2' : 'player1';
    const participantField = slotSide === 'player1' ? 'participant1_id' : 'participant2_id';
    const userField = slotSide === 'player1' ? 'player1_id' : 'player2_id';
    if ((target as any)[participantField] != null) return target;
    await tournamentRepository.updateMatch(target.id!, ({
      [participantField]: winnerParticipantId,
      [userField]: primaryUserId,
    }) as Partial<TournamentMatch>);
    eventBusV2.emit('tournament:match-progressed', {
      tournamentId: slot.tournament_id, matchId: null, fromSlotId: slot.id, toSlotId: target.id,
      winnerId: primaryUserId, participantWinnerId: winnerParticipantId, stageId: target.stage_id ?? null,
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(slot.tournament_id), aggregateVersion: 1,
    });
    return target;
  }

  /**
   * Whether the tournament lifecycle permits an automatic `→ completed`
   * transition from the CURRENT status. `getAllowedTournamentTransitions` is
   * derived from the SAME `lifecycle.ts` map used by `validateTournamentTransition`,
   * so it remains the single authority:
   *   * `running` (and legacy `open` / `in_progress`) → allowed (auto-complete).
   *   * `registration_open` / `registration_closed` (pre-run) → NOT allowed: a
   *     late final result terminalizes its bracket slot but must never force the
   *     tournament status forward.
   *   * `cancelled` / `archived` (terminal) → NOT allowed: never resurrected.
   */
  private canAutoCompleteTournament(status: TournamentStatus): boolean {
    return getAllowedTournamentTransitions(status).includes('completed');
  }

  /**
   * Group 5B — progression entry point driven EXCLUSIVELY by authoritative
   * APPROVED shared Match results (match:result-approved / auto-approved /
   * resolved-approved). Idempotent: a slot is resolved once.
   */
  async progressFromApprovedResult(input: { matchId: number; resultId: number }): Promise<{
    source?: TournamentMatch;
    advancedTo: number | null;
    sharedMatchId?: number | null;
    stageCompleted?: boolean;
    tournamentCompleted?: boolean;
  }> {
    const source = await tournamentRepository.findMatchBySharedMatchId(input.matchId);
    if (!source) {
      // Not a tournament bracket slot — nothing to progress.
      return { advancedTo: null };
    }

    const participants = await matchResultRepository.getParticipants(input.resultId);
    let winnerId = participants.find((p) => p.outcome === 'win')?.userId ?? null;

    const meta = this.parseProgressionMeta(source);
    if (meta == null || meta.is_bracket !== true) {
      // Round-robin / group stage / legacy slot — standings ingestion only.
      await tournamentTransactionRepository.runInTransaction(async (conn) => {
        await tournamentRepository.updateMatch(source.id!, {
          winner_id: winnerId,
          status: 'completed',
          progression_state: 'completed',
        }, conn);
        await tournamentRepository.recalculateStandings(source.tournament_id, source.group_id ?? undefined, conn);
      });
      eventBusV2.emit('tournament:match-progressed', {
        tournamentId: source.tournament_id, matchId: input.matchId, resultId: input.resultId,
        winnerId, fromSlotId: source.id, advancedTo: null, stageId: source.stage_id ?? null,
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(source.tournament_id), aggregateVersion: 1,
      });
      return { source, advancedTo: null };
    }

    // Bracket slot.
    if (source.progression_state === 'completed' || source.progression_state === 'bye' || source.progression_state === 'cancelled') {
      // G9-D4 — recovery, not a silent no-op: a source that completed but whose
      // progression target is populated with match_id NULL means attach failed
      // AFTER the source committed. Re-run the existing idempotent, lock-safe,
      // G9-D3-gated attachSharedMatchToTarget to repair the stall.
      if (source.progression_state === 'completed') {
        await this.repairMissingTargetSharedMatch(source);
      }
      // bye / cancelled remain legitimate terminal states — never materialised.
      return { source, advancedTo: null };
    }
    if (winnerId == null) {
      // Approved no-result / draw — the slot resolves without a winner; nothing propagates.
      await tournamentRepository.updateMatch(source.id!, { status: 'completed', progression_state: 'completed' });
      return { source, advancedTo: null };
    }

    // Step 3E — legacy membership repair for THIS source match only.
    //
    // A participant materialized BEFORE Step 3C can have a locked draw and an
    // approved result but no authoritative member row, which would make winner
    // resolution below fail closed. Repair is scoped to the source match's OWN
    // participant ids (participant1_id / participant2_id) — never a tournament-
    // wide sync, never bracket coordinates, never another competition. It is
    // individual + active only, idempotent and purely additive.
    //
    // TRANSACTION NOTE: this runs BEFORE `conn.beginTransaction()` below, on the
    // pool connection, so it is NOT atomic with the progression write. That is
    // safe but not transactional: a repair failure throws before any progression
    // write (nothing partial), the progression event is retried, and a retry is
    // a no-op because the repair is idempotent. Making it atomic would require
    // threading `conn` through `resolveParticipantEntity` and moving winner
    // resolution inside the transaction — a larger refactor, deliberately not
    // done here.
    const { participantDrawService } = await import('./participant-draw.service.js');
    await participantDrawService.repairMissingIndividualMemberRow(source.tournament_id, [
      source.participant1_id,
      source.participant2_id,
    ]);

    // G9-B — resolve the winning TOURNAMENT PARTICIPANT (never a single user).
    // The result is side-based; the winning side maps to the slot's authoritative
    // participant identity (participant1_id = home, participant2_id = away). If the
    // winner cannot be mapped to exactly one participant of this tournament, fail
    // safely (never seat an arbitrary member, never complete the tournament).
    const winnerResolved = await this.resolveWinningParticipantForResult(source, participants);
    if (!winnerResolved) {
      throw new ConflictError(
        'The approved result winner cannot be resolved to a single tournament participant',
        ErrorCodes.TOURNAMENT_PROGRESSION_AMBIGUOUS_WINNER,
      );
    }
    const winnerParticipant = winnerResolved.participant;
    const winnerParticipantId = winnerParticipant.id!;
    winnerId = winnerResolved.primaryUserId;
    // M10 (G9-D3) — a participant that is NOT 'active' (e.g. withdrawn_after_start)
    // is ineligible for any future bracket progression. An in-progress Match still
    // produces an authoritative Result, but the winner is never seated as the
    // future progressing participant.
    const winnerIneligible = !isTournamentParticipantProgressionEligible(winnerParticipant.status);

    const t = await this.getById(source.tournament_id);
    // G11.14 — the ACTUAL losing participant of this played slot (only when a
    // determinable loser exists; a bye/placeholder/unplayed slot yields null).
    const loserParticipantId = (Number(source.participant1_id) === Number(winnerParticipantId))
      ? (source.participant2_id != null ? Number(source.participant2_id) : null)
      : (Number(source.participant2_id) === Number(winnerParticipantId) && source.participant1_id != null
        ? Number(source.participant1_id) : null);
    const isTerminalSlot = meta.target_round == null && meta.target_bracket_position == null;
    // GSK-3C — the dedicated third-place slot is a terminal slot for PLAY but
    // never the championship final; its winner is placement 3, not placement 1.
    const isThirdPlaceSlot = meta.is_third_place === true;
    const targetRound = meta.target_round ?? null;
    const targetBracketPosition = meta.target_bracket_position ?? null;
    const loserTargetRound = meta.loser_target_round ?? null;
    const loserTargetBracketPosition = meta.loser_target_bracket_position ?? null;
    // Multi-competition completion guard — a tournament may auto-complete ONLY
    // when NO OTHER required match (in this or any sibling competition) remains
    // unresolved. The source slot is excluded by id (it is being resolved by
    // this very progression). Computed only when a completion is even possible.
    const needsCompletionCheck = isTerminalSlot || source.stage_id != null;
    const unresolvedSiblingRequired = needsCompletionCheck
      ? await tournamentRepository.countUnresolvedRequiredMatches(source.tournament_id, source.id)
      : 0;
    let target!: TournamentMatch | null;
    let thirdPlaceTarget!: TournamentMatch | null;
    let loserSeated = false;
    let stageCompleted = false;
    let tournamentCompleted = false;
    await tournamentTransactionRepository.runInTransaction(async (conn) => {
      target = null;
      thirdPlaceTarget = null;
      await tournamentRepository.updateMatch(source.id!, {
        winner_id: winnerId,
        // G11.14 — winner_id and winner_participant_id stay consistent going
        // forward; the real loser is recorded when determinable; the terminal
        // slot's final_position resolves the champion placement. GSK-3C — the
        // dedicated third-place slot records final_position 3 (never 1).
        winner_participant_id: winnerParticipantId,
        loser_participant_id: loserParticipantId,
        final_position: isTerminalSlot ? (isThirdPlaceSlot ? 3 : 1) : null,
        status: 'completed',
        progression_state: 'completed',
      }, conn);

      if (winnerIneligible) {
        // The Result is authoritative (source completes with the winner recorded)
        // but an ineligible winner must NOT be seated. Locate the target so a
        // post-commit lone-slot resolution can advance an already-present ACTIVE
        // participant; never complete the tournament through an ineligible winner.
        if (meta.target_round != null && meta.target_bracket_position != null) {
          target = await tournamentRepository.findBracketSlot(source.tournament_id, Number(source.competition_id), meta.target_round, meta.target_bracket_position);
        }
      } else if (isTerminalSlot) {
        // Final round — the tournament auto-completes ONLY when the lifecycle
        // permits `→ completed` from the CURRENT status (running / legacy open /
        // in_progress) AND no sibling required match is still unresolved.
        // G11.14 keeps the validated lifecycle as the sole authority: a
        // cancelled/archived tournament can never be resurrected, and a pre-run
        // tournament (registration_open/registration_closed) is never
        // force-completed by a late result. In those cases the slot is STILL
        // terminalized — the committed `updateMatch` above is authoritative —
        // only the tournament status write + completion events are skipped
        // (never a silent catch: the transition is not attempted).
        if (unresolvedSiblingRequired === 0 && this.canAutoCompleteTournament(t.status)) {
          validateTournamentTransition(t.status, 'completed');
          await tournamentRepository.updateStatus(source.tournament_id, 'completed', conn, t.status);
          tournamentCompleted = true;
        } else {
          console.info({
            tournamentId: source.tournament_id,
            status: t.status,
            sharedMatchId: input.matchId,
            unresolvedSiblingRequired,
          }, 'progression: final slot terminalized without tournament auto-completion (lifecycle disallows, or a sibling competition is unresolved)');
        }
      } else if (targetRound != null && targetBracketPosition != null) {
        target = await tournamentRepository.findBracketSlot(source.tournament_id, Number(source.competition_id), targetRound, targetBracketPosition);
        if (target) {
          const slotSide = meta.target_side === 'player2' ? 'player2' : 'player1';
          const participantField = slotSide === 'player1' ? 'participant1_id' : 'participant2_id';
          const userField = slotSide === 'player1' ? 'player1_id' : 'player2_id';
          if ((target as any)[participantField] == null) {
            // G9-B — seat the winning PARTICIPANT (authoritative identity) plus the
            // legacy primary-member user id (backward-compatible display).
            await tournamentRepository.updateMatch(target.id!, ({
              [participantField]: winnerParticipantId,
              [userField]: winnerId,
            }) as Partial<TournamentMatch>, conn);
            // Keep the in-memory slot authoritative so attachSharedMatchToTarget
            // (which runs after commit) sees both participants without a re-read.
            (target as any)[participantField] = winnerParticipantId;
            (target as any)[userField] = winnerId;
          }
        }
      }

      // GSK-3C — route this slot's LOSER into the dedicated third-place match.
      // Driven purely by the draw-time `loser_target_*` provenance (set only on
      // the two semifinals when the third-place match is enabled). Idempotent:
      // a side that is already populated is never overwritten with a DIFFERENT
      // participant; an identical participant is a no-op. A missing/unresolvable
      // loser fails safe (no participation, no envelope): the third-place slot
      // stays incompletely seated and therefore never blocks completion.
      if (loserTargetRound != null && loserTargetBracketPosition != null) {
        if (loserParticipantId == null) {
          console.warn({
            tournamentId: source.tournament_id,
            slotId: source.id,
            matchId: input.matchId,
          }, 'progression: third-place routing skipped — no determinable loser for this slot');
        } else {
          thirdPlaceTarget = await tournamentRepository.findBracketSlot(
            source.tournament_id, Number(source.competition_id), loserTargetRound, loserTargetBracketPosition,
          );
          if (thirdPlaceTarget) {
            const loserSide = meta.loser_target_side === 'player2' ? 'player2' : 'player1';
            const loserParticipantField = loserSide === 'player1' ? 'participant1_id' : 'participant2_id';
            const loserUserField = loserSide === 'player1' ? 'player1_id' : 'player2_id';
            const existing = (thirdPlaceTarget as any)[loserParticipantField];
            if (existing == null) {
              const loserUserId = Number(source.participant1_id) === Number(loserParticipantId)
                ? (source.player1_id ?? null)
                : (source.player2_id ?? null);
              await tournamentRepository.updateMatch(thirdPlaceTarget.id!, ({
                [loserParticipantField]: loserParticipantId,
                [loserUserField]: loserUserId,
              }) as Partial<TournamentMatch>, conn);
              (thirdPlaceTarget as any)[loserParticipantField] = loserParticipantId;
              (thirdPlaceTarget as any)[loserUserField] = loserUserId;
              loserSeated = true;
            } else if (Number(existing) !== Number(loserParticipantId)) {
              console.warn({
                tournamentId: source.tournament_id,
                slotId: thirdPlaceTarget.id,
                side: loserSide,
                existingParticipantId: Number(existing),
                loserParticipantId,
              }, 'progression: third-place side already populated with a different participant — not overwriting');
            }
          }
        }
      }

      if (source.stage_id != null) {
        const remaining = await tournamentRepository.countIncompleteStageMatches(source.stage_id, conn);
        if (remaining === 0) {
          await tournamentRepository.updateStageStatus(source.stage_id, 'completed', conn);
          stageCompleted = true;
          if (!winnerIneligible) {
            const stages = await tournamentRepository.findStages(source.tournament_id);
            if (stages.length > 0) {
              const maxOrder = Math.max(...stages.map((s) => s.stage_order));
              const stage = stages.find((s) => s.id === source.stage_id);
              if (stage && stage.stage_order === maxOrder && unresolvedSiblingRequired === 0 && this.canAutoCompleteTournament(t.status)) {
                // G11.14 — validated + guarded lifecycle transition (see above),
                // only when the lifecycle permits completion from the CURRENT
                // status AND no sibling required match is unresolved. A pre-run /
                // terminal tournament is never force-completed.
                validateTournamentTransition(t.status, 'completed');
                await tournamentRepository.updateStatus(source.tournament_id, 'completed', conn, t.status);
                tournamentCompleted = true;
              }
            }
          }
        }
      }
    });

    let sharedMatchId: number | null = null;
    if (target) {
      if (winnerIneligible) {
        // M10 / M5×M10 — resolve the target as a lone slot toward the ACTIVE participant
        // already seated on the other side (never the withdrawn winner). No shared
        // Match is materialised between the withdrawn participant and an opponent.
        const lone = await this.resolveActiveLoneParticipant(target);
        if (lone) {
          await this.seatBracketWinner(target, lone.primaryUserId);
        }
      } else {
        const attached = await this.attachSharedMatchToTarget(target, t);
        if (attached) {
          sharedMatchId = attached.matchId;
          // G9-C — the authoritative creation event fires ONLY for the caller that
          // actually materialised the shared Match. A concurrent duplicate delivery
          // that merely re-reads an existing match_id must not emit it.
          if (attached.created) {
            eventBusV2.emit('tournament:match-created', {
              tournamentId: t.id, matchId: sharedMatchId, tournamentMatchId: target.id, winnerId,
              participantWinnerId: winnerParticipantId,
              ...this.tournamentRealtimeScope(t, [winnerId, target.player1_id, target.player2_id]),
            } as Record<string, unknown>, {
              aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
            });
          }
        }
      }
    }

    // GSK-3C — materialise the third-place shared Match once BOTH semifinal
    // losers are seated on it. Idempotent (attach re-reads the locked row and
    // returns an existing match_id) and creation-event-safe (only the caller
    // that actually created it emits).
    if (thirdPlaceTarget) {
      const attachedThird = await this.attachSharedMatchToTarget(thirdPlaceTarget, t);
      if (attachedThird && attachedThird.created) {
        eventBusV2.emit('tournament:match-created', {
          tournamentId: t.id, matchId: attachedThird.matchId, tournamentMatchId: thirdPlaceTarget.id,
          winnerId: null, participantWinnerId: null,
          ...this.tournamentRealtimeScope(t, [thirdPlaceTarget.player1_id, thirdPlaceTarget.player2_id]),
        } as Record<string, unknown>, {
          aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
        });
      }
      if (loserSeated) {
        eventBusV2.emit('tournament:match-progressed', {
          tournamentId: t.id, matchId: input.matchId, resultId: input.resultId,
          fromSlotId: source.id, toSlotId: thirdPlaceTarget.id, participantLoserId: loserParticipantId,
          ...this.tournamentRealtimeScope(t, [thirdPlaceTarget.player1_id, thirdPlaceTarget.player2_id]),
        } as Record<string, unknown>, {
          aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
        });
      }
    } else if (loserTargetRound != null && loserTargetBracketPosition != null && loserParticipantId != null) {
      // The third-place slot could not be located in this competition — fail
      // safely and report, never fabricate a target.
      console.warn({
        tournamentId: source.tournament_id, slotId: source.id, loserTargetRound, loserTargetBracketPosition,
      }, 'progression: third-place target slot not found — loser not routed');
    }

    if (stageCompleted) {
      eventBusV2.emit('tournament:stage-completed', { tournamentId: t.id, stageId: source.stage_id, winnerId, ...this.tournamentRealtimeScope(t, [winnerId]) } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
      });
    }
    if (tournamentCompleted) {
      // G11.14 — capture the placements without operator assertion (fail-closed),
      // record the system audit, and drop any stale start reminders.
      // GSK-3C (D1) — the slot that completed the tournament can be the dedicated
      // THIRD-PLACE playoff: a terminal slot for PLAY, but never the championship
      // final. Both completion routes (the final-slot branch above and the
      // last-stage branch) converge on this flag. When the trigger IS the
      // third-place slot, resolve the champion from the PERSISTED championship
      // final (Phase 5.5) — the third-place winner is placement 3 and must never
      // be announced, notified, or prize-bound (placement 1) as the champion.
      // Fail closed: an unresolvable champion emits WITHOUT winnerId/userId.
      // A final-triggered completion (and every legacy bracket without a
      // third-place match) keeps the exact prior propagation.
      const championUserId = isThirdPlaceSlot ? await this.resolveBracketChampionUserId(t.id!) : winnerId;
      await this.captureBracketPlacements(t.id!);
      await Promise.resolve(
        recordAudit({
          actorId: 0,
          action: 'TOURNAMENT.AUTO_COMPLETED',
          entityType: 'tournament',
          entityId: t.id,
          afterState: { status: 'completed', winnerId: championUserId ?? null },
        }),
      ).catch(() => undefined);
      void this.removeStartRemindersForTournament(t).catch((err: any) =>
        console.error({ err, tournamentId: t.id }, 'auto-complete: remove start reminders failed'));
      eventBusV2.emit('tournament:completed', {
        tournamentId: t.id,
        ...(championUserId != null ? { winnerId: championUserId, userId: championUserId } : {}),
        name: t.name,
        ...this.tournamentRealtimeScope(t, [championUserId]),
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
      });
    }
    eventBusV2.emit('tournament:match-progressed', {
      tournamentId: t.id, matchId: input.matchId, resultId: input.resultId, winnerId,
      participantWinnerId: winnerParticipantId,
      fromSlotId: source.id, toSlotId: target?.id ?? null, stageId: source.stage_id ?? null,
      ...this.tournamentRealtimeScope(t, [winnerId, source.player1_id, source.player2_id, target?.player1_id, target?.player2_id]),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
    });
    return { source, advancedTo: target?.id ?? null, sharedMatchId, stageCompleted, tournamentCompleted };
  }

  /**
   * Group 5B — once a target slot has BOTH participants and no shared Match yet,
   * create the shared Match (with the stage/tournament frozen format) and link it.
   *
   * G9-B — the shared Match is built from the COMPLETE tournament participant
   * rosters (tournament_participant_members), never from a single member. The
   * side/team_index convention matches the G8 generation path: every member of
   * participant 1 → side 'home' / team_index 0, every member of participant 2 →
   * side 'away' / team_index 1. A pair/team therefore advances with its full
   * roster intact.
   *
   * G9-C — idempotent + race-safe materialisation. The target slot row is locked
   * FOR UPDATE inside the SAME transaction as the shared-Match INSERT and the
   * target link UPDATE. Two concurrent deliveries of the same approved result
   * block on the row lock; the loser re-reads an already-linked match_id and
   * returns it without creating anything. Exactly ONE shared Match can ever be
   * attached to ONE target slot, and a rolled-back transaction leaves no orphan
   * Match (the INSERT and the link are atomic).
   *
   * Returns `{ matchId, created }` so the caller can emit the authoritative
   * `tournament:match-created` event only for the caller that actually created it.
   */
  private async attachSharedMatchToTarget(target: TournamentMatch, t: Tournament): Promise<{ matchId: number; created: boolean } | null> {
    if (target.match_id != null) return { matchId: Number(target.match_id), created: false };
    return withTransaction(async (conn) => {
      // Authoritative serialisation point — the target row is locked before any
      // existence decision is made.
      const locked = await tournamentRepository.lockMatchById(target.id!, conn);
      if (!locked) return null;
      if (locked.match_id != null) return { matchId: Number(locked.match_id), created: false };
      if (locked.participant1_id == null || locked.participant2_id == null) return null;
      // M10 (G9-D3) — never materialise a future shared Match containing a
      // participant that is not ACTIVE (e.g. withdrawn_after_start). The check runs
      // inside the same transaction that creates the Match, close to the write.
      const p1 = await participantDrawRepository.findParticipantById(Number(locked.participant1_id));
      const p2 = await participantDrawRepository.findParticipantById(Number(locked.participant2_id));
      if (!p1 || !p2 || !isTournamentParticipantProgressionEligible(p1.status) || !isTournamentParticipantProgressionEligible(p2.status)) {
        return null;
      }
      let formatCtx = await this.resolveMatchFormatContext(t);
      if (locked.stage_id != null) {
        const stages = await tournamentRepository.findStages(t.id!);
        const stage = stages.find((s) => s.id === locked.stage_id);
        if (stage && stage.match_format_id != null && stage.rule_set_id != null) {
          formatCtx = await this.resolveMatchFormatContext({ ...t, match_format_id: stage.match_format_id, rule_set_id: stage.rule_set_id });
        }
      }
      const roster1 = await this.loadParticipantRoster(Number(locked.participant1_id));
      const roster2 = await this.loadParticipantRoster(Number(locked.participant2_id));
      if (roster1.memberUserIds.length === 0 || roster2.memberUserIds.length === 0) return null;
      const participants = [
        ...roster1.memberUserIds.map((userId) => ({ userId, side: 'home' as const, teamIndex: 0, role: 'host' as const })),
        ...roster2.memberUserIds.map((userId) => ({ userId, side: 'away' as const, teamIndex: 1, role: 'joiner' as const })),
      ];
      const { matchService } = await import('../../match/application/services/match.service.js');
      // The shared Match participates in THIS transaction (same connection): the
      // INSERT is not committed independently and rolls back with the target link.
      const shared = await matchService.createForTournament({
        tournamentId: t.id!,
        sportId: t.sport_id!,
        formatId: formatCtx.formatId,
        ruleSetId: formatCtx.ruleSetId,
        formatSnapshot: formatCtx.formatSnapshot,
        ruleSnapshot: formatCtx.ruleSnapshot,
        participants,
        conn,
      });
      await tournamentRepository.updateMatch(locked.id!, { match_id: shared.id, progression_state: 'ready' }, conn);
      return { matchId: shared.id, created: true };
    });
  }

  /**
   * G9-D4 — repair the G9-C recovery gap. When a source slot's progression
   * committed ('completed') but `attachSharedMatchToTarget` failed AFTER the
   * commit, a retry previously hit the completed-state guard and returned a
   * no-op — the target stayed populated with match_id NULL and the bracket
   * stalled silently.
   *
   * This recovery detects the narrow incomplete state and re-runs the EXISTING
   * idempotent, lock-safe, transaction-aware, participant-aware,
   * G9-D3-ACTIVE-gated `attachSharedMatchToTarget` — never a second
   * materialisation implementation, never a manual insert.
   *
   * Repair condition (all must hold):
   *   * source progression completed;
   *   * a valid progression target exists (from progression_meta);
   *   * target is not terminal/bye/cancelled;
   *   * target.match_id IS NULL;
   *   * target has BOTH participants (an M5×M10 lone target is never a repair).
   * G9-D3 eligibility is enforced inside attach (never bypassed).
   *
   * Outcomes:
   *   repaired         — a shared Match was actually created (match-created emitted once, post-commit);
   *   already_repaired — target already has its shared Match;
   *   legitimate_terminal — bye/cancelled target (no Match by design);
   *   no_repair        — deterministic business state (incomplete target / G9-D3
   *                      rejection / final round). Settles without an endless retry.
   * Transient/system failures PROPAGATE (attach throws) so BullMQ retries.
   */
  private async repairMissingTargetSharedMatch(source: TournamentMatch): Promise<{ outcome: 'repaired' | 'already_repaired' | 'legitimate_terminal' | 'no_repair' }> {
    const meta = this.parseProgressionMeta(source);
    if (meta == null || meta.is_bracket !== true) return { outcome: 'no_repair' };
    const t = await this.getById(source.tournament_id);

    const outcomes: Array<'repaired' | 'already_repaired' | 'legitimate_terminal' | 'no_repair'> = [];
    if (meta.target_round != null && meta.target_bracket_position != null) {
      outcomes.push(await this.repairMissingTargetSlot(source, t, Number(meta.target_round), Number(meta.target_bracket_position), meta.target_side));
    }
    // GSK-3C — a semifinal whose approved result ALSO routed a loser to the
    // dedicated third-place slot repairs that target too. Evaluated
    // independently of the winner target, so an already-linked winner target
    // never masks a stalled third-place attach.
    if (meta.loser_target_round != null && meta.loser_target_bracket_position != null) {
      outcomes.push(await this.repairMissingTargetSlot(source, t, Number(meta.loser_target_round), Number(meta.loser_target_bracket_position), meta.loser_target_side ?? undefined));
    }
    if (outcomes.length === 0) return { outcome: 'no_repair' };
    if (outcomes.includes('repaired')) return { outcome: 'repaired' };
    if (outcomes.every((o) => o === 'already_repaired')) return { outcome: 'already_repaired' };
    if (outcomes.includes('legitimate_terminal')) return { outcome: 'legitimate_terminal' };
    return { outcome: 'no_repair' };
  }

  /**
   * Repair ONE bracket target slot's shared Match. Idempotent, lock-safe and
   * G9-D3-gated through `attachSharedMatchToTarget`; the authoritative
   * `tournament:match-created` event fires only for the caller that actually
   * materialised the shared Match.
   */
  private async repairMissingTargetSlot(
    source: TournamentMatch,
    t: Tournament,
    targetRound: number,
    targetBracketPosition: number,
    targetSide: 'player1' | 'player2' | undefined,
  ): Promise<'repaired' | 'already_repaired' | 'legitimate_terminal' | 'no_repair'> {
    const target = await tournamentRepository.findBracketSlot(source.tournament_id, Number(source.competition_id), targetRound, targetBracketPosition);
    if (!target) return 'no_repair';
    if (target.match_id != null) return 'already_repaired';
    if (target.progression_state === 'bye' || target.progression_state === 'cancelled' || target.progression_state === 'completed') return 'legitimate_terminal';
    if ((target.status as string) === 'cancelled') return 'legitimate_terminal';
    if (target.participant1_id == null || target.participant2_id == null) return 'no_repair';

    const attached = await this.attachSharedMatchToTarget(target, t);
    if (attached) {
      if (attached.created) {
        // Only the caller that actually materialised the Match emits the event,
        // and only after the transaction committed (inside attach).
        const slotSide = targetSide === 'player2' ? 'player2' : 'player1';
        eventBusV2.emit('tournament:match-created', {
          tournamentId: t.id, matchId: attached.matchId, tournamentMatchId: target.id,
          winnerId: slotSide === 'player1' ? target.player1_id : target.player2_id,
          participantWinnerId: slotSide === 'player1' ? target.participant1_id : target.participant2_id,
          ...this.tournamentRealtimeScope(t, [target.player1_id, target.player2_id]),
        } as Record<string, unknown>, {
          aggregateType: 'tournament', aggregateId: String(t.id), aggregateVersion: 1,
        });
      }
      return 'repaired';
    }
    // attach returned null: G9-D3 eligibility rejection or materialisation not
    // applicable — a deterministic business state, never an endless retry loop.
    return 'no_repair';
  }

  // ── G8-D-KO-CORRECTION: pre-start knockout result correction ───────────────

  /**
   * G8-D-KO-CORRECTION — READ-ONLY planner + the correction guard.
   *
   * Decides, without writing anything, whether an approved knockout result may
   * be corrected and WHICH reconciliation shape applies:
   *
   *   CASE A — no downstream bracket target at all (final round, non-bracket /
   *             round-robin slot, or the result is not a bracket slot).
   *             The result and its projection are updated; the downstream Match
   *             is NEVER pre-created here.
   *   CASE B — the target `tournament_matches` row exists but carries NO shared
   *             Match. The corrected winner is reseated on the target; bracket
   *             topology is preserved and NO Match is materialised (that stays
   *             the job of the normal progression path).
   *   CASE C — the target has a shared Match that has NOT started. It is
   *             released/cancelled and the corrected winner is re-materialised.
   *
   * The guard throws `TOURNAMENT_KNOCKOUT_CORRECTION_BLOCKED` (409) when the
   * downstream shared Match has crossed the irreversible live-play boundary
   * (`in_progress` / `completed` / `void`), already holds a submitted, disputed
   * or approved result, or the tournament itself is `completed`.
   *
   * "Downstream" is deliberately SCOPED to the bracket destinations derived from
   * the source slot's `progression_meta` — the winner target, plus the (GSK-3C)
   * `loser_target_*` third-place destination. Unrelated tournament matches are
   * never scanned, so an unrelated live match elsewhere in the tournament can
   * never block a legitimate correction.
   */
  async planKnockoutResultCorrection(input: {
    resultId: number;
    sharedMatchId: number;
    tournamentId: number;
    resultParticipants: Array<{ userId: number; side?: 'home' | 'away' | null; outcome: string }>;
  }): Promise<KnockoutCorrectionPlan> {
    const source = await tournamentRepository.findMatchBySharedMatchId(input.sharedMatchId);
    // No bracket slot owns this Match (or it belongs to a different tournament) —
    // nothing downstream can be stale, so CASE A.
    if (!source || source.id == null || Number(source.tournament_id) !== input.tournamentId) {
      return this.correctionPlanCaseA(input.resultId, input.sharedMatchId, input.tournamentId, null, null);
    }
    const t = await tournamentRepository.findById(input.tournamentId);
    if (!t) throw new NotFoundError('Tournament', ErrorCodes.TOURNAMENT_NOT_FOUND);

    const meta = this.parseProgressionMeta(source);
    const hasTarget = meta != null && meta.is_bracket === true && meta.target_round != null && meta.target_bracket_position != null;
    const targetSide: 'player1' | 'player2' = meta?.target_side === 'player2' ? 'player2' : 'player1';
    // GSK-3C — the source slot may ALSO wire a LOSER destination: the dedicated
    // third-place playoff, whose two sides are fed by the two semifinals. It is a
    // second downstream bracket destination and is planned exactly like the winner
    // target, so correcting a semifinal can never leave the OLD loser in the
    // third-place match.
    const hasLoserTarget = meta != null && meta.is_bracket === true
      && meta.loser_target_round != null && meta.loser_target_bracket_position != null;
    const loserTargetSide: 'player1' | 'player2' = meta?.loser_target_side === 'player2' ? 'player2' : 'player1';

    let target: TournamentMatch | null = null;
    if (hasTarget) {
      target = await tournamentRepository.findBracketSlot(source.tournament_id, Number(source.competition_id), meta!.target_round!, meta!.target_bracket_position!);
    }
    let loserTarget: TournamentMatch | null = null;
    if (hasLoserTarget) {
      loserTarget = await tournamentRepository.findBracketSlot(source.tournament_id, Number(source.competition_id), meta!.loser_target_round!, meta!.loser_target_bracket_position!);
    }

    // Downstream observation — the winner target AND (GSK-3C) the third-place
    // target. Both are evaluated with the SAME pure guard, from the SAME place;
    // the first block reason wins. A destination with no shared Match contributes
    // no state (only the tournament-level block applies to it).
    const downstream = target != null && target.id != null
      ? await this.readDownstreamCorrectionState(target.match_id != null ? Number(target.match_id) : null)
      : null;
    const loserDownstream = loserTarget != null && loserTarget.id != null
      ? await this.readDownstreamCorrectionState(loserTarget.match_id != null ? Number(loserTarget.match_id) : null)
      : null;
    const reason = evaluateKnockoutCorrectionBlockReason({ tournamentStatus: t.status, downstream })
      ?? evaluateKnockoutCorrectionBlockReason({ tournamentStatus: t.status, downstream: loserDownstream });
    if (reason) {
      // The precise reason stays server-side; the client only ever sees the
      // generic, business-level message.
      console.warn('planKnockoutResultCorrection: blocked', {
        resultId: input.resultId, tournamentId: input.tournamentId, sourceSlotId: source.id,
        targetSlotId: target?.id ?? null, loserTargetSlotId: loserTarget?.id ?? null, reason,
      });
      throwKnockoutCorrectionBlocked(reason);
    }

    const seat = await this.resolveCorrectionSeat(source, input.resultParticipants);
    const loserSeat = this.planLoserSeat(loserTarget, loserTargetSide, seat);

    if (target == null || target.id == null) {
      // CASE A — no winner target: result + mirror only. A wired third-place
      // destination (defensive: not expected alongside a missing final target) is
      // still carried on the plan and reconciled by the executor.
      return {
        ...this.correctionPlanCaseA(input.resultId, input.sharedMatchId, input.tournamentId, source, targetSide),
        winnerParticipantId: seat.winnerParticipantId,
        winnerPrimaryUserId: seat.winnerPrimaryUserId,
        loserSeat,
      };
    }

    const correctionCase: KnockoutCorrectionCase = target.match_id != null ? 'C' : 'B';
    return {
      resultId: input.resultId,
      sourceSharedMatchId: input.sharedMatchId,
      tournamentId: input.tournamentId,
      sourceSlotId: Number(source.id),
      case: correctionCase,
      targetSlotId: Number(target.id),
      targetSharedMatchId: target.match_id != null ? Number(target.match_id) : null,
      targetSide,
      winnerParticipantId: seat.winnerParticipantId,
      winnerPrimaryUserId: seat.winnerPrimaryUserId,
      previousTargetParticipantId: targetSide === 'player1'
        ? (target.participant1_id != null ? Number(target.participant1_id) : null)
        : (target.participant2_id != null ? Number(target.participant2_id) : null),
      loserSeat,
    };
  }

  /**
   * GSK-3C — build the third-place destination seat from the resolved corrected
   * loser, or `null` when the source slot wires no `loser_target_*`.
   *
   * The seat is deliberately mirror-shaped with the winner target: CASE B when the
   * third-place slot has no shared Match (reseat only), CASE C when it has one and
   * it is still pre-start (retire + reseat + re-materialise).
   */
  private planLoserSeat(
    loserTarget: TournamentMatch | null,
    loserTargetSide: 'player1' | 'player2',
    seat: { loserParticipantId: number | null; loserPrimaryUserId: number | null },
  ): KnockoutCorrectionLoserSeat | null {
    if (!loserTarget || loserTarget.id == null) return null;
    return {
      targetSlotId: Number(loserTarget.id),
      targetSharedMatchId: loserTarget.match_id != null ? Number(loserTarget.match_id) : null,
      targetSide: loserTargetSide,
      case: loserTarget.match_id != null ? 'C' : 'B',
      previousParticipantId: loserTargetSide === 'player1'
        ? (loserTarget.participant1_id != null ? Number(loserTarget.participant1_id) : null)
        : (loserTarget.participant2_id != null ? Number(loserTarget.participant2_id) : null),
      participantId: seat.loserParticipantId,
      primaryUserId: seat.loserPrimaryUserId,
    };
  }

  /**
   * G8-D stale-plan guard (F1) — the LOCKED downstream slot must still be
   * compatible with the CASE this plan was built from, validated BEFORE any write.
   *
   * * CASE B (the plan saw NO shared Match): the slot must STILL hold none. A Match
   *   that appeared while the correction was in flight makes the plan stale;
   *   clearing `match_id` would orphan a playable Match (and leave its court
   *   allocated). Cancelling it is NOT an option here — `cancelTournamentMatch`
   *   runs on its own connection and can never join this transaction. Abort.
   * * CASE C (the plan explicitly scheduled the slot's Match for retirement): the
   *   slot may already be cleared, or must still point at THAT SAME Match. A
   *   different one is likewise a stale plan and is refused rather than orphaned.
   *
   * Aborts with the established conflict convention used for the sibling
   * slot-vanished checks in this same transaction (409 + reload-and-retry).
   */
  private assertCorrectionDestinationUnchanged(
    slot: TournamentMatch | null,
    plannedCase: 'B' | 'C',
    plannedSharedMatchId: number | null,
    destination: 'downstream' | 'third-place',
  ): void {
    if (slot == null) return;
    const current = slot.match_id != null ? Number(slot.match_id) : null;
    if (plannedCase === 'B') {
      if (current != null) {
        throw new ConflictError(
          `A ${destination} bracket match appeared while this correction was in flight — reload the bracket and try again`,
          ErrorCodes.TOURNAMENT_DRAW_NOT_FOUND,
        );
      }
      return;
    }
    if (current != null && Number(current) !== Number(plannedSharedMatchId)) {
      throw new ConflictError(
        `The ${destination} bracket match changed while this correction was in flight — reload the bracket and try again`,
        ErrorCodes.TOURNAMENT_DRAW_NOT_FOUND,
      );
    }
  }

  /**
   * G8-D-KO-CORRECTION — the corrected winner to seat, or `null` when there is
   * none to seat.
   *
   * M10 (G9-D3) parity: a participant that is NOT progression-eligible (e.g.
   * `withdrawn_after_start`) is never seated as the future progressing
   * participant. Exactly as forward progression leaves the target, the stale
   * side is CLEARED rather than replaced, leaving a lone slot for the opponent.
   */
  private async resolveCorrectionSeat(
    source: TournamentMatch,
    resultParticipants: Array<{ userId: number; side?: 'home' | 'away' | null; outcome: string }>,
  ): Promise<{
    winnerParticipantId: number | null;
    winnerPrimaryUserId: number | null;
    loserParticipantId: number | null;
    loserPrimaryUserId: number | null;
  }> {
    const winner = await this.classifyCorrectedWinner(source, resultParticipants);
    if (winner.kind === 'unresolvable') {
      throw new ConflictError(
        'The corrected result winner cannot be resolved to a single tournament participant',
        ErrorCodes.TOURNAMENT_PROGRESSION_AMBIGUOUS_WINNER,
      );
    }
    if (winner.kind === 'winner' && isTournamentParticipantProgressionEligible(winner.participantStatus)) {
      // GSK-3C — resolve the corrected LOSER in the same pass so the third-place
      // destination is updated consistently with the corrected result.
      const loser = await this.resolveCorrectedLoser(source, winner.participantId);
      return {
        winnerParticipantId: winner.participantId,
        winnerPrimaryUserId: winner.primaryUserId,
        ...loser,
      };
    }
    // No seatable winner (draw / no_result / ineligible winner): BOTH downstream
    // sides are cleared rather than left stale — forward-progression parity.
    return {
      winnerParticipantId: null,
      winnerPrimaryUserId: null,
      loserParticipantId: null,
      loserPrimaryUserId: null,
    };
  }

  /**
   * GSK-3C — the LOSING participant of the corrected source slot: the side that is
   * NOT the corrected winner (the SAME derivation forward progression uses). Never
   * a second resolution algorithm. Eligibility-gated: a non-progression-eligible
   * loser (e.g. `withdrawn_after_start`) is never seated — the stale third-place
   * side is CLEARED instead, exactly as an ineligible winner clears the target.
   */
  private async resolveCorrectedLoser(
    source: TournamentMatch,
    winnerParticipantId: number,
  ): Promise<{ loserParticipantId: number | null; loserPrimaryUserId: number | null }> {
    const loserParticipantId = Number(source.participant1_id) === Number(winnerParticipantId)
      ? (source.participant2_id != null ? Number(source.participant2_id) : null)
      : (Number(source.participant2_id) === Number(winnerParticipantId) && source.participant1_id != null
        ? Number(source.participant1_id)
        : null);
    if (loserParticipantId == null) return { loserParticipantId: null, loserPrimaryUserId: null };
    const loser = await participantDrawRepository.findParticipantById(loserParticipantId);
    if (!loser || !isTournamentParticipantProgressionEligible(loser.status)) {
      return { loserParticipantId: null, loserPrimaryUserId: null };
    }
    const loserPrimaryUserId = Number(source.participant1_id) === Number(loserParticipantId)
      ? (source.player1_id ?? null)
      : (source.player2_id ?? null);
    return { loserParticipantId, loserPrimaryUserId };
  }

  /** CASE A plan — nothing downstream to reconcile (no target, or no bracket slot). */
  private correctionPlanCaseA(
    resultId: number,
    sharedMatchId: number,
    tournamentId: number,
    source: TournamentMatch | null,
    targetSide: 'player1' | 'player2' | null,
  ): KnockoutCorrectionPlan {
    return {
      resultId,
      sourceSharedMatchId: sharedMatchId,
      tournamentId,
      sourceSlotId: source?.id != null ? Number(source.id) : 0,
      case: 'A',
      targetSlotId: null,
      targetSharedMatchId: null,
      targetSide,
      winnerParticipantId: null,
      winnerPrimaryUserId: null,
      previousTargetParticipantId: null,
      loserSeat: null,
    };
  }

  /** Read-only observation of the downstream shared Match for the guard. */
  private async readDownstreamCorrectionState(sharedMatchId: number | null): Promise<KnockoutCorrectionDownstreamState | null> {
    if (sharedMatchId == null) return null;
    const { matchService } = await import('../../match/application/services/match.service.js');
    const state = await matchService.inspectPreStartState(sharedMatchId);
    if (!state) return null;
    return { matchStatus: state.status, resultSubmissionStatus: state.result?.submissionStatus ?? null };
  }

  /**
   * G8-D-KO-CORRECTION — classify the CORRECTED result's winning participant.
   *
   * Reuses the existing participant-aware `resolveWinningParticipantForResult`
   * (singles / doubles / team, side + team_index aware via
   * tournament_participant_members) — never a second resolution algorithm and
   * never an "exactly two players" assumption. The only thing added here is the
   * three-way classification that the correction needs:
   *   * `no_winner`     — the corrected result has no winning side (draw,
   *                       no_result, abandoned). Legitimate: the stale seat is
   *                       cleared, exactly as forward progression behaves.
   *   * `winner`        — the corrected winner resolved to exactly one
   *                       participant of this tournament, with its roster.
   *   * `unresolvable`  — there IS a winner but it cannot be mapped to exactly
   *                       one participant (ambiguous / cross-tournament /
   *                       non-member). Never silently treated as "no winner":
   *                       the caller refuses the correction instead of clearing a
   *                       legitimately occupied seat.
   */
  private async classifyCorrectedWinner(
    source: TournamentMatch,
    resultParticipants: Array<{ userId: number; side?: 'home' | 'away' | null; outcome: string }>,
  ): Promise<
    | { kind: 'no_winner' }
    | { kind: 'winner'; participantId: number; primaryUserId: number; participantStatus: TournamentParticipantStatus }
    | { kind: 'unresolvable' }
  > {
    const winning = resultParticipants.find((p) => p.outcome === 'win');
    if (!winning || winning.side == null) return { kind: 'no_winner' };
    const resolved = await this.resolveWinningParticipantForResult(source, resultParticipants);
    if (!resolved) return { kind: 'unresolvable' };
    return {
      kind: 'winner',
      participantId: Number(resolved.participant.id),
      primaryUserId: resolved.primaryUserId,
      participantStatus: resolved.participant.status,
    };
  }

  /**
   * G8-D-KO-CORRECTION — execute a planned correction ATOMICALLY.
   *
   * `applyResultWrite(conn)` is invoked INSIDE the reconciling transaction with
   * the caller's connection, so the corrected result rows and the downstream
   * bracket reseat are committed together. The invariant this guarantees is the
   * one the business actually needs: the system is NEVER left with
   * `source = NEW WINNER` while `downstream = OLD WINNER`, and never with a
   * half-applied correction.
   *
   * Order of operations:
   *   0. CASE C pre-commit remediation — release the court and cancel the stale
   *      downstream Match through the EXISTING idempotent, tournament-aware
   *      services. This runs FIRST and on its own connections: until the stale
   *      Match is cancelled it is still startable, so a window in which the slot
   *      already shows the new player while a playable Match still holds the old
   *      one is unacceptable. If step 1 then fails, the leftover state (cancelled
   *      Match, stale seat) is fully recoverable by re-running the correction.
   *   1. ONE transaction — re-read the tournament, re-verify the SAME guard on
   *      the locked rows, apply the result write, project the corrected winner on
   *      the source slot, then reseat/clear the target.
   *   2. CASE C post-commit re-materialisation through the EXISTING
   *      idempotent, lock-safe, eligibility-gated `attachSharedMatchToTarget` —
   *      so exactly one shared Match can ever exist per target slot and the
   *      G9-C/G9-D3 guarantees are inherited rather than re-implemented.
   *   3. Realtime + audit, strictly AFTER a successful commit.
   */
  async reconcileKnockoutResultCorrection(
    plan: KnockoutCorrectionPlan,
    applyResultWrite: (conn: PoolConnection) => Promise<void>,
  ): Promise<KnockoutCorrectionOutcome> {
    const cancelled = {
      sharedMatchId: null as number | null, courtReleased: false,
      loserSharedMatchId: null as number | null, loserCourtReleased: false,
    };

    // ── 0. CASE C: retire the stale downstream Match (pre-commit, idempotent).
    if (plan.case === 'C' && plan.targetSharedMatchId != null) {
      const staleMatchId = plan.targetSharedMatchId;
      const { matchService } = await import('../../match/application/services/match.service.js');
      await matchService.cancelTournamentMatch(staleMatchId, 'knockout result corrected upstream');
      const { courtReservationService } = await import('../../booking/application/court-reservation.service.js');
      const release = await courtReservationService.releaseCourt(staleMatchId);
      cancelled.sharedMatchId = staleMatchId;
      cancelled.courtReleased = release.released === true;
    }

    // GSK-3C — the third-place destination may equally hold a stale pre-start
    // shared Match (both semifinal losers were already seated, so it was
    // materialised). Retire it the same idempotent way, FIRST, so the reseated
    // loser can never inherit a Match that still carries the old opponent.
    if (plan.loserSeat != null && plan.loserSeat.case === 'C' && plan.loserSeat.targetSharedMatchId != null) {
      const staleLoserMatchId = plan.loserSeat.targetSharedMatchId;
      const { matchService } = await import('../../match/application/services/match.service.js');
      await matchService.cancelTournamentMatch(staleLoserMatchId, 'knockout result corrected upstream');
      const { courtReservationService } = await import('../../booking/application/court-reservation.service.js');
      const release = await courtReservationService.releaseCourt(staleLoserMatchId);
      cancelled.loserSharedMatchId = staleLoserMatchId;
      cancelled.loserCourtReleased = release.released === true;
    }

    // ── 1. The single atomic correction transaction.
    const applied = await withTransaction(async (conn) => {
      const t = await tournamentRepository.findById(plan.tournamentId, conn);
      if (!t) throw new NotFoundError('Tournament', ErrorCodes.TOURNAMENT_NOT_FOUND);

      // Lock order: SOURCE then TARGET.
      //
      // This is deliberately the SAME order the forward-progression path uses
      // (`progressFromApprovedResult` updates the source slot and only then the
      // target), and the same order `attachSharedMatchToTarget` implicitly needs
      // (it locks the target alone). A consistent global order is what keeps a
      // correction that races a still-in-flight progression from deadlocking.
      // Forward-progression locking itself is untouched — nothing here weakens
      // it; this path simply joins the order it already established.
      const source = plan.sourceSlotId > 0
        ? await tournamentRepository.lockMatchById(plan.sourceSlotId, conn)
        : null;
      if (plan.sourceSlotId > 0 && !source) {
        throw new ConflictError('The corrected bracket slot no longer exists — reload the bracket and try again', ErrorCodes.TOURNAMENT_MATCH_NOT_FOUND);
      }
      const target = plan.targetSlotId != null ? await tournamentRepository.lockMatchById(plan.targetSlotId, conn) : null;
      if (plan.targetSlotId != null && target == null) {
        // The downstream slot vanished between the plan and the write — refuse
        // rather than commit a source-only correction.
        throw new ConflictError('The downstream bracket slot no longer exists — reload the bracket and try again', ErrorCodes.TOURNAMENT_DRAW_NOT_FOUND);
      }
      // GSK-3C — lock the THIRD-PLACE destination LAST (source → winner target →
      // third-place target). The order is stable for every correction, so a
      // correction racing another correction/progression cannot deadlock.
      const loserSlotId = plan.loserSeat?.targetSlotId ?? null;
      const loserTarget = loserSlotId != null ? await tournamentRepository.lockMatchById(loserSlotId, conn) : null;
      if (loserSlotId != null && loserTarget == null) {
        throw new ConflictError('The third-place bracket slot no longer exists — reload the bracket and try again', ErrorCodes.TOURNAMENT_DRAW_NOT_FOUND);
      }

      // G8-D stale-plan guard (F1) — validate BOTH locked destinations against the
      // CASE the plan was built from, BEFORE any write. A shared Match that appeared
      // after planning must never have its linkage cleared here: that would orphan a
      // playable Match (and strand its court). The whole correction is refused and
      // the caller reloads + retries. CASE C (a Match the plan explicitly retired)
      // is preserved — it is only refused when the linkage is no longer that Match.
      this.assertCorrectionDestinationUnchanged(
        target, plan.case === 'C' ? 'C' : 'B', plan.targetSharedMatchId, 'downstream',
      );
      if (plan.loserSeat != null) {
        this.assertCorrectionDestinationUnchanged(
          loserTarget, plan.loserSeat.case, plan.loserSeat.targetSharedMatchId, 'third-place',
        );
      }

      // Re-verify the SAME guard on the live rows, inside the same transaction
      // that performs the write. A downstream Match that started (or produced a
      // result) between the plan and here is now caught deterministically.
      if (plan.case === 'C' && target != null) {
        const downstream = await this.readDownstreamCorrectionState(
          target.match_id != null ? Number(target.match_id) : plan.targetSharedMatchId,
        );
        const reason = evaluateKnockoutCorrectionBlockReason({ tournamentStatus: t.status, downstream });
        if (reason) {
          console.warn('reconcileKnockoutResultCorrection: blocked on re-verify', { resultId: plan.resultId, targetSlotId: plan.targetSlotId, reason });
          throwKnockoutCorrectionBlocked(reason);
        }
      } else {
        const reason = evaluateKnockoutCorrectionBlockReason({ tournamentStatus: t.status, downstream: null });
        if (reason) throwKnockoutCorrectionBlocked(reason);
      }

      // GSK-3C — re-verify the THIRD-PLACE destination on its own locked row too.
      // A third-place Match that started, completed, was voided, or already holds a
      // result between the plan and here blocks the WHOLE correction (never a
      // half-applied reseat).
      if (plan.loserSeat != null && loserTarget != null) {
        const loserDownstream = await this.readDownstreamCorrectionState(
          loserTarget.match_id != null ? Number(loserTarget.match_id) : plan.loserSeat.targetSharedMatchId,
        );
        const reason = evaluateKnockoutCorrectionBlockReason({ tournamentStatus: t.status, downstream: loserDownstream });
        if (reason) {
          console.warn('reconcileKnockoutResultCorrection: blocked on third-place re-verify', {
            resultId: plan.resultId, loserTargetSlotId: plan.loserSeat.targetSlotId, reason,
          });
          throwKnockoutCorrectionBlocked(reason);
        }
      }

      // THE atomic write (corrected result + participant rows).
      await applyResultWrite(conn);

      // Source projection — the corrected winner, committed in the SAME
      // transaction as the downstream reseat below. CASE A with no bracket slot
      // (a tournament result whose slot row is gone) still updates the corrected
      // result atomically; there is simply no projection to refresh.
      if (source) {
        await tournamentRepository.updateMatch(plan.sourceSlotId, {
          winner_id: plan.winnerPrimaryUserId ?? null,
          status: 'completed',
          progression_state: 'completed',
        } as Partial<TournamentMatch>, conn);
      }

      let reseatedTargetSlotId: number | null = null;
      if (target != null && plan.targetSlotId != null) {
        const participantField = plan.targetSide === 'player2' ? 'participant2_id' : 'participant1_id';
        const userField = plan.targetSide === 'player2' ? 'player2_id' : 'player1_id';
        // CASE B: the seat only. CASE C: the seat AND the linkage back to the
        // canonical pre-match state, so the EXISTING attach path can rebuild it
        // exactly as it does after ordinary progression. `null` is applied by
        // updateMatch (only `undefined` is skipped), so `match_id` is genuinely
        // cleared and the slot can never point at two shared Matches.
        await tournamentRepository.updateMatch(plan.targetSlotId, ({
          match_id: null,
          progression_state: 'pending',
          status: 'scheduled',
          [participantField]: plan.winnerParticipantId,
          [userField]: plan.winnerPrimaryUserId,
        } as Partial<TournamentMatch>), conn);
        // Keep the in-memory row authoritative for the post-commit attach.
        (target as any)[participantField] = plan.winnerParticipantId;
        (target as any)[userField] = plan.winnerPrimaryUserId;
        (target as any).match_id = null;
        reseatedTargetSlotId = plan.targetSlotId;
      }

      // GSK-3C — reseat the corrected LOSER on the third-place destination, in the
      // SAME transaction and with the SAME shape as the winner seat (CASE B: seat
      // only. CASE C: seat + linkage cleared so the EXISTING attach path can
      // rebuild it). `null` clears the stale side instead of leaving the previous
      // semifinal loser there — no duplicate reseating, no unrelated slot touched.
      let reseatedLoserTargetSlotId: number | null = null;
      if (plan.loserSeat != null && loserTarget != null) {
        const loserParticipantField = plan.loserSeat.targetSide === 'player2' ? 'participant2_id' : 'participant1_id';
        const loserUserField = plan.loserSeat.targetSide === 'player2' ? 'player2_id' : 'player1_id';
        await tournamentRepository.updateMatch(plan.loserSeat.targetSlotId, ({
          match_id: null,
          progression_state: 'pending',
          status: 'scheduled',
          [loserParticipantField]: plan.loserSeat.participantId,
          [loserUserField]: plan.loserSeat.primaryUserId,
        } as Partial<TournamentMatch>), conn);
        (loserTarget as any)[loserParticipantField] = plan.loserSeat.participantId;
        (loserTarget as any)[loserUserField] = plan.loserSeat.primaryUserId;
        (loserTarget as any).match_id = null;
        reseatedLoserTargetSlotId = plan.loserSeat.targetSlotId;
      }

      return { tournament: t, target, loserTarget, reseatedTargetSlotId, reseatedLoserTargetSlotId, sourceUserIds: source ? [source.player1_id, source.player2_id] : [] };
    });

    // ── 2. CASE C: re-materialise through the EXISTING attach path.
    let rematerialisedSharedMatchId: number | null = null;
    let materialised = false;
    if (plan.case === 'C' && applied.target != null && plan.winnerParticipantId != null) {
      const attached = await this.attachSharedMatchToTarget(applied.target, applied.tournament);
      if (attached) {
        rematerialisedSharedMatchId = attached.matchId;
        materialised = attached.created;
      }
    }
    // GSK-3C — the third-place Match is re-materialised through the SAME
    // idempotent, lock-safe, eligibility-gated attach path; only when the slot now
    // holds two seated participants (the corrected loser + the sibling loser).
    let rematerialisedLoserSharedMatchId: number | null = null;
    let loserMaterialised = false;
    if (plan.loserSeat != null && plan.loserSeat.case === 'C' && applied.loserTarget != null && plan.loserSeat.participantId != null) {
      const attachedLoser = await this.attachSharedMatchToTarget(applied.loserTarget, applied.tournament);
      if (attachedLoser) {
        rematerialisedLoserSharedMatchId = attachedLoser.matchId;
        loserMaterialised = attachedLoser.created;
      }
    }

    // ── 3. Realtime + audit — strictly post-commit.
    await recordAudit({
      actorId: null,
      action: 'TOURNAMENT.KNOCKOUT_CORRECTION_RECONCILED',
      entityType: 'tournament_match',
      entityId: plan.targetSlotId ?? plan.sourceSlotId,
      afterState: {
        result_id: plan.resultId,
        tournament_id: plan.tournamentId,
        case: plan.case,
        source_slot_id: plan.sourceSlotId,
        target_slot_id: plan.targetSlotId,
        target_side: plan.targetSide,
        previous_target_participant_id: plan.previousTargetParticipantId,
        winner_participant_id: plan.winnerParticipantId,
        cancelled_shared_match_id: cancelled.sharedMatchId,
        rematerialised_shared_match_id: rematerialisedSharedMatchId,
        // GSK-3C — the third-place destination reconciled in the same transaction.
        loser_target_slot_id: plan.loserSeat?.targetSlotId ?? null,
        loser_target_side: plan.loserSeat?.targetSide ?? null,
        previous_loser_target_participant_id: plan.loserSeat?.previousParticipantId ?? null,
        loser_participant_id: plan.loserSeat?.participantId ?? null,
        cancelled_loser_shared_match_id: cancelled.loserSharedMatchId,
        rematerialised_loser_shared_match_id: rematerialisedLoserSharedMatchId,
      },
    });

    if (plan.case !== 'A' || plan.loserSeat != null) {
      // Reuse the EXISTING progression event: the frontend already refreshes the
      // bracket, the standings and the tournament detail on it. No new event
      // type, no socket.emit, nothing before commit.
      eventBusV2.emit('tournament:match-progressed', {
        tournamentId: plan.tournamentId,
        matchId: plan.sourceSharedMatchId,
        resultId: plan.resultId,
        winnerId: plan.winnerPrimaryUserId,
        participantWinnerId: plan.winnerParticipantId,
        fromSlotId: plan.sourceSlotId,
        toSlotId: plan.targetSlotId,
        // GSK-3C — the third-place destination reconciled by the same correction.
        loserToSlotId: plan.loserSeat?.targetSlotId ?? null,
        stageId: applied.target?.stage_id ?? applied.loserTarget?.stage_id ?? null,
        corrected: true,
        ...this.tournamentRealtimeScope(applied.tournament, [
          plan.winnerPrimaryUserId,
          ...applied.sourceUserIds,
          applied.target?.player1_id,
          applied.target?.player2_id,
          applied.loserTarget?.player1_id,
          applied.loserTarget?.player2_id,
        ]),
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(plan.tournamentId), aggregateVersion: 1,
      });
      if (materialised && rematerialisedSharedMatchId != null) {
        eventBusV2.emit('tournament:match-created', {
          tournamentId: plan.tournamentId,
          matchId: rematerialisedSharedMatchId,
          tournamentMatchId: plan.targetSlotId,
          winnerId: plan.winnerPrimaryUserId,
          participantWinnerId: plan.winnerParticipantId,
          ...this.tournamentRealtimeScope(applied.tournament, [plan.winnerPrimaryUserId]),
        } as Record<string, unknown>, {
          aggregateType: 'tournament', aggregateId: String(plan.tournamentId), aggregateVersion: 1,
        });
      }
      if (loserMaterialised && rematerialisedLoserSharedMatchId != null) {
        eventBusV2.emit('tournament:match-created', {
          tournamentId: plan.tournamentId,
          matchId: rematerialisedLoserSharedMatchId,
          tournamentMatchId: plan.loserSeat!.targetSlotId,
          winnerId: plan.loserSeat?.primaryUserId ?? null,
          participantWinnerId: plan.loserSeat?.participantId ?? null,
          ...this.tournamentRealtimeScope(applied.tournament, [
            applied.loserTarget?.player1_id,
            applied.loserTarget?.player2_id,
          ]),
        } as Record<string, unknown>, {
          aggregateType: 'tournament', aggregateId: String(plan.tournamentId), aggregateVersion: 1,
        });
      }
      // Standings + bracket targeted invalidation on the EXISTING lifecycle
      // event (`standings` is emitted today by result correction; `bracket` is
      // the new, equally generic invalidation hint for this reconciliation).
      eventBusV2.emit('tournament:updated', {
        tournamentId: plan.tournamentId,
        standings: true,
        bracket: true,
        ...this.tournamentRealtimeScope(applied.tournament),
      } as Record<string, unknown>, {
        aggregateType: 'tournament', aggregateId: String(plan.tournamentId), aggregateVersion: 1,
      });
    }

    return {
      case: plan.case,
      reseatedTargetSlotId: applied.reseatedTargetSlotId,
      cancelledSharedMatchId: cancelled.sharedMatchId,
      courtReleased: cancelled.courtReleased,
      rematerialisedSharedMatchId,
      // GSK-3C — the third-place destination reconciled in the same transaction.
      reseatedLoserTargetSlotId: applied.reseatedLoserTargetSlotId,
      cancelledLoserSharedMatchId: cancelled.loserSharedMatchId,
      rematerialisedLoserSharedMatchId,
    };
  }

  // ── G9-B: participant-aware winner resolution ─────────────────────────────

  /**
   * Resolve the winning TOURNAMENT PARTICIPANT of an approved bracket result.
   *
   * The shared Match Result is side-based: the winning SIDE (home/away) maps to
   * the slot's authoritative participant identity (participant1_id = home,
   * participant2_id = away). When the slot does not carry participant ids
   * (legacy generateBracket rows), the winner is resolved from the winning-side
   * user ids via tournament_participant_members (must map to EXACTLY ONE
   * participant of this tournament).
   *
   * Defensive validation (fails safely, never falls back to an arbitrary user):
   *   * every winning-side user must belong to the resolved participant
   *   * the participant must belong to the same tournament
   *   * the participant must be IDENTIFIABLE (active or withdrawn-after-start) so an
   *     in-progress/withdrawn winner can still be recorded authoritatively and then
   *     gated by the ACTIVE-only eligibility predicate at the seating/materialisation
   *     boundary (M10, G9-D3)
   *   * the participant must have a non-empty ACTIVE roster
   */
  private async resolveWinningParticipantForResult(
    source: TournamentMatch,
    resultParticipants: Array<{ userId: number; side?: 'home' | 'away' | null; outcome: string }>,
  ): Promise<{ participant: TournamentParticipant; roster: Array<TournamentParticipantMember & { full_name?: string | null }>; primaryUserId: number } | null> {
    const winningSide = resultParticipants.find((p) => p.outcome === 'win')?.side ?? null;
    if (winningSide == null) return null;
    const winningUserIds = resultParticipants
      .filter((p) => p.side === winningSide && p.outcome === 'win')
      .map((p) => Number(p.userId));
    const slotParticipantId = winningSide === 'home' ? source.participant1_id : source.participant2_id;
    const resolved = await this.resolveParticipantEntity(source.tournament_id, slotParticipantId, winningUserIds);
    if (!resolved) return null;
    // Every winning-side user MUST be an active member of the resolved participant —
    // never silently drop a member or advance a user from another participant.
    const rosterIds = new Set(resolved.roster.map((m) => Number(m.user_id)));
    const allOwned = winningUserIds.every((u) => rosterIds.has(u));
    if (!allOwned) return null;
    return resolved;
  }

  /**
   * Resolve a tournament participant entity + its full ACTIVE roster.
   *
   * `preferredParticipantId` is the authoritative slot identity when present
   * (G8 path); otherwise the participant is resolved from `fallbackUserIds`
   * (must map to exactly one participant within the tournament). Returns null
   * when the participant is missing, belongs to another tournament, is not
   * progression-eligible, has no active roster, or is ambiguous.
   */
  private async resolveParticipantEntity(
    tournamentId: number,
    preferredParticipantId: number | null | undefined,
    fallbackUserIds: number[],
  ): Promise<{ participant: TournamentParticipant; roster: Array<TournamentParticipantMember & { full_name?: string | null }>; primaryUserId: number } | null> {
    let participant: TournamentParticipant | null = null;
    if (preferredParticipantId != null) {
      participant = await participantDrawRepository.findParticipantById(Number(preferredParticipantId));
    } else if (fallbackUserIds.length > 0) {
      const memberRows = await participantMemberRepository.findActiveMembersByUserIds(tournamentId, fallbackUserIds);
      const participantIds = Array.from(new Set(memberRows.map((r) => r.participant_id)));
      if (participantIds.length !== 1) return null;
      participant = await participantDrawRepository.findParticipantById(participantIds[0]);
    }
    if (!participant || Number(participant.tournament_id) !== tournamentId) return null;
    if (participant.status !== 'active' && participant.status !== 'withdrawn_after_start') return null;
    const members = await participantMemberRepository.listMembersByParticipant(participant.id!);
    const roster = members
      .filter((m) => m.status === 'active')
      .sort((a, b) => Number(a.member_order) - Number(b.member_order) || Number(a.id ?? 0) - Number(b.id ?? 0));
    if (roster.length === 0) return null;
    return { participant, roster, primaryUserId: Number(roster[0].user_id) };
  }

  /** G9-B — the full ACTIVE member roster of a participant (authoritative table), ordered by member_order. */
  private async loadParticipantRoster(participantId: number): Promise<{ memberUserIds: number[] }> {
    const members = await participantMemberRepository.listMembersByParticipant(participantId);
    const active = members
      .filter((m) => m.status === 'active')
      .sort((a, b) => Number(a.member_order) - Number(b.member_order) || Number(a.id ?? 0) - Number(b.id ?? 0));
    return { memberUserIds: active.map((m) => Number(m.user_id)) };
  }

  // ── G9-D2: post-start withdrawal → lone-slot resolution ───────────────────

  /**
   * G9-D2 — resolve every future/unstarted tournament bracket slot occupied by a
   * participant that has just withdrawn AFTER the tournament started.
   *
   * Locked contract (M1/M2/M3/M4/M5/M9/M10):
   *   * A withdrawn participant is NEVER eligible — only an ACTIVE participant
   *     may be selected as the advancing side.
   *   * A slot with an ACTIVE opponent is resolved via the existing lone-slot /
   *     bye progression semantics (no Walkover Result, no second topology).
   *   * If a shared Match exists and has NOT started, it is cancelled with a
   *     NON-DESTRUCTIVE cancellation (match_participants preserved) and its
   *     tournament court reservation is released (idempotent, tournament-only).
   *   * In-progress / completed matches are never mutated by withdrawal.
   *   * A slot with no ACTIVE opponent is left unresolved (never advances the
   *     withdrawn participant).
   *
   * Idempotent: terminal slots are skipped, court release is a no-op when no
   * reservation exists, and a repeated call produces no duplicate effects.
   */
  async resolveWithdrawnSlots(tournamentId: number, withdrawnParticipantId: number): Promise<{ resolvedSlots: number; cancelledMatches: number; releasedCourts: number }> {
    const t = await this.getById(tournamentId);
    const matches = await tournamentRepository.findMatchesDetailed(tournamentId);
    let resolvedSlots = 0;
    let cancelledMatches = 0;
    let releasedCourts = 0;

    for (const slot of matches) {
      const slotId = Number(slot.participant1_id);
      const slotId2 = Number(slot.participant2_id);
      if (slotId !== withdrawnParticipantId && slotId2 !== withdrawnParticipantId) continue;

      // Terminal / already-resolved — never mutated.
      if (slot.progression_state === 'completed' || slot.progression_state === 'bye' || slot.progression_state === 'cancelled') continue;
      if (slot.status === 'completed' || (slot.status as string) === 'cancelled') continue;
      const sharedStatus = slot.shared_status ?? null;
      // M5 — an in-progress or completed shared Match is never touched by withdrawal.
      if (sharedStatus === 'in_progress' || sharedStatus === 'completed') continue;

      const opponentId = slotId === withdrawnParticipantId ? slotId2 : slotId;
      const isOpponentSide1 = slotId !== withdrawnParticipantId;

      // Opponent eligibility — M10: ACTIVE ONLY. Never null/non-null guessing.
      let opponent: { participant: TournamentParticipant; primaryUserId: number } | null = null;
      if (opponentId != null && opponentId !== withdrawnParticipantId && opponentId !== 0) {
        const candidate = await participantDrawRepository.findParticipantById(opponentId);
        if (candidate && candidate.status === 'active') {
          const roster = await this.loadParticipantRoster(opponentId);
          if (roster.memberUserIds.length > 0) {
            opponent = { participant: candidate, primaryUserId: roster.memberUserIds[0] };
          }
        }
      }

      // M3/M4 — an unstarted shared Match is cancelled (non-destructive) and its
      // tournament court reservation released (idempotent, tournament-only).
      if (slot.match_id != null && sharedStatus === 'closed') {
        const { matchService } = await import('../../match/application/services/match.service.js');
        await matchService.cancelTournamentMatch(Number(slot.match_id), `participant ${withdrawnParticipantId} withdrew after start`);
        cancelledMatches += 1;
        const { courtReservationService } = await import('../../booking/application/court-reservation.service.js');
        const release = await courtReservationService.releaseCourt(Number(slot.match_id));
        if (release.released) releasedCourts += 1;
      }

      // M1 — resolve the slot toward the ACTIVE opponent via lone-slot semantics.
      if (opponent != null) {
        await this.seatParticipantWinner(slot, opponent.participant.id!, opponent.primaryUserId);
        resolvedSlots += 1;
      }
    }

    await recordAudit({
      actorId: null,
      action: 'TOURNAMENT.WITHDRAWAL_RESOLVED',
      entityType: 'tournament_participant',
      entityId: withdrawnParticipantId,
      afterState: { tournament_id: tournamentId, resolvedSlots, cancelledMatches, releasedCourts },
    });
    // G9-D5-B — ALWAYS emit (payload unchanged). The withdrawn participant must
    // receive a processing confirmation even when nothing was resolved
    // (resolvedSlots === 0 && cancelledMatches === 0). Counts are carried as-is;
    // the notification engine dedups re-emissions per (user, event, tournament).
    eventBusV2.emit('tournament:withdrawal-resolved', {
      tournamentId,
      withdrawnParticipantId,
      resolvedSlots,
      cancelledMatches,
      releasedCourts,
      ...this.tournamentRealtimeScope(t, [withdrawnParticipantId]),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(tournamentId), aggregateVersion: 1,
    });
    return { resolvedSlots, cancelledMatches, releasedCourts };
  }

  /**
   * G9-D2 (M5×M10) — the sole ACTIVE participant present on a target slot, used
   * to advance a lone slot after a withdrawn winner is barred from progressing.
   */
  private async resolveActiveLoneParticipant(slot: TournamentMatch): Promise<{ primaryUserId: number } | null> {
    const sideId = slot.participant1_id != null ? Number(slot.participant1_id) : slot.participant2_id != null ? Number(slot.participant2_id) : null;
    if (sideId == null) return null;
    const participant = await participantDrawRepository.findParticipantById(sideId);
    if (!participant || participant.status !== 'active') return null;
    const roster = await this.loadParticipantRoster(sideId);
    if (roster.memberUserIds.length === 0) return null;
    return { primaryUserId: roster.memberUserIds[0] };
  }

  /**
   * @deprecated T-B — legacy cosmetic result path. Writes to
   * `tournament_match_results` and emits the dead `match.result.recorded`
   * event; it does NOT drive bracket progression. Retained ONLY for historical
   * audit compatibility — new results MUST use `recordSharedResult` (the
   * authoritative shared Match Result lifecycle).
   */
  async recordMatchResult(matchId: number, winnerId: number, homeScore?: string, awayScore?: string, scoreDetails?: string, enteredBy?: number): Promise<void> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Match', ErrorCodes.MATCH_NOT_FOUND);

    await tournamentRepository.createMatchResult({
      match_id: matchId,
      winner_id: winnerId,
      home_score: homeScore,
      away_score: awayScore,
      score_details: scoreDetails,
      entered_by: enteredBy!,
    });

    await tournamentRepository.updateMatchStatus(matchId, 'completed', winnerId);

    if (match.tournament_id) {
      await tournamentRepository.recalculateStandings(match.tournament_id, match.group_id ?? undefined);
    }

    eventBusV2.emit('match.result.recorded', { matchId, winnerId } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(match.tournament_id), aggregateVersion: 1,
    });
  }

  async assignCourt(matchId: number, resourceId: number): Promise<void> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Match', ErrorCodes.MATCH_NOT_FOUND);
    await tournamentRepository.assignCourt(matchId, resourceId);
  }

  async assignReferee(matchId: number, refereeId: number): Promise<void> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Match', ErrorCodes.MATCH_NOT_FOUND);
    await tournamentRepository.assignReferee(matchId, refereeId);
    await this.emitRefereeAssigned(match, refereeId, 'tournament');
  }

  // ── T-B: shared playable Match lifecycle bridge ────────────────────────────
  //
  // Tournament matches are ORCHESTRATED through the EXISTING shared Match /
  // Match Session / Match Result lifecycle. No tournament-specific session,
  // booking, court or result engine exists. A "start" only means "this match
  // is now being played" — it never invents a court reservation or schedule.

  /**
   * T-B — start a Tournament Match through the shared Match Session lifecycle.
   * `sessionService.start` requires the shared Match to be `closed` (tournament
   * matches are created `closed`), creates the `match_sessions` row (idempotent
   * — a second call throws SESSION_EXISTS), sets the shared Match to
   * `in_progress` and emits the canonical `session:started` event. The match
   * status is mirrored onto the bracket slot for display.
   */
  async startTournamentMatch(matchId: number, actorId: number): Promise<TournamentMatch> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Tournament match', ErrorCodes.TOURNAMENT_NOT_FOUND);
    if (match.match_id == null) {
      throw new ConflictError('This tournament match has no shared Match — cannot start it', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    const { matchService } = await import('../../match/application/services/match.service.js');
    await matchService.startMatch(match.match_id);
    await tournamentRepository.updateMatch(match.id!, { status: 'in_progress' });
    await recordAudit({ actorId, action: 'tournament.match.started', entityType: 'tournament_match', entityId: match.id, afterState: { shared_match_id: match.match_id } });
    // session:started is not socket-bridged; match:updated is. Emit both so the
    // admin/org match lists refresh live without a manual reload.
    eventBusV2.emit('match:updated', { matchId: match.match_id } as Record<string, unknown>, {
      aggregateType: 'match', aggregateId: String(match.match_id), aggregateVersion: 1,
    });
    return (await tournamentRepository.findMatchById(matchId))!;
  }

  /**
   * T-B — complete the shared Match Session of a Tournament Match. Delegates to
   * `sessionService.complete` (requires an in-progress session; records
   * `ended_at`, the source of `played_at`, and emits `session:completed`).
   */
  async completeTournamentMatch(matchId: number, actorId: number): Promise<TournamentMatch> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Tournament match', ErrorCodes.TOURNAMENT_NOT_FOUND);
    if (match.match_id == null) {
      throw new ConflictError('This tournament match has no shared Match — cannot complete it', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    const { matchService } = await import('../../match/application/services/match.service.js');
    await matchService.completeMatch(match.match_id);
    await tournamentRepository.updateMatch(match.id!, { status: 'completed' });
    await recordAudit({ actorId, action: 'tournament.match.completed', entityType: 'tournament_match', entityId: match.id, afterState: { shared_match_id: match.match_id } });
    eventBusV2.emit('match:updated', { matchId: match.match_id } as Record<string, unknown>, {
      aggregateType: 'match', aggregateId: String(match.match_id), aggregateVersion: 1,
    });
    return (await tournamentRepository.findMatchById(matchId))!;
  }

  /**
   * T-B — record a Tournament Match result through the AUTHORITATIVE shared
   * Match Result lifecycle. The operator (admin/org staff) submits on behalf of
   * the match via the manage-guarded `actorIsOperator` option; the shared
   * rules engine validates against the FROZEN format/rule snapshots, the shared
   * state machine (pending_confirmation → accepted/disputed/auto-approved)
   * drives approval, and the existing progression listener consumes the
   * `match:result-approved` event to propagate the winner.
   *
   * The legacy `recordMatchResult` path is NOT used for new results.
   */
  async recordSharedResult(
    matchId: number,
    actorId: number,
    payload: RawMatchResultPayload,
    ip?: string,
  ): Promise<{ sharedMatchId: number; resultId: number }> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Tournament match', ErrorCodes.TOURNAMENT_NOT_FOUND);
    if (match.match_id == null) {
      throw new ConflictError('This tournament match has no shared Match — record the result on the shared Match instead', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    const { matchResultService } = await import('../../match-result/application/match-result.service.js');
    const record = await matchResultService.submitMatchResult(match.match_id, actorId, payload, ip, { actorIsOperator: true });
    await tournamentRepository.updateMatch(match.id!, { score_summary: record.finalResult?.scoreSummary ?? null });
    return { sharedMatchId: match.match_id, resultId: record.id };
  }

  /**
   * Administrative tournament-result approval (Super Admin / tournament creator /
   * owning-organisation admin). Approves the PENDING shared result of a specific
   * tournament match through the SAME canonical result-approval service
   * (`acceptResult` with the administrative path), so winner persistence,
   * bracket progression, standings and `match:result-approved` stay identical to
   * the player-accept flow. Only a `pending_confirmation` result of THIS match is
   * accepted; `approvePending`'s optimistic guard makes a duplicate/conflicting
   * approval fail closed. The route layer enforces authorisation + tenancy.
   */
  async approveTournamentMatchResult(matchId: number, actorId: number, ip?: string): Promise<{ sharedMatchId: number; resultId: number; submissionStatus: string }> {
    const match = await tournamentRepository.findMatchById(matchId);
    if (!match) throw new NotFoundError('Tournament match', ErrorCodes.TOURNAMENT_NOT_FOUND);
    if (match.match_id == null) {
      throw new ConflictError('This tournament match has no shared Match — approve the result on the shared Match instead', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    const { matchResultService } = await import('../../match-result/application/match-result.service.js');
    const record = await matchResultService.acceptResult(match.match_id, actorId, ip, { administrative: true });
    return { sharedMatchId: match.match_id, resultId: record.id, submissionStatus: record.submissionStatus };
  }

  /**
   * G8-A — mirror an approved shared result onto the bracket-slot projection.
   * `winner_id` is a PROJECTION of the authoritative match_result_records state
   * (never written by controllers and never an independent authority). It is
   * what recalculateStandings consumes, so Round-Robin standings stay correct.
   * Draw/abandoned results clear the winner projection (draws are not scored by
   * the current product rules).
   */
  async syncSharedResultMirror(resultId: number): Promise<{ tournamentId: number | null; updated: boolean }> {
    const record = await matchResultRepository.findById(resultId);
    if (!record) return { tournamentId: null, updated: false };
    const match = await tournamentRepository.findMatchBySharedMatchId(record.matchId);
    if (!match) return { tournamentId: null, updated: false };

    // G8-D-MINIMAL — a no-result expiry record carries `finalResult == null`
    // (markExpiredNoResult inserts without a final_result). It still resolves
    // the tournament match projection to completed with NO winner, exactly like
    // a draw is mirrored today (winner_id = null, no standings points, never a
    // progression side effect). The standings query already filters
    // `winner_id IS NOT NULL`, so this recompute is idempotent and point-neutral.
    const winner = record.finalResult?.winner;
    const winnerId = winner === 'home' ? match.player1_id : winner === 'away' ? match.player2_id : null;

    await tournamentRepository.updateMatch(match.id!, {
      status: 'completed',
      score_summary: record.finalResult?.scoreSummary ?? null,
      winner_id: winnerId,
    });

    return { tournamentId: match.tournament_id, updated: true };
  }

  /**
   * G8-A — result correction reconciliation: refresh the projection and
   * recompute standings (idempotent). Bracket progression is intentionally NOT
   * re-run here (would risk duplicate next-match materialisation); correction
   * after irreversible progression is a G8-D business decision.
   */
  async recalculateStandingsForResult(resultId: number): Promise<void> {
    const { tournamentId, updated } = await this.syncSharedResultMirror(resultId);
    if (!tournamentId || !updated) return;
    await this.recalculateStandings(tournamentId);
    const t = await this.getById(tournamentId);
    eventBusV2.emit('tournament:updated', {
      tournamentId,
      standings: true,
      ...this.tournamentRealtimeScope(t),
    } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(tournamentId), aggregateVersion: 1,
    });
  }

  /** T-B — bracket slots joined to their shared Match context (admin/org result screen). */
  async getMatchesDetailed(tournamentId: number) {
    return tournamentRepository.findMatchesDetailed(tournamentId);
  }

  /** Emit referee:assigned with the referee's user_id (non-fatal). */
  private async emitRefereeAssigned(match: any, refereeId: number, matchType: 'league' | 'tournament'): Promise<void> {
    try {
      const userId = await tournamentRefereeRepository.findActiveUserId(refereeId);
      if (!userId) return;
      eventBusV2.emit('referee:assigned', {
        matchId: Number(match.id),
        refereeId,
        userId,
        matchType,
      } as any);
    } catch (err) {
      // Notification emission is non-fatal; assignment already persisted.
      console.error('emitRefereeAssigned failed', err);
    }
  }

  async recalculateStandings(tournamentId: number): Promise<void> {
    await this.getById(tournamentId);
    await tournamentRepository.recalculateStandings(tournamentId);
  }

  async getDashboard() {
    return tournamentRepository.getDashboard();
  }

  async getBracket(tournamentId: number) {
    return tournamentRepository.findMatches(tournamentId);
  }

  async getStandings(tournamentId: number, groupId?: number) {
    return tournamentRepository.getStandings(tournamentId, groupId);
  }

  async getMatches(tournamentId: number) {
    return tournamentRepository.findMatchesDetailed(tournamentId);
  }

  async getGroups(tournamentId: number) {
    return tournamentRepository.findGroups(tournamentId);
  }

  async getRegistrations(tournamentId: number) {
    return tournamentRepository.findRegistrationsByTournament(tournamentId);
  }

  /** Group 5A — MIXED tournament stages. */
  async createStage(tournamentId: number, data: Partial<TournamentStage>): Promise<TournamentStage> {
    const t = await this.getById(tournamentId);
    if (data.match_format_id != null && data.rule_set_id != null) {
      await this.assertMatchFormatRuleSetPair(data.match_format_id, data.rule_set_id);
    }
    if (data.match_format_id != null && data.rule_set_id == null) {
      throw new ConflictError('A stage with a Match Format must also configure a Rule Set', ErrorCodes.TOURNAMENT_INVALID_FORMAT);
    }
    // G11.18 Phase 3 — a stage belongs to ONE competition (default when omitted).
    const competition = await competitionService.resolveRegistrationCompetition(tournamentId, data.competition_id ?? null);
    const id = await tournamentRepository.createStage({ ...data, tournament_id: tournamentId, competition_id: competition?.id ?? null });
    const stage = (await tournamentRepository.findStages(tournamentId)).find((s) => s.id === id);
    if (!stage) throw new NotFoundError('Stage', ErrorCodes.TOURNAMENT_GROUP_NOT_FOUND);
    // G11.14 — `tournament.stage-created` (dot-form) silently vanished in the
    // socket mapper (`mapDomainEvent` routes on the colon prefix). The colon
    // form now maps to `tournament.stage-created` through the standard map.
    eventBusV2.emit('tournament:stage-created', { tournamentId, stageId: id, name: stage.name, progressionFormat: stage.progression_format } as Record<string, unknown>, {
      aggregateType: 'tournament', aggregateId: String(tournamentId), aggregateVersion: 1,
    });
    return stage;
  }

  async getStages(tournamentId: number) {
    return tournamentRepository.findStages(tournamentId);
  }
}

export const tournamentService = new TournamentService();
