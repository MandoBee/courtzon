/**
 * Role â†’ permission matching rules for sync-role-permissions.mjs
 * Super Admin is handled separately (all permissions).
 *
 * 10 global template roles (no org clones).
 */

const ADMIN_ONLY_PREFIXES = [
  'users.',
  'roles.',
  'permissions.',
  'ui-permissions.',
  'organisations.view',
  'organisations.create',
  'organisations.delete',
  'organisations.verify',
  // Identity fields are super-admin-managed: orgs/sellers can view them
  // read-only on their profile screen but never change them.
  'organisations.edit.name',
  'organisations.edit.org-type',
  'organisations.edit.country',
  'organisation-types.',
  'subscription.',
  'cms.',
  'audit.',
  'marketplace.admin.',
  'admin.',
  'platform.',
  'platform-contact.',
  'feature-flags.',
  'app-settings.',
  'design-tokens.',
  'appearance.',
  'translations.',
  'translation-keys.',
  'reports.',
  'countries.',
  'currencies.',
  'banks.',
  'brands.',
  'tags.',
  'sport-categories.',
  'settings.',
  'sidebar.layout.manage',
  'security.',
  'monitoring.',
  'scheduled-jobs.',
  'contact-submissions.',
  'approvals.',
  'commission-rules.',
  'payment-methods.',
  'payment-gateways.',
  'resource-types.',
  'sports.edit',
  'sports.create',
  'sports.delete',
  // Phase A — platform sport configuration (formats + versioned rule sets) is a
  // Super-Admin-only capability: it drives scoring for every sport/format, so no
  // org or player role may hold these keys. master-admin receives them explicitly.
  'sports.formats.',
  'sports.rule-sets.',
  'amenities.',
  'support.',
  'coupons.admin',
  'settlements.admin',
  'notifications.',
  'academy.',
  'tournament.',
  'season.',
  'league.',
  'inventory.',
  'accounting.',
  'crm.',
  'hr.',
  'bi.',
  'sports-engine.',
  'integration.',
  'mobile.',
  'matches.result.manage',
  'matches.result.rules.manage',
  'matches.admin.view',
];

function isAdminOnlyKey(key) {
  return ADMIN_ONLY_PREFIXES.some((p) => key === p || key.startsWith(p));
}

// ── Inventory (P1 — organisation-scoped Inventory) ──────────────────────────
// Mirrors backend/src/modules/rbac/domain/org-permission-policy.ts.
// `inventory.` stays in ADMIN_ONLY_PREFIXES; only the exact keys below are
// granted, and only to the listed roles. A future `inventory.*` key remains
// fail-closed until it is reviewed.
const INVENTORY_ORG_ASSIGNABLE_KEYS = [
  'inventory.warehouses.view',
  'inventory.warehouses.manage',
  'inventory.suppliers.view',
  'inventory.suppliers.manage',
  'inventory.purchase-orders.view',
  'inventory.purchase-orders.manage',
  'inventory.stock.view',
  'inventory.stock.adjust',
  'inventory.transfers.view',
  'inventory.transfers.create',
  'inventory.transfers.complete',
  'inventory.transfers.cancel',
  'inventory.logs.view',
  'inventory.reports.view',
  'inventory.reports.export',
];

const INVENTORY_ROLE_GRANTS = {
  'org-admin': new Set(INVENTORY_ORG_ASSIGNABLE_KEYS),
  'marketplace-manager': new Set([
    'inventory.warehouses.view',
    'inventory.warehouses.manage',
    'inventory.stock.view',
    'inventory.stock.adjust',
    'inventory.transfers.view',
    'inventory.transfers.create',
    'inventory.transfers.complete',
    'inventory.transfers.cancel',
    'inventory.logs.view',
  ]),
  accountant: new Set([
    'inventory.warehouses.view',
    'inventory.stock.view',
    'inventory.transfers.view',
    'inventory.logs.view',
    'inventory.reports.view',
    'inventory.reports.export',
  ]),
  receptionist: new Set([
    'inventory.warehouses.view',
    'inventory.stock.view',
    'inventory.transfers.view',
  ]),
};

function canOrgRoleReceiveInventoryPermission(templateSlug, permissionKey) {
  return INVENTORY_ROLE_GRANTS[templateSlug]?.has(permissionKey) ?? false;
}

// Academy management is an org-scoped admin capability: org admins manage their
// org/branch academies; master-admin and academy-manager manage platform
// academies. These roles may hold academy.* admin keys despite the generic
// ADMIN_ONLY_PREFIXES deny (players keep only academy.view/enroll/self_enroll).
const ACADEMY_ADMIN_ROLES = new Set(['org-admin', 'master-admin', 'academy-manager']);
function canManageAcademy(templateSlug, permissionKey) {
  return ACADEMY_ADMIN_ROLES.has(templateSlug)
    && (permissionKey.startsWith('academy.') || permissionKey.startsWith('sidebar.academy'));
}

// Refund Engine — the owning organisation bears the refund cost, so its finance
// roles also operate refund cases. Keys are explicit (never inherited through a
// broad financial prefix) and separation of duties (approver != payout
// confirmer) is enforced per user in the refund service.
const REFUND_ENGINE_ROLES = new Set(['org-admin', 'accountant', 'finance-manager', 'master-admin']);
const REFUND_ENGINE_KEYS = new Set([
  'refunds.view',
  'refunds.request',
  'refunds.approve',
  'refunds.reject',
  'refunds.payout',
  'refunds.payout.confirm',
  'refunds.retry',
  'refunds.export',
]);

function matchesAny(key, patterns) {
  return patterns.some((re) => re.test(key));
}

/**
 * D4 Expanded (C6) — true when a permission key represents a data-export action.
 *
 * Matches `reports.export`, `accounting.export`, and future nested variants such
 * as `reports.export.csv`, while leaving unrelated keys (`export.reports`,
 * `reports.exports`, `reports.myexport`) untouched.
 */
function isExportPermission(permissionKey) {
  return /\.export(?:\.|$)/.test(permissionKey);
}

// P0-1 (upload authorization hardening): which template roles may upload their
// own content (files.upload) versus which may view/delete arbitrary uploads
// (files.view / files.delete). Super Admin is handled separately (all).
const FILES_UPLOAD_ROLES = new Set([
  'player',
  'coach',
  'independent_coach',
  'resident_coach',
  'org-admin',
  'shop-admin',
  'branch-mgr',
  'resource-mgr',
  'master-admin',
  'court-manager',
  'marketplace-manager',
  'content-manager',
]);

const FILES_VIEW_ROLES = new Set([
  'master-admin',
  'court-manager',
  'marketplace-manager',
  'content-manager',
  'auditor',
  'read-only-admin',
]);

// Delete of arbitrary uploads is restricted to file-management roles (not
// read-only/audit roles).
const FILES_DELETE_ROLES = new Set([
  'master-admin',
  'court-manager',
  'marketplace-manager',
  'content-manager',
]);

// Part 6/7 — org staff (org admin / branch manager / resource manager) may edit,
// replace and finalise saved match scores for matches in their org. Without this,
// the ADMIN_ONLY_PREFIXES block (matches.result.manage) would leave org roles
// unable to review/correct disputed or incorrect scores.
const ORG_RESULT_MANAGE_ROLES = new Set(['org-admin', 'branch-mgr', 'resource-mgr']);
function canManageMatchResults(templateSlug, permissionKey) {
  return ORG_RESULT_MANAGE_ROLES.has(templateSlug)
    && (permissionKey === 'matches.result.manage' || permissionKey === 'matches.result.rules.manage');
}

// Phase A — Super Admin sport configuration (formats + versioned rule sets) is
// a platform capability hidden behind ADMIN_ONLY_PREFIXES. Only master-admin
// receives it explicitly (super_admin is handled separately = all permissions).
// Org/player/referee roles are intentionally denied even the .view keys.
const SPORT_CONFIG_PREFIXES = ['sports.formats.', 'sports.rule-sets.'];
function canManageSportConfig(templateSlug, permissionKey) {
  return templateSlug === 'master-admin'
    && SPORT_CONFIG_PREFIXES.some((p) => permissionKey.startsWith(p));
}

// ── Tournament management is an organisation-ADMIN capability (Group 5B UAT) ──
// Genuine organisation-administrator roles (org-admin; master-admin platform
// equivalent) receive the SHARED create-screen field permissions
// (tournaments.create.*) in addition to the org-scoped org.tournaments.* keys
// (already granted via /^org\./). Sellers and operational roles are explicitly
// excluded — the grant is admin-template-scoped, never an indiscriminate
// `tournaments.*` grant to every role.
const TOURNAMENT_ADMIN_ROLES = new Set(['org-admin', 'master-admin']);
function canManageTournaments(templateSlug, permissionKey) {
  return TOURNAMENT_ADMIN_ROLES.has(templateSlug)
    && (permissionKey === 'tournaments.create' || permissionKey.startsWith('tournaments.create.'));
}

// ── G11.20 — Competition Category Management ──────────────────────────────
// `tournament.competition.*` sits inside the ADMIN_ONLY_PREFIXES `tournament.`
// family, so without an explicit grant NO role would ever receive it and the
// management routes would 403 for everyone. The grant is deliberately scoped to
// the same tournament-admin roles that already hold `org.tournaments.manage`
// (the capability these routes extend) — never opened to players, sellers or
// operational roles.
const TOURNAMENT_COMPETITION_MANAGE_ROLES = new Set(['org-admin', 'master-admin']);
function canManageTournamentCompetitions(templateSlug, permissionKey) {
  return TOURNAMENT_COMPETITION_MANAGE_ROLES.has(templateSlug)
    && permissionKey.startsWith('tournament.competition.');
}

// ── Group 1C — platform Tournament Admin Workbench (master-admin navigation) ──
// master-admin is a genuine platform ADMIN; it must be able to REACH the existing
// Tournament Admin Workbench screens (dashboard / list / bracket-types)
// through the normal sidebar navigation AND pass the existing route guards.
// Only EXISTING Workbench keys are granted — no new keys, no role taxonomy change.
// The singular `tournament.*` family IS the Workbench backend authorization; the
// `sidebar.tournament*` family is the sidebar nav; `admin-tournaments.view` is the
// page-level gate used by every Workbench screen; `tournaments.edit/delete` are the
// list/detail action buttons on those same screens.
const TOURNAMENT_WORKBENCH_KEYS = new Set([
  'sidebar.tournament',
  'sidebar.tournament-dashboard',
  'sidebar.tournament-list',
  'admin-tournaments.view',
  'tournament.bracket-types.view',
  'tournament.bracket-types.manage',
  'tournament.view',
  'tournament.dashboard.view',
  'tournament.create',
  // G11 Phase 3 — a tournament is ALWAYS owned by an organisation (the CourtZon
  // platform never creates, owns, funds, or recognises one). `tournament.create`
  // is now purely the UI gate for the Workbench create screen; the screen itself
  // requires this key to pick the owning organisation and then submits through
  // the authoritative organisation-scoped route `POST /org/:orgId/tournaments`.
  // The removed `POST /admin/tournaments` route is what used to make it a
  // backend capability, so there is no longer a platform-wide create path.
  'tournament.create.organisation',
  'tournament.update',
  'tournament.publish',
  'tournament.delete',
  'tournament.register',
  'tournament.manage',
  'tournament.result.manage',
  'tournaments.edit',
  'tournaments.delete',
  // G11.5 — prize payout management (workbench route guards + actions).
  'tournaments.awards.view',
  'tournaments.awards.grant',
  'tournaments.awards.refund',
  'tournaments.awards.withdraw',
]);
function canAccessTournamentWorkbench(templateSlug, permissionKey) {
  return templateSlug === 'master-admin' && TOURNAMENT_WORKBENCH_KEYS.has(permissionKey);
}

// Seller/shop-admin roles must NEVER receive tournament administration — the
// tournament capability is organisation-ADMIN only. Explicit deny (defense in
// depth): even if SHOP_ADMIN_PATTERNS were later broadened, sellers stay out.
const SHOP_ADMIN_DENY_TOURNAMENT_KEYS = new Set([
  'org.sidebar.tournaments',
  'org.tournaments.view',
  'org.tournaments.create',
  'org.tournaments.update',
  'org.tournaments.publish',
  'org.tournaments.delete',
  'org.tournaments.manage',
  'org.tournaments.register',
  'org.tournaments.result.manage',
]);
function isSellerDeniedTournamentKey(permissionKey) {
  return permissionKey === 'tournaments.create'
    || permissionKey.startsWith('tournaments.create.')
    || SHOP_ADMIN_DENY_TOURNAMENT_KEYS.has(permissionKey);
}

const PLAYER_PATTERNS = [
  /^home\./,
  /^profile\./,
  /^bookings\.(view|create|cancel|apply|manage-applicants|matchmaking)$/,
  /^bookings\.create\./,
  /^marketplace\.(view|cart(\.view)?|order(\.view)?|wishlist(\.view)?|addresses(\.manage)?|complaints\.(submit|view))$/,
  // P1-01: free-selling is a PLAYER capability keyed by the player-specific
  // permissions. `marketplace.sell` belongs to shop/org seller roles and is
  // never granted to players.
  /^marketplace\.player\.(status|activate)$/,
  /^marketplace\.player-products\.manage$/,
  // Player-facing coach capabilities only. Coach administration (verify /
  // approve / delete / assign / toggle) and coach-side session operations are
  // denied. Profile + organisation-agreement management stay self-scoped (the
  // caller's own coach profile only). A player applying to become a coach still
  // needs manage_profile + the profile.edit.* field keys to build their profile.
  /^coaches\.(view|apply|book|profile|manage_profile|manage_agreements|profile\.edit\.|availability\.manage|invites\.respond|reviews\.create)/,
  /^academies\.(view|enroll)$/,
  /^academy\.(view|enroll|payment\.(view|charge))$/,
  /^tournament\.(view|register)$/,
  /^player\./,
  /^player\.tournaments\.team\.(create|join|invite)$/,
  // G11.3 — the player's own registration full-refund request action.
  // G11.8 — player self-service cancellation of their OWN registration.
  /^tournaments\.(view|registration\.(cancel|refund-request))$/,
  // Player community capabilities only; event deletion is an admin action.
  /^community\.(events\.view|create_events|chat\.(view|send))$/,
  /^branches\.(request-access|view)$/,
  /^organisations\.storefront\./,
  // Wallet payout stays a player capability (financial.withdraw intentionally
  // preserved); no platform/finance administration keys.
  /^financial\.(wallet\.(view|deposit|deposit\.payment-method|withdraw)|withdraw|payment\.(charge|confirm|view))$/,
  // matches.manage is retained for match CREATORS; every route verifies
  // ownership server-side.
  /^matches\.(view|apply|cancel|manage|result\.(submit|accept|dispute|rules))$/,
  /^notifications\.view$/,
  /^sports\.view$/,
  /^academy\.self_enroll$/,
  /^league\.self_register$/,
];

// Player-facing keys whose `academy.`/`tournament.`/`league.` prefixes are
// admin-only by default but are required for public/self-service endpoints.
const PLAYER_EXPLICIT_KEYS = new Set([
  'academy.view',
  'academy.enroll',
  'academy.self_enroll',
  'academy.payment.view',
  'academy.payment.charge',
  'tournament.view',
  'tournament.register',
  'league.self_register',
  // P1-01 — free-selling for players is keyed by the player-specific
  // permissions, never by the seller/org `marketplace.sell`.
  'marketplace.player.activate',
  'marketplace.player-products.manage',
]);

// Coach-side session lifecycle actions that must NOT leak to players via the
// broad /^coaches\./ pattern. These are coach-side session management verbs.
const PLAYER_DENY_KEYS = new Set([
  'coaches.complete_session',
  'coaches.confirm_session',
  'coaches.no_show',
  'coaches.respond_request',
  'coaches.start_session',
  // Service-location selection is a coach-side decision (explicit branch
  // opt-in). Players must never hold the manage permission.
  'coaches.service_locations.manage',
  // P1-01 — defence in depth: coach administration + coach-side operations are
  // never player capabilities, even if a future pattern accidentally matches.
  'coaches.verify',
  'coaches.approve',
  'coaches.delete',
  'coaches.assign',
  'coaches.toggle',
  'coaches.create_sessions',
  'coaches.sessions.view',
  // Community administration (deleting events) is an admin action.
  'community.delete_events',
]);

const ORG_ADMIN_PATTERNS = [
  /^org\./,
  /^organisations\.edit\./,
  /^organisations\.edit$/,
  /^branches\./,
  /^resources\./,
  /^bookings\./,
  /^marketplace\.(?!admin)/,
  /^community\.chat\./,
  /^profile\./,
  /^organisations\.storefront\./,
  /^coaches\.reviews\.create$/,
  /^academies\.enroll$/,
  /^membership\./,
];

const SHOP_ADMIN_PATTERNS = [
  /^marketplace\./,
  /^org\.sidebar\.(dashboard|marketplace|orders|settings|staff|accounting|finance|profile|branches|subscription)$/,
  /^org\.(dashboard\.view|marketplace\.manage|settings\.edit|settings\.shipping-rates-tab|staff\.manage|profile\.view|branches\.view|branches\.manage|subscription\.(view|promote|renew|pay)|finance\.view|reports\.view)$/,
  /^org\.accounting\.(view|manage|journal\.view|journal\.create)$/,
  /^settlements\.request$/,
  /^profile\./,
  /^organisations\.edit\.(name|description|logo|cover|email|phone|website|slug|country)/,
  /^organisations\.edit\.(basic|branches)/,
  /^branches\.edit\.(basic|financial|name|email|phone|address|status)/,
  /^branches\.edit$/,
  /^branches\.view$/,
  /^bookings\.create\.resource$/,
];

const COACH_DENY_KEYS = new Set([
  'coaches.verify',
  'coaches.toggle',
  'coaches.delete',
  'coaches.approve',
  'coaches.assign',
]);

// Organisation and shop-admin roles must NOT hold CourtZon platform-level
// financial approval authority. marketplace.complaints.approve controls the
// /admin/marketplace/complaints/*/approve path which executes CourtZon-level
// refund approval for over-threshold complaints (refund > 125% of disputed
// value). Org/shop admins already resolve complaints via
// marketplace.complaints.manage; granting approve would let an org/shop self-
// approve its own over-threshold refunds without CourtZon oversight.
const ORG_SHOP_ADMIN_DENY_KEYS = new Set([
  'marketplace.complaints.approve',
]);

const COACH_PATTERNS = [
  /^coaches\.(profile|sessions|availability|service_locations|invites|book|reviews|view|apply|manage_profile|manage_agreements|create_sessions|complete_session|confirm_session|no_show|respond_request|start_session)/,
  /^coaches\.book\./,
  /^coaches\.profile\.edit\./,
  /^coach\.revenue\./,
  /^coach\.attendance\./,
  /^coach\.statistics\./,
  /^academy\.coach\./,
  /^profile\./,
  /^bookings\.(view|create|cancel)/,
  /^community\.chat\./,
  /^organisations\.storefront\.view$/,
  /^marketplace\.(view|cart|order|wishlist|addresses)/,
];

const ACCOUNTANT_PATTERNS = [
  /^financial\./,
  /^reports\./,
  /^dashboard\.(view|stats|trends)/,
  /^bookings\.view$/,
  /^admin\.bookings\.view$/,
  /^marketplace\.admin\.orders/,
  /^settlements\./,
  /^coupons\./,
  /^commission-rules\./,
  /^wallet\./,
  // Organisation-scoped accounting (assigned via org portal)
  /^org\.accounting\./,
  /^org\.sidebar\.accounting/,
  // AdminLayout finance sidebar (leaf items only; parents render when a child passes)
  /^sidebar\.(dashboard|reports|settlements|admin-bookings|finance-dashboard|finance-ledger|finance-reports|finance-transactions|withdrawal-requests|coupons|marketplace-orders)$/,
];

const BRANCH_MGR_PATTERNS = [
  /^branches\./,
  /^resources\./,
  /^org\.(sidebar\.(branches|resources|matches|match-results)|branches\.manage|resources\.manage|matches\.view|matches\.results\.view)/,
  /^bookings\./,
  /^profile\./,
  /^organisations\.storefront\./,
  /^organisations\.edit\.resources$/,
  /^community\.chat\./,
];

const RESOURCE_MGR_PATTERNS = [
  /^resources\./,
  /^org\.(sidebar\.(resources|matches|match-results)|resources\.manage|matches\.view|matches\.results\.view)/,
  /^bookings\./,
  /^profile\./,
  /^organisations\.storefront\./,
  /^organisations\.edit\.resources$/,
  /^community\.chat\./,
];

const ORG_ADMIN_EXPLICIT_KEYS = new Set([
  'org.staff.manage',
  'org.members.manage',
  'org.coaches.manage',
  'org.bookings.manage',
  'org.branches.manage',
  'org.resources.manage',
  'org.marketplace.manage',
  'org.settings.edit',
  'organisations.edit.branches',
  'branches.edit.coach-policy',
  'organisations.edit.cancellation',
  'community.chat.view',
  'community.chat.send',
  'coaches.reviews.create',
  'coaches.approve',
  'coaches.assign',
  'settlements.view',
  'settlements.request',
  'settlements.pay',
  'settlements.cancel',
  // D4 Expanded — settle ALL matching rows (server-side, org-scoped export).
  'settlements.export',
  'org.finance.position.view',
  'academies.enroll',
  // G11.5 — prize payout management for organisation administrators.
  'tournaments.awards.view',
  'tournaments.awards.grant',
  'tournaments.awards.refund',
  'tournaments.awards.withdraw',
]);

const INDEPENDENT_COACH_PATTERNS = [
  /^coaches\.(profile|sessions|availability|service_locations|invites|book|reviews|view|apply|manage_profile|manage_agreements|create_sessions|complete_session|confirm_session|no_show|respond_request|start_session)/,
  /^coaches\.book\./,
  /^coaches\.profile\.edit\./,
  /^coach\.revenue\./,
  /^coach\.attendance\./,
  /^coach\.statistics\./,
  /^academy\.coach\./,
  /^profile\./,
  /^bookings\.(view|create|cancel)/,
  /^community\.chat\./,
  /^organisations\.storefront\.view$/,
  /^marketplace\.(view|cart|order|wishlist)/,
  /^marketplace\.sell$/,
  /^home\./,
  /^wallet\./,
  /^financial\.wallet\./,
  /^financial\.payment\./,
  /^financial\.withdraw$/,
  /^matches\./,
  /^notifications\.view$/,
  /^sports\.view$/,
  /^tournaments\.view/,
  /^academies\.(view|enroll)/,
];

const RESIDENT_COACH_PATTERNS = [
  /^coaches\.(profile|sessions|availability|service_locations|invites|book|reviews|view|apply|manage_profile|manage_agreements|create_sessions|complete_session|confirm_session|no_show|respond_request|start_session)/,
  /^coaches\.book\./,
  /^coaches\.profile\.edit\./,
  /^coach\.revenue\./,
  /^coach\.attendance\./,
  /^coach\.statistics\./,
  /^academy\.coach\./,
  /^profile\./,
  /^bookings\.(view|create|cancel)/,
  /^community\.chat\./,
  /^organisations\.storefront\.view$/,
  /^marketplace\.view$/,
];

/** Official Referee role: officiating scope only (own profile, assignments, availability, results). */
const REFEREE_PATTERNS = [
  /^referee\./,
];

const MASTER_ADMIN_PATTERNS = [
  /^org\./,
  /^organisations\./,
  /^branches\./,
  /^resources\./,
  /^bookings\./,
  /^marketplace\./,
  /^financial\./,
  /^reports\./,
  /^tournament\./,
  /^academy\./,
  /^league\./,
  /^community\./,
  /^coaches\./,
  /^profile\./,
  /^home\./,
  /^dashboard\./,
  /^membership\./,
  /^support\./,
  /^notifications\.view/,
  /^matches\./,
];

const COURT_MANAGER_PATTERNS = [
  /^resources\./,
  /^branches\./,
  /^bookings\./,
  /^org\.(sidebar\.(resources|branches|bookings)|resources\.manage|branches\.manage)/,
  /^profile\./,
  /^organisations\.storefront\./,
];

const MARKETPLACE_MANAGER_PATTERNS = [
  /^marketplace\./,
  /^org\.sidebar\.marketplace/,
  /^org\.marketplace\.manage/,
  // Operational settlement responsibilities: view + request eligible
  // settlements. Marketplace approval/payout remains finance-only (mirrors
  // operations-manager; see role-permission-templates.ts).
  /^settlements\.(view|request)$/,
  /^financial\.settlements/,
  /^organisations\.view/,
  /^profile\./,
  /^sidebar\.(marketplace|orders|settlements)/,
  /^bookings\.view/,
];

const RECEPTIONIST_PATTERNS = [
  /^bookings\.(view|create|cancel|check-in)/,
  /^bookings\.create\./,
  /^resources\.view/,
  /^branches\.view/,
  /^player\.dashboard\.view/,
  /^player\.profile\.view/,
  /^player\.search\./,
  /^organisations\.storefront\.view/,
  /^profile\./,
  /^sidebar\.bookings/,
  /^notifications\.view/,
];

const CUSTOMER_SERVICE_PATTERNS = [
  /^support\./,
  /^player\.(dashboard\.view|profile\.view|search)/,
  /^bookings\./,
  /^marketplace\.admin\.orders\.view/,
  /^marketplace\.admin\.orders\.moderate/,
  /^marketplace\.complaints\.approve$/,
  /^organisations\.view/,
  /^profile\./,
  /^notifications\.view/,
  /^sidebar\.(support|players|bookings|orders)/,
];

const FINANCE_MANAGER_PATTERNS = [
  /^financial\./,
  /^reports\./,
  /^settlements\./,
  /^coupons\./,
  /^accounting\./,
  /^wallet\./,
  /^dashboard\.(view|stats|trends)/,
  /^bookings\.view/,
  /^admin\.bookings\.view/,
  /^marketplace\.admin\.orders/,
  /^sidebar\.(dashboard|reports|settlements|admin-bookings|finance-dashboard|finance-ledger|finance-reports|finance-transactions|withdrawal-requests|coupons|marketplace-orders)$/,
];

const OPERATIONS_MANAGER_PATTERNS = [
  /^org\./,
  /^organisations\.edit\./,
  /^organisations\.edit$/,
  /^branches\./,
  /^resources\./,
  /^bookings\./,
  /^org\.(sidebar\.(staff|members|coaches)|staff\.manage|members\.manage|coaches\.manage|branches\.manage|resources\.manage)/,
  /^profile\./,
  /^organisations\.storefront\./,
  // Operational settlement responsibilities: view + request + settle eligible
  // bookings / collect recoveries. Marketplace approval/payout remains finance-only.
  /^settlements\.(view|request)$/,
];

const TOURNAMENT_MANAGER_PATTERNS = [
  /^tournament\./,
  /^tournaments\./,
  // G11.14 — the org portal's tournament capability is org-scoped; the intended
  // org tournament manager role must receive the plural `org.tournaments.*`
  // permission family (incl. `org.tournaments.result.manage`) exactly like
  // org-admin does — ADMIN_ONLY_PREFIXES only ever blocks the SINGULAR platform
  // `tournament.*` keys, never the org-scoped family.
  /^org\.tournaments\./,
  /^org\.sidebar\.tournaments/,
  /^league\./,
  /^season\./,
  /^sidebar\.(tournaments|leagues|seasons)/,
  /^profile\./,
  /^bookings\.view/,
  /^resources\.view/,
  /^referee\./,
];

const ACADEMY_MANAGER_PATTERNS = [
  /^academy\./,
  /^academies\./,
  /^sidebar\.(academy|academies)/,
  /^profile\./,
  /^coaches\.(view|assign)/,
  /^bookings\.view/,
  /^resources\.view/,
];

const EVENT_MANAGER_PATTERNS = [
  /^community\./,
  /^sidebar\.(community|events)/,
  /^profile\./,
  /^bookings\.view/,
  /^notifications\.view/,
  /^notifications\.send/,
  /^dashboard\.view/,
];

const MARKETING_MANAGER_PATTERNS = [
  /^ads\./,
  /^community\./,
  /^cms\./,
  /^notifications\./,
  /^sidebar\.(ads|community|notifications|cms)/,
  /^profile\./,
  /^reports\.view/,
];

const CONTENT_MANAGER_PATTERNS = [
  /^cms\./,
  /^translations\./,
  /^design-tokens\./,
  /^sidebar\.(cms|translations|design-tokens)/,
  /^profile\./,
  /^dashboard\.view/,
];

const SUPPORT_AGENT_PATTERNS = [
  /^support\./,
  /^player\.(dashboard\.view|profile\.view)/,
  /^bookings\.view/,
  /^notifications\.view/,
  /^profile\./,
  /^sidebar\.support/,
  /^marketplace\.admin\.orders\.view/,
];

const AUDITOR_PATTERNS = [
  /^.+\.view/,
  /^bookings\.view/,
  /^bookings\.view\./,
  /^organisations\.view/,
  /^organisations\.view\./,
  /^dashboard\./,
  /^reports\./,
  /^profile\./,
  /^home\./,
  /^sidebar\./,
  /^notifications\.view/,
  // Read-only Finance navigation (view-only capabilities already granted above)
  /^org\.sidebar\.finance/,
  /^org\.sidebar\.accounting/,
];

const READ_ONLY_ADMIN_PATTERNS = [
  /^.+\.view/,
  /^dashboard\./,
  /^reports\./,
  /^profile\./,
  /^home\./,
  /^sidebar\./,
  /^notifications\.view/,
  // Read-only Finance navigation (view-only capabilities already granted above)
  /^org\.sidebar\.finance/,
  /^org\.sidebar\.accounting/,
];

export function permissionMatchesTemplate(templateSlug, permissionKey) {
  if (templateSlug === 'super_admin') return true;

  // R3 — dedicated irreversible payment-refund capability. It must never be
  // inherited through the broad `^financial\.` patterns (that would hand every
  // platform finance role an over-broad, irreversible money-movement power):
  // only the platform finance-manager and master-admin templates hold it.
  if (permissionKey === 'financial.payment.refund') {
    return templateSlug === 'finance-manager' || templateSlug === 'master-admin';
  }

  // F1-03 — platform-only payment-reconciliation access. `payment_transactions`
  // has no organisation column, so this capability exposes platform-wide rows
  // (user ids, idempotency keys) and must NEVER be inherited through the broad
  // `^financial\.` patterns. An accountant holds `financial.reconcile` but must
  // not receive this key. `super_admin` is handled above; only the platform
  // finance-manager template holds it.
  if (permissionKey === 'financial.platform_reconcile') {
    return templateSlug === 'finance-manager';
  }

  // Refund Engine — explicit grant only. Never inherited through broad
  // financial prefixes and never granted to player/coach/auditor templates.
  if (permissionKey.startsWith('refunds.')) {
    return REFUND_ENGINE_ROLES.has(templateSlug) && REFUND_ENGINE_KEYS.has(permissionKey);
  }

  // P0-1 (upload authorization hardening): server-side file permissions.
  //   files.upload  â†’ roles that legitimately upload their own content
  //                   (players: product images/avatar; coaches: certs; orgs:
  //                   shop/org images; managers: platform content).
  //   files.view    â†’ file-administration roles (view/uploads listing).
  //   files.delete  â†’ file-administration roles only (delete arbitrary uploads).
  if (permissionKey.startsWith('files.')) {
    if (permissionKey === 'files.upload') return FILES_UPLOAD_ROLES.has(templateSlug);
    if (permissionKey === 'files.view') return FILES_VIEW_ROLES.has(templateSlug);
    if (permissionKey === 'files.delete') return FILES_DELETE_ROLES.has(templateSlug);
    return false;
  }

  if (templateSlug === 'player') {
    if (permissionKey === 'home.recent-activity') return false;
    if (PLAYER_EXPLICIT_KEYS.has(permissionKey)) return true;
    if (PLAYER_DENY_KEYS.has(permissionKey)) return false;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (permissionKey.startsWith('org.')) return false;
    if (matchesAny(permissionKey, PLAYER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'org-admin') {
    if (canManageAcademy(templateSlug, permissionKey)) return true;
    if (canManageMatchResults(templateSlug, permissionKey)) return true;
    if (canManageTournaments(templateSlug, permissionKey)) return true;
    if (canManageTournamentCompetitions(templateSlug, permissionKey)) return true;
    if (canOrgRoleReceiveInventoryPermission(templateSlug, permissionKey)) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (permissionKey.startsWith('marketplace.admin.')) return false;
    if (ORG_SHOP_ADMIN_DENY_KEYS.has(permissionKey)) return false;
    if (ORG_ADMIN_EXPLICIT_KEYS.has(permissionKey)) return true;
    return matchesAny(permissionKey, ORG_ADMIN_PATTERNS);
  }

  if (templateSlug === 'branch-mgr') {
    if (canManageMatchResults(templateSlug, permissionKey)) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, BRANCH_MGR_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'resource-mgr') {
    if (canManageMatchResults(templateSlug, permissionKey)) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, RESOURCE_MGR_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'shop-admin') {
    // Seller/shop-admin roles must NEVER receive tournament administration —
    // explicit deny (org-ADMIN-only capability; defense-in-depth).
    if (isSellerDeniedTournamentKey(permissionKey)) return false;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (permissionKey.startsWith('marketplace.admin.')) return false;
    if (ORG_SHOP_ADMIN_DENY_KEYS.has(permissionKey)) return false;
    if (matchesAny(permissionKey, SHOP_ADMIN_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'coach') {
    if (permissionKey.startsWith('academy.coach.')) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (COACH_DENY_KEYS.has(permissionKey)) return false;
    if (matchesAny(permissionKey, COACH_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'independent_coach') {
    if (permissionKey.startsWith('academy.coach.')) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (COACH_DENY_KEYS.has(permissionKey)) return false;
    if (matchesAny(permissionKey, INDEPENDENT_COACH_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'resident_coach') {
    if (permissionKey.startsWith('academy.coach.')) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (COACH_DENY_KEYS.has(permissionKey)) return false;
    if (matchesAny(permissionKey, RESIDENT_COACH_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'referee') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, REFEREE_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'accountant') {
    if (permissionKey.startsWith('users.delete')) return false;
    if (permissionKey.startsWith('roles.')) return false;
    if (canOrgRoleReceiveInventoryPermission(templateSlug, permissionKey)) return true;
    // Explicit deny BEFORE the broad `^financial\.` pattern: financial report
    // viewing/export are reserved for the roles that retain the global
    // Financial Dashboard (super_admin and finance-manager).
    if (permissionKey === 'financial.reports.view') return false;
    if (permissionKey === 'financial.export') return false;
    if (matchesAny(permissionKey, ACCOUNTANT_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'master-admin') {
    if (canManageAcademy(templateSlug, permissionKey)) return true;
    // Explicitly granted platform capabilities hidden behind ADMIN_ONLY_PREFIXES.
    // Match-Result admin lets master-admin resolve disputes / mark no-result /
    // correct results. Players/org roles never receive these (ADMIN_ONLY block).
    if (permissionKey === 'matches.result.manage' || permissionKey === 'matches.result.rules.manage') return true;
    // Platform-wide match monitoring (list all matches) — granted only to
    // platform admins; blocked for player/org roles via ADMIN_ONLY_PREFIXES.
    if (permissionKey === 'matches.admin.view') return true;
    // Group 5B UAT — master-admin is a genuine ADMIN role that manages org
    // tournaments; it receives the shared create-screen field permissions.
    if (canManageTournaments(templateSlug, permissionKey)) return true;
    // G11.20 — competition category management extends the org.tournaments.manage
    // capability, so the same tournament-admin roles receive the keys.
    if (canManageTournamentCompetitions(templateSlug, permissionKey)) return true;
    // Group 1C — master-admin reaches the existing Tournament Admin Workbench
    // through normal navigation (sidebar keys) and passes its route guards
    // (tournament.* + admin-tournaments.view). Explicit grant BEFORE the
    // admin-only block, mirroring matches.result.manage / canManageTournaments.
    if (canAccessTournamentWorkbench(templateSlug, permissionKey)) return true;
    // Phase A — platform sport configuration (formats + versioned rule sets).
    if (canManageSportConfig(templateSlug, permissionKey)) return true;
    // D4 — reports.export is the data-egress counterpart of reports.view.
    // The ADMIN_ONLY `reports.` prefix would otherwise deny the export key, so
    // it is granted explicitly BEFORE the admin-only block, mirroring the other
    // platform capabilities above.
    if (permissionKey === 'reports.export') return true;
    // D4 Expanded — master-admin must be able to OPEN the report screens its
    // export grant targets (`/admin/reports`). Only the read gate and its
    // sidebar entry are added; finance reports (`sidebar.finance-reports` /
    // financial.reports.view) stay denied.
    if (permissionKey === 'reports.view') return true;
    if (permissionKey === 'sidebar.reports') return true;
    // D4 Expanded — export keys are granted per template, never by broad
    // prefixes. `financial.export` would otherwise match MASTER_ADMIN_PATTERNS
    // (`^financial\.`); the finance module stays read-only for this role.
    if (permissionKey === 'financial.export') return false;
    // No finance-reports access was approved for master-admin.
    if (permissionKey === 'financial.reports.view') return false;
    // settlements.export belongs to the settlements roles (org/finance), not to
    // the platform admin template.
    if (permissionKey === 'settlements.export') return false;
    if (permissionKey.startsWith('users.')) return false;
    if (permissionKey.startsWith('roles.')) return false;
    if (permissionKey.startsWith('permissions.')) return false;
    if (permissionKey.startsWith('ui-permissions.')) return false;
    if (permissionKey.startsWith('platform.')) return false;
    if (permissionKey.startsWith('platform-contact.')) return false;
    if (permissionKey.startsWith('feature-flags.')) return false;
    if (permissionKey.startsWith('app-settings.')) return false;
    if (permissionKey === 'sidebar.admin' || permissionKey === 'admin.') return false;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, MASTER_ADMIN_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'court-manager') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, COURT_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'marketplace-manager') {
    // D4 Expanded — settlements export is a finance/org capability. Explicit
    // deny keeps the marketplace ops role read-only on settlements even if its
    // pattern list is later broadened.
    if (permissionKey === 'settlements.export') return false;
    if (canOrgRoleReceiveInventoryPermission(templateSlug, permissionKey)) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, MARKETPLACE_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'receptionist') {
    if (canOrgRoleReceiveInventoryPermission(templateSlug, permissionKey)) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, RECEPTIONIST_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'customer-service') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, CUSTOMER_SERVICE_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'finance-manager') {
    if (permissionKey.startsWith('users.delete')) return false;
    if (permissionKey.startsWith('roles.')) return false;
    // Finance reports read gate: approved for finance-manager only (plus the
    // super_admin short-circuit above). Granted explicitly so the policy is
    // independent of the broad `^financial\.` pattern.
    if (permissionKey === 'financial.reports.view') return true;
    if (matchesAny(permissionKey, FINANCE_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'operations-manager') {
    // D4 Expanded — operations-manager already holds settlements.view and may
    // export the same org-scoped rows it can read (server-side export honours
    // the tenant scope in resolveOrgScope).
    if (permissionKey === 'settlements.export') return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, OPERATIONS_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'tournament-manager') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, TOURNAMENT_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'academy-manager') {
    if (canManageAcademy(templateSlug, permissionKey)) return true;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, ACADEMY_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'event-manager') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, EVENT_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'marketing-manager') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, MARKETING_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'content-manager') {
    // D4 Expanded — translations export is a platform-admin egress capability;
    // content-manager keeps translations.view/edit but must not export the whole
    // catalogue just because its broad `^translations\.` pattern matches.
    if (permissionKey === 'translations.export') return false;
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, CONTENT_MANAGER_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'support-agent') {
    if (isAdminOnlyKey(permissionKey)) return false;
    if (matchesAny(permissionKey, SUPPORT_AGENT_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'auditor') {
    if (permissionKey.startsWith('roles.')) return false;
    if (permissionKey.startsWith('permissions.')) return false;
    if (permissionKey.startsWith('platform-contact.')) return false;
    // D4 — the auditor may export the general Reports dataset only. All other
    // export families (financial, accounting, settlements, audit, webhook,
    // translation) remain denied by the export matcher below.
    if (permissionKey === 'reports.export') return true;
    // C6 — robust match also covers nested keys (`reports.export.csv`).
    if (isExportPermission(permissionKey)) return false;
    // Financial report viewing is not an audit/read-only capability: the generic
    // `^.+\.view` pattern must not leak it.
    if (permissionKey === 'financial.reports.view') return false;
    if (matchesAny(permissionKey, AUDITOR_PATTERNS)) return true;
    return false;
  }

  if (templateSlug === 'read-only-admin') {
    if (permissionKey.startsWith('roles.')) return false;
    if (permissionKey.startsWith('permissions.')) return false;
    if (permissionKey.startsWith('platform-contact.')) return false;
    // D4 — read-only means read-only: no data export of any kind.
    // C6 — robust match also covers nested keys (`reports.export.csv`).
    if (isExportPermission(permissionKey)) return false;
    // Financial report viewing is reserved: the generic `^.+\.view` pattern must
    // not leak it to the read-only admin template.
    if (permissionKey === 'financial.reports.view') return false;
    if (permissionKey.includes('.delete')) return false;
    if (permissionKey.includes('.create')) return false;
    if (permissionKey.includes('.edit')) return false;
    if (permissionKey.includes('.manage')) return false;
    if (permissionKey.includes('.approve')) return false;
    if (permissionKey.includes('.reject')) return false;
    if (permissionKey.includes('.cancel')) return false;
    if (permissionKey.includes('.publish')) return false;
    if (matchesAny(permissionKey, READ_ONLY_ADMIN_PATTERNS)) return true;
    return false;
  }

  return false;
}

export const TEMPLATE_SLUGS = [
  'super_admin',
  'player',
  'org-admin',
  'branch-mgr',
  'resource-mgr',
  'shop-admin',
  'coach',
  'independent_coach',
  'resident_coach',
  'referee',
  'accountant',
  'master-admin',
  'court-manager',
  'marketplace-manager',
  'receptionist',
  'customer-service',
  'finance-manager',
  'operations-manager',
  'tournament-manager',
  'academy-manager',
  'event-manager',
  'marketing-manager',
  'content-manager',
  'support-agent',
  'auditor',
  'read-only-admin',
];
