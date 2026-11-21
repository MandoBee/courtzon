# CourtZon Live — A-13 Minimal Data Verification Endpoint — Detailed Technical Design — 2026-11-19

> **DESIGN AND LOCAL SOURCE INSPECTION ONLY — NOT APPROVED FOR IMPLEMENTATION — NOT APPROVED FOR LIVE EXECUTION**

| Field | Value |
|---|---|
| Document | `docs/release/A13_MINIMAL_DATA_VERIFICATION_ENDPOINT_TECHNICAL_DESIGN_2026-11-19.md` |
| Status | **DRAFT TECHNICAL DESIGN — A-13 NOT APPROVED — NO IMPLEMENTATION AUTHORIZED** |
| Prepared | 2026-11-19 |
| Prepared by | OpenCode — local read-only source-code and documentation inspection |
| Repository | `C:\Users\mniaz\Desktop\CourtZon-V2` |
| Branch named by owner | `fix/courtzon-live-phase1` |
| Latest known commit (owner-supplied) | `4b8c29a3` — Git commands were **not** run; not independently verified here |
| Method | Static read-only inspection of current local backend/frontend source, baseline schema and existing governance documents. **No Live access, no endpoint call, no database access, no test execution.** |
| Effect | **None.** No code, route, permission, seed, migration, audit entry, evidence artifact or governance state was created or changed. |

---

## 1. Executive summary

This document designs (but does **not** implement) a narrowly scoped, read-only endpoint that could eventually verify six attributes for two existing QA accounts on Hostinger Live. Every finding below comes from **fresh inspection of current local source**, not from historical reports.

### 1.1 Headline conclusions

| Question | Answer from source inspection |
|---|---|
| Do all six attributes have authoritative sources? | **No.** Five have an authoritative field or derivable authoritative logic; **attribute 6 (UAT availability) is `NOT CURRENTLY VERIFIABLE`** — no such field exists. |
| Can existing services answer all five? | **No.** `getUserRoles` (`rbac.repository.ts:272–285`) **hides expired and inactive assignments**, so attributes 2 and 3 require a new read query. |
| Which permission check is authoritative for `platform.admin`? | `hasGlobalPermission()` (`org-access.ts:33–54`) — it enforces `r.organisation_id IS NULL`. Generic `checkPermission` (`app.ts:266–280`) and `getUserPermissionKeys` (`rbac.repository.ts:499–512`) **do not** and must not be used alone. |
| Is the frontend `*` wildcard authoritative? | **No.** `Can.tsx:14` and `useCan.ts:18` treat `*` as "all permissions" in the UI only. Backend resolution is exact-key matching; no backend wildcard expansion was found. |
| Recommended guard | `requirePlatformAdmin()` (`auth.middleware.ts:94–112`), plus an explicit two-identity allowlist enforced server-side. **Not `adminGuard`** (`:80`) — it lacks global-scope enforcement. |
| Schema / migration / seed | **No new table, column, migration or seed is required** if existing tables are reused. An audit event would be a **DB write to `audit_logs`** → requires separate owner approval. |
| Frontend impact | **None** for the endpoint itself. No UI is proposed, so no automatic frontend requests are introduced. |

### 1.2 Design recommendation in one line

`GET /admin/qa-verification/users/:userId`, GET-only, `preHandler: [authMiddleware, requirePlatformAdmin()]`, strict zod path validation, **no query parameters**, allowlist limited to user `126` and the owner-confirmed ID for `qa.acc@courtzon.test`, response limited to the six attributes with explicit `unknown` states — **design only, not approved**.

### 1.3 Governance states preserved (unchanged)

56% overall · Phase 6 5/10 · Phase 7 10% · UR-03 **BLOCKED** · UR-07 **BLOCKED** · W1 Gate **NOT MET** · Constitution §5.5 **NOT PASSED** · D-16 **PENDING** · D-04 **NOT VERIFIED** · D-08 **APPROVED for E-01/E-02 only** · A-13 proposal **NOT APPROVED** · D-09 evidence path **PENDING** · Backup person **PENDING** · D-11 **PENDING** · Option A+ Live deployment **NOT AUTHORIZED** · Write-enabled UAT **NOT AUTHORIZED**.

---

## 2. Scope and non-authorization

**This is design and local source inspection only. No implementation is authorized.**

Strictly prohibited and not performed: Hostinger Live access, website navigation, login/authentication, use or inspection of credentials/passwords/OTPs/cookies/sessions/tokens, any API or endpoint call, database access or SQL, tests/simulations/builds/scripts/Playwright, QA account creation or modification, role/permission changes, application source modification, existing governance document modification, `opencode.json` modification, Docker commands, Git commands, staging/commit/push/deploy, backups or test databases, creation of any file other than this document.

The owner's confirmation that candidate accounts exist on Hostinger Live is **context only, not authorization**. Candidate 2's user ID is **NOT VERIFIED** and must not be invented or inferred. D-04 remains **NOT VERIFIED**; D-05 remains in force (if human authentication or OTP is required, stop and request owner intervention).

---

## 3. Current architecture findings

### 3.1 Route registration and naming conventions

- `rbacRoutes` is registered with **no prefix**: `app.register(rbacRoutes)` at `backend/src/app.ts:563`. The full route is therefore `/admin/...` at root, not `/api/admin/...`.
- Module-level authentication hook: `app.addHook('preHandler', authMiddleware)` at `rbac.routes.ts:7` — every route in the module receives `(request as any).userId` or a 401 before its own guards run.
- Existing admin read naming: `/admin/users`, `/admin/users/:id`, `/admin/users/:id/branch-access`, `/admin/dashboard/trends`; kebab-case multi-word segments (`/ui-permissions`, `/player-levels`, `/feature-flags`). `qa-verification` fits this convention.
- **Finding:** no existing QA-verification or verification route was found (`SOURCE NOT FOUND` for an equivalent implementation). A-13 is genuinely new.

### 3.2 Guards — actual behavior

| Guard / helper | Exact source | Actual behavior | Limitation for A-13 |
|---|---|---|---|
| `requireRole(roles)` | `auth.middleware.ts:28–41` | Calls deps `checkRole`; 401 if no actor, 403 on failure, 500 on throw | No global-scope constraint; `checkRole` (`app.ts:253–265`) ignores `r.organisation_id` |
| `requirePermission(perms)` | `auth.middleware.ts:43–56` | Calls deps `checkPermission` | `checkPermission` (`app.ts:266–280`) ignores `r.organisation_id` and has no wildcard/deny evaluation |
| `eitherRoleOrPermission` | `auth.middleware.ts:63–77` | Role OR permission | Inherits both limitations above |
| `adminGuard` | `auth.middleware.ts:80` | `eitherRoleOrPermission(['super_admin','super-admin'], ['platform.admin'])` | **Reject for A-13** — an org-scoped role clone carrying `super_admin`/`platform.admin` could pass |
| `requirePlatformAdmin()` | `auth.middleware.ts:94–112` | `isPlatformAdmin(userId)` OR `hasGlobalPermission(userId,'platform.admin')`; 401/403/500, fail-closed on dependency error | **Recommended.** Enforces global scope via `org-access.ts` helpers |
| `isPlatformAdmin()` | `org-access.ts:10–24` | Active, unexpired `super_admin`/`super-admin` assignment on `organisation_id IS NULL`, active non-deleted role | Role-slug-based, not permission-based; fine as one of two paths |
| `hasGlobalPermission()` | `org-access.ts:33–54` | Active, unexpired assignment + `role_permissions` + exact `permission_key` + `organisation_id IS NULL` | **Authoritative** for attribute 5; exact-key only |

**Note:** `requirePlatformAdmin()` dynamically imports `org-access.js` (`:104`) and catches thrown errors into a 500 (`:108–110`) — it fails closed, which is the desired behavior for a verification endpoint.

### 3.3 Permission resolution details

- `checkPermission` (`app.ts:266–280`): `SELECT DISTINCT p.permission_key … WHERE ur.is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW()) AND r.is_active = TRUE AND r.deleted_at IS NULL`. **No `organisation_id IS NULL`.**
- `getUserPermissionKeys` (`rbac.repository.ts:499–512`): identical filter shape, returns a string array. **No global constraint, no boolean.**
- `hasGlobalPermission` (`org-access.ts:33–54`): adds `r.organisation_id IS NULL` — the only runtime helper that does so for a permission key.
- **Wildcard:** frontend-only. `Can.tsx:14`: `permissions.includes('*') || permissions.includes(permission)`; `useCan.ts:18`: same. No backend wildcard expansion was found in `src` (`SOURCE NOT FOUND` for a backend wildcard evaluator). A `*` value in a UI permission array must **never** be reported as effective `platform.admin`.
- **Deny rules:** `org-permission-policy.ts:36–162` defines `PLATFORM_ONLY_PREFIXES` including `'platform.'` (`:55`); `isPlatformOnlyPermission()` `:303–308`; `isOrgAssignablePermission()` `:315–320`; `canOrgRoleReceivePermission()` `:335–342`. `role-permission-templates.ts:31` lists `'platform.'` in `ADMIN_ONLY_PREFIXES`, and `:915` returns false for keys starting with `platform.`. **These are provisioning-time policies, not runtime permission evaluators** — the runtime path is exact-key matching in `checkPermission`/`hasGlobalPermission`.
- **Direct user permissions:** no `user_permissions` table exists in the baseline (`SOURCE NOT FOUND`); only `role_permissions` (`baseline :4935–4945`) links permissions to roles. Permissions are therefore **inherited through role assignments**; "direct grant to user" is not a supported model to report.
- `platform.admin` is defined as permission id 1 in `database/seeds/001_baseline.sql:312` ('Grants access to platform admin API routes …').

### 3.4 Role assignments, expiry and scope

- `user_roles` (`baseline :6590–6605`): `expires_at timestamp NULL DEFAULT NULL` (`:6596`), `is_active tinyint(1) NOT NULL DEFAULT '1'` (`:6597`). NULL expiry is a real stored state meaning "no expiry" — it is **not** the same as a missing/unknown value.
- `roles` (`baseline :4962–4978`): `organisation_id … DEFAULT NULL COMMENT 'NULL = system role, non-null = org-specific'` (`:4964`), `is_active` (`:4969`), `deleted_at` (`:4970`).
- `user_role_scopes` (`baseline :6576–6585`): `scope_type enum('organisation','branch','resource')`, `scope_id`.
- `getUserRoles` (`rbac.repository.ts:272–285`) returns `ur.*`, `role_name`, `role_slug`, `is_system`, `organisation_id`, `organisation_name` but filters `ur.is_active = TRUE`, `expires_at IS NULL OR > NOW()`, `r.is_active = TRUE`, `r.deleted_at IS NULL` (`:279–281`). **Expired and inactive assignments are silently omitted — unacceptable for attribute 3.**
- `getUserScopes` (`:320–354`) returns organisation scopes only; an empty result is not positive proof of Global scope. Global scope must be asserted from `roles.organisation_id IS NULL`, matching `isPlatformAdmin`/`hasGlobalPermission`.
- `checkRole` (`app.ts:253–265`) and `checkPermission` (`app.ts:266–280`) use the same active/unexpired filter but ignore `organisation_id`.

### 3.5 Account status

- `users.account_status` is `enum('active','suspended','banned','deleted') NOT NULL DEFAULT 'active'` (`baseline :6704`, index `:6721`).
- Selected by `getUserById` (`rbac.repository.ts:641`) and `listUsers` (`:395`).
- Authentication itself requires `u.account_status = 'active'` (`app.ts:239` in `resolveUser`; `auth.service.ts:537`). This proves the **caller** is active; it does not prove the **target** is active.

### 3.6 Availability — no authoritative field found

- No account-level "availability" column was found in `getUserById` (`rbac.repository.ts:638–657`) or the `users` table fields it selects.
- `coach_availability` (`baseline :1360–1374`) and `referee_availability` (`:4702`) are **weekly scheduling slots** (day/time/branch) for coaches/referees — unrelated to "available for an approved UAT role".
- `checkOrgApproved` (`app.ts:304–312`) checks owned-organisation verification, not actor availability.
- **Result:** attribute 6 is `NOT CURRENTLY VERIFIABLE` unless the owner defines an explicit rule. Account active status must **not** be equated with operational availability.

### 3.7 Audit and logging architecture

- `recordAudit` (`audit-log/application/audit-log.service.ts:44–46`) → `auditLogService.record` (`:8–14`) → `auditLogRepository.create` (`audit-log.repository.ts:17–34`) → **`INSERT INTO audit_logs`** (`:20–21`). This is a **database write**.
- Command wrapper `record-audit.command.ts:25–66` validates `action`/`entityType` (`:27–31`), writes via repository (`:33–53`) and emits `audit.recorded` (`:55–65`).
- Existing RBAC mutation handlers call `recordAudit` at `rbac.controller.ts:163, 182, 199, 216, 232, 248, 264, 430`; read handlers do **not**.
- Request correlation: `requestIdHeader: 'x-request-id'`, `genReqId: () => randomUUID()` (`app.ts:125–126`); production `onResponse` log records `requestId`, `userId`, `method`, `url`, `statusCode`, `responseTime` only (`app.ts:172–183`) — **no response bodies**.

### 3.8 Rate limiting

- `resolveRateLimitMax` returns 100/min for authenticated/non-public paths (`config/rate-limit-policy.ts:18–35`); key is `<ip>|api` (`:42–44`); registered globally at `app.ts:198–204`. A-13 needs no exemption.

### 3.9 Input-validation gap

- `rbac.dto.ts` defines body DTOs (`:3–50`) but **no path-parameter schema**. Existing handlers coerce with `Number(id)` (`rbac.controller.ts:141, 118, 130`). `Number('abc')` yields `NaN`, and `Number('1e3')`/negative values are not rejected. A-13 must add a strict zod path schema — **new implementation**, no existing authoritative validator.

---

## 4. Six-attribute source mapping

| # | Attribute | Authoritative source / logic | Behavior | Limitation | Classification |
|---|---|---|---|---|---|
| 1 | Account status | `users.account_status` (`baseline :6704`); selected `rbac.repository.ts:641` | Enum active/suspended/banned/deleted | Must not be inferred from role or permission | **EXISTING AUTHORITATIVE SOURCE** |
| 2 | Assigned roles (assigned vs effective) | `user_roles` rows + `roles.name/slug` (`baseline :6590–6605`, `:4962–4978`); `getUserRoles` `:272–285` | `getUserRoles` returns only effective rows | Expired/inactive assignments hidden → cannot enumerate "assigned" set | **REQUIRES NEW IMPLEMENTATION** (new repository read query; tables already exist) |
| 3 | Role expiry / assignment status | `user_roles.expires_at`, `is_active` (`:6596–6597`); effectiveness filter `:279–281` | NULL = no expiry; expired/inactive detectable only with a new query | Existing helper hides them; NULL vs "missing row" must be expressed distinctly | **DERIVABLE FROM EXISTING AUTHORITATIVE LOGIC** + **REQUIRES NEW IMPLEMENTATION** to expose all rows |
| 4 | Global / Platform scope | `roles.organisation_id IS NULL` (`baseline :4964`); `isPlatformAdmin` `org-access.ts:10–24`; `hasGlobalPermission` `:33–54` | Explicit global assertion | Do **not** infer from absence of an organisation row; use the explicit NULL check used by authorization helpers | **DERIVABLE FROM EXISTING AUTHORITATIVE LOGIC** |
| 5 | Effective `platform.admin` | `hasGlobalPermission(userId,'platform.admin')` (`org-access.ts:33–54`); permission seed `001_baseline.sql:312` | Exact permission key + active/unexpired + global role | `checkPermission` (`app.ts:266–280`) omits global scope; frontend `*` is not authoritative; no boolean exists today | **DERIVABLE FROM EXISTING AUTHORITATIVE LOGIC** (via a new read-only service call; no new DB table) |
| 6 | Current UAT availability | **None found** | `coach_availability`/`referee_availability` are scheduling, not account availability | Cannot equate with account status; owner definition required | **NOT CURRENTLY VERIFIABLE** → return `unknown` |

---

## 5. Proposed endpoint contract

> All items below are a **design proposal**. Nothing is implemented or authorized.

| Item | Design |
|---|---|
| **HTTP method** | `GET` only. No PUT/POST/PATCH/DELETE. Endpoint performs SELECTs only. |
| **Route** | `GET /admin/qa-verification/users/:userId` — **recommended** (kebab-case, dedicated namespace, no prefix per `app.ts:563`). Alternatives considered: `/admin/users/:id/qa-verification` (rejected — implies a sub-resource of the broad user-detail surface and invites reuse of `adminGuard`); `/admin/qa-verification/:userId` (rejected — less explicit that the parameter is a user ID). |
| **Path parameter** | New strict schema in `rbac.dto.ts`: `z.object({ userId: z.coerce.number().int().positive() })`. Reject non-integer, ≤0, `NaN`, scientific notation and extra path segments with **400**. |
| **Query parameters** | **None permitted.** Reject any query string key (including `search`, `page`, `limit`, `export`, `fields`) with **400**. No filters, no bulk IDs, no pagination, no export options. |
| **Authentication** | Inherited module hook `authMiddleware` (`rbac.routes.ts:7`); 401 when no valid session. |
| **Authorization guard** | `preHandler: [requirePlatformAdmin()]` (`auth.middleware.ts:94–112`). Reuse, do not invent. Optionally wrap with a new dedicated `requireQaVerificationAccess()` that composes `requirePlatformAdmin()` + the allowlist check (design requirement only). |
| **Global-scope enforcement** | Server-side via `isPlatformAdmin()` / `hasGlobalPermission()` (`org-access.ts:10–54`). Client-supplied scope data is never accepted. |
| **Target-user restriction** | After validation: (a) confirm the user row exists (`users.id`, `deleted_at IS NULL`), else 404; (b) confirm the numeric ID is in the frozen allowlist `{126, <owner-confirmed ID for qa.acc@courtzon.test>}`, else 404 (do not reveal allowlist membership). Any unconfirmed second ID → endpoint operates in single-target mode for `126` only until owner supplies it. |
| **Response** | Exact schema in §6. No email, phone, birth date, address, IP, emergency contacts, bookings, finance, org business records, credentials, tokens, cookies, sessions or OTPs. |
| **Error responses** | `400` invalid path/query · `401` unauthenticated · `403` not platform admin · `404` unknown/disallowed target · `503` permission-resolution or DB failure (with `platform.admin: "unknown"`, never `false` by default on failure) · `429` rate limited (global 100/min) · `500` unexpected. Error bodies contain only `error` code, `message`, `requestId`. |
| **Audit / logging** | Production `onResponse` hook already records requestId/userId/method/url/status/time (`app.ts:172–183`) — no body. A dedicated **security audit event via `recordAudit` is a DB write and requires separate owner approval** (§8). |
| **Rate limiting** | Default authenticated bucket (100/min/IP, `config/rate-limit-policy.ts:18–44`). No exemption, no bypass. |
| **Data minimization** | Only §6 fields; no raw user row, no raw role row, no `ur.*`, no scope IDs, no `GROUP_CONCAT`. |
| **Tenant isolation** | Platform/Global only; no org/branch/resource identifiers returned; no cross-tenant lookup path; no `user_role_scopes` rows exposed. |
| **Security tests required before implementation** | Full matrix in §11: guard enforcement, global-scope bypass attempts, IDOR, allowlist denial, expired/inactive visibility, unknown/failed resolution, injection, rate limit, and response-field allowlist. **None executed.** |

---

## 6. Proposed response schema

Classification legend: **ESA** = EXISTING AUTHORITATIVE SOURCE · **DAL** = DERIVABLE FROM EXISTING AUTHORITATIVE LOGIC · **RNI** = REQUIRES NEW IMPLEMENTATION · **NCV** = NOT CURRENTLY VERIFIABLE.

```jsonc
{
  "target_user_id": 126,
  "account_status": "active",
  "assigned_roles": [
    {
      "role_name": "Super Admin",
      "assignment_status": "active",
      "expires_at": null,
      "expiry_state": "no_expiry",
      "is_currently_effective": true,
      "scope_type": "GLOBAL"
    }
  ],
  "global_platform_scope": true,
  "effective_permissions": { "platform.admin": true },
  "uat_availability": { "status": "unknown", "reason_code": "NO_AUTHORITATIVE_AVAILABILITY_RULE" },
  "evaluated_at_utc": "2026-11-19T00:00:00Z",
  "verification_status": "partial"
}
```

> The values above are **illustrative shape only**. No Live value is asserted; no account was inspected.

| Field | Type | Classification | Source / rule | Notes |
|---|---|---|---|---|
| `target_user_id` | integer | ESA | validated path param + `users.id` existence check | Never derived from a search string |
| `account_status` | enum string | ESA | `users.account_status` (`baseline :6704`; `rbac.repository.ts:641`) | One of active/suspended/banned/deleted; `unknown` only on query failure |
| `assigned_roles[].role_name` | string | ESA | `roles.name` (`baseline :4965`; `rbac.repository.ts:274`) | All assignments incl. expired/inactive via new query |
| `assigned_roles[].assignment_status` | enum | ESA+DAL | `user_roles.is_active` (`:6597`) + expiry comparison | Values: `active` / `inactive` / `expired` |
| `assigned_roles[].expires_at` | timestamp\|null | ESA | `user_roles.expires_at` (`:6596`) | **NULL means "no expiry"**, not unknown |
| `assigned_roles[].expiry_state` | enum | DAL | derived: `no_expiry` / `future` / `expired` | Added so NULL vs missing/unknown is explicit; a *missing assignment row* is represented by absence from the array, never by null expiry |
| `assigned_roles[].is_currently_effective` | boolean | DAL | same predicate as `getUserRoles :279–281` and `checkRole app.ts:257–260` | `is_active && (expires_at IS NULL OR > NOW()) && r.is_active && r.deleted_at IS NULL` |
| `assigned_roles[].scope_type` | enum | DAL | `roles.organisation_id IS NULL` → `GLOBAL` (`baseline :4964`, `org-access.ts:15/49`); else `user_role_scopes.scope_type` (`baseline :6579`) | Never inferred merely from an absent org row; the explicit NULL check is the basis |
| `assigned_roles[].scope_reference` | — | **excluded by default** | — | Not required by the six attributes; omit to avoid exposing org/branch IDs. Include only under a separate owner decision |
| `global_platform_scope` | boolean | DAL | explicit `roles.organisation_id IS NULL` on an effective role, per `isPlatformAdmin`/`hasGlobalPermission` | Distinguish from "no org row found" by using the authorization helpers' predicate |
| `effective_permissions.platform.admin` | `true`\|`false`\|`"unknown"` | DAL+RNI | `hasGlobalPermission(userId,'platform.admin')` logic (`org-access.ts:33–54`) | **Never** from role name, `checkPermission` alone, or frontend `*`; `"unknown"` on resolution/DB failure |
| `uat_availability.status` | `available`\|`unavailable`\|`unknown` | NCV | no authoritative field found | Return `"unknown"` until the owner defines a rule |
| `uat_availability.reason_code` | controlled enum | NCV | design-defined, non-sensitive | Suggested: `NO_AUTHORITATIVE_AVAILABILITY_RULE`, `ACCOUNT_NOT_ACTIVE`, `NO_EFFECTIVE_TARGET_ROLE`, `RESOLUTION_FAILED` (last three only if owner defines them) |
| `evaluated_at_utc` | ISO-8601 UTC | DAL+RNI | server clock at evaluation time | New response field; no DB column |
| `verification_status` | enum | DAL+RNI | `complete` only if all six attributes have non-unknown results; otherwise `partial` / `failed` | With attribute 6 unresolvable, the realistic value is `partial` |

**No new database columns are proposed.** All "RNI" items are new read logic or new response assembly over existing tables.

---

## 7. Authorization and tenant-isolation design

### 7.1 Guard comparison (implementation-based, not name-based)

| Mechanism | Global scope enforced? | Wildcard/deny evaluation | Verdict for A-13 |
|---|---|---|---|
| `adminGuard` (`auth.middleware.ts:80`) | **No** — `checkRole`/`checkPermission` ignore `organisation_id` (`app.ts:253–280`) | None | **Reject** |
| `requireRole` / `dashboardGuard` (`auth.middleware.ts:28–41`, `rbac.routes.ts:66`) | **No** | None | **Reject** |
| `requirePermission` (`auth.middleware.ts:43–56`) | **No** | None | **Reject** alone |
| `requirePlatformAdmin()` (`auth.middleware.ts:94–112`) | **Yes**, via `isPlatformAdmin` + `hasGlobalPermission` (`org-access.ts:10–54`) | Exact key; fail-closed on error | **Recommend** |
| `hasGlobalPermission()` (`org-access.ts:33–54`) | **Yes** (`r.organisation_id IS NULL`) | Exact key only | Use for attribute 5, not as a route guard |

### 7.2 Required controls

- **Caller authorization:** explicit platform-level authorization. `requirePlatformAdmin()` accepts either a global super_admin assignment or a global role holding `platform.admin`. Given D-04's finding that effective `platform.admin` is **NOT VERIFIED** for the candidates, the endpoint's safety relies on the **caller**, not on the target.
- **Global scope server-side:** all queries join `roles` and apply the same active/unexpired/non-deleted predicate plus explicit `organisation_id` handling as `org-access.ts`. No client input influences scope.
- **Target restriction / IDOR prevention:** allowlist of exactly two confirmed numeric IDs, checked after path validation and existence check. An arbitrary valid `users.id` not on the list returns 404. No search string can widen this.
- **Cross-tenant access:** no organisation/branch/resource IDs are accepted or returned; no `user_role_scopes` rows are exposed; no org business data is joined.
- **Missing/disabled/expired/ambiguous assignments:** returned as explicit per-role states rather than omitted; `global_platform_scope` uses the authorization predicate, not an absence heuristic; duplicate/conflicting scope rows would be surfaced as `scope_type: "AMBIGUOUS"` with `verification_status: "partial"` (design requirement, not yet implemented).
- **Permission-resolution failure:** never downgrade `platform.admin` to `false`; return `"unknown"` and `verification_status: "failed"` with HTTP 503. Fail closed.
- **New guard/service:** preferred path is to reuse `requirePlatformAdmin()`. If a dedicated `requireQaVerificationAccess()` is chosen, it must compose the existing guard plus the allowlist and must not introduce a separate permission source. Described here as a **design requirement only**.

---

## 8. Audit and evidence design

### 8.1 Three distinct concepts

| Concept | Source | A-13 determination |
|---|---|---|
| **Security audit event** | `recordAudit` → `audit_logs` INSERT (`audit-log.service.ts:44–46`; `audit-log.repository.ts:17–34`) | Would require a **database write**. Per owner instruction: **identify as requirement, do not implement, mark as requiring separate approval.** |
| **Business mutation audit** | `recordAudit` calls in mutation handlers (`rbac.controller.ts:163…430`) | **Not applicable** — A-13 is read-only; no business state changes |
| **Evidence artifact** | D-09 evidence path (currently **PENDING**) | No artifact may be created until D-09 is approved; no artifact created here |

### 8.2 Minimum evidence (if separately approved)

Target user ID · verification timestamp UTC (`evaluated_at_utc`) · `verification_status` · the six attribute results · request/correlation ID from `x-request-id` (`app.ts:125–126`). **No secrets, no PII beyond the user ID, no response bodies.**

### 8.3 Existing infrastructure that can be reused without writes

- `x-request-id` request IDs (`app.ts:125–126`) and production `onResponse` log (`:172–183`) already provide correlation and status/request-ID evidence without additional code.
- `audit_logs` table already exists (`audit-log.repository.ts:20`) — **no migration** is needed, but the write itself is a separate approval item.

---

## 9. D-08 amendment mapping

| Item | Treatment |
|---|---|
| E-01 `GET /admin/dashboard` | **INCLUDED — unchanged** |
| E-02 `GET /admin/dashboard/trends` | **INCLUDED — unchanged**: HTTP Status + Request ID only; Response Body **never retained, inspected, copied, logged or collected** |
| E-03 `/auth/me` | **EXCLUDED — unchanged** |
| E-04 `/my/permissions` | **EXCLUDED — unchanged** |
| E-05 `/my/scopes` | **EXCLUDED — unchanged** |
| E-06 `/users/:userId/roles` | **EXCLUDED — unchanged** |
| A-13 | **New proposed addition only.** Not a reclassification, not a rename, not an implicit expansion. **NOT APPROVED.** |

- **Exact method/route:** `GET /admin/qa-verification/users/:userId`.
- **Exact six attributes:** as §4 / §6.
- **Exact response fields:** as §6 only.
- **Exact guard:** `requirePlatformAdmin()` + allowlist + strict path validation.
- **Allowed target identities:** user `126` (`TEST_SUPERADMIN`, historical) and `qa.acc@courtzon.test` **only after its user ID is independently established by the owner**. No others.
- **Evidence restrictions:** D-09 path still **PENDING**; minimum fields per §8.2; no secrets/PII/bodies.
- **Automatic frontend requests:** **none** — no frontend component or UI is proposed. If a UI is added later, automatic requests must be re-assessed before approval (analogous to the E-02 issue).
- **Separate approval per account:** owner decides whether one approval names both IDs or each account is approved separately; no execution occurs before that decision.

**D-08 is not silently amended by this design document.**

---

## 10. Implementation impact assessment

> No changes were made. This is a forward-looking estimate.

### 10.1 Backend files that would require modification

| File | Change (design only) |
|---|---|
| `backend/src/modules/rbac/presentation/rbac.routes.ts` | Register `GET /admin/qa-verification/users/:userId` with `preHandler: [requirePlatformAdmin()]`; import guard |
| `backend/src/modules/rbac/presentation/rbac.controller.ts` | New handler: validate params, enforce allowlist, call service, map to §6 schema, map errors |
| `backend/src/modules/rbac/presentation/rbac.dto.ts` | New strict path-parameter zod schema (no existing one) |
| `backend/src/modules/rbac/application/rbac.service.ts` (or a new dedicated service) | Orchestrate six attribute evaluations; call `hasGlobalPermission` logic; handle `unknown` states |
| `backend/src/modules/rbac/infrastructure/repositories/rbac.repository.ts` | New read query returning **all** role assignments incl. expired/inactive, with `role.organisation_id`, `is_active`, `expires_at`, `role_permissions` for `platform.admin` |
| `backend/src/shared/middleware/auth.middleware.ts` | **No change** if `requirePlatformAdmin()` is reused; change only if a new composite guard is approved |

### 10.2 New backend files that may be required

A dedicated `qa-verification` module (presentation/application/infrastructure) is **recommended** to avoid growing the already large RBAC controller/repository and to keep the allowlist and response contract isolated. This is a design choice requiring owner approval; reuse of existing RBAC files is also feasible.

### 10.3 Frontend

**No frontend file requires modification** for the endpoint. If a UI is added later: a new admin page, a `permissionKey` entry in `frontend/src/permissions/registry.ts`, sync via `node backend/scripts/sync-ui-registry.js`, `<Can>` gating, sidebar gating, plus mobile/UI/UAT checks — all **out of scope** and not authorized here.

### 10.4 Permission / schema / seed / audit determination

| Item | Determination |
|---|---|
| New permission definition | **Not required for the endpoint** — reuse existing `platform.admin` via `requirePlatformAdmin()`. A new UI page would require its own key later. |
| Migration | **Not expected** — all source tables exist (`users`, `user_roles`, `roles`, `role_permissions`, `permissions`, `user_role_scopes`) |
| Seed | **Not expected** |
| Existing tables sufficient | **Yes** |
| Audit write | **Would be required only if a security audit event is approved** → separate owner approval (§8) |
| Reuse existing RBAC logic safely | **Yes** for attributes 1, 4, 5; **new read query** required for 2 and 3; **no logic** for 6 |
| Schema change classification | If any schema change were proposed, it would be a **major issue requiring separate explicit owner approval** — none is proposed |

---

## 11. Future test matrix (design only — no test executed)

No fixture, account, role or permission may be created or modified. The scenarios below require separately authorized test data and environment.

| # | Scenario | Expected behavior | Evidence (no secrets/PII) |
|---|---|---|---|
| T-01 | Authorized Platform Admin caller | Guard passes; response per §6 | 200 + requestId + field allowlist check |
| T-02 | Unauthorized caller (no platform role/permission) | 403; no attribute data | 403 + requestId |
| T-03 | Non-Global caller (org-scoped `platform.admin`-like role) | 403 — `hasGlobalPermission`/`isPlatformAdmin` reject | 403 + requestId |
| T-04 | Unknown target user | 404; no existence leak | 404 + requestId |
| T-05 | User `126` | All resolvable attributes returned; availability `unknown` | 200 + six-attribute snapshot |
| T-06 | `qa.acc@courtzon.test` after ID independently established | Same as T-05 for its confirmed ID; before confirmation, not targetable | 200 after owner confirmation |
| T-07 | Expired role assignment | Appears with `assignment_status: "expired"`, `is_currently_effective: false`, real `expires_at` | Response excerpt |
| T-08 | Inactive role assignment | `assignment_status: "inactive"`, `is_currently_effective: false` | Response excerpt |
| T-09 | Active role assignment | `assignment_status: "active"`, `is_currently_effective: true` | Response excerpt |
| T-10 | Missing scope | `scope_type: "GLOBAL"` only where `roles.organisation_id IS NULL`; no fabricated scope | Response excerpt |
| T-11 | Conflicting scope (multiple org/branch rows) | `scope_type: "AMBIGUOUS"`, `verification_status: "partial"`; no silent first-row choice | Response excerpt |
| T-12 | `platform.admin` via direct permission on global role | `true` via `hasGlobalPermission` logic | Response excerpt |
| T-13 | `platform.admin` inherited through role assignment | `true`; role name alone never used as proof | Response excerpt |
| T-14 | Permission denied by scope (org-scoped role carrying key) | `false` (global constraint fails) | Response excerpt |
| T-15 | Permission-resolution failure / DB error | `platform.admin: "unknown"`, HTTP 503, fail closed | 503 + requestId |
| T-16 | Cross-tenant target attempt | 404 via allowlist; no org data returned | 404 + requestId |
| T-17 | Bulk/filter injection (`?search=`, `?page=`, repeated/userId array, extra params) | 400; no query accepted | 400 + requestId |
| T-18 | Response-field allowlist | No email/phone/IP/birth date/contacts/booking/finance/token fields present | Schema diff |
| T-19 | Rate limit | 429 after 100/min per IP; no exemption | 429 + requestId |
| T-20 | Auditing (if separately approved) | Security event recorded with actor/action/target ID only | audit_logs row reference (no PII) |

---

## 12. Unresolved technical gaps

| # | Gap | Classification |
|---|---|---|
| G-01 | User ID for `qa.acc@courtzon.test` | **NOT VERIFIED** — owner must supply; do not infer |
| G-02 | Definition of "available for the approved UAT role" | **NOT VERIFIED** — no authoritative field; owner rule required |
| G-03 | Whether Live DB matches this baseline schema/permission seed | **NOT VERIFIED** — no Live access |
| G-04 | Whether either candidate currently holds effective `platform.admin` / global scope | **NOT VERIFIED** — D-04 remains unverified |
| G-05 | Whether any expired/inactive assignments actually exist for the targets | **NOT VERIFIED** — no DB access |
| G-06 | Backend wildcard permission evaluator | **SOURCE NOT FOUND** — only frontend `*` convention found |
| G-07 | Any account-level availability/eligibility field | **SOURCE NOT FOUND** — only scheduling tables exist |
| G-08 | Security audit event approval | **OWNER DECISION REQUIRED** — DB write |
| G-09 | D-09 evidence path | **PENDING** |
| G-10 | Whether owner approves a new dedicated module vs extending RBAC files | **OWNER DECISION REQUIRED** |
| G-11 | Whether one approval covers both target IDs or each is separate | **OWNER DECISION REQUIRED** |
| G-12 | Runtime deny-rule evaluation beyond exact-key matching | **SOURCE NOT FOUND** — deny lists are provisioning-time only |

---

## 13. Owner decisions required

| # | Decision |
|---|---|
| OD-1 | Approve or reject A-13 as a **new D-08 addition** (design only at this stage). |
| OD-2 | Supply the confirmed user ID for `qa.acc@courtzon.test` (and re-confirm `126`). |
| OD-3 | Define "available for the approved UAT role" with authoritative conditions, or accept `unknown` permanently. |
| OD-4 | Choose guard approach: reuse `requirePlatformAdmin()` (recommended) vs new composite guard. |
| OD-5 | Approve/reject the optional `recordAudit` security event (DB write). |
| OD-6 | Approve evidence path under D-09 before any artifact is captured. |
| OD-7 | Decide dedicated new module vs extending existing RBAC files. |
| OD-8 | Decide one combined approval vs separate approval per target identity. |
| OD-9 | Decide whether `scope_reference` is ever included (default: excluded). |
| OD-10 | If implementation is ever approved, authorize it as a separate task with its own tests, RBAC verification and deployment governance. |
| OD-11 | If any Live activity is ever contemplated: backup person, D-11 UTC window and explicit execution authorization are still **PENDING**. |

No owner decision, target ID, timestamp, signature or account fact was invented by OpenCode.

---

## 14. Final recommendation

**Do not implement A-13 yet.** The design is technically feasible using existing tables and existing authorization helpers, but it cannot fully satisfy the six-attribute requirement: attribute 6 has no authoritative source, and attributes 2–3 need new read logic that the current repository deliberately does not provide. The realistic initial `verification_status` would be `partial`.

Until the owner approves the amendment, supplies the missing user ID, defines availability, approves any audit write and fixes D-09, the correct path remains the **owner-controlled attestation method already approved for D-04**; excluded endpoints E-03…E-06 must not be repurposed as workarounds.

All governance states remain exactly as recorded in §1.3. **STOP — awaiting owner review and explicit approval.**

---

## 15. Exact source references

### 15.1 Backend source (freshly inspected)

| File | Lines / symbols |
|---|---|
| `backend/src/app.ts` | `:118–129` Fastify request IDs; `:125–126` `x-request-id`/UUID; `:172–183` `onResponse` log fields; `:198–204` rate limit; `:228–312` auth deps (`resolveUser :231–252`, `checkRole :253–265`, `checkPermission :266–280`, `checkFinancialReportsAccess :281–303`, `checkOrgApproved :304–312`); `:561–579` route registration (`:563` `rbacRoutes`) |
| `backend/src/shared/middleware/auth.middleware.ts` | `:3–26` deps/init; `:28–41` `requireRole`; `:43–56` `requirePermission`; `:58–61` `userHasRole`; `:63–77` `eitherRoleOrPermission`; `:79–80` `adminGuard`; `:82–112` `requirePlatformAdmin`; `:220–254` `authMiddleware`/public prefixes |
| `backend/src/shared/middleware/org-access.ts` | `:10–24` `isPlatformAdmin`; `:26–54` `hasGlobalPermission`; `:62–121` org access helpers |
| `backend/src/modules/rbac/presentation/rbac.routes.ts` | `:5` `superAdminGuard`; `:7` module `authMiddleware`; `:26–39` user routes; `:50` `/users/:userId/roles`; `:56` `/my/scopes`; `:66–68` dashboard; `:76` `/my/permissions` |
| `backend/src/modules/rbac/presentation/rbac.controller.ts` | `:12–22` `assertUserCountryAccess`; `:117–127` roles/scopes handlers; `:129–149` list/detail handlers; `:310–331` detail sub-handlers; `:414–418` `getMyPermissionsHandler`; `recordAudit` calls `:163,182,199,216,232,248,264,430` |
| `backend/src/modules/rbac/presentation/rbac.dto.ts` | `:3–50` body DTOs; **no path-param schema** |
| `backend/src/modules/rbac/infrastructure/repositories/rbac.repository.ts` | `:272–285` `getUserRoles`; `:320–354` `getUserScopes`; `:357–410` `listUsers`; `:499–512` `getUserPermissionKeys`; `:634–659` `getUserById`; `:836–859` org/branch access |
| `backend/src/modules/rbac/application/rbac.service.ts` | `:315–341` `getUserRoles`/`getUserScopes`/`getUserById` (incl. `stripCredentialFields :338–340`) |
| `backend/src/modules/rbac/domain/org-permission-policy.ts` | `:1–24` policy purpose; `:36–162` `PLATFORM_ONLY_PREFIXES` (`platform.` at `:55`); `:303–308` `isPlatformOnlyPermission`; `:315–320` `isOrgAssignablePermission`; `:335–342` `canOrgRoleReceivePermission` |
| `backend/src/modules/rbac/application/role-permission-templates.ts` | `:1–7` scope; `:11–84` `ADMIN_ONLY_PREFIXES` (`platform.` at `:31`); `:915` platform-prefix deny |
| `backend/src/modules/audit-log/application/audit-log.service.ts` | `:8–14` `record`; `:44–46` `recordAudit` |
| `backend/src/modules/audit-log/infrastructure/audit-log.repository.ts` | `:17–34` `INSERT INTO audit_logs` |
| `backend/src/modules/audit-log/commands/record-audit.command.ts` | `:25–66` validate/write/event |
| `backend/src/config/rate-limit-policy.ts` | `:18–19` 100/min; `:27–44` path class and key |
| `backend/src/modules/auth/application/auth.service.ts` | `:533–538` active account required for login |

### 15.2 Database baseline (local, read-only)

| File | Lines |
|---|---|
| `database/baseline/001_courtzon_v3.sql` | `:1360–1374` `coach_availability`; `:4053–4069` `permissions`; `:4702` `referee_availability`; `:4935–4945` `role_permissions`; `:4962–4978` `roles` (`organisation_id :4964`); `:6576–6585` `user_role_scopes`; `:6590–6605` `user_roles` (`expires_at :6596`, `is_active :6597`); `:6704` `users.account_status` enum |

### 15.3 Frontend (local, read-only)

| File | Lines |
|---|---|
| `frontend/src/permissions/Can.tsx` | `:10–19` `*` wildcard UI check (`:14`) |
| `frontend/src/hooks/useCan.ts` | `:10–23` `*` wildcard UI check (`:18`) |

### 15.4 Seeds and governance (local, read-only)

| Source | Use |
|---|---|
| `database/seeds/001_baseline.sql:312` | `platform.admin` permission definition (id 1) |
| `docs/release/OWNER_DECISION_RECORD_LIVE_READINESS_REVISION_2026-11-19.md` | D-04/D-05, D-08 §3.2, §5.5 checklist, preserved states |
| `docs/release/LIVE_READONLY_GET_ENDPOINT_ALLOWLIST_PROPOSAL_2026-11-19.md` | E-01/E-02 restrictions, E-03…E-06 exclusions |
| `docs/release/D08_LIMITED_QA_ACCOUNT_VERIFICATION_AMENDMENT_PROPOSAL_2026-11-19.md` | A-13 source proposal; attribute gaps |
| `docs/release/LIVE_READINESS_REMAINING_GATES_CLOSURE_PLAN_2026-11-19.md` | Dependency sequence; OD register |
| `docs/release/COURTZON_TEST_CONSTITUTION.md` | §3 environment limits; §5.5 gate; §12 approval rules |

### 15.5 Preparation confirmation

No Live access, navigation, login/authentication, credential/OTP/cookie/session/token use or inspection, API call, endpoint execution, database access, SQL, test, simulation, build, script, Playwright execution, account/role/permission change, application source change, existing-document change, `opencode.json` change, backup/test database, Docker command, Git command, staging, commit, push or deployment occurred. **Exactly one new Markdown document was created** at the path in the header; no existing file was created, modified, deleted, renamed or moved. No code was written, no route registered, no audit entry written, no evidence artifact created, and no governance state promoted.

**STOP.** Awaiting explicit owner approval before any implementation or Live activity.
