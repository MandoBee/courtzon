# Environment Variable Matrix

> Complete reference of every environment variable used by the CourtZon-V3 project.
> Services: **C** = Common, **B** = Backend, **F** = Frontend, **D** = Docker Compose, **M** = Monitoring
>
> CZ-035-B required mode (`CZ_REQUIRE_FILE_SECRETS=1`) rejects direct secret
> variables and requires a valid `*_FILE` for every active feature. Optional
> features are enabled explicitly by their normal configuration; a disabled
> feature does not require a file. Node CLI consumers read and validate
> `*_FILE` at the point of consumption through `backend/scripts/secret-file.js`;
> no `*_FILE_LOADED` environment marker is trusted. Coolify `.env` cleanup and
> `Config.Env` verification remain separate deployment prerequisites.

| Variable | Services | Required | Default | Description |
|---|---|---|---|---|
| `NODE_ENV` | C, B | ✓ | `development` | Application environment: `development`, `test`, or `production` |
| `LOG_LEVEL` | C, B | | `debug` (dev), `info` (prod) | Logging verbosity: `debug`, `info`, `warn`, `error` |
| `DB_HOST` | B | ✓ | `localhost` | MySQL hostname (use service name `mysql` inside Docker) |
| `DB_PORT` | B | ✓ | `3306` | MySQL server port |
| `DB_NAME` | B | ✓ | `courtzon_v2` | MySQL database name |
| `DB_USER` | B | ✓ | `courtzon_app` | Backend database user (least-privilege) |
| `DB_PASSWORD` | B | ✓ | — | Backend database user password. Production uses `DB_PASSWORD_FILE`; direct env is local fallback only. |
| `REDIS_HOST` | B | ✓ | `localhost` | Redis hostname (use service name `redis` inside Docker) |
| `REDIS_PORT` | B | ✓ | `6379` | Redis server port |
| `REDIS_PASSWORD` | B | Yes (prod) | _(required)_ | Redis password (generate with `openssl rand -hex 32`). Production uses `REDIS_PASSWORD_FILE`; direct env is local fallback only. |
| `REDIS_DB` | B | | `0` | Redis database index (`0`–`15`) |
| `PORT` | B | | `3000` | Backend server listen port |
| `APP_URL` | B | | `http://localhost:5173` | Public backend URL for CORS, redirects, webhooks |
| `WEBHOOK_BASE_URL` | B | | `APP_URL` | Overrides `APP_URL` for payment webhook callbacks |
| `CORS_ORIGINS` | B | | _(empty)_ | Comma-separated allowed CORS origins |
| `SESSION_SECRET` | B | ✓ (prod) | — | Session cookie signing secret (min 32 characters). Production uses `SESSION_SECRET_FILE`. |
| `JWT_SECRET` | B | | — | **Legacy/unused internally.** No active consumer in this repository; do not treat as required. |
| `ENABLE_API_DOCS` | B | | `true` (dev), `false` (prod) | Enable Swagger API docs at `/docs` |
| `RELAX_RATE_LIMIT` | B | | — | Set to `true` to bypass rate limits (dev only) |
| `STORAGE_PROVIDER` | B | | `local` | File storage backend: `local`, `s3`, or `r2` |
| `S3_ENDPOINT` | B | ✓ (s3/r2) | — | S3-compatible endpoint URL |
| `S3_BUCKET` | B | ✓ (s3/r2) | — | S3 bucket name |
| `S3_ACCESS_KEY` | B | ✓ (s3/r2) | — | S3 access key ID |
| `S3_SECRET_KEY` | B | ✓ (s3/r2) | — | S3 secret access key. Production uses `S3_SECRET_KEY_FILE`. |
| `S3_REGION` | B | | `auto` | S3 region |
| `S3_PUBLIC_URL` | B | | `{S3_ENDPOINT}/{bucket}` | Public URL prefix for uploaded files |
| `PAYMENT_GATEWAY_PROVIDER` | B | | `mock` | Payment gateway: `mock`, `paymob`, or `fawry` (must NOT be `mock` in prod) |
| `PAYMOB_API_KEY` | B | ✓ (paymob) | — | Paymob Accept API key (for refunds). Production uses `PAYMOB_API_KEY_FILE`. |
| `PAYMOB_SECRET` | B | ✓ (paymob) | — | Paymob secret key (Intention API auth). Production uses `PAYMOB_SECRET_FILE`. |
| `PAYMOB_PUBLIC_KEY` | B | ✓ (paymob) | — | Paymob public key (Unified Checkout). Public identifier; may use `PAYMOB_PUBLIC_KEY_FILE`. |
| `PAYMOB_MERCHANT_ID` | B | ✓ (paymob) | — | Paymob merchant / integration ID. Public identifier; may use `PAYMOB_MERCHANT_ID_FILE`. |
| `PAYMOB_HMAC_SECRET` | B | ✓ (paymob) | — | Paymob HMAC secret (webhook verification). Production uses `PAYMOB_HMAC_SECRET_FILE`. |
| `PAYMOB_SANDBOX` | B | | `true` | Paymob mode: `true` (test) / `false` (live) |
| `SUPER_ADMIN_PHONE` | B | ✓ (bootstrap) | — | Local 11-digit phone (no country code), the value typed at login; identity key for the bootstrap |
| `SUPER_ADMIN_COUNTRY_ISO` | B | ✓ (bootstrap) | — | ISO-2 code of an active `countries` row; its `phone_code` prefixes the stored `full_phone` |
| `SUPER_ADMIN_EMAIL` | B | ✓ (bootstrap) | — | Profile email only (`users.email`, NOT NULL + UNIQUE) — **not** a login identifier |
| `SUPER_ADMIN_PASSWORD` | B | ✓ (bootstrap) | — | **One-time bootstrap only.** Direct value is legacy/local; required mode uses `SUPER_ADMIN_PASSWORD_FILE` via `with-bootstrap-secrets.sh` with `CZ_BOOTSTRAP_MODE=1`. Never logged. |
| `SUPER_ADMIN_PASSWORD_FILE` | B | ✓ (required bootstrap mode) | — | File path for the one-time bootstrap password; loaded only by the bootstrap wrapper. |
| `CZ_BOOTSTRAP_MODE` | B | ✓ (bootstrap wrapper) | — | Set to `1` by `with-bootstrap-secrets.sh`; makes `SUPER_ADMIN_PASSWORD` a required file secret. |
| `SUPER_ADMIN_NAME` | B | | `Super Admin` | `users.full_name` for the bootstrapped account |
| `SUPER_ADMIN_GENDER` | B | | `male` | `male` or `female` (`users.gender` is NOT NULL) |
| `MAIL_TRANSPORT` | B | | `log` | Mail transport: `log` (console) or `smtp` |
| `MAIL_HOST` | B | ✓ (smtp) | — | SMTP hostname |
| `MAIL_PORT` | B | ✓ (smtp) | `587` | SMTP port |
| `MAIL_USER` | B | ✓ (smtp) | — | SMTP username |
| `MAIL_PASS` | B | ✓ (smtp) | — | SMTP password. Production uses `MAIL_PASS_FILE`. |
| `MAIL_FROM` | B | | `noreply@courtzon.com` | From address for outgoing emails |
| `BACKUP_ENCRYPTION_KEY` | B | ✓ (backups) | — | AES-256 encryption key (32 bytes / 64 hex chars) for backup. Production uses `BACKUP_ENCRYPTION_KEY_FILE`. |
| `DB_BACKUP_PASSWORD` | B | ✓ (backups in prod) | — | Dedicated backup DB password. Production uses `DB_BACKUP_PASSWORD_FILE`; never falls back to the app password. |
| `DB_BACKUP_USER` | B | ✓ (backups in prod) | — | Dedicated backup DB user (identifier, not a secret). Pair with `DB_BACKUP_PASSWORD_FILE`; requires a separate DB authorization phase. |
| `CZ_SECRET_BACKUP_ENABLED` | B | ✓ (default 1) | `1` | Explicit backup feature state. `1` requires `BACKUP_ENCRYPTION_KEY_FILE` and `DB_BACKUP_PASSWORD_FILE` in required mode; `0` is the explicit opt-out. |
| `METRICS_TOKEN` | B, M | ✓ (prod) | — | Dedicated Bearer token for `GET /metrics` only (Prometheus scrape). Production uses `METRICS_TOKEN_FILE`; Prometheus uses `/run/secrets/metrics_token`. Backend validation: non-empty after trim, not a known placeholder, `>= 32` chars after trim; no query token. Cryptographic randomness is operator responsibility. See runbook “SEC-001 / SEC-002 Operational Reference”. |
| `API_DOCS_TOKEN` | B | ✓ (prod when docs enabled) | — | Dedicated Bearer token for `/docs` and `/openapi.json` only. Required in production when `ENABLE_API_DOCS=true`. Production uses optional `API_DOCS_TOKEN_FILE`. Backend validation: non-empty after trim, not a known placeholder, `>= 32` chars after trim; no fallback to `METRICS_TOKEN`; no query token. Cryptographic randomness is operator responsibility. See runbook “SEC-001 / SEC-002 Operational Reference”. |
| `VITE_API_URL` | F | | _(empty — proxies via Vite)_ | Backend API URL for the browser |
| `VITE_PAYMOB_PUBLIC_KEY` | F | ✓ (paymob) | — | Paymob public key (browser-accessible, Pixel SDK) |
| `MYSQL_ROOT_PASSWORD` | D | ✓ (Docker) | — | MySQL root password. Production uses `MYSQL_ROOT_PASSWORD_FILE`; direct value is local fallback only. |
| `MYSQL_DATABASE` | D | | `courtzon_v3` | MySQL database name (Docker Compose only) |
| `MYSQL_PUBLISH_PORT` | D | | `3307` | Host port for Docker MySQL |
| `MYSQL_USER` | D | | — | Compose explicitly sets this to empty, so an injected shared `.env` pair cannot create an application DB user. Remove it from Coolify unless a future DB-user phase intentionally redesigns this. |
| `MYSQL_PASSWORD` | D | | — | Compose explicitly sets this to empty, paired with `MYSQL_USER`; unmanaged values are not consumed. |
| `FRONTEND_PORT` | D | | `5173` | Host port for frontend Nginx container |
| `GRAFANA_ADMIN_PASSWORD` | M | ✓ (monitoring) | — | Grafana admin password. Compose uses `GF_SECURITY_ADMIN_PASSWORD__FILE=/run/secrets/admin_password`. `GRAFANA_PASSWORD` is legacy. |

> **SEC-001/SEC-002 note:** `docs/deployment/coolify-deployment-runbook.md` section “SEC-001 / SEC-002 Operational Reference” is the canonical operational reference for token generation, Prometheus secret-file provisioning, and non-verified Coolify/runtime/permissions constraints. Backend validation does not prove cryptographic randomness.

## Super Admin bootstrap variables

`SUPER_ADMIN_*` are read **only** by `backend/scripts/bootstrap-admin.js`, a manual,
one-off provisioning script (`node backend/scripts/bootstrap-admin.js --confirm-host=<DB_HOST>
--confirm-port=<DB_PORT> --confirm-db=<DB_NAME>`, or the same flags after
`npm run bootstrap-admin --` from `backend/`). Nothing in the application entrypoint, migrations,
or seeds reads them, and the script is **not** run at startup — provisioning happens only when an
operator invokes it explicitly.

| Variable | Required | Behaviour |
|---|---|---|
| `SUPER_ADMIN_PHONE` | ✓ | Local **11-digit** number without country code — must be the exact value typed at login. Rejected otherwise (`localPhoneNumberSchema` contract). |
| `SUPER_ADMIN_COUNTRY_ISO` | ✓ | **ISO-2** code of an active `countries` row (e.g. `EG`). `countries.phone_code` is resolved from the row and prefixes the stored `full_phone`. |
| `SUPER_ADMIN_EMAIL` | ✓ | Profile email only. `users.email` is NOT NULL + UNIQUE and is **not** a login identifier. Must not already belong to another user. |
| `SUPER_ADMIN_PASSWORD` | ✓ | Hashed with the app's PBKDF2-SHA512 format; never logged or printed. |
| `SUPER_ADMIN_NAME` | | Defaults to `Super Admin` (`users.full_name`). |
| `SUPER_ADMIN_GENDER` | | `male` or `female`, defaults to `male` (`users.gender` is NOT NULL with no DB default). |

- The script exits nonzero without writing anything when any required variable is empty, and aborts on an invalid phone, country code, or gender.
- **Target confirmation is mandatory:** `--confirm-host`, `--confirm-port`, and `--confirm-db` must match the resolved `DB_HOST`, `DB_PORT`, and `DB_NAME` exactly. Bootstrap resolves `process.env` → `./.env` → defaults (`localhost:3306`, `courtzon_v3`); the permission sync resolves `process.env` → `./.env` → `backend/.env` (later file wins) → defaults (`127.0.0.1:3306`, `courtzon_v3`). Both print the resolved target before any connection. `courtzon_v2` is refused unconditionally, and missing variables or confirmation flags exit nonzero.
- **Login is phone + password, never email.** The stored login identity is `full_phone = <countries.phone_code><SUPER_ADMIN_PHONE>`; re-running reuses an existing user with that `full_phone` and only ensures the `super_admin` role grant.
- A soft-deleted user holding the same phone is reported clearly instead of failing on the unique index.
- A revoked (`is_active=0`) or expired `user_roles` grant is reported as ineffective and is **not** reactivated automatically; no `expires_at` value is modified.
- The role is resolved by `roles.slug = 'super_admin'` with `organisation_id IS NULL` (no hardcoded IDs), so the baseline seeds must be applied first.
- The baseline seeds already contain a pre-provisioned Super Admin (`users.id = 1`); verify/rotate that credential rather than assuming the seeds create no administrator.
- If the account's permissions look empty afterwards, run `node backend/scripts/sync-role-permissions.mjs` with the same `--confirm-host` / `--confirm-port` / `--confirm-db` values. It applies template grants to **global** roles only (`organisation_id IS NULL`), is add-only by default, and must not be run with `--prune`.
- The templates (`deployment/env/.env.example`, `deployment/coolify/.env.production`) keep these keys **commented out** — supply the values at run time and remove them afterwards; never commit real values.
