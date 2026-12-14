# Prometheus metrics scrape secret

This directory is reserved for local placeholder documentation only. The
repository Docker Compose monitoring profile does **not** read a token from this
directory: R1 binds a per-service host directory to `/run/secrets` (see below).
The host-side source file used by Prometheus `authorization.credentials_file`
for the `courtzon-backend` scrape job is:

`/etc/courtzon/secrets/prometheus/metrics_token`

## Canonical operational reference

For SEC-001/SEC-002 operator procedure (token generation, backend secret storage,
Prometheus secret provisioning, Coolify/runtime limitations), use:

- `docs/deployment/coolify-deployment-runbook.md` — section **“SEC-001 / SEC-002 Operational Reference”** (canonical).

This README keeps only local secret-file facts and points to the runbook to avoid drift.

## Required host file

- `/etc/courtzon/secrets/prometheus/metrics_token` — contains the `METRICS_TOKEN` value only, with no CR or extra content.
- Host preflight expectation (`CZ_PREFLIGHT_MONITORING=1`): directory `/etc/courtzon/secrets/prometheus` is `root:root` mode `0755`; file `metrics_token` is `root:root` mode `0444`.

## Repository Compose configuration (static)

- Backend protects `GET /metrics` with `METRICS_TOKEN` (Bearer only, no query token).
- Prometheus uses the same `METRICS_TOKEN` value through the per-service read-only bind mount.
- `docker-compose.yml` declares for the `prometheus` service:
  - `type: bind`
  - `source: /etc/courtzon/secrets/prometheus`
  - `target: /run/secrets`
  - `read_only: true`
  - `bind.create_host_path: false`
- There is no top-level `secrets:` entry and no `secrets.metrics_token.file` directive. The legacy repository path `monitoring/secrets/metrics_token` is not referenced by `docker-compose.yml`.
- `monitoring/prometheus.yml` references:
  - `authorization.credentials_file: /run/secrets/metrics_token`

## Rules

- Do not commit a real token file. `monitoring/secrets/metrics_token` remains gitignored and is legacy/not used by the current Compose contract.
- Do not use `API_DOCS_TOKEN` for Prometheus.
- Provision `/etc/courtzon/secrets/prometheus/metrics_token` during deployment with restricted host access and the preflight modes above; the Prometheus container process must be able to read the mounted file at `/run/secrets/metrics_token`.
- After rotating `METRICS_TOKEN`, update both the backend file (`/etc/courtzon/secrets/backend/metrics_token`) and the Prometheus host file (`/etc/courtzon/secrets/prometheus/metrics_token`), then reload/restart Prometheus using the approved deployment procedure.

## Not verified by repository configuration alone

- Docker Compose runtime behavior when the host source path is missing (config-level expectation: `create_host_path: false` fails closed; **not runtime-verified**).
- Coolify provisioning/mounting of this file at the expected host path (**not verified**; do not assume Coolify capability).
- Effective Prometheus container UID/GID and actual file permissions/readability (**not verified**; do not assume a specific UID/GID or mode).
- Any production scrape compatibility until authorized non-production/staging runtime validation is completed.

**Deployment prerequisite:** operator must provision `/etc/courtzon/secrets/prometheus/metrics_token` and run `scripts/preflight-secret-files.sh` with `CZ_REQUIRE_FILE_SECRETS=1` and `CZ_PREFLIGHT_MONITORING=1` before starting `docker compose --profile monitoring up`. Do not commit a real token.
