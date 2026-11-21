# CourtZon Live — D-08 Limited QA Account Verification Amendment Proposal — 2026-11-19

> **LOCAL SOURCE-CODE AND DOCUMENTATION INSPECTION ONLY — PROPOSAL ONLY — NOT APPROVED — NO LIVE EXECUTION AUTHORIZED**

| Field | Value |
|---|---|
| Document | `docs/release/D08_LIMITED_QA_ACCOUNT_VERIFICATION_AMENDMENT_PROPOSAL_2026-11-19.md` |
| Status | **DRAFT PROPOSAL — NOT APPROVED — D-08 REMAINS UNCHANGED** |
| Prepared | 2026-11-19 |
| Prepared by | OpenCode — local read-only source-code and documentation inspection |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch named by owner | `fix/courtzon-live-phase1` |
| Latest known commit (owner-supplied) | `4b8c29a3` — Git commands were **not** run; not independently verified here |
| Method | Static read-only inspection of local backend/frontend source and existing governance records. No Live access, browser navigation, authentication, API call, database access, SQL, test, simulation, Playwright execution or code change was performed. |
| Effect | **None.** This document proposes a possible future D-08 amendment. It does not amend D-08, expand the allowlist, verify any account, authorize execution, or change any governance state. |

---

## 1. Executive summary

The owner asked whether a **narrowly scoped D-08 amendment** could support owner-authorized, read-only verification of six attributes for two existing Hostinger Live QA accounts. This document inspects the **actual local implementation** and answers that question honestly.

**Headline finding: the existing approved implementation cannot safely verify 5 of the 6 required attributes for a *target* account.** Only account status is obtainable, and even that only through an endpoint that returns a large amount of unrelated personal data. The routes that could supply role assignments, role expiry/effectiveness, scope, and effective permissions are precisely the endpoints D-08 **excludes** (E-03…E-06), or are actor-scoped (`/my/…`) and therefore cannot inspect another account. "Current availability" is not a discrete field in the user-detail implementation at all.

| Attribute | Verifiable through existing approved implementation? | Best candidate |
|---|---|---|
| 1. Current account status (active/inactive) | **PARTIALLY** — yes, but response is excessive | `GET /admin/users/:id` → `account_status` (A-01) |
| 2. Current assigned role names | **NO** — `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | Only E-06 `/users/:userId/roles` or a broad list; both rejected |
| 3. Role expiry (`expires_at`) / currently effective | **NO** — `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | E-06 only (and it hides expired rows) |
| 4. Global / Platform scope | **NO** — `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | E-05 is actor-scoped and org-only; E-06 excluded |
| 5. Effective `platform.admin` permission | **NO** — `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | E-04 `/my/permissions` is actor-scoped and returns no boolean |
| 6. Current availability for approved UAT role | **NO** — `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | No availability field; must not be inferred from account status |

**Conclusion:** a limited amendment can be drafted **only** for attribute 1 under strict restrictions (A-01). It cannot truthfully claim to enable D-04 for either candidate. The remaining attributes require either an owner attestation (the already-approved D-04 method) or a separate, explicit owner decision to expand the method — **not** a silent reclassification of excluded endpoints. No application code was modified and no new endpoint is proposed.

All governance states are preserved exactly: D-04 remains **NOT VERIFIED**, §5.5 **NOT PASSED**, W1 Gate **NOT MET**, and D-08 remains **APPROVED for E-01/E-02 only**.

---

## 2. Existing D-08 baseline

### 2.1 Approved selection (must remain unchanged until a formal owner-approved amendment)

| ID | Route | Decision |
|---|---|---|
| E-01 | `GET /admin/dashboard` | **INCLUDED** |
| E-02 | `GET /admin/dashboard/trends` | **INCLUDED as an automatic request** — record **HTTP Status and Request ID only**; the **Response Body must never be retained, inspected, copied, logged or collected** |
| E-03 | `GET /auth/me` | **EXCLUDED** |
| E-04 | `GET /my/permissions` | **EXCLUDED** |
| E-05 | `GET /my/scopes` | **EXCLUDED** |
| E-06 | `GET /users/:userId/roles` | **EXCLUDED** |

Sources: `OWNER_DECISION_RECORD_LIVE_READINESS_REVISION_2026-11-19.md` §3.2 `:93–118`; `LIVE_READONLY_GET_ENDPOINT_ALLOWLIST_PROPOSAL_2026-11-19.md` §4 `:192–212`, §9 `:292`.

### 2.2 Explicit preservation statement

**D-08 is unchanged by this document.** No excluded endpoint is reclassified as approved here. Every candidate in §5 and §7 is either a **new proposal requiring owner approval** or an explicit **REJECT**. The current allowlist remains E-01 + E-02 (restricted) only.

### 2.3 E-02 body prohibition restated

The E-02 restriction is carried forward verbatim: **HTTP Status and Request ID only; Response Body never retained, inspected, copied into logs/evidence, logged or collected.** The backend `onResponse` hook at `app.ts:172–183` logs `requestId`, `userId`, `method`, `url`, `statusCode`, `responseTime` — it does **not** log response bodies — which is consistent with the status/request-ID evidence rule, but server logs are **not** evidence artifacts to be collected by OpenCode.

---

## 3. Six required verification attributes

Each attribute is a distinct fact. **One attribute is never accepted as proof of another.**

| # | Attribute | What it actually means | Field / source in local implementation | Distinctness warning |
|---|---|---|---|---|
| 1 | **Account status** | The value of the user account's lifecycle/status field | `users.account_status` — returned by `rbac.repository.ts:639–658` (`getUserById`) and `:395–400` (`listUsers`) | Not proof of role validity, permission, scope or availability |
| 2 | **Assigned role names** | Names/slugs of roles assigned to the target user | `r.name`/`r.slug` via `rbac.repository.ts:272–285` (`getUserRoles`, E-06) or `GROUP_CONCAT` in `:400` (`listUsers`) | Role name does not prove the assignment is active, unexpired, global, or permission-bearing |
| 3 | **Role assignment status + expiry** | `user_roles.is_active`, `user_roles.expires_at`, and whether the assignment is currently effective | `ur.is_active`, `ur.expires_at` — `rbac.repository.ts:274–281` | `expires_at` is on the **assignment**, not the account; a role being "active" is not the account being active |
| 4 | **Global / Platform scope** | Whether the role is global (`organisation_id IS NULL`) vs organisation-bound | `r.organisation_id` in `rbac.repository.ts:274`; `user_role_scopes` in `:320–354` and `org-access.ts:39–52` | Having an org scope does not prove absence of platform scope; an empty scope list is not positive proof of "Global" |
| 5 | **Effective `platform.admin`** | Whether the permission resolves on an active, unexpired, global role | `getUserPermissionKeys` `rbac.repository.ts:499–512`; strict check `hasGlobalPermission` `org-access.ts:33–54`; generic `checkPermission` `app.ts:266–280` | Generic permission resolution unions **all** roles/orgs and is **not** a global-scope check; no endpoint returns a boolean |
| 6 | **Operational availability for the approved UAT role** | Whether the account is presently usable for the approved actor role | **No dedicated field located** in `getUserById` (`rbac.repository.ts:638–657`) | Must **not** be inferred from `account_status`, role presence, expiry, scope or permission |

**Candidate accounts (context only, no verification performed):**
- A. `TEST_SUPERADMIN` — historical user ID `126`; historical email `test.superadmin01@courtzon.test`.
- B. `qa.acc@courtzon.test` — **user ID not established; do not invent or infer it.** Historical role description: player + accountant.

The owner's confirmation that these accounts exist on Hostinger Live and the preference for eventual UAT there are **context/preference only, not authorization**.

---

## 4. Source-code findings

### 4.1 Route inventory (backend `rbac.routes.ts`)

| Route | Method | Guard | Handler | Read-only? |
|---|---|---|---|---|
| `/admin/users` | GET | `adminGuard` | `listUsersHandler` `:129–138` | Yes |
| `/admin/users/:id` | GET | `adminGuard` | `getUserHandler` `:140–149` | Yes |
| `/admin/users/:id/bookings` | GET | `adminGuard` | `getUserBookingsHandler` | Yes |
| `/admin/users/:id/academies` | GET | `adminGuard` | `getUserAcademyEnrollmentsHandler` | Yes |
| `/admin/users/:id/orders` | GET | `adminGuard` | `getUserOrdersHandler` | Yes |
| `/admin/users/:id/activity` | GET | `adminGuard` | `getUserActivityHandler` `:310–315` | Yes |
| `/admin/users/:id/organisations` | GET | `adminGuard` | `getUserOrganisationsHandler` `:317–323` | Yes |
| `/admin/users/:id/branch-access` | GET | `adminGuard` | `getUserBranchAccessHandler` `:325–331` | Yes |
| `/admin/users/:id/coach` | GET | `adminGuard` | `getUserCoachHandler` | Yes |
| `/users/:userId/roles` | GET | `superAdminGuard` | `getUserRolesHandler` `:117–121` | Yes — **E-06 EXCLUDED** |
| `/my/scopes` | GET | auth middleware only | `getUserScopesHandler` `:123–127` | Yes — **E-05 EXCLUDED** |
| `/my/permissions` | GET | auth middleware only | `getMyPermissionsHandler` `:414–418` | Yes — **E-04 EXCLUDED** |
| `/admin/dashboard` | GET | `dashboardGuard` | `getDashboardStatsHandler` | Yes — **E-01 INCLUDED** |
| `/admin/dashboard/trends` | GET | `dashboardGuard` | `getDashboardTrendsHandler` | Yes — **E-02 INCLUDED (status/ID only)** |

Exact route lines: `rbac.routes.ts:26–39`, `:50`, `:56`, `:66–68`, `:76`.

### 4.2 Guard analysis

- `adminGuard` = `eitherRoleOrPermission(['super_admin','super-admin'], ['platform.admin'])` — `auth.middleware.ts:63–80`.
- `eitherRoleOrPermission` checks role first, then permission; both use the actor ID from `(request as any).userId` — `auth.middleware.ts:63–77`.
- `checkPermission` (`app.ts:266–280`) unions permission keys across **all** active/unexpired roles and **does not constrain `r.organisation_id`**. By contrast, `hasGlobalPermission` (`org-access.ts:33–54`) and `isPlatformAdmin` (`org-access.ts:10–24`) do enforce global scope.
- **Strict guard not applied:** `requirePlatformAdmin()` exists at `auth.middleware.ts:94–112` but is **not** attached to the `/admin/users*` routes in `rbac.routes.ts`. This is a residual risk if a non-global role were ever granted `platform.admin` (see Reconciliation D-04 finding: effective `platform.admin` is `NOT VERIFIED`).
- Cross-tenant backstop: `getUserCountryScope` (`user-country-scope.ts:6–28`) returns `countryId: null` for super_admin; `assertUserCountryAccess` (`rbac.controller.ts:12–22`) returns 404 on country mismatch for non-global actors. `getUserHandler` applies the same check inline at `:145–147`. This is **country-based**, not organisation/branch tenant isolation.

### 4.3 Response content findings

- **`GET /admin/users/:id`** — `getUserById` (`rbac.repository.ts:634–659`) uses an explicit column list; credential columns are excluded (comment `:635–637`), confirmed by `user-detail-credentials.spec.ts:155–188`. However the row includes `email`, `phone_number`, `full_phone`, `birth_date`, `last_login_at`, `last_login_ip`, `avatar_url`, `gender`, `emergency_contact_name`, `emergency_contact_phone`, `emergency_contact_relation`, `playing_hand`, `bio`, privacy flags, language/timezone, coach status and `account_status`. **It does not include roles, expiry, scopes or permission keys.** Response is `reply.send({ data: user })` (`:148`).
- **`GET /admin/users`** — `listUsers` (`rbac.repository.ts:357–410`) searches with `LIKE %…%` on `full_name`, `email`, `full_phone`, `phone_number` (`:362–366`) — **substring, not exact match**. Returns `account_status` and a `GROUP_CONCAT` of role names (`:395–400`) with **no expiry or `is_active` detail**, plus contact/country/profile data. Paginated (default 50, `:357`). This is a **bulk/paginated list**, not an exact-target method.
- **`GET /users/:userId/roles` (E-06)** — `getUserRoles` (`rbac.repository.ts:272–285`) returns `ur.*`, `role_name`, `role_slug`, `is_system`, `organisation_id`, `organisation_name` but **filters to `ur.is_active = TRUE`, unexpired, role active and not deleted** (`:279–281`). Expired/inactive assignments are invisible, so it cannot evidence "expiry state" or "assignment currently ineffective" for such rows.
- **`GET /my/scopes` (E-05)** — `getUserScopesHandler` uses the **actor's own** `(request as any).userId` (`:124–125`); repository (`:320–354`) returns **organisation scopes only** (`scope_type='organisation'`, name, logo, verification flags). No global/platform flag; "Global" would have to be inferred from an empty list, which is not positive proof. Cannot inspect another account without the actor *being* that account — and E-05 is excluded.
- **`GET /my/permissions` (E-04)** — returns `getUserPermissionKeys` (`:499–512`), a **DISTINCT array of permission key strings** across all roles (no global-scope constraint, no boolean). Cannot inspect another account; excluded.
- **`GET /auth/me` (E-03)** — excluded; not used, not inspected for this proposal beyond confirming exclusion. No attempt was made to locate or call it.
- **Detail sub-endpoints** — `getUserOrganisations` (`:836–846`, `o.*` for owned orgs), `getUserBranchAccess` (`:848–859`, `bpa.*` + branch/org data, `LIMIT 100`), `getUserActivity` (`:825–834`, `SELECT * FROM activity_logs`, `LIMIT ≤500`), bookings/orders/academies/coach endpoints return business, financial or personal data unrelated to the six attributes.

### 4.4 Frontend user-management findings (data-minimization risk)

- `UserListPage.tsx:74–78` calls `GET /admin/users?...` with a `search` parameter (`:62`). The page is gated by `users.view` (`registry.ts:28`), with `users.create/edit/delete/assign-role/change-password` at `:29–33` and the sidebar by `sidebar.users` (`admin.registry.ts:24`).
- `UserEditModal.tsx:43–46` calls `GET /admin/users/:id`. **Opening this modal automatically fires additional reads:** `/roles` (`:102–105`), `/organisations` (`:107–109`), and further reference queries; tab-specific reads (`bookings` `:48–52`, `academies` `:60–64`, `orders` `:66–70`, `branch-access` `:78–82`, `notification-preferences` `:84–88`, `coach` `:90–94`, `activity` `:96–100`) are `enabled` by `activeTab`, not by default.
- **Finding:** using the user-detail **UI** as the evidence surface would trigger the always-on `/roles` and `/organisations` requests (the latter returning cross-tenant organisation data), analogous to the E-02 automatic-request problem. Any UI-based method must account for these automatic requests explicitly; client-side rendering is not backend authorization evidence (`rbac.controller.ts` guards remain authoritative).
- Account status is rendered at `UserEditModal.tsx:372–374` from `user.account_status` — usable as **visible UI text** evidence if the UI method is approved.

### 4.5 Audit / logging behavior

- `recordAudit` is called in `rbac.controller.ts` at `:163, 182, 199, 216, 232, 248, 264, 430` — all are **mutation** handlers (delete, coach state changes, role templates). **No read handler emits `recordAudit`.** Therefore a read-only D-08 verification produces **no audit-log entry**; do not claim audit evidence from it.
- Server request logging (`app.ts:172–183`) records request IDs/status in production but is **not** an evidence artifact to be collected.
- No logging behavior was changed; no log was accessed.

---

## 5. Endpoint-by-endpoint security analysis

For every candidate: exact route/method, file/line, handler chain, guard, needed fields, excess-data risk, read-only status, tenant risk, exact-target support, safer alternative, and Global/Platform suitability.

### A-01 — `GET /admin/users/:id`

| Check | Finding |
|---|---|
| Route / method | `GET /admin/users/:id` — `rbac.routes.ts:27` |
| Handler chain | `getUserHandler` (`rbac.controller.ts:140–149`) → `rbacService.getUserById` → `rbacRepository.getUserById` (`rbac.repository.ts:634–659`) |
| Guard | `adminGuard` (`:27`); country-scope check at controller `:145–147` |
| Fields needed for the six attributes | **Only `account_status`** (attribute 1). No roles/expiry/scope/permission/availability fields exist in the response |
| Unrelated / excessive information | **HIGH** — email, phone, full phone, birth date, last login IP/time, emergency contacts, avatar, gender, bio, playing hand, privacy flags, language/timezone, coach status. Credentials are excluded (`:635–637`, test `:155–188`) but PII is not |
| Strictly read-only | **Yes** — SELECT only; no `recordAudit`, no mutation |
| Cross-tenant access | Country-scoped for non-super-admin actors (`:145–147`); a super_admin has `countryId: null` and can read by design. Not organisation/branch-scoped |
| Exact target-user filtering | **Yes** — numeric ID in path; requires the confirmed user ID. User ID for `qa.acc@courtzon.test` is **not established** → cannot be used for that actor yet |
| Safer existing method | None for `account_status`; UI visible text (`:372–374`) is an alternative evidence surface but fires automatic extra requests (§4.4) |
| Global / Platform suitability | Acceptable only if the actor is the owner-controlled global super_admin; guard is `adminGuard`, **not** strict `requirePlatformAdmin()` (§4.2) |

### A-02 — `GET /admin/users` (search filter)

| Check | Finding |
|---|---|
| Route / method | `GET /admin/users` — `rbac.routes.ts:26` |
| Handler chain | `listUsersHandler` (`:129–138`) → `listUsers` (`:357–410`) |
| Guard | `adminGuard`; `countryId` filter applied from `getUserCountryScope` |
| Fields needed | `account_status` (1) and role-name aggregate (2, incomplete — no expiry/`is_active`) |
| Excess data | **HIGH** — paginated multi-user list with contact/profile fields; roles concatenated without validity detail |
| Read-only | Yes |
| Cross-tenant | `countryId` filter only; no org/branch isolation |
| Exact target filter | **NO** — `LIKE %…%` substring (`:362–366`); may return multiple users; not exact targeting |
| Safer alternative | A-01 for status; no safer method for role attributes |
| Global/Platform suitability | Reject — broad list retrieval conflicts with "no bulk retrieval" |

### A-03 — `GET /users/:userId/roles` (excluded E-06)

| Check | Finding |
|---|---|
| Route / method | `GET /users/:userId/roles` — `rbac.routes.ts:50` |
| Handler chain | `getUserRolesHandler` (`:117–121`) → `getUserRoles` (`:272–285`) |
| Guard | `superAdminGuard` = `requireRole(['super_admin','super-admin'])` (`:5`, `:50`) |
| Fields needed | `role_name`, `role_slug`, `organisation_id` (2, 4), `ur.expires_at`, `ur.is_active` (3) |
| Excess data | Moderate — assignment rows + organisation name; **but expired/inactive rows are filtered out** (`:279–281`), so attribute 3 is only partially evidenced |
| Read-only | Yes |
| Cross-tenant | No tenant parameter; actor must be super_admin |
| Exact target filter | Yes — `userId` in path |
| Safer alternative | None — but **route is E-06 EXCLUDED**; cannot be used without formal approved amendment |
| Global/Platform suitability | Super-admin-only, but excluded; also `requireRole` does not enforce global scope like `requiresPlatformAdmin` |

### A-04 — `GET /my/permissions` (excluded E-04)

Actor-scoped via `(request as any).userId` (`:415`); returns permission-key array (`:499–512`); no boolean and no global constraint; **cannot inspect another account**; EXCLUDED. Reject.

### A-05 — `GET /my/scopes` (excluded E-05)

Actor-scoped via `(request as any).userId` (`:124`); organisation scopes only (`:320–354`); no global flag; **cannot inspect another account**; EXCLUDED. Reject.

### A-06 — `GET /auth/me` (excluded E-03)

EXCLUDED. Not used; no inspection or workaround attempted. Reject.

### A-07 — `GET /admin/users/:id/organisations`

`rbac.routes.ts:34`; handler `:317–323` → `getUserOrganisations` (`:836–846`) returns `o.*` for orgs where `owner_id = target`. Organisation-level business data; **not** a Global/Platform role-scope assertion; guard `adminGuard` + country access. Excess data **HIGH**. Reject.

### A-08 — `GET /admin/users/:id/branch-access`

`rbac.routes.ts:35`; handler `:325–331` → `getUserBranchAccess` (`:848–859`) returns `bpa.*` + branch/org data, `LIMIT 100`. Branch-level access rows, not global scope; tenant-specific business data; excess **HIGH**. Reject.

### A-09 — `GET /admin/users/:id/activity`

`rbac.routes.ts:33`; handler `:310–315` → `getUserActivity` (`:825–834`) returns `SELECT * FROM activity_logs` (≤500). Unrelated activity data; excess **HIGH**. Reject.

### A-10 — `GET /admin/users/:id/bookings|academies|orders|coach` and `/notification-preferences`

`rbac.routes.ts:30–32, 36`; business, financial, and personal data; no coverage of the six attributes; some are triggered automatically by the edit UI (§4.4). Reject.

### A-11 — `GET /admin/users/:id/roles` (does not exist)

`SOURCE NOT FOUND` — the actual role-assignment route is `/users/:userId/roles` (A-03), not under `/admin/users/:id/`. Do not assume a read-only detail variant exists. Not available.

### A-12 — `GET /roles`, `GET /roles/:id`, `GET /ui-permissions`

`rbac.routes.ts:17–18, 71`; `superAdminGuard`. These return role **definitions** and UI permission catalogues, not the target user's assignments, expiry, scope or effective permission. Broad reference/admin data; no target-user attribute support. Reject.

---

## 6. Minimum-data proposal

### 6.1 What can be minimized today

- **Attribute 1 only:** capture `account_status` for the exact target user ID. Two possible evidence surfaces:
  - **(preferred) UI visible text** — the rendered Account Status field (`UserEditModal.tsx:372–374`), captured as a screenshot/accessibility snapshot. Risk: the modal auto-fires `/roles` and `/organisations` and other reference reads (§4.4); these automatic requests must be explicitly acknowledged and their responses never retained.
  - **(alternative) single-field extraction** from the A-01 response with every other field discarded immediately and never written to evidence. This is a change to evidence handling and requires explicit owner approval under D-09; it is **not** permitted by the current "no response body" discipline by default.
- Capture HTTP Status + Request ID only for any request; never capture passwords, tokens, cookies, sessions, OTPs, full profiles, contact details, financial or booking data.
- No bulk download, no export, no cross-tenant probing, no organisation/branch scope, no mutation.

### 6.2 What cannot be minimized into existence

Attributes 2–6 have **no existing approved, exact-target, read-only, minimum-data method**. The only implementations that return them are excluded endpoints (E-04/E-05/E-06), actor-scoped routes, broad list endpoints, or no implementation at all. Per the owner's instruction, each is recorded as **`NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION`** — no solution is invented, and no application code is modified.

### 6.3 Explicit source-based cautions

- `GET` alone is **not** proof of safety: A-01's response is excessive; the UI triggers extra automatic reads; `adminGuard` is weaker than `requirePlatformAdmin()`.
- Effective `platform.admin` cannot be concluded from a permission-key array: generic `checkPermission` (`app.ts:266–280`) lacks the `organisation_id IS NULL` constraint present in `hasGlobalPermission` (`org-access.ts:33–54`). This matches the recorded D-04 finding that no endpoint returns a boolean and effective `platform.admin` is **NOT VERIFIED** (`D04_ACCOUNT_EVIDENCE_RECONCILIATION_2026-11-19.md` §6 M7).

---

## 7. Proposed amendment table

| Proposed ID | Method / Route | Attributes supported | Required guard | Minimum fields | Data risks | Recommendation |
|---|---|---|---|---|---|---|
| **A-01** | `GET /admin/users/:id` | **1 only** (account status) | `adminGuard` + country-scope check | `account_status`; HTTP status + request ID | High (PII in full response); guard not strict platform-admin; requires confirmed user ID | **PROPOSED INCLUDE WITH RESTRICTIONS** |
| **A-01b** | UI visible Account Status field (`UserEditModal.tsx:372–374`) | **1 only** | Same backend route/guard; frontend `users.view` | Visible field text only | Auto-fires `/roles`, `/organisations`, reference reads; client-side display is not backend evidence | **PROPOSED INCLUDE WITH RESTRICTIONS** (alternative to A-01; owner chooses method) |
| A-02 | `GET /admin/users` | 1, partial 2 | `adminGuard` | — | Substring search, paginated bulk, PII, roles without expiry | **REJECT** |
| A-03 | `GET /users/:userId/roles` (E-06) | 2, 3 (partial), 4 | `superAdminGuard` | — | **Currently EXCLUDED**; hides expired/inactive assignments; no global-scope enforcement | **REJECT** (unless a separate owner-approved amendment explicitly includes it) |
| A-04 | `GET /my/permissions` (E-04) | 5 (partial) | auth only | — | EXCLUDED; actor-scoped; no boolean; no global constraint | **REJECT** |
| A-05 | `GET /my/scopes` (E-05) | 4 (partial) | auth only | — | EXCLUDED; actor-scoped; org-only; empty list is not proof of Global | **REJECT** |
| A-06 | `GET /auth/me` (E-03) | none accepted | — | — | EXCLUDED; not inspected; workaround forbidden | **REJECT** |
| A-07 | `GET /admin/users/:id/organisations` | none (4 is not proven) | `adminGuard` + country | — | `o.*` org business data; tenant-specific | **REJECT** |
| A-08 | `GET /admin/users/:id/branch-access` | none | `adminGuard` + country | — | `bpa.*` + branch/org data; `LIMIT 100`; tenant-specific | **REJECT** |
| A-09 | `GET /admin/users/:id/activity` | none | `adminGuard` + country | — | `SELECT *` activity logs | **REJECT** |
| A-10 | `GET /admin/users/:id/bookings\|academies\|orders\|coach\|notification-preferences` | none | `adminGuard` (+ country) | — | Business/financial/personal data; auto-fired by UI tabs | **REJECT** |
| A-11 | `GET /admin/users/:id/roles` | — | — | — | **SOURCE NOT FOUND** — route does not exist at this path | **NOT AVAILABLE** |
| A-12 | `GET /roles`, `GET /roles/:id`, `GET /ui-permissions` | none | `superAdminGuard` | — | Role definitions / catalogue, not target assignments | **REJECT** |
| A-13 | Any new/minimum-data endpoint for attributes 2–6 | 2, 3, 4, 5, 6 | — | — | Requires application code change — **explicitly out of scope**; no solution invented | **NOT AVAILABLE** |

**Attribute coverage after this proposal:** 1 = partially supportable (A-01/A-01b, restricted); 2, 3, 4, 5, 6 = **NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION**.

---

## 8. Rejected alternatives

1. **Reusing E-03…E-06 as "temporary" D-04 verification.** Explicitly forbidden by D-08; the owner requires a formal amendment, not reinterpretation. `D04_OWNER_CONTROLLED_VERIFICATION_METHOD_2026-11-19.md` §1.1 `:33–36` records these as excluded.
2. **Treating the negative actor's 403 on `/admin/dashboard` as verification of roles/expiry/scope/permission.** A 403 proves only denial at that route; it cannot evidence any of the six attributes. Frontend route denial is not backend authorization evidence.
3. **Using `GET /admin/users` search by email/name to "confirm" the negative actor.** Substring matching (`:362–366`) cannot uniquely identify a user, and a list row is not proof of permission, scope or expiry.
4. **Deriving Global/Platform scope from `/my/scopes` or from organisation lists.** Actor-scoped and org-only; empty results are not positive proof; excluded endpoint.
5. **Deriving effective `platform.admin` from a permission-key array.** Generic resolution unions across orgs and roles (`app.ts:266–280`); the strict global check (`org-access.ts:33–54`) is not exposed for a target account, and no boolean exists.
6. **Inferring availability from account status, role presence, last login, or any other field.** Explicitly forbidden — these are distinct attributes.
7. **Creating/changing an account, role or permission to make verification possible.** Identity provisioning is **NOT AUTHORIZED**; it would also destroy the evidence value.
8. **Direct database/SQL access, developer tools, hidden APIs, historical credential use, or credential/OTP discovery.** Forbidden by D-04/D-05; `OpenCode stops and asks the owner` if human authentication is required.
9. **Application code change to add a minimum-data endpoint.** Out of scope for this task and for the proposed amendment as drafted; would require a separate, explicitly authorized development task and its own governance.
10. **Broad administrative access "just for inspection".** Conflicts with Platform/Global-only, exact-target, GET-only, no-bulk boundaries.

---

## 9. Unresolved gaps

| Gap | Attribute(s) | Status | Why unresolved |
|---|---|---|---|
| No exact-target role-name method outside excluded E-06 | 2 | `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | E-06 excluded; `listUsers` aggregate is bulk and validity-blind |
| No method exposing assignment `is_active` / `expires_at` including expired rows | 3 | `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | `getUserRoles` filters expired/inactive rows out |
| No method exposing a target user's `organisation_id IS NULL` global-role assertion | 4 | `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | E-05 actor-scoped/org-only; E-06 excluded |
| No boolean or global-scoped effective-permission method for a target | 5 | `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | E-04 actor-scoped; generic check lacks global constraint; no endpoint returns a boolean |
| No availability field | 6 | `NOT AVAILABLE THROUGH EXISTING APPROVED IMPLEMENTATION` | Not present in user detail implementation; must be attested, not inferred |
| Missing user ID for `qa.acc@courtzon.test` | 1 (and any exact-target method) | **OWNER DECISION REQUIRED** | No exact-user lookup is permitted; ID must come from owner attestation; do not infer |
| Evidence path for A-01/A-01b | All | **D-09 PENDING** | Evidence path not approved; no folder created |
| UI method triggers automatic extra reads (§4.4) | 1 (A-01b) | **OWNER DECISION REQUIRED** | `/roles` and `/organisations` fire on modal open; must be explicitly accepted or the API-surface method chosen |
| `adminGuard` weaker than strict platform-admin guard | All (residual) | **OWNER DECISION REQUIRED** | `requirePlatformAdmin()` exists but is not applied to these routes; owner must accept the residual risk or choose attestation only |
| Missing dashboard-capable partial-permission actor | Quick Actions / Action Center | **BLOCKED for Live** (unchanged) | Positive actor holds `*`; negative actor is rejected by `requireRole(['super_admin','super-admin'])` (`rbac.routes.ts:66`) before those components render; no actor/guard manufactured |

---

## 10. Owner decisions required

| # | Decision | State |
|---|---|---|
| OD-A | Approve, reject, or defer this **whole proposal**. D-08 remains unchanged until an explicit formal amendment is approved. | **OWNER DECISION REQUIRED** |
| OD-B | If approving A-01/A-01b, choose the evidence surface: API single-field extraction (requires a D-09 evidence-rule change) **or** UI visible text (accepting automatic extra reads at §4.4). | **OWNER DECISION REQUIRED** |
| OD-C | Confirm the exact user ID for `qa.acc@courtzon.test` from the owner's own authoritative source (do not infer), and re-confirm user `126` for `TEST_SUPERADMIN`. | **OWNER DECISION REQUIRED** |
| OD-D | Decide how attributes 2–6 will be handled: owner attestation (approved D-04 method) **or** a separate explicit decision authorizing a broader method. Do **not** reuse excluded endpoints. | **OWNER DECISION REQUIRED** |
| OD-E | Accept or reject the residual risk that `/admin/users*` uses `adminGuard` rather than strict `requirePlatformAdmin()`, given effective `platform.admin` is **NOT VERIFIED**. | **OWNER DECISION REQUIRED** |
| OD-F | Fix the D-09 evidence path and handling rules before any evidence capture. | **OWNER DECISION REQUIRED — D-09 PENDING** |
| OD-G | If any Live activity is ever contemplated, nominate the backup person, set the D-11 UTC window, and issue a separate explicit execution authorization. None exists today. | **OWNER DECISION REQUIRED — PENDING** |

No name, timestamp, user ID, signature, approval, or account fact was supplied or invented by OpenCode.

---

## 11. Explicit non-authorization statement

**This proposal does not authorize anything.** D-08 remains **APPROVED for the existing E-01/E-02 selection only**; the proposed amendment is **NOT APPROVED**. No excluded endpoint is reclassified. No Live access is authorized. No endpoint may be called, no page navigated, no login or authentication performed, no credential/password/OTP/cookie/session/token used or inspected, no database accessed, no SQL executed, no test/simulation/Playwright run, no account created or changed, no role or permission changed, no source code modified, no existing governance document modified, no `opencode.json` modified, no Docker or Git command run, nothing staged/committed/pushed/deployed, no backup or test database created.

The owner's confirmation that the QA accounts exist on Hostinger Live and the preference for eventual UAT there are **context only**. D-04 remains **NOT VERIFIED**; D-05 remains in force (if human authentication/OTP is required, **stop and request owner intervention**). §5.5 remains **NOT PASSED**, W1 Gate **NOT MET**, D-16 **PENDING**, D-09/backup/D-11 **PENDING**, Option A+ Live deployment and write-enabled UAT **NOT AUTHORIZED**. No status was promoted.

---

## 12. Source references and preparation confirmation

### 12.1 Governance / documentation sources (local, read-only)

| Source | Use |
|---|---|
| `docs/release/OWNER_DECISION_RECORD_LIVE_READINESS_REVISION_2026-11-19.md` | D-04/D-05 `:69–70`; D-08 §3.2 `:93–118`; §5 §5.5 checklist `:169–177`; §7 prohibitions |
| `docs/release/LIVE_READONLY_GET_ENDPOINT_ALLOWLIST_PROPOSAL_2026-11-19.md` | §4 approved E-01…E-06 `:192–212`; §9 `:292`; E-02 body restriction |
| `docs/release/D04_ACCOUNT_EVIDENCE_RECONCILIATION_2026-11-19.md` | §6 missing evidence M1…M9; D-04 `NOT VERIFIED`; no boolean for `platform.admin` |
| `docs/release/D04_OWNER_CONTROLLED_VERIFICATION_METHOD_2026-11-19.md` | §1.1 excluded endpoints `:33–36`; §5 owner workflow |
| `docs/release/D04_IDENTITY_VERIFICATION_PREPARATION_2026-11-19.md` | §5 owner attestation confirmations; §7 stop-and-ask |
| `docs/release/LIVE_READINESS_REMAINING_GATES_CLOSURE_PLAN_2026-11-19.md` | §2G D-04 gap; §4 boundaries; §5 OD register; preserved states |
| `docs/release/COURTZON_TEST_CONSTITUTION.md` | §3 Live read-only by default; §5.5 gate; §12 explicit owner approval |
| `docs/release/COURTZON_RELEASE_PROGRESS.md` | §33.5 W1 Gate **NOT MET**; §33.6 56%; §33.7.6 F-002 open |

### 12.2 Source-code sources (local, read-only)

| Source | Lines / symbols |
|---|---|
| `backend/src/modules/rbac/presentation/rbac.routes.ts` | `:5`, `:26–39`, `:50`, `:56`, `:66–68`, `:71`, `:76` |
| `backend/src/modules/rbac/presentation/rbac.controller.ts` | `:12–22`, `:117–127`, `:129–149`, `:310–331`, `:414–418`; `recordAudit` at `:163,182,199,216,232,248,264,430` |
| `backend/src/modules/rbac/infrastructure/repositories/rbac.repository.ts` | `:272–285`, `:320–354`, `:357–410`, `:499–512`, `:634–659`, `:780–859`; dashboard aggregates `:600–631` |
| `backend/src/modules/rbac/application/user-country-scope.ts` | `:6–28` |
| `backend/src/shared/middleware/auth.middleware.ts` | `:28–56`, `:63–80`, `:94–112` |
| `backend/src/shared/middleware/org-access.ts` | `:10–24`, `:33–54`, `:62–121` |
| `backend/src/app.ts` | `:172–183`, `:230`, `:266–280` |
| `backend/src/modules/rbac/__tests__/user-detail-credentials.spec.ts` | `:155–188` |
| `frontend/src/pages/admin/users/UserListPage.tsx` | `:56–91` |
| `frontend/src/pages/admin/users/UserEditModal.tsx` | `:43–129`, `:141–164`, `:193`, `:216`, `:372–374` |
| `frontend/src/permissions/registry.ts` | `:28–33`; `frontend/src/navigation/admin.registry.ts:24` |

`SOURCE NOT FOUND` items in this document: `GET /admin/users/:id/roles` (A-11); a formal governance-section citation for the "no production load testing" boundary carried from the owner's prior instruction; and any endpoint/field exposing attribute 6 (availability).

### 12.3 Preparation confirmation

This task performed **local source-code and documentation inspection only**. No Hostinger Live access, website navigation, login, authentication, credential/password/OTP/cookie/session/token use or inspection, API call, endpoint execution, database access, SQL, test, simulation, Playwright execution, account/role/permission change, application source change, existing-document change, `opencode.json` change, backup creation, test database, Docker command, Git command, staging, commit, push or deployment occurred. Exactly **one** new Markdown document was created at the path in the header; **no existing file was created, modified, deleted, renamed or moved**. No governance state was promoted, no excluded endpoint was reclassified, and no owner decision, name, timestamp, signature or account fact was invented.

**STOP.** Awaiting owner review and explicit approval.
