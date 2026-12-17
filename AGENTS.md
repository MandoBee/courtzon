# Agent Automation Rules

## ⚠️ MANDATORY: Release Readiness Plan — read before any work

CourtZon is governed by a permanent ten-phase release-readiness roadmap. Every OpenCode session,
agent, and contributor MUST read both files before starting any task:

- **Plan (authority):** `docs/release/COURTZON_RELEASE_READINESS_PLAN.md`
- **Live status / checklist:** `docs/release/COURTZON_RELEASE_PROGRESS.md`

Rules for every session:
1. Identify the current phase and the next `TODO`/`IN_PROGRESS` item in the progress file.
2. Do not reorder phases, skip acceptance criteria, or start application/dependency/Docker work
   outside the plan without a documented deviation approved by the user.
3. After every meaningful operation, update the progress file (status, tests, evidence, blockers,
   percentages) and reply using the required Arabic report format in the plan.
4. Never mark a task/phase `DONE` without executed evidence; use `BLOCKED` / `NOT RUN` honestly.
5. Never truncate or reset `courtzon_v3`; no commit, push, Docker rebuild, or deployment until the
   applicable phase and user authorization requirements are satisfied.

## ⚠️ PERMANENT: CourtZon Development Policy (Effective 2026-08-06)

A task is NOT complete unless ALL of the following have been analyzed and implemented where applicable.

### 1. BUSINESS ANALYSIS
- Understand the complete business workflow before writing code
- Identify upstream/downstream impacts
- Avoid duplicate concepts; reuse existing business logic

### 2. ARCHITECTURE REVIEW
- Classify: Bug Fix | Improvement | Missing Feature | Technical Debt | Architecture
- Prefer extending the current architecture
- Never redesign working modules unless explicitly justified

### 3. DATABASE REVIEW
- Check existing tables, relationships, indexes, migrations
- Avoid duplicate data; preserve backward compatibility
- If schema changes: create migration + update baseline

### 4. RBAC-BY-DEFAULT (MANDATORY)
- Every task MUST include a permission analysis — do NOT wait for instructions
- Create permission key(s) → register → sync → assign to default roles
- Protect: backend endpoints, frontend pages, menus, buttons, reports, realtime, notifications
- Prefer `dispatchByPermission(...)` — never `dispatchByRole(...)` unless genuinely required

### 5. REALTIME REVIEW
- If change affects live users: EventBus + Socket.IO + cache invalidation + UI refresh
- Users should never need browser refresh or logout/login to see changes

### 6. NOTIFICATION REVIEW
- Determine: who should be notified? (Player, Coach, Org, Staff, Admin, etc.)
- Implement: in-app notification + push + EventBus + Socket.IO; support localization; prevent duplicates

### 7. AUDIT REVIEW
- Create audit log entries for state-changing operations using existing audit infrastructure

### 8. REPORTING REVIEW
- Update reports, dashboards, and KPIs if new data affects them

### 9. API REVIEW
- Review REST endpoints, DTOs, validation, error handling, version compatibility
- Reuse existing APIs whenever possible

### 10. UI REVIEW
- Review visibility, permissions, loading, empty states, validation, mobile responsiveness, accessibility, consistency

### 11. I18N REVIEW
- Register translation keys → sync registry → add EN defaults + AR translations
- Verify no duplicated translation sources

### 12. TEST REVIEW
- Unit tests, integration tests, manual journey, regression risk

### 13. DEPLOYMENT REVIEW
- Docker builds, Docker health, migrations, startup validation, production compatibility

### 14. DELIVERY FORMAT — Every completed task must include:
| # | Item |
|---|------|
| 1 | Business analysis |
| 2 | Root cause (if bug) |
| 3 | Architecture impact |
| 4 | Database impact |
| 5 | RBAC impact |
| 6 | Realtime impact |
| 7 | Notification impact |
| 8 | Audit impact |
| 9 | API changes |
| 10 | UI changes |
| 11 | Translation changes |
| 12 | Modified files |
| 13 | Database migrations |
| 14 | Verification |
| 15 | Docker health |
| 16 | Commit hash |

### CORE PRINCIPLE
Do not implement features in isolation. Every implementation must be production-ready, secure, scalable, observable, permission-aware, and fully integrated.

---

## CRITICAL: NEVER run destructive DB operations without explicit user approval

- **NEVER** run `migrate.sh --fresh` or force-drop/recreate databases unless the user explicitly requests it.
- **BEFORE** any seeding or data reset, you MUST list the specific tables that will be affected and get the user's explicit agreement.
- The **production (Live) database** is the MySQL service managed by Coolify (`courtzon-db`), database name `courtzon_v3`; destroying it or writing to it without explicit approval is NOT acceptable.
- `docker compose down mysql` also destroys data — do NOT run it without approval.
- The **local development database** is also named `courtzon_v3` (Docker MySQL container, host port 3307) — a separate instance from Live, same name only. Do not treat any local MySQL/XAMPP schema (including `courtzon_v2`) as the production database.
- **Authorized UAT exception (owner policy):** The permanent `COURTZON LIVE UAT — OWNER AUTHORIZATION` policy below is explicit owner approval for database writes (create/update/delete of test records) required by approved UAT scenarios on the owner-designated Hostinger Live testing environment. It does not authorize destructive schema changes, migrations, seeds, backups, or writes to genuine customer data, real financial records, or unrelated operational data — those remain protected.

## Toast System

A global toast system exists at `frontend/src/components/ui/Toast.tsx`.

Usage:
```tsx
import { useToast } from '../../components/ui/Toast';

const { showToast } = useToast();
showToast('Saved successfully!');                    // default: success
showToast('Something went wrong', 'error');           // error (5s)
showToast('Warning!', 'warning');                     // warning (4s)
showToast('Info', 'info');                            // info (4s)
showToast('Deleted. Undo?', 'warning', { label: 'Undo', onClick: () => restore(itemId) }); // with action
```

Types: `'success' | 'error' | 'warning' | 'info'`

The third parameter is an optional action (e.g. "Undo" for delete rollback). Duration defaults to 4s for warning/info, 5s for error, 4s for success. Override with 4th param.

**Rules:**
- Always show a success toast on every create/update/delete mutation's `onSuccess`
- Always show an error toast on `onError` with the error message
- Use `'warning'` type + action for delete confirmations when undo is available
- Wrap every new mutation's `onSuccess` callback with `showToast`

## Database architecture

V3 uses a **single authoritative baseline** — no migration chain required for deployment.

- **Baseline schema:** `database/baseline/001_courtzon_v3.sql` (regenerated from the full migration chain; ~292 tables, ~387 KB)
- **Seed data:** `database/seeds/001_baseline.sql` (reference data: countries, permissions, roles, amenities, etc.)
- **Historical migrations:** Archived at `archive/database/schema/` (128 files) — preserved for audit, **never required for deployment**
- **New migrations:** Place in `database/migrations/` as sequential SQL files. Update baseline after adding them (regenerate from the full chain and re-export).

### Required seed files (ALL must be applied — do not skip any)

A fresh or restored environment MUST apply every seed file below, in order. The accounting seeds (`005`/`006`) are **not** part of `001_baseline.sql` and are silently skipped if omitted — a known cause of empty accounting screens (see Account Templates incident). `scripts/seed.sh` refuses to run the full set when `users` has >5 rows; on populated DBs run each file individually with `node backend/scripts/seed.js --seed-file <file>`.

| File | Purpose |
|------|---------|
| `001_baseline.sql` | Reference data (countries, permissions, roles, amenities, languages, etc.) |
| `002_academy_programs.sql` | Academy programs reference data |
| `003_player_demo.sql` | Player demo data |
| `005_accounting_defaults.sql` | Canonical default accounting accounts + event mappings (event → GL account) |
| `006_account_templates.sql` | System account templates (3: sports_club, +academy, +marketplace) + 26 lines |

**Accounting seed / L4 migration authority (P10-F04):**
- Legacy `004_chart_of_accounts.sql` is archived at `archive/database/seeds/004_chart_of_accounts.sql` (historical content preserved; not in the active seed flow).
- `005_accounting_defaults.sql` is the canonical **seed** source for default global accounts and accounting event mappings.
- Advanced L4 catalog definitions remain **migration-owned** (`099_coa_hierarchy.sql`, `104_year_close.sql`, `106_tax_accounting.sql`, `117_accounting_mapping_reconciliation.sql`, `118_l4_default_catalog.sql`, `147_subscription_revenue_account.sql`, `155_revenue_account_separation.sql` — in numeric order). Do not duplicate them into `005`.
- **Fresh-bootstrap migration status:** the Docker fresh branch imports baseline + canonical seeds and stamps schema migrations as `baseline_covered` without executing their data portions. Executing the full chain over baseline is unsafe (mixed schema `ALTER`/destructive migrations), and account code `5200` currently has no active source definition. L4 fresh-bootstrap execution is therefore explicitly **BLOCKED** pending an approved source-level split of data-only L4 migrations (see `docs/release/P10_F04_REMEDIATION_2026-12-17.md`). Do not assume L4 accounts exist on a fresh database until that blocker is closed.

### Creating a new DB migration
1. Add the migration SQL file to `database/migrations/`
2. **Add the mandatory machine-readable classification marker** near the top of
   the file — enforced by `backend/scripts/migration-guard.sh` in BOTH the Docker
   entrypoint and `scripts/migrate.sh` (fail-closed; a comment alone is NOT a
   guard):
   - `-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE` — eligible everywhere.
   - `-- COURTZON_MIGRATION_ENV: LOCAL_DOCKER_ONLY` — runs ONLY when
     `COURTZON_MIGRATION_ENV=local`; skipped (and never recorded in
     `migration_history`) in production or unknown environments.
   - (no marker) → treated as `PRODUCTION_SAFE` (backward-compatible default).
   Migration chain 001–162 is fully `PRODUCTION_SAFE` after the Phase 0 / Group 3
   promotion (159/160/161/162 were `LOCAL_DOCKER_ONLY`; production was verified
   at migration 162 on 2026-09-13, so the Academy G2–G8 schema is production
   state and must never be re-classified local-only).
3. Update the baseline by running the full chain against a fresh DB and re-exporting
4. Run `node backend/scripts/migrate.js` to apply pending migrations (or import the new baseline)

### Applying baseline + seed
```bash
# Import schema
mysql -u root -p courtzon_v3 < database/baseline/001_courtzon_v3.sql

# Import ALL seed data (see required seed files table above — never stop at 001)
for f in database/seeds/001_baseline.sql database/seeds/002_academy_programs.sql \
         database/seeds/003_player_demo.sql \
         database/seeds/005_accounting_defaults.sql database/seeds/006_account_templates.sql; do
  mysql -u root -p courtzon_v3 < "$f"
done
```

For Docker: import into `courtzon_v3` database on MySQL container (port 3307).

## Role permissions

- **Sync UI keys:** `node backend/scripts/sync-ui-registry.js`
- **Apply role templates:** `node backend/scripts/sync-role-permissions.mjs --confirm-host=<DB_HOST> --confirm-port=<DB_PORT> --confirm-db=<DB_NAME>` (`super_admin` gets all permissions)
- Templates live in `backend/scripts/role-permission-templates.mjs`

## ⚠️ Mandatory: Always rebuild & recreate Docker after changes

**Whenever you change backend TS, database schema/seed, `docker-compose.yml`, Dockerfiles, `nginx.conf`, or any code that the Docker stack serves — you MUST run this before finishing the task (do not skip on Windows):**

```bash
docker compose build backend frontend
docker compose up -d
```

- Use `up -d`, **NOT** `docker compose restart` — restart keeps the old image.
- If only backend changed: `docker compose build backend && docker compose up -d backend`
- If only Docker frontend/nginx changed: `docker compose build frontend && docker compose up -d frontend`

## After modifying backend code (TypeScript) or database files
- Backend runs inside Docker on port 3000. HMR does not apply inside Docker — rebuild per rule above.
- The startup-validator checks `database/baseline/001_courtzon_v3.sql` at startup (baseline must exist in the image).

## After modifying frontend code
- **Docker UI** (http://localhost:5173): rebuild frontend image — Vite HMR does not apply inside the Nginx container
- **Local HMR**: `npm run dev` in `frontend/` on port 5173
- Run `npm run build` in `frontend/` to verify TypeScript compilation

## ⚠️ Mandatory: Finalize, sync & deploy (do this automatically — do NOT wait to be asked)

**The user tests on Hostinger production after every task. You MUST auto-run all of the following in order immediately after finishing any code/config/DB change. Do not prompt, do not wait for confirmation — just do it.**

### 1. Commit & push to GitHub
- Stage all intended files (`git add -A`)
- Commit with a clear, concise message describing what was changed and why
- Push to `origin/master`

### 2. Sync all environments to match the final working local state
- Verify:
  - **Local files**: working tree clean after commit
  - **Docker images**: rebuilt with the latest code (`docker compose build backend frontend`, then `docker compose up -d`)
  - **Database**: schema/migrations applied (`node backend/scripts/migrate.js --status`; apply if pending)
  - **Seeds**: run if seed data changed (`node backend/scripts/seed.js`)
  - **Permission registry**: synced if UI permissions changed (`node backend/scripts/sync-ui-registry.js`)
- Confirm all local services respond correctly:
  - `curl -s http://localhost:3000/health` (backend)
  - `curl -s http://localhost:5173` (frontend)

### 3. Confirm Hostinger is deployed
- `git push origin master` already deployed if CI/CD auto-deploys from master
- If not auto-deployed, notify the user to pull/deploy on Hostinger
- **State at the end:** Local files, Docker images, Docker DB, and Hostinger are all running the same code (same commit hash)

## Port 5173 cleanup
- Always free up port 5173 after using it for local frontend dev (kill the `npm run dev` process) — the user needs it elsewhere.

## ⚠️ Docker hangs on Windows — use async tasks
- **Do NOT run `docker compose build` or heavy Docker commands synchronously** — they hang Docker Desktop on Windows.
- Instead, always delegate Docker builds to a **background subagent** via the `task` tool with `subagent_type: "general"`.
- Never set bash timeout > 120000ms for Docker commands.
- If you must run a Docker command inline (e.g., `docker compose up -d`), keep the timeout low (≤ 60000ms) — it should be near-instant if the image already exists.
- After the async build completes, run `docker compose up -d` inline (it's fast).

## Build commands
- Frontend: `npm run build` in `frontend/`
- Backend: `npm run build` in `backend/`

## Starting services
- Docker services: `docker compose up -d` from project root
- Local frontend: `npm run dev` in `frontend/`
- The Docker stack includes MySQL (3307), Redis (6379), Backend (3000), Frontend (5173)

## Scripts
- **Backup:** `scripts/backup.sh` (Linux/Coolify) or `node backend/scripts/backup.js`
- **Restore:** `scripts/restore.sh` or `node backend/scripts/restore.js <file>`
- **Migrate:** `node backend/scripts/migrate.js [--fresh] [--status]`
- **Seed:** `node backend/scripts/seed.js [--seed-file <file>]`
- **Emergency repair:** `node backend/scripts/emergency-repair.js`

## Security / Production Commands
- Setup database users: `mysql -u root -p < backend/scripts/setup-db-users.sql`
- Run npm audit: `npm audit --audit-level=high` in `backend/` or `frontend/`
- Security scan: `trivy image courtzon-backend:latest`

## Key Security Files
- CORS/CSP/Helmet config: `backend/src/app.ts`
- Frontend CSP: `frontend/nginx.conf` (Content-Security-Policy header)
- Brute-force protection: `backend/src/modules/brute-force/application/brute-force.service.ts`
- Audit logging: `backend/src/modules/audit-log/`
- Upload hardening: `backend/src/modules/upload/application/upload.service.ts`
- DB users script: `backend/scripts/setup-db-users.sql`
- Production hardening doc: `docs/production-hardening.md`

## Full theme / Appearance Studio

Published themes drive UI via CSS variables. Tailwind `gray`/`green`/`red`/`blue`/`amber` map to `var(--color-*)`; native inputs use form-control tokens. See `docs/full-theme-studio.md`. User light/dark toggle must not clear published schemes (`theme.store.ts`).

## UI Permissions / Frontend Access Control System

### How it works
Every UI element (page, button, tab, section, action, field) is registered in `frontend/src/permissions/registry.ts` with a flat permission key. These are synced to the `permissions` DB table via a sync script or the "Sync Registry" button in the admin UI Permissions screen.

### Adding a new UI element
1. Add an entry to `frontend/src/permissions/registry.ts` with:
   - `permissionKey` — unique flat key (e.g. `"users.export"`)
   - `moduleSlug` — matching an existing `permission_modules` slug
    - `elementType` — `'button' | 'tab' | 'page' | 'section' | 'action' | 'field'`
   - `elementLabel` — human-readable label for the admin screen
   - `componentPath` — optional path to the component file
2. Run the sync script: `node backend/scripts/sync-ui-registry.js` (or click "Sync Registry" in admin)
3. Wrap the element in `<Can permission="your.key">` to gate visibility

### Gating a button/tab/field
```tsx
import { Can } from '../../permissions/Can';

<Can permission="users.edit">
  <button onClick={...}>Edit User</button>
</Can>

<Can permission="users.edit.first-name">
  <input name="firstName" />
</Can>
```

### Checking permissions in code
```tsx
import { useCan } from '../../hooks/useCan';

const { can } = useCan();
if (can('users.edit')) { /* show something */ }
```

### Form Field Permissions

**Every form input field must be permission-gated using `elementType: 'field'`.**

1. Add an entry in `frontend/src/permissions/registry.ts` with `elementType: 'field'`
2. Naming convention: `{module}.{entity}.{field-name}` (e.g. `users.edit.first-name`, `organisations.edit.name`, `bookings.create.start-date`)
3. Also add to `backend/scripts/sync-ui-registry.js`
4. Wrap the field in `<Can permission="key">`
5. Run `node backend/scripts/sync-ui-registry.js`

The admin UI Permissions screen now shows a "Fields" filter tab to manage field-level access per role.

### Admin screen
- Navigate to `/admin/ui-permissions` to see all registered UI elements
- Toggle role checkboxes to grant/revoke access per element
- Click "Sync Registry" to pull new entries from the codebase

## ⚠️ Mandatory: Always use the roles/permissions system for UI gating

**Whenever asked to hide/show a UI element (button, tab, page, section, action, field):**

1. FIRST check if the element already has a permission key in `frontend/src/permissions/registry.ts`
2. If YES (permission exists): check if the proper role has that permission in the DB. If not, assign it via the admin UI Permissions screen or add it in the seed/role setup.
3. If NO (permission doesn't exist): register a new entry in `frontend/src/permissions/registry.ts`, run `node backend/scripts/sync-ui-registry.js`, then assign the permission to the proper role.
4. Only then, gate the element using `<Can permission="key">` or `can('key')`.

**Never hardcode role checks like `user.roles?.includes('seller')` for UI gating.** The permissions system is the single source of truth.

## PermGatedSharedComponent Pattern

**Use when** two or more user types need to edit the same data with different field visibility (e.g., admin edits an org vs seller edits their shop).

### Steps

1. **Create one shared component** (e.g., `components/organisations/OrganisationForm.tsx`)
   - Accepts `orgId`, `context` ('admin' | 'seller'), `onClose`
   - Contains ALL tabs/fields/buttons — nothing hidden by default
   - Context determines the API endpoint: admin → `PUT /entities/:id`, seller → `PUT /marketplace/seller/shop`

2. **Wrap every tab, field, button in `<Can>`** with a granular permission key:
   ```tsx
   <Can permission="organisations.edit.name">
     <input ... />
   </Can>
   <Can permission="organisations.edit.org-type">
     <select ... />
   </Can>
   ```
   Each tab is a permission. Each restricted field is a permission (using `elementType: 'field'`). Each action button is a permission.

3. **Register ALL permissions** in BOTH:
   - `frontend/src/permissions/registry.ts`
   - `backend/scripts/sync-ui-registry.js` (inline array)

4. **Run sync**: `node backend/scripts/sync-ui-registry.js`

5. **Assign all permissions to admin roles** by default. For other roles (seller), assign what they need. Admin can later toggle individual perms from `/admin/permissions`.

6. **Remove any hardcoded role/context checks** — permissions alone control visibility.

### Key principle
The component renders the SAME form for everyone. Roles differ only in which `<Can>` blocks pass — controlled entirely from the admin Permissions screen.

## ⚠️ Mandatory: Security amendments for every change

**Whenever implementing, adding, or creating anything new (feature, page, component, API, entity, field, button, action):**
1. Automatically make corresponding security amendments — this is **not optional** and requires no reminder.
2. This includes, at minimum:
   - Registering permission keys in `frontend/src/permissions/registry.ts`
   - Wrapping new UI elements in `<Can permission="key">`
   - Adding audit logging for state-changing operations
   - Adding route guards / role checks for new API endpoints
   - Running `node backend/scripts/sync-ui-registry.js` after adding permissions
3. You are also responsible for proactively handling related side effects the user doesn't mention — if they ask for X, handle Y, Z that are naturally implied (e.g., a new page needs routes, sidebar link, permission keys, API endpoints, audit logging).

## Mobile Layout Architecture (Post-Audit)

### Layout Hierarchy
- **AppLayout** (`App.tsx`): Wraps all 29 consumer routes. Renders `<Navbar>` (sticky top) + `<main className="pb-24 md:pb-6 cz-pb-safe">` + `<BottomNav />`
- **AdminLayout**: Admin routes, collapsible sidebar. No BottomNav.
- **OrgLayout**: Organisation management, collapsible sidebar. No BottomNav.
- **LandingLayout**: Public marketing pages. No BottomNav.

### Bottom Navigation
- Component: `frontend/src/components/layout/BottomNav.tsx`
- Fixed `bottom-0` with `z-[60]` (above all modals and overlays)
- Visible on mobile only (`md:hidden`)
- Core tabs: Home, Bookings, Marketplace + "More" sheet (Matches, Coaches, etc.) + Profile
- **No hamburger menu on mobile** — removed; BottomNav provides all navigation
- Org switcher, NotificationBell, and logout remain in the mobile header

### Safe Area
- `<main>` has `cz-pb-safe` for iPhone home indicator
- BottomNav has `cz-pb-safe` for its own bottom padding
- Modal component has `mb-16 md:mb-0` to clear the BottomNav

### Key Rules
- **NEVER** render a `min-h-screen` or `h-screen` inside AppLayout pages
- **NEVER** use `fixed bottom-0` in consumer pages
- **NEVER** create inline modals with `z-50` — use the `z-[70]` standard or the `<Modal>` component
- **ALWAYS** respect `cz-pb-safe` for bottom-positioned elements
- New consumer routes MUST be inside `<AppLayout>` to get the BottomNav

## CI / Pre-Build Validation

Run before every build to catch regressions:
```bash
node scripts/ci-validate.js
```

Checks: mobile routes inside AppLayout, BottomNav z-index, notification templates, translation keys, eventBus import, DB migrations, safe-area CSS.

## Testing

### Backend
- **Unit tests**: `npm test` (backend/) — excludes integration tests
- **Integration tests**: `npm run test:int` (backend/) — uses Testcontainers (MySQL + Redis), full schema + seeds
- **E2E validation**: `node backend/scripts/e2e-validation.mjs` — hits live Docker backend, covers auth/wallet/health/admin/security/notifications/client-errors

### Frontend
- **Unit tests**: `npm test` (frontend/) — vitest + jsdom
- **E2E (Playwright)**: `npm run test:e2e` (root) — currently empty; add tests in `e2e/` directory

### Test Conventions
- Backend integration tests: use `setupIntegrationTest()` / `teardownIntegrationTest()` from `backend/src/tests/helpers/integration-setup.ts`
- Name pattern: `*.spec.ts` (unit), `*.integration.spec.ts` (integration)
- DB tests clean up after themselves using transactions or explicit deletes

### Live UAT
- Authorized Live UAT — including database writes and Paymob Sandbox financial testing — is governed by the permanent `COURTZON LIVE UAT — OWNER AUTHORIZATION` policy below. Generic GET-only / NO-DB-WRITES / NO-PAYMENT-TESTS restrictions do not apply to approved UAT scenarios; scenario-specific safeguards apply instead.

## Monitoring & Observability

### Metrics
- Prometheus at `GET /metrics` (requires dedicated Bearer `METRICS_TOKEN` in production; no query token; `API_DOCS_TOKEN` is separate for docs only)
- Custom metrics: `courtzon_http_request_duration_seconds`, `courtzon_http_requests_total`
- Default Node.js metrics: CPU, memory, event loop, GC, handles

### Health Checks
- `GET /health` — full composite (DB + Redis + memory)
- `GET /health/live` — liveness (process alive)
- `GET /health/ready` — readiness (DB + Redis up)
- `GET /health/database`, `/health/redis`, `/health/storage` — component-level
- `GET /health/version` — build metadata

### Alerting
- `monitoring/alerts.yml` — 6 Prometheus alert rules (BackendDown, HighErrorRate, HighLatency, NotificationDeliveryFailure, etc.)
- Activate with: `docker compose --profile monitoring up -d prometheus grafana`

### Client Error & Web Vitals Tracking
- `POST /client/errors` — report client-side JS errors (stored in `client_error_reports`)
- `POST /client/web-vitals` — report Web Vitals (LCP, CLS, FCP, etc.) (stored in `web_vitals_metrics`)
- Use from `ErrorBoundary.onError` in frontend

### Migration Table Summary
| Migration | Purpose |
|-----------|---------|
| 013 | Notification templates, delivery, digests, rate limits, analytics, dead letter queue |
| 014 | Notification broadcasts table |
| 015 | Enterprise platform: providers, devices, quiet hours, channel prefs, template versioning, webhooks, audit trail, A/B testing, feature flags, cleanup policies, event replay |
| 016 | Monitoring: alerting table, client error reports, web vitals metrics |

## Enterprise Table Audit Summary (July 2026)

~80+ tables audited (`tournament_groups` → `workflow_steps`). 15 findings. Audit files at `audit_*.md`.

### Critical Findings (6)
| ID | Table | Issue | Status |
|----|-------|-------|--------|
| TSM-001 | `tournament_matches` | Repo INSERT/UPDATE references `court_id`, `scheduled_at`, `notes` — not in prod | ✅ Closed (TSM-002 resolved by same fix) |
| TSS-001 | `tournament_standings` | Repo references `player_id`, `team_id`, `games_for`, `position`, `played` — not in prod | ✅ Closed (TSS-002 resolved by same fix) |
| TRN-001 | `tournaments` | Repo INSERT references 7 non-existent columns (`registration_type`, `max_players`, etc.) | ✅ Closed (TRN-003 resolved by same fix) |
| TRN-002 | `tournaments` | Lifecycle state machine uses 8 statuses; prod ENUM has 5 | ✅ Closed |
| TRN-004 | `tournaments` | `registration_open_at`/`registration_close_at` mismatch with DB `registration_opens`/`registration_closes` | ✅ Closed |
| UDV-001 | `user_devices` | Notification module references M015 columns (`device_id`, `push_token`) not in prod | ✅ Closed |
| WVM-001 | `web_vitals_metrics` | BI controller SELECT uses pivoted columns (`lcp`, `cls`, `fcp`) — prod uses generic `metric_name`/`metric_value` | ✅ Closed |

### Tournament Findings Fully Resolved
| ID | Table | Resolution |
|----|-------|-----------|
| TSM-001 | `tournament_matches` | Renamed `court_id→resource_id`, `scheduled_at→start_time`, `notes→score_summary`; added `match_number` auto-calc; removed `started_at`. Domain, repository, and DTO updated. |
| TSM-002 | `tournament_matches` | Resolved by TSM-001 — same code fix covered both. |
| TSS-001 | `tournament_standings` | Renamed `games_for→games_won`, `games_against→games_lost`, `position→rank_position`; removed `player_id`/`team_id`/`played`; added `sets_won`/`sets_lost`. `computeStandings()` updated. |
| TSS-002 | `tournament_standings` | Resolved by TSS-001 — same code fix covered both. |
| TRN-001 | `tournaments` | Rewrote domain type (38 columns), DTO schemas, repository `create()`/`update()` to match production baseline. Added `public_id`, `creator_id`, `bracket_type_id`, `tournament_type`, `min_participants`, `entry_fee`, `commission_rate`, `is_featured`, `image_url`, `deleted_at`, `archived_at`. |
| TRN-002 | `tournaments` | Migration `074_tournament_status_enum.sql` extends `status` ENUM to 10 values (added `published`, `registration_open`, `registration_closed`, `running`, `archived`). Baseline updated. |
| TRN-003 | `tournaments` | Resolved by TRN-001 — same code fix covered both. |
| TRN-004 | `tournaments` | Renamed `registration_open_at`/`registration_close_at` → `registration_opens`/`registration_closes` across domain, DTO, repository to match DB columns. |

### UDV-001 Resolution
| Change | File | Detail |
|--------|------|--------|
| DeviceRecord interface | `device.service.ts` | Rewrote to match production columns: `deviceId→deviceFingerprint`, `platform→deviceType`, removed `pushToken`/`pushProvider`/`pushTokenExpiresAt` |
| registerDevice | `device.service.ts` | Uses `device_fingerprint` as unique key (findOrCreate pattern), writes production columns only |
| getUserDevices | `device.service.ts` | Returns typed `DeviceRecord[]` via `mapRow()` |
| deactivateDevice/touchDevice | `device.service.ts` | Uses `device_fingerprint` instead of `device_id` |
| Push token storage | `device.service.ts` | New `savePushToken`/`getPushTokens`/`removePushToken` functions using `push_tokens` table |
| push.provider.ts | `push.provider.ts` | Reads `token`/`platform` from `push_tokens` instead of `user_devices.push_token` |
| registerDeviceHandler | `enterprise-admin.controller.ts` | Updated params to use `deviceFingerprint`/`deviceType`; saves push token to `push_tokens` |
| device:register socket | `realtime/index.ts` | Updated to pass new interface; saves push token separately |
| **DB changes** | none | All columns used already exist in production |

### Dominant Pattern
The `tournaments/` module domain types and repository are written against M056 schema, while production was built from baseline + M062. The `activities/` module consistently uses correct column names (dual-ownership drift — SF-003). Same pattern in `user_devices` (auth module correct, notification module broken).

### WVM-001 Resolution
| Change | File | Detail |
|--------|------|--------|
| `recorded_at` → `created_at` | `bi.controller.ts` | WHERE clause and GROUP BY now use the actual column name |
| `AVG(lcp)` → `AVG(CASE ...)` | `bi.controller.ts` | SELECT uses conditional aggregation pivoting `metric_name` rows into `avg_lcp`/`avg_cls`/`avg_fcp` columns |
| Response shape preserved | `bi.controller.ts` | `avgLcp`/`avgCls`/`avgFcp` camelCase mapping unchanged |
| **DB changes** | none | All columns used already exist in production |

### Framework
Frozen framework with all addendums applied consistently. Every finding has: ID, Severity, Classification, Confidence (A-E), Evidence, Root Cause, Impact (Fact/Expected split), Recommendation.

## ⚠️ PERMANENT: RBAC-by-Default Engineering Standard

**Effective immediately.** This standard applies to every feature, screen, component, button, field, filter, export, report, dashboard card, menu item, and action implemented from this point forward.

### Mandatory Developer Checklist

Every new feature MUST satisfy ALL items before being considered complete:

| # | Item | Requirement |
|---|------|-------------|
| 1 | Permission key registered | Entry in `frontend/src/permissions/registry.ts` with `permissionKey`, `moduleSlug`, `elementType`, `elementLabel` |
| 2 | Sync registry | Run `node backend/scripts/sync-ui-registry.js` after adding keys |
| 3 | Backend route protected | Route has `preHandler: [authMiddleware]` + applicable `requirePermission(['key'])` |
| 4 | API ownership validated | Controllers resolve actor ID from `(request as any).userId` — never trust client-supplied IDs |
| 5 | UI element gated | Wrap in `<Can permission="key">` or guard with `can('key')` from `useCan()` |
| 6 | Sidebar/menu gated | Navigation items filtered by `can('key')` — not just CSS hidden |
| 7 | Buttons gated | Every action button (Create, Edit, Delete, Approve, Reject, Export, etc.) checked |
| 8 | Fields gated | Editable fields use `<Can>` with elementType `'field'` |
| 9 | Financial values gated | Revenue, balance, earnings, commissions all permission-checked |
| 10 | Export gated | Export buttons/actions behind `<Can permission="module.export">` |
| 11 | Audit logged | Every state-changing mutation calls `recordAudit()` |
| 12 | Tests updated | Permission tests cover both allowed and denied paths |

### Element Types

| Type | Use for |
|------|---------|
| `'page'` | Route-level access control |
| `'tab'` | Tab visibility within a screen |
| `'section'` | Card/panel/section visibility |
| `'button'` | Action buttons (Create, Edit, Delete, Approve, Export, etc.) |
| `'field'` | Individual form fields and table columns |
| `'action'` | Dropdown actions, context menu items, quick actions |

### Naming Convention

```
{module}.{entity}.{action}

Examples:
  users.edit              — Edit user button
  users.edit.email        — Email field
  organisations.delete    — Delete organisation
  bookings.export         — Export bookings
  marketplace.orders.refund — Refund order
  financial.reports.view   — View financial reports
  coach.statistics.revenue — Revenue stat card
```

### Enforcement

- Features submitted without RBAC integration are **NOT complete**
- Code review MUST verify the checklist above
- No `display: none`, `hidden`, or CSS-only hiding for permission gating
- No hardcoded role checks (`user.roles?.includes('seller')`) — use the permission system
- The permission system is the **single source of truth** for UI visibility
- **Defense in depth:** A route-protected page is not sufficient. Every business action inside the page (Create, Edit, Delete, Export, Import, Approve, Reject, Refund, Cancel, Reset Password, Adjust Wallet, Assign Coach, Assign Referee, Download Report) must be individually permission-aware. A page guard alone does not protect the actions within it.

### Architecture

```
frontend/                           backend/
  <Can permission="key">              Route: preHandler [authMiddleware, requirePermission(['key'])]
  can('key')                          Controller: (request as any).userId → ownership validation
  registry.ts (805 registered)        Repository: recordAudit() on mutations
        ↑                                     ↑
        └── sync-ui-registry.js ───→ permissions table ←── sync-role-permissions.mjs
                                              ↑
                                   role-permission-templates.mjs
```

### Current Coverage

- **805** registered UI elements in `registry.ts`
- **201** field-level permissions
- **176** page-level permissions
- **171** button-level permissions
- **26** production roles (2 SYSTEM + 24 GLOBAL)
- **125** `<Can>` wrappers in AdminSidebar alone
- **All 26 roles** synchronized with zero permission drift

### Coverage Metrics

Coverage is **NOT** measured by counting pages or React components.

Coverage is measured by **Business Actions** and **Data Exposure**:

| Category | Examples | Each must be individually permission-gated |
|----------|----------|-------------------------------------------|
| **Business Actions** | Create, Edit, Delete, Cancel, Approve, Reject, Refund, Export, Import, Assign, Publish, Archive, Restore, Reset, Adjust, Confirm, Decline, Charge, Withdraw | Yes — even on route-protected pages |
| **Sensitive Data** | Email, Phone, Birth Date, Address, Emergency Contact, Playing Hand, National ID | Yes — `<Can>` with `elementType: 'field'` |
| **Financial Values** | Revenue, Balance, Earnings, Commission, Profit, Wallet Amount, Price, Settlement Amount | Yes — never exposed without permission check |
| **Personal Information** | Avatar, Full Name, Bio, Statistics, Activity, Preferences, Privacy Settings | Yes |
| **Administrative Operations** | Assign Role, Delete User, Reset Password, Sync Registry, Change Org Settings, Toggle Feature Flag | Yes — gated with the highest scrutiny |

**The permanent CourtZon rule:**

> "Every business action and every business data element must have explicit RBAC protection, regardless of whether the page itself is already protected."

Page-level guards provide coarse access. Individual action and field guards provide fine-grained access. Both are required. Neither replaces the other.

## ⚠️ MANDATORY: UAT Gate — No Feature Ships Without Manual Testing

**Effective immediately.** CourtZon is in the User Acceptance Testing (UAT) phase. Code review alone is insufficient evidence of completion. Production issues discovered during this project (wallet flows, payment flows, iPhone layout, QR navigation, upcoming booking visibility, profile editing, auth refresh) all passed code review — they were caught only by manual UAT.

### Completion Gate

A feature is **NOT COMPLETE** until it has passed all of the following:

| # | Gate | Requirement |
|---|------|-------------|
| 1 | Development | Feature implemented per spec |
| 2 | Unit Tests | All unit tests pass (`npm test`) |
| 3 | Integration Tests | Integration tests pass where applicable (`npm run test:int`) |
| 4 | RBAC Verification | All permission gates verified (checklist from RBAC-by-Default standard) |
| 5 | Manual UAT | Walk through the full user workflow manually — every screen, every action |
| 6 | Android Verification | Test on a physical or emulated Android device (Chrome) |
| 7 | iPhone Verification | Test on a physical iPhone or iOS Safari simulator |
| 8 | Financial Flow Verification | For payment/wallet/booking features: verify full transaction lifecycle, ledger entries, and refund flows |
| 9 | Production Readiness | Rebuild Docker, verify health, run `node scripts/ci-validate.js` |

### Enforcement

- Features that have not passed UAT may **NOT** be marked as complete
- UAT failures are bugs, not feature requests — they block the release
- Every feature PR must confirm which UAT gates were verified
- Mobile verification (Android + iPhone) is mandatory for any UI change
- Financial flow verification is mandatory for any payment/wallet/booking change

### Documented UAT Discoveries

| Issue | Found By | Missed By |
|-------|----------|-----------|
| Wallet flow edge cases | Manual UAT | Code review, unit tests |
| Payment flow state mismatches | Manual UAT | Code review |
| iPhone safe-area layout | Mobile testing | Desktop testing |
| QR navigation | Manual UAT | Route-level testing |
| Upcoming booking visibility | Manual UAT | Unit tests |
| Upcoming match filtering | Manual UAT | Integration tests |
| Profile editing gaps | Manual UAT | Code review |

## ⚠️ PERMANENT: CourtZon Live UAT — Owner Authorization

**Effective immediately.** This is the explicit owner policy for authorized CourtZon Live UAT. It takes precedence over any generic GET-only, NO-DB-WRITES, or NO-PAYMENT-TESTS restriction found in task prompts or generic testing guidance. Apply scenario-specific safeguards instead of blanket read-only restrictions.

### COURTZON LIVE UAT — OWNER AUTHORIZATION

1. All operational records used within the authorized CourtZon UAT scope are test data. Do not assume they are real customer/business records.

2. OpenCode is authorized to perform database writes required by approved UAT scenarios, including creating, updating, and deleting test records when the scenario requires it.

3. Financial testing is authorized:
   - Cash payment flows.
   - Paymob Sandbox payment flows.
   - Sandbox success/failure scenarios.
   - Authorized webhook, refund, and settlement testing.

4. Paymob Sandbox and its designated test account are authorized for testing. Use official sandbox test credentials/cards only. Never expose secrets or use real payment credentials or live financial transactions.

5. Execute tests on the owner-designated Hostinger Live testing environment. Do not create additional environments, databases, backups, or test infrastructure unless separately authorized.

6. Database writes are permitted within the approved test scope. Preserve evidence of created/modified test records and test outcomes. Do not confuse test-data cleanup with schema changes.

7. Database schema, migrations, and seeds remain protected: do not modify them unless a major issue requires it and the owner explicitly approves the change.

8. Do not modify genuine customer data, real financial records, or unrelated operational data. If a record cannot be established as test data, stop that specific operation and report the uncertainty.

9. Do not impose generic GET-only, NO-DB-WRITES, or NO-PAYMENT-TESTS restrictions on authorized UAT scenarios. Apply scenario-specific safeguards instead.

10. Every test report must distinguish:
    PASS / FAIL / BLOCKED / NOT RUN,
    and identify any database writes and financial sandbox transactions performed.

11. These permissions authorize testing operations, not arbitrary production changes, schema modifications, deployments, or unrelated financial operations.

## ⚠️ PERMANENT: Notification Strategy — Mandatory per Feature

CourtZon notifications are a platform service, not a messaging add-on. Business modules NEVER send push, email, SMS, or any channel directly. They ONLY publish domain events through the Event Bus. The Notification Platform handles everything else.

### Architecture

```
Business Module → EventBusV2.emit('domain:event')
                        ↓
               Notification Engine (80+ events mapped)
                        ↓
               Rate Limit → Template → Channel → Preferences
                        ↓
               BullMQ Queue → Provider Delivery → Analytics
```

### Supported Channels

| Channel | Provider | Status |
|---------|----------|--------|
| In-App | WebSocket (Socket.IO) | Production |
| Push | FCM/APNs (via push_tokens) | Infrastructure ready |
| Email | SMTP | Production |
| SMS | Twilio/Vonage | Infrastructure ready |
| WhatsApp | Meta | Infrastructure ready |
| Webhook | HMAC-signed POST | Production |

### Notification Strategy Checklist (per feature)

Every new business feature MUST answer these questions:

| # | Question |
|---|----------|
| 1 | Should a notification be generated? |
| 2 | Which category? (bookings/payments/marketplace/system/…) |
| 3 | Which priority? (critical/high/normal/low/silent) |
| 4 | Which channels? (in_app, push, email, sms, whatsapp) |
| 5 | Should it deep-link? (which screen?) |
| 6 | Should it support interactive actions? (Accept/Decline/etc.) |
| 7 | Should it respect quiet hours? |
| 8 | Should it be scheduled? (reminders: 24h, 2h, 30min, 10min) |
| 9 | Should it expire? (retention: 30d marketing, 180d bookings, 7y finance) |
| 10 | Should it sync across devices? |
| 11 | Should it generate analytics? |
| 12 | Should it support offline/local notifications? |

### Enforcement

- A feature is NOT complete until its Notification Strategy is documented
- Hardcoded channel delivery in business modules is an architectural violation
- Business modules reference events, not channels — the engine routes to channels
| Auth refresh token rotation | Manual UAT | Code review |

## ⚠️ PERMANENT: Notification Platform Governance

The Notification Platform is a **Core Platform Service** — no longer a feature.

### 1. Single Source of Truth

Every notification originates from a Domain Event via `EventBusV2.emit()`. No business module creates notifications directly. All generation passes through `notification-engine.ts` → `dispatcher.service.ts`.

### 2. No Hardcoded Behavior

All operational parameters are database-driven, editable by Super Admin:

| Parameter | Table |
|-----------|-------|
| Rate limits | `notification_rate_limits` |
| Quiet hours | `user_quiet_hours` |
| Channel preferences | `user_channel_preferences` |
| Reminder schedules | `notification_scheduled_jobs` |
| Retention policies | `notification_cleanup_policies` |
| Provider priority | `notification_providers` |
| Feature flags | `notification_feature_flags` |
| Template status | `notification_templates.status` |
| Category activation | `notification_categories.is_active` |

### 3. Backward Compatibility

Adding a new channel provider requires only: implementing the `NotificationProvider` interface and registering it via `registerProvider()`. No business module, Event Bus, Domain Event, or existing provider modification.

### 4. Versioned Templates

Templates support: versioning (`notification_template_versions`), rollback (`rollbackTemplate()`), draft/publish/archive lifecycle, scheduled publishing, localization (en/ar), and A/B testing (`notification_ab_tests`).

### 5. Observability

Every notification tracked through 20 lifecycle events in `notification_audit_trail`: created → queued → processing → delivered → opened → clicked → failed → retried → archived → deleted. Full traceability per notification.

### 6. Health Monitoring

Monitor via Prometheus metrics at `GET /metrics` + BullMQ dashboard. Queue depth, failure rate, retry rate, dead letter queue, and delivery latency are trackable. Alert rules in `monitoring/alerts.yml`.

### 7. Disaster Recovery

Dead letter queue (`notification_dead_letter_queue`) captures failed deliveries. `handleProcessDeadLetter()` retries from DLQ. Provider failover chain via `failover.service.ts`. Configuration, templates, and rules are in versioned database rows.

### 8. Scalability

BullMQ workers backed by Redis. Multiple workers, multiple queue processors, multiple application servers. No single-node assumptions. Queue names: `notifications` (dedicated) + `default` (general).

### 9. Audit Compliance

Administrative configuration changes tracked via `recordAudit()`. Template changes logged to `notification_template_versions` with `changed_by` + `change_summary`. Full audit trail per notification in `notification_audit_trail`.

### 10. Feature Readiness

No future feature merges without an approved Notification Strategy. The 12-question checklist above is part of the Definition of Done. The Notification Platform is a permanent platform service — every future module integrates through Domain Events only. No exceptions.

## ⚠️ PERMANENT: Database Relationship & Historical Data Policy

### Architecture Decision Record

**Principle:** Deleting a business entity must never destroy its immutable transaction history. Financial and audit records have higher priority than referential cleanup.

### 1. Strong Referential Integrity (CASCADE)

Entities that form a logical unit. Deleting the parent must clean up children.

| Pattern | Examples |
|---------|----------|
| `{entity}_profiles → users` | coach_profiles, referees, professional_profiles, player_profiles, seller_profiles — all CASCADE on user delete |
| `{child} → {parent}` in same aggregate | booking_slots → bookings, league_matches → league_divisions, tournament_matches → tournaments, academy_sessions → academies |
| `{actor}_availability → {actor}` | coach_availability → coach_profiles, referee_availability → referees |
| `role_permissions → roles` | Permission assignments must be cleaned up when a role is deleted |
| `user_roles → users` | Role assignments cleaned up when user deleted |

**187 CASCADE FKs across 180+ tables** — the standard pattern for entity composition.

### 2. Immutable Historical References (No destructive FK)

Financial records, audit trails, and delivery logs intentionally preserve history. The parent ID is a loose audit reference — **never cascade-deleted**.

| Table | Loose Reference | Rationale |
|-------|----------------|-----------|
| `wallet_transactions` | `wallet_id` → `user_wallets` | Deleting a wallet must not destroy its transaction history — accounting records are permanent |
| `payment_transactions` | `booking_id` → `bookings` | A cancelled booking's payment history must remain traceable for settlements and disputes |
| `notification_delivery` | `notification_id` → `notifications` | Delivery analytics must survive notification deletion — metrics and SLA tracking depend on it |
| `notification_audit_trail` | `notification_id` | 20 life-cycle events per notification — audit trail is permanent |
| `notification_analytics` | `notification_id` | Per-channel analytics retained independently for reporting |
| `notification_dead_letter_queue` | `notification_id` | Dead letter history for troubleshooting |
| `audit_logs` | `entity_type` + `entity_id` | Pattern-based — no FK. Audits every entity change; must survive entity deletion |
| `financial_journal_entries` | `reference_type` + `reference_id` | Double-entry ledger — permanent by legal requirement |

**Rule:** Never add ON DELETE CASCADE to any of these tables. The loose references are intentional and correct.

### 3. Soft References (SET NULL)

Optional associations that may legitimately disappear. Preferred over CASCADE when the child record has independent meaning.

| Pattern | Examples |
|---------|----------|
| `{entity}.branch_id → branches` | bookings, coach_sessions, academies, tournaments — branch may be removed but the booking/session/academy record stays |
| `{entity}.organisation_id → organisations` | coach_sessions, community_events, seller_profiles — org may close but historical records remain |
| `{entity}.resource_id → resources` | coach_sessions, tournament_matches, academy_sessions — court may be decommissioned but match history stays |
| `user_sessions.device_id → user_devices` | Device may be deregistered — session record remains for audit |

**90 SET NULL FKs** — the preferred pattern for optional associations.

### 4. Snapshot Data (no FK, copied at transaction time)

Data intentionally copied at the time of the transaction to preserve historical accuracy.

| Examples |
|----------|
| Order prices — snapshot at purchase time, not live product price |
| Booking totals — captured at confirmation, not recomputed |
| Payment gateway responses — full response body preserved |
| Customer names on orders — remains even if user changes name |
| Session duration/pricing on coach_sessions — preserved at booking time |

### Rules for Future Development

1. **New entity children → CASCADE.** If creating a table that logically belongs to a parent (e.g. `trainer_availability → trainer_profiles`), use CASCADE.
2. **New financial/audit records → NO destructive FK.** Wallet transaction logs, payment records, audit logs, delivery records, and analytics must never cascade-delete.
3. **New optional associations → SET NULL.** If the child can exist independently of the parent, use SET NULL.
4. **New snapshots → copy at transaction time.** Prices, names, totals that must reflect historical state should be copied into the transaction row.
5. **Never add CASCADE to existing historical tables.** The current design is intentional. Test cleanup issues are a test framework concern, not a schema concern.
6. **Test frameworks must clean their own data.** Do not add production schema changes to accommodate test cleanup. Use transaction rollback, per-test databases, or deterministic fixtures.
