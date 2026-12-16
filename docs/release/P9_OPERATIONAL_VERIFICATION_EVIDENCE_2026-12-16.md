# Phase 9 Evidence Package — Docker Rebuild and Operational Verification (2026-12-16)

| Field | Value |
|---|---|
| Plan authority | `docs/release/COURTZON_RELEASE_READINESS_PLAN.md` — Phase 9 tasks P9-01..P9-10; acceptance: **"rebuilt local stack operates correctly and passes post-build tests."** |
| Status authority | `docs/release/COURTZON_RELEASE_PROGRESS.md` |
| Scenario authority | `docs/release/E2E_SCENARIO_MATRIX.md` |
| Owner authorization | Explicit owner authorization (2026-12-16) for Phase 9 execution: investigation, implementation, Docker image rebuilding, container updates, operational verification, documentation, Git commits/push, Coolify deployments; prior CourtZon Live permissions/safeguards apply |
| Branch / release commit | Branch `fix/courtzon-live-phase1`; Phase 9 release commit **`7beeefb90af39b1e6a14cc62f6afb19707f4c6ff`** (parent `ec230e66546b69a328c182e45ab3fef6b08dac2e`; docs-only delta — application code unchanged and identical to accepted Phase 8/`089c14fa` code) |
| Remote HEAD after release commit | `7beeefb90af39b1e6a14cc62f6afb19707f4c6ff` verified by `git ls-remote origin refs/heads/fix/courtzon-live-phase1` |
| Release deployment | Coolify **`1562`** (UUID `njesk0xfoktkldcvtwcya0ah`), commit `7beeefb9...`, webhook `t`, created `2026-12-16T21:44:15Z`, finished `2026-12-16T21:47:55Z` |
| Execution environment | Approved Production host (`srv1776860.hstgr.cloud`, `187.127.72.93`); all builds/tests/runtime checks in isolated containers; no local Windows/WSL/local-Docker execution; no `--network host`; production deployment via official Coolify workflow; test workloads no production secrets |
| Result | **All 10 Phase 9 tasks DONE; Phase 9 acceptance MET — 2026-12-16** |
| Evidence location | Production host `/tmp/cz-p9/evidence/`, `/tmp/cz-p9/drill/`, `/tmp/cz-p9/dbdrill/`; this package + `P9_EXECUTION_MATRIX_2026-12-16.md` + progress §100 |

---

## 1. P9-01 — Gate: all prior phases accepted — DONE

- Verified authoritative records before any Phase 9 action:
  - `COURTZON_RELEASE_PROGRESS.md` phase dashboard: Phases 1–8 all `10/10`, **DONE (acceptance met)**; Phase 8 acceptance **MET 2026-12-16** per progress §99.
  - `PHASE_8_ACCEPTANCE_REVIEW_2026-12-16.md`: official Phase 8 criteria each MET; Phase 8 state DONE; overall 80/100.
  - Phase 9 was **TODO 0/10 (0%)**; Phase 10 gated/TODO.
- Repository baseline verified: branch `fix/courtzon-live-phase1`; local HEAD and `origin/fix/courtzon-live-phase1` both `ec230e66546b69a328c182e45ab3fef6b08dac2e`; working tree contained 7 pre-existing modified + 20 pre-existing untracked files preserved untouched.
- Production baseline verified read-only: deployment `1561`/`ec230e66`, four healthy containers, rollback verify PASS 3/3, manifest current `1561`/previous `1560`/previous_2 `1559`, volumes/backups/anonymous Redis volumes intact; baseline evidence `/tmp/cz-p9/evidence/baseline.txt`, `baseline-2.txt`, `baseline-rollback-verify.json`.
- Execution matrix created: `docs/release/P9_EXECUTION_MATRIX_2026-12-16.md` (official task IDs/descriptions verbatim; all required fields).
- Blocker: none.

---

## 2. P9-02 — Rebuild required backend/frontend images — DONE

- **Change set:** only `docs/release/P9_EXECUTION_MATRIX_2026-12-16.md` added; committed as **`7beeefb90af39b1e6a14cc62f6afb19707f4c6ff`** (`docs(release): add Phase 9 execution matrix and baseline verification`), parent `ec230e66...`; pushed `ec230e66..7beeefb9` fast-forward to `origin/fix/courtzon-live-phase1` (no force-push); exact staged list verified; unrelated changes preserved.
- **Official rebuild:** Coolify application `k10fyzmeoemrg9agnrr90zfk` webhook deployment **`1562`** built images from commit `7beeefb9...`; finished `2026-12-16T21:47:55Z`.
- **Rebuilt image identity (immutable commit tags):**

| Service | Tag / retained tag | Image ID / digest | Created | Size |
|---|---|---|---|---:|
| frontend | `k10fyzmeoemrg9agnrr90zfk_frontend:7beeefb90af39b1e6a14cc62f6afb19707f4c6ff` and `...:predeploy-20261216T214755Z-7beeefb90af3` | `sha256:573f6d92764985b312d288739266c619865b4223aaee74bc728f37dfb3e0f144` | `2026-12-16T21:47:29Z` | 25,856,253 B |
| backend | `k10fyzmeoemrg9agnrr90zfk_backend:7beeefb90af39b1e6a14cc62f6afb19707f4c6ff` and `...:predeploy-20261216T214755Z-7beeefb90af3` | `sha256:8ad647179bf6fb626743cc5a3812b841b68bfcec3203555aa7207d92587af78e` | `2026-12-16T21:45:59Z` | 147,173,208 B |
| mysql | `k10fyzmeoemrg9agnrr90zfk_mysql:7beeefb90af39b1e6a14cc62f6afb19707f4c6ff` | `sha256:f106114c571195560f16d55e95b638d28d29f140fbec92af6e3519d6374a3141` | `2026-12-16T21:44:32Z` | 233,923,872 B |
| redis | `redis:7-alpine` (unchanged) | `sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe` | `2026-11-09T20:09:32Z` | 16,432,706 B |

- **Backend provenance:** baked `GIT=7beeefb90af39b1e6a14cc62f6afb19707f4c6ff`, `MIG=211_inventory_p1_permissions_grants`, `BUILD=2026-12-16T21:45:46Z`, `VERSION=1.0.0`; `migration-guard.sh` present, `sync-role-permissions.mjs` present with 4 `--confirm-host` matches; built Alpine/musl runtime proof PASS (§5).
- **Frontend/backend compatibility:** frontend built from same commit; installed static index/css/js assets match served public assets; backend health/DB/Redis/storage/socket OK; PWA manifest/sw served; nginx config syntax/header behavior verified.
- **Retention/provenance:** previous known-good pair `1561`/`ec230e66` (frontend `ec50d7da...`/backend `1f30c2ce...`) and `1560`/`089c14fa` retained; artifacts unchanged (production image drill confirms metadata unchanged); no image/volume/backup deleted or pruned.
- Evidence: `/tmp/cz-p9/evidence/p9-postdeploy.txt`, `p9-alpine-runtime.json`, `p9-rollback-verify-after-deploy.json`, `coolify-watch-p9-02.log`.

---

## 3. P9-03 — Recreate local containers — DONE

- Official Coolify deployment `1562` recreated the CourtZon Docker application stack on the rebuilt images (interpretation per standing policy: "local containers" = the Docker application stack on the owner-designated Production host; no local Windows/WSL/local-Docker execution).
- New containers (all `running (healthy)`, `restarts=0`):

| Container | Image | Started |
|---|---|---|
| `frontend-k10fyzmeoemrg9agnrr90zfk-20261216T214427` | `k10fyzmeoemrg9agnrr90zfk_frontend:7beeefb9...` | `2026-12-16T21:47:54Z` |
| `backend-k10fyzmeoemrg9agnrr90zfk-20261216T214427` | `k10fyzmeoemrg9agnrr90zfk_backend:7beeefb9...` | `2026-12-16T21:47:48Z` |
| `mysql-k10fyzmeoemrg9agnrr90zfk-20261216T214426` | `k10fyzmeoemrg9agnrr90zfk_mysql:7beeefb9...` | `2026-12-16T21:47:37Z` |
| `redis-k10fyzmeoemrg9agnrr90zfk-20261216T214427` | `redis:7-alpine` | `2026-12-16T21:47:37Z` |

- Persistent mounts preserved: mysql-data → `/var/lib/mysql`; redis-data → `/data`; backend-backups → `/app/backups`; uploads bind → `/app/uploads`; read-only secrets mounts unchanged.
- Blocker: none.

---

## 4. P9-04 — Verify health checks, logs, DB/Redis connectivity, services — DONE

### 4.1 Service/health verification (2026-12-16T21:48:42Z–21:50Z)

- Internal backend endpoints all **HTTP 200**: `/health` (`status:ok`, database ok 2 ms, redis ok 1 ms, memory 30.57%), `/health/live`, `/health/ready`, `/health/database` (`connected`, **333 tables**, 5 ms), `/health/redis` (`connected:true`, 1 ms), `/health/storage` (`writable:true`, free 51,890 MB), `/health/socket` (`connected:0`, rooms 0), `/health/version` (`{"status":"ok"}` minimal public response per CZ-015).
- Public endpoints all **HTTP 200**, TLS verification result `0` for every host: `https://courtzon.cloud/`, `https://www.courtzon.cloud/`, `https://courtzon.cloud/health/live`, `https://courtzon.cloud/health/ready`, `https://api.courtzon.cloud/health`, `/health/live`, `/health/ready`, `/health/database`, `/health/redis`.
- Static/PWA: `index.html` references `assets/index-B92tOnJm.css` 200 and `assets/index-BA3FClw0.js` 200; `/manifest.webmanifest` 200; `/sw.js` 200; `/favicon.svg` 200.
- Reverse proxy/TLS: HTTP/2 200 via Cloudflare/Traefik; `strict-transport-security: max-age=31536000; includeSubDomains`; CSP, `permissions-policy`, `referrer-policy: strict-origin-when-cross-origin`, `x-content-type-options: nosniff`, `x-frame-options: DENY` present.
- Deployed code markers: nginx `courtzon_safe` log format/access_log present; frontend test-key marker count 2 / live-key marker 0; forbidden debug markers all 0; `resetFlowParams-Ddei8sd5.js` present; backend dist/gateway present.
- Resource utilization (`docker stats --no-stream`): frontend 0.00% / 5.39 MiB of 256 MiB; backend 0.71% / 112.8 MiB of 512 MiB; mysql 0.82% / 450.6 MiB of 1 GiB; redis 0.45% / 8.53 MiB of 512 MiB; all 0 restarts.

### 4.2 Log review (sanitized; raw logs not exported)

| Source | Total lines | Errors/fatal | Warnings | Notes |
|---|---:|---:|---:|---|
| backend (pino JSON + startup text) | 227 | **0** (level 50/60) | 2 (level 40) | 216 level-30 lines; 9 non-JSON startup lines incl. `Database TLS policy: require`, `MySQL is ready`, `Redis is ready`, `COURTZON_SKIP_STARTUP_DB_SYNC=1 - skipping all startup database synchronization.`; 2 warnings are `notification-engine`: `No event configuration found — event will be processed as no-op` (pre-existing benign); credential-pattern scan counts: bearer/JWT 0, password-assignment 0, token-assignment 0 |
| frontend nginx | 26 | 0 | 0 | 16 access requests all HTTP 200; 0 4xx/5xx; 0 error-level lines |
| mysql | 15 | **0** | 5 | standard benign deprecation/self-signed CA/pid-path/plugin warnings only |
| redis | 24 | **0** | 1 | standard benign `Memory overcommit` warning only |

- **Alpine/musl runtime proof** (isolated `--network none` container from rebuilt backend image; no secrets/network): `runtime=musl/alpine`, `node=v22.24.0`, `sharpVersion=0.35.5`, `vipsVersion=8.18.7`, `sharpRequire=true`, `mysql2Require=true`, `bcryptPresent=false` (bcrypt is not a dependency in the current backend `package.json`; AR-2 original note preserved historically — sharp/mysql2 runtime proof completed here).
- Evidence: `/tmp/cz-p9/evidence/p9-postdeploy.txt`, `p9-log-backend.json`, `p9-log-frontend.json`, `p9-log-mysql.json`, `p9-log-redis.json`, `p9-04-log-samples.txt`, `p9-alpine-runtime.json`.

---

## 5. P9-05 — Run critical smoke/regression tests against the Docker-built app — DONE

- **Isolation:** test containers ran on Production host with `--network none` (no interface/outbound network, no production secrets, no host network); default-bridge isolation probe **112 TCP attempts / 0 connected**, 6 env keys / 0 sensitive key names.
- **Focused backend regression tests** (`node:22-bookworm-slim --network none`, application tree matching commit `7beeefb9`; 10 files): **10 files passed / 164 tests passed / 0 failed**, exit 0. Files: `wave-b-application-repository.spec.ts`, `request-url-logging.security.spec.ts`, `paymob-sandbox-env.spec.ts`, `paymob-sandbox-config.spec.ts`, `paymob-sandbox-lifecycle.spec.ts`, `paymob-webhook-hmac.spec.ts`, `health-endpoints.security.spec.ts`, `public-health-error-disclosure.security.spec.ts`, `integration-disposable-policy.spec.ts`, `mailer.service.spec.ts`.
- **Focused frontend regression tests** (`node:22-bookworm-slim --network none`; 7 files): **7 files passed / 52 tests passed / 0 failed**, exit 0. Files: `resetFlowParams.spec.ts`, `translation-escape-decoding.spec.ts`, `PublicTournamentDetailPage.spec.tsx`, `GskPlayerPublic.spec.tsx`, `console-logging.guard.spec.ts`, `ContactFormBlock.a11y.test.tsx`, `PricingPlansBlock.a11y.test.tsx`.
- **Live read-only API smoke against Docker-built app (all HTTP 200):** `/health`, `/health/live`, `/health/ready`, `/health/database`, `/health/redis`, `/auth/me` (`{"user":null}`), `/public/app-settings`, `/public/translations/en`, `/public/tournaments/10`.
- Scope distinction: focused regression + read-only live smoke; not full backend/frontend suite; no DB-writing integration/E2E or live payment calls.
- Evidence: `/tmp/cz-p9/evidence/p9-05-isolation.json`, `p9-05-backend-focused.txt`, `p9-05-frontend-focused.txt`, `p9-05-live-smoke.txt`.

---

## 6. P9-06 — Confirm payment configuration cannot use a live gateway — DONE

Read-only production inspection (booleans/metadata only; no secret values printed or exported):

| Check | Result |
|---|---|
| `NODE_ENV` / `PAYMENT_GATEWAY_PROVIDER` / `PAYMOB_SANDBOX` | `production` / `paymob` / `true` |
| `COURTZON_MIGRATION_ENV` / `DB_TLS_MODE` / `COURTZON_SKIP_STARTUP_DB_SYNC` | `production` / `require` / `1` |
| Paymob secret files present (`/run/secrets`) | API key, secret, public key, merchant id, HMAC secret all present |
| Public/secret key labels | `pk_test_labelled=true` (`egy_pk_test_`), `pk_live_labelled=false`; `sk_test_labelled=true` (`egy_sk_test_`), `sk_live_labelled=false` |
| API key | no `live` marker; test-scope independently verified in P5-05 provider responses (`is_live:false`, `pi_test_`); credential files unchanged since P5-05 evidence |
| HMAC / merchant id | HMAC length 32; merchant id numeric |
| Base URL override | `PAYMOB_BASE_URL` unset |
| Frontend bundle public key | test-key asset markers 2; live-key asset markers 0 |
| Source guards | `PaymobGateway` fixes allowlisted host `https://accept.paymob.com` and rejects disallowed override; `env.ts` refuses `mock` in production, requires explicit `PAYMOB_SANDBOX` and all five Paymob variables; gateway factory fails closed on missing credentials |
| Isolated guard tests | `paymob-sandbox-env.spec.ts`, `paymob-sandbox-config.spec.ts`, `paymob-sandbox-lifecycle.spec.ts`, `paymob-webhook-hmac.spec.ts` all PASS within P9-05 164 backend tests |
| Payment calls made | **NONE** — no live or sandbox Paymob transaction, refund, webhook or payment endpoint triggered in Phase 9 |

**Conclusion:** Production payment configuration is test-scoped (`PAYMOB_SANDBOX=true`, Test-labelled public/secret keys, no live-labelled keys, no base-URL override, fixed allowlisted host, fail-closed startup guards). No live-mode gateway path/credentials are configured. Evidence: `/tmp/cz-p9/evidence/p9-postdeploy.txt` (payment booleans), `p9-05-backend-focused.txt`, prior `COURTZON_RELEASE_PROGRESS.md` §75 P5-05 provider evidence.

---

## 7. P9-07 — Verify persistent volumes and data are intact — DONE

| Item | Baseline (before deploy) | After rebuild/recreate | Verdict |
|---|---:|---:|---|
| MySQL tables | 333 | 333 | intact |
| migration_history rows / max filename / max id | 226 / `211_inventory_p1_permissions_grants.sql` / 231 | 226 / `211_inventory_p1_permissions_grants.sql` / 231 | intact; no migrations applied |
| users / bookings / notifications | 116 / 22 / 88539 | 116 / 22 / 88539 | identical |
| payment_transactions / user_wallets / wallet_transactions | 41 / 109 / 4 | 41 / 109 / 4 | identical |
| ledger_entries / financial_journal_entries | 37 / 0 | 37 / 0 | identical |
| permissions / role_permissions / audit_logs | 992 / 8504 / 997 | 992 / 8504 / 997 | identical |
| `payment_allocations`, `bookings.series_id` schema objects | present (15 cols / 1 col) | present | intact |
| Redis | PONG, dbsize 1696, used 6.42 MB / max 512 MB | PONG, dbsize 1695, used 6.35 MB / max 512 MB | connected; 1-key/0.07 MB natural TTL/queue churn, volume preserved |
| Named/bind volumes | mysql-data, redis-data, backend-backups, uploads bind, 3 read-only secrets mounts | same names/destinations/rw flags | intact |
| Backups | 3 encrypted `.sql.gz.enc2` files + `.sha256` sidecars + `migration.log` | identical names/sizes/mtimes; all 3 sidecars `sha256sum -c` **OK** | intact, no deletion |
| Anonymous Redis volumes | `dcd3767e...` (20:03:12Z), `9f423941...` (20:04:02Z) | both **PRESENT** unchanged | preserved |
| Uploads | `28` files / `2904` KiB (`/app/uploads`) | accessible/preserved bind mount | intact |
| DB writes by Phase 9 | — | none; backend startup log `COURTZON_SKIP_STARTUP_DB_SYNC=1 - skipping all startup database synchronization.`; read-only checks only | no data modification |

- Evidence: `/tmp/cz-p9/evidence/baseline.txt`, `baseline-2.txt`, `p9-postdeploy.txt`, `p9-final-pre-docs.txt`.

---

## 8. P9-08 — Run post-build E2E smoke — DONE

- **Method:** isolated Playwright 1.60 container (`mcr.microsoft.com/playwright:v1.60.0-noble`) on Production host default bridge; allowed hosts only `courtzon.cloud`/`www.courtzon.cloud` + Google Fonts; non-GET/HEAD/OPTIONS blocked before network (only `POST /auth/refresh` blocked — no wire); service workers blocked; no login/form submission/DB writes/payments.
- **Custom E2E smoke:** **14/14 scenarios PASS**, `allPass=true`: home, login form, forgot-password form, reset hash route (`location.search=""`, hash token, 2 password inputs), contact form (8 labels/3 selects), tournaments list, GSK tournament `/tournaments/public/10` Qualification en desktop + ar mobile (`Top 2 per group · ordering: rank`, no braces), non-GSK `/tournaments/public/26`, malformed IDs `/tournaments/public/not-a-number` & `/NaN` (alert + back link + 0 spinner), PWA manifest 200 + sw.js 200, `/sell-with-us`, `/about`; all HTTP 200, root present/non-empty; **0 page errors, 0 asset HTTP failures, 0 forbidden console messages** (28 benign console messages total).
- **Existing repository smoke spec** `e2e/scenarios/smoke/health.spec.ts` run against the Docker-built app (`FRONTEND_URL=https://courtzon.cloud`, `BACKEND_URL=https://api.courtzon.cloud`, `--project=smoke`): **2/2 tests PASS** (`backend health returns ok`, `frontend loads`), exit 0.
- Scope limitation: public zero-write smoke only; authenticated/database-writing E2E remains **NOT RUN** per E2E DB-disabled policy (CZ-033 E1-R); local-only fixture `zero-write-public-shell.spec.ts` intentionally not run against public hostname.
- Evidence: `/tmp/cz-p9/evidence/p9-08-custom-e2e.json`, `p9-08-health-spec.txt`, `p9-08-health-spec.json`.

---

## 9. P9-09 — Rehearse rollback (image and database) — DONE (with recorded database-drill safety limitation)

### 9.1 Image rollback rehearsal — PASS

- Preconditions: `courtzon-rollback verify` PASS 3/3 after deployment `1562` (current `1562`/`7beeefb9`, previous `1561`/`ec230e66`, previous_2 `1560`/`089c14fa`); manifest generated `2026-12-16T21:48:08Z`; host prune guard safe.
- Drill on isolated internal network `cz-p9-drill-net` (`Internal=true`), disposable project `cz-p9-drill`, no production secrets/env files, backend diagnostic `COURTZON_NO_DB_MODE=1`, no published ports:
  - Isolation probes: default bridge **75 attempts / 0 connected**, internal network **75 / 0**, no sensitive env keys.
  - Initial stack = current `1562` images (`frontend 573f6d...`, `backend 8ad647...`), both healthy; backend baked commit `7beeefb9...`; frontend HTTP 200 + index hash match.
  - Restore executed via `/usr/local/sbin/courtzon-rollback --state-dir /var/lib/courtzon/rollback restore --role previous --compose-file /tmp/cz-p9/drill/compose.yml --compose-project cz-p9-drill --override-file ... --evidence-dir /tmp/cz-p9/drill/evidence --apply --wait-seconds 180`: **exit 0, result PASS, 8.28 s**; command `up -d --no-deps --no-build --force-recreate frontend backend`.
  - Restored target previous `1561`/`ec230e66`: frontend image ID `sha256:ec50d7da...` + retained tag `predeploy-20261216T212537Z-ec230e66546b`; backend image ID `sha256:1f30c2ce...` + same retained tag; backend baked commit `ec230e66...`; `COURTZON_SKIP_STARTUP_DB_SYNC=1`; backend `/health/live` 200 `status:ok`; frontend HTTP 200 with manifest index hash match.
  - No rebuild: retained image metadata (ID/RepoDigests/Created) identical before/after; production container IDs/images/volumes unchanged (prod-before/after/final snapshots equal); **21/21 drill checks true**, errors `[]`; cleanup left **0 containers / 0 networks**; no image/volume/backup deleted.
- Evidence: `/tmp/cz-p9/drill/summary.json`, `initial.json`, `after.json`, `prod-before.json`, `prod-after.json`, `prod-final.json`, `restore-cli.json`, `evidence/restore-20261216T215330Z-previous-1561.json`, `isolation-default.json`, `isolation-drill-network.json`, `network-internal.txt`, `leftover-containers.txt` (empty), `leftover-networks.txt` (empty).

### 9.2 Database rollback rehearsal — PASS (synthetic disposable backup; actual production backup restore NOT RUN)

- **Actual production backup artifacts verified read-only:** 3 encrypted backups in `k10fyzmeoemrg9agnrr90zfk_backend-backups` (`2026-12-14`, `2026-12-15`, `2026-12-16T00:00Z`) with SHA-256 sidecars all `OK`; no file modified/copied/deleted; production DB untouched.
- **Rehearsal executed safely without production data/secrets:** isolated internal network `cz-p9-dbdrill-net` (`Internal=true`), disposable MySQL 8.0.46 container with tmpfs `/var/lib/mysql` (mounts `[]`, no volumes, no published ports, `--skip-log-bin --event-scheduler=OFF`), disposable synthetic CZBAK2 AES-256-GCM encrypted backup (544 B; disposable key and synthetic `roles`/`p9_drill_probe` rows; never a production backup/key), runner = rebuilt backend image `--network cz-p9-dbdrill-net`, no production secrets mounted/passed.
- Isolation probes: default bridge **112 attempts / 0 connected**, internal network **112 / 0**, 6 env keys / 0 sensitive key names.
- Real restore engine `node /app/scripts/restore.js --file /work/synthetic.sql.gz.enc2 --db courtzon_restore_test --spool-dir /work/spool` (with explicit disposable `DB_TLS_MODE=disable`, `NODE_ENV=test`, `COURTZON_MIGRATION_ENV=local`): **exit 0, `Restore completed into "courtzon_restore_test"`**; exercised GCM authentication/decrypt, gzip CRC, roles generated-column rewrite, pre-import safety probes, mysql import, cleanup.
- Post-restore verification: `p9_drill_probe` = 2 rows (`restore-drill-ok,second-row`); `roles` = 1 row, `org_id_normalized=0` (generated DEFAULT rewrite worked). Disposable MySQL mounts `[]`; cleanup removed own container/network; **0 leftovers**.
- **Honest safety boundary / NOT RUN:** restoring an actual production backup/copy was NOT performed because it would require placing production customer/accounting data and the production backup encryption key into a test workload, which standing policy forbids; DB rollback is also not used for additive-only migrations per `ROLLBACK_RUNBOOK.md`. Actual production backup integrity was verified read-only; database restore path was rehearsed end-to-end with disposable data/key. Restore-account/DEFINER prerequisites remain documented open operational items in `docs/database/backup_recovery.md`.
- Evidence: `/tmp/cz-p9/evidence/p9-09-db-isolation-default.json`, `p9-09-db-isolation-network.json`, `p9-09-db-backup-generate.json`, `p9-09-db-restore.txt`, `p9-09-db-verify.txt`, `p9-09-db-mysql-mounts.json`, `p9-09-db-network-internal.txt`.

---

## 10. P9-10 — Produce the phase evidence package — DONE

- Deliverables: this package, `P9_EXECUTION_MATRIX_2026-12-16.md`, updated `COURTZON_RELEASE_PROGRESS.md` §100/dashboard/checklist, and preserved Phase 8 accepted records.
- Final release/deployment verification: deployment `1562` healthy; `courtzon-rollback verify` PASS 3/3 at `2026-12-16T21:56:25Z` (1562/1561/1560); host prune guard safe; anonymous volumes `dcd3767e...`/`9f423941...` present; backups sidecars OK; drill leftovers 0.
- Documentation commit containing this package and status updates is pushed after `7beeefb9`; its Coolify docs-only auto-deployment is verified post-push in the session final report (does not change application code).

---

## 11. Phase 9 acceptance decision

**Acceptance criterion (verbatim): "rebuilt local stack operates correctly and passes post-build tests." — MET (2026-12-16).**

- All 10 official Phase 9 tasks **DONE** in official order with executed evidence.
- Rebuilt Docker stack (commit `7beeefb9` / Coolify `1562`) operates correctly: 4 healthy containers (0 restarts), all internal/public health endpoints 200, DB/Redis connectivity verified, logs reviewed (0 errors; benign warnings only), static/PWA/TLS verified, persistent volumes/data/backups/migrations intact, critical regression tests **164 backend tests + 52 frontend tests PASS**, post-build E2E smoke **14/14 + repo health spec 2/2 PASS**, payment live-gateway configuration ruled out, image rollback drill **21/21 PASS** and database restore mechanism drill **PASS**.
- **Remaining limitations honestly recorded (not Phase 9 acceptance blockers):** actual production backup restore NOT RUN (safety boundary as §9.2); full backend/frontend/integration suites NOT RUN (focused regression only); authenticated/database-writing E2E NOT RUN (E2E DB-disabled policy); GitHub Actions NOT RUN (owner CI policy/static contract only); P9-06 provider credential scope relies on P5-05 provider-response evidence + current test-labelled files, no live payment call made; Redis dbsize -1 natural TTL/job churn; non-blocking Phase 8 debt 67 items remains recorded unchanged.
- **Phase 9 task progress: 10/10 (100%) — DONE; acceptance MET; overall completion 90/100 (90%).** Phase 10 remains gated/TODO; not started/not authorized by this package.

---

## 12. Safety declaration

- No database schema/migration/seed/business-data modification; no destructive SQL; no LinkedIn/test/etc writes; `COURTZON_SKIP_STARTUP_DB_SYNC=1` active at startup; only read-only DB/Redis inspection.
- No Redis/queue destructive operation; no Paymob/live or sandbox payment/refund/webhook call.
- No deletion/prune of images, volumes, backups, or historical evidence; two anonymous Redis volumes preserved; production rollback not performed (isolated drill only); OI-05 retention protections intact.
- No production secrets/PII printed or exported; test workloads used no production secrets; synthetic DB drill used disposable key/data; no `--network host`; all test containers isolated.
- Git: only targeted Phase 9 docs staged/committed; unrelated working-tree changes preserved; fast-forward pushes only; no force-push/history rewrite.
