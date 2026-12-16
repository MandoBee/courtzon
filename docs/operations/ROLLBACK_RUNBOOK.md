# CourtZon Docker Rollback Runbook (OI-05)

> **Authoritative status** lives in [`COURTZON_RELEASE_PROGRESS.md`](../release/COURTZON_RELEASE_PROGRESS.md). This runbook is the operational procedure for deterministic, immutable frontend/backend restoration on the CourtZon Production host. It never authorizes a production rollback by itself; follow the release governance and obtain owner authorization for an actual production rollback.

## 1. Scope, policy and retention window

- **Target deployment mechanism:** Coolify `dockercompose` application `k10fyzmeoemrg9agnrr90zfk` (`/data/coolify/applications/k10fyzmeoemrg9agnrr90zfk/docker-compose.yaml`), with services `frontend` and `backend` restored from already-built immutable local images.
- **No rebuild / no guessing:** restoration must never rebuild the previous release from source, must never retag `latest`, and must never rely on a guessed image identifier. Every image reference is a fixed tag resolved and verified against the recorded `sha256` image ID and repository digest.
- **Immutable identity:**
  - Coolify build tag: `k10fyzmeoemrg9agnrr90zfk_<service>:<full 40-char commit SHA>` (also observed as local repository digest `k10fyzmeoemrg9agnrr90zfk_<service>@sha256:...`).
  - Retained pre-deployment snapshot tag: `k10fyzmeoemrg9agnrr90zfk_<service>:predeploy-<YYYYMMDDTHHMMSSZ UTC>-<commit-prefix-12>`.
  - Backend commit identity is baked into `/app/git-commit.txt`; migration expectation in `/app/expected-migration.txt`; required security scripts are verified in the image.
- **Retention window (derived, not invented):** **current deployment + 2 previous successful deployments**. Basis:
  - Coolify `application_settings.docker_images_to_keep = 2` for application `k10fyzmeoemrg9agnrr90zfk` (application id `3`).
  - [`DEPLOYMENT_GOVERNANCE.md`](../release/DEPLOYMENT_GOVERNANCE.md) §2: retain the last two pre-deploy snapshots.
  - Coolify's daily cleanup (`docker_cleanup_executions`, forced daily at `0 0 * * *`) keeps the current + two previous application image sets; the host image-prune cron is restricted to **dangling-only** images so tagged rollback images are not removed by age.
- **No automatic deletion:** OI-05 remediation and normal rollback operations do not delete, prune, overwrite, or expire existing images, volumes, or backups. Supernumerary historical images remain subject to the existing Coolify cleanup policy; never run destructive full-image prune on the Production host.
- **Database:** no database rollback. Migrations are additive-only (`docs/adr/006-deployment-strategy.md`); restoration recreates only `frontend` and `backend` and injects `COURTZON_SKIP_STARTUP_DB_SYNC=1` for the restored backend so a rollback does not apply migrations/seeds. Do not roll back the database volume without a separate owner-authorized restore procedure.
- **State directory on Production host:** `/var/lib/courtzon/rollback/`
  - `manifest.json` — deployment-to-image mapping, image IDs, repository digests, retained tags, baked commit/migration metadata, verification hashes, retention policy and host-prune guard status.
  - `evidence/` — original host cron copy and `restore-<UTC>-<role>-<deployment_id>.json` / `last-restore.json` evidence records.
- **Installed helper:** `/usr/local/sbin/courtzon-rollback` (installed from `scripts/rollback-release.py` in the repository; mode `0755`).
- **Automatic snapshot scheduling:** `/etc/cron.d/courtzon-rollback-sync` runs `/usr/local/sbin/courtzon-rollback sync --quiet` every minute (silent when unchanged; one-line JSON when a new deployment snapshot is recorded) with output appended to `/var/log/courtzon-rollback.log`.
- **Host prune protection:** `/etc/cron.d/docker-image-prune` runs `docker image prune -f --filter "until=24h"` (dangling-only), never `-a`/`--all`; the helper fails closed if a `docker image prune -a/--all` cron line appears.

## 2. Preconditions / safety stops

Stop and report without changing production if any of the following is true:

- `courtzon-rollback verify` reports `FAIL` (missing manifest, retained tag missing/moved, image ID/digest mismatch, backend commit mismatch, missing required TLS/migration/security files, or unsafe host prune cron).
- The target retained tag resolves to a different image ID than the manifest, or the source commit tag was repointed to a different image ID.
- `docker compose config` does not resolve both `frontend` and `backend` to the exact retained target refs.
- The host prune cron contains `docker image prune` with `-a`/`--all`, or Coolify image retention setting is missing/lower than 2.
- Production containers are unhealthy before the change for an unrelated reason, or the change would touch MySQL/Redis/volumes/secrets.
- No explicit owner authorization exists for an actual Production rollback (the drill procedure in §5 is isolated and does not need production traffic changes).

## 3. Restoration procedure (Production, authorized rollback only)

### Step 1 — Identify the failed deployment

```bash
# Read-only Coolify deployment queue status (no secrets)
docker exec coolify-db psql -U coolify -d coolify -F '|' -A -t -c \
  "select id,deployment_uuid,commit,status,created_at,finished_at from application_deployment_queues where application_id='3' order by id desc limit 5;"

# Current production containers and image identities
docker ps --format '{{.Names}}|{{.Image}}|{{.Status}}' | grep 'k10fyzmeoemrg9agnrr90zfk'
```

Record failing deployment id/UUID/commit and observed failure evidence (health/status/logs). Do not guess image names or use `latest`.

### Step 2 — Identify the exact previous known-good frontend/backend pair

```bash
sudo /usr/local/sbin/courtzon-rollback verify
sudo /usr/local/sbin/courtzon-rollback select --role previous
```

- `verify` must print `"verdict": "PASS"` and `verified: true` for `current`, `previous`, and `previous_2` (the manifest retains current + 2 previous successful deployments).
- `select --role previous` prints the full selected manifest entry. Confirm `deployment_id`, `deployment_uuid`, `commit`, `finished_at`, the two retained image refs, the two `image_id` values (`sha256:...`) and `repo_digests`.
- The pair is **frontend + backend** for the same deployment/commit. Do not mix services from different deployments.
- Manifest location: `/var/lib/courtzon/rollback/manifest.json`. Do not hand-edit it; run `sync`/`verify` to regenerate/verify.

### Step 3 — Verify commit identity and image digests

The helper already performs these checks inside `verify`; reproduce manually for audit if desired:

```bash
# Backend baked commit and required TLS/migration/security files
docker run --rm --network none --entrypoint cat <backend_retained_ref> /app/git-commit.txt
docker run --rm --network none --entrypoint sh <backend_retained_ref> -c \
  'for f in /app/scripts/db-tls.sh /app/scripts/db-tls.js /app/scripts/migrate.sh /app/scripts/migrate.js /app/scripts/load-file-secrets.sh /app/scripts/startup-db-sync.sh /app/scripts/migration-guard.sh /app/scripts/sync-role-permissions.mjs /app/scripts/role-permission-templates.mjs; do test -e "$f" || exit 1; done; echo OK; cat /app/expected-migration.txt'

# Frontend image contains a valid built SPA shell/assets
docker run --rm --network none --entrypoint sh <frontend_retained_ref> -c \
  'test -f /usr/share/nginx/html/index.html && ls /usr/share/nginx/html/assets/index-*.js >/dev/null && echo OK'

# Verify immutable tags resolve to the manifest image IDs/digests
docker image inspect <frontend_retained_ref> <backend_retained_ref> \
  --format '{{.RepoTags}}|{{.Id}}|{{json .RepoDigests}}|{{.Created}}'
```

Expected: backend baked commit equals the manifest `commit`; required files present; frontend index/assets present; image IDs and `RepoDigests` match manifest exactly. The selected previous image must contain the TLS policy, canonical migration runner, file-secret loader, migration guard, and confirmation-gated/global-scoped permission sync (`--confirm-host`/`--confirm-db` present in `sync-role-permissions.mjs`).

### Step 4 — Verify compatibility of the previous pair

- Confirm the manifest `expected_migration` for the previous backend is compatible with the current additive-only database schema (same-or-older expected migration; no destructive migration was introduced). If a forward migration requires newer code and is not backward-compatible, **stop** and fix forward; do not roll back the database or application.
- Confirm the selected pair is the same successful deployment (`frontend` and `backend` share `deployment_id` and `commit`) and that the backend image passed the required-file checks above.
- Confirm `COURTZON_SKIP_STARTUP_DB_SYNC=1` is injected by the restoration override (the helper does this automatically); rollback must apply **0** migrations/seeds.

### Step 5 — Prepare restoration

```bash
sudo /usr/local/sbin/courtzon-rollback render-restore --role previous \
  --output /var/lib/courtzon/rollback/restore-previous.override.yml

cat /var/lib/courtzon/rollback/restore-previous.override.yml

# Validate resolved Compose images without changing containers
docker compose -p k10fyzmeoemrg9agnrr90zfk \
  -f /data/coolify/applications/k10fyzmeoemrg9agnrr90zfk/docker-compose.yaml \
  -f /var/lib/courtzon/rollback/restore-previous.override.yml \
  config --images
```

Expected override content (for example `previous` = deployment `1554`, commit `83a08ca9...`; use the actual values from `select`/`render-restore`):

```yaml
services:
  frontend:
    image: "k10fyzmeoemrg9agnrr90zfk_frontend:predeploy-<UTC>-<sha12>"
    pull_policy: never
  backend:
    image: "k10fyzmeoemrg9agnrr90zfk_backend:predeploy-<UTC>-<sha12>"
    pull_policy: never
    environment:
      COURTZON_SKIP_STARTUP_DB_SYNC: "1"
```

`config --images` must contain both exact retained image refs (plus unchanged `mysql`/`redis`). Alternatively, dry-run helper validation:

```bash
sudo /usr/local/sbin/courtzon-rollback restore --role previous
```

This prints a dry-run plan (`apply_requested: false`) without changing containers.

### Step 6 — Restore the previous application version (no rebuild)

```bash
sudo /usr/local/sbin/courtzon-rollback restore --role previous --apply --wait-seconds 180
```

The helper performs exactly:

```bash
docker compose -p k10fyzmeoemrg9agnrr90zfk \
  -f /data/coolify/applications/k10fyzmeoemrg9agnrr90zfk/docker-compose.yaml \
  -f /var/lib/courtzon/rollback/restore-previous.override.yml \
  up -d --no-deps --no-build --force-recreate frontend backend
```

It touches only `frontend` and `backend`; MySQL, Redis, volumes, and secrets are not recreated. `--no-build` and `pull_policy: never` guarantee no rebuild/pull of the previous release.

### Step 7 — Verify application health and critical service availability

The helper waits for both restored containers to report Docker health `healthy`, then verifies:

```bash
# Equivalents for manual verification (replace container names with the running ones)
docker ps --format '{{.Names}}|{{.Image}}|{{.Status}}' | grep 'k10fyzmeoemrg9agnrr90zfk'
docker exec <restored_backend_container> node -e \
  "require('http').get('http://127.0.0.1:3000/health/live',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{console.log(r.statusCode,d);process.exit(r.statusCode===200&&JSON.parse(d).status==='ok'?0:1);});}).on('error',e=>{console.error(e);process.exit(1);});"
docker exec <restored_frontend_container> curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1/
curl -fsS -o /dev/null -w '%{http_code}\n' https://courtzon.cloud/
```

Expected: both containers `running (healthy)`; backend `/health/live` HTTP 200 with `"status":"ok"`; frontend container HTTP 200; public landing HTTP 200. If any check fails, stop and follow the incident/forward-recovery path; do not keep retrying destructive steps.

### Step 8 — Verify the restored version is actually running

- Container `.Image` and `.Config.Image` equal the manifest retained image ID and retained tag for both `frontend` and `backend`.
- Restored backend `docker exec <backend> cat /app/git-commit.txt` equals the manifest `commit`; when the normal (non-diagnostic) server is running, `/health/version` `gitCommit` also equals that commit.
- Restored frontend `/usr/share/nginx/html/index.html` SHA-256 equals `index_html_sha256` in the manifest (the helper verifies this automatically).
- Evidence file written by the helper: `/var/lib/courtzon/rollback/evidence/restore-<UTC>-<role>-<deployment_id>.json` and `last-restore.json`, with `"result": "PASS"`, before/after containers, image IDs/refs, compose/override hashes, health checks and `"no_rebuild": true`.

### Step 9 — Record the restoration result and evidence

- Keep the evidence JSON file and capture the command output; record deployment IDs/commits, image IDs/digests, health outputs, timestamps, operator, and any deviations in the incident/release record.
- Do not include secrets, credentials, or private environment values in the report.
- Do not update the official release progress/issue registers without owner authorization and objective evidence.

### Step 10 — Safe forward-recovery path

1. Diagnose and fix the failed release on a branch; commit and push normally to `origin/fix/courtzon-live-phase1` (Coolify webhook builds new immutable images tagged with the new commit SHA).
2. Verify the new deployment through the standard post-deploy checks (`/health/live`, `/health/ready`, `/health/version`, public `/`, container healthy) and the new manifest entry (`courtzon-rollback verify`).
3. Never retag `latest`, never rebuild the previous release to perform rollback, and never rewrite shared Git history. Keep database additive-only; do not perform destructive database restore for an application rollback.
4. Retained snapshots for the window remain intact; do not prune images manually.

## 4. Manifest and retention details

- `courtzon-rollback sync` queries Coolify's deployment history read-only (`application_deployment_queues`, finished deployments only, full 40-char commit SHAs), verifies every image, creates deterministic `predeploy-<UTC finish timestamp>-<sha12>` tags for both frontend and backend, verifies each tag by immutable image ID, checks digests, backend baked commit, required security/migration files, expected migration and frontend index hash, then atomically writes `manifest.json`.
- `courtzon-rollback verify` re-verifies all retained records against local Docker images and fails closed on missing/moved images, image ID/digest mismatch, invalid/mutable tags, missing security files, or unsafe host prune cron.
- `select`, `render-restore`, `restore` are the supported commands; `restore` refuses to apply if verification, Compose config resolution, or the host guard fails.
- Retention is **current + 2 previous successful deployments**, matching Coolify's `docker_images_to_keep=2` and `DEPLOYMENT_GOVERNANCE.md` §2. Older superseded images are not deleted by this runbook; any future expiry must be separately authorized and must never touch the retained window.
- Host cron protection:

  ```cron
  # /etc/cron.d/docker-image-prune (dangling-only; does not remove tagged rollback images)
  0 0 * * * root sleep $(shuf -i 0-21600 -n 1) && docker image prune -f --filter "until=24h" > /dev/null 2>&1

  # /etc/cron.d/courtzon-rollback-sync
  * * * * * root /usr/local/sbin/courtzon-rollback sync --quiet >> /var/log/courtzon-rollback.log 2>&1
  ```

## 5. Isolated restoration drill (periodic training)

Run the drill on the Production host in an **isolated internal Docker network**; never use `--network host`, production secrets, production DB/Redis, or production volumes. The drill runs the same `courtzon-rollback restore --apply` path using the real retained images, but against a disposable Compose project (`cz-oi05-drill`). It does not alter Production containers or data.

1. **Isolation probe before runtime:** create an internal network (`docker network create --internal cz-oi05-drill-net`), run the node TCP probe in a `node:22-alpine` container on both default bridge and the internal network; require `0` successful TCP connections, no sensitive env keys, and `Internal=true`. Keep all drill services on the internal network with no published ports, no DB/Redis services, and `COURTZON_NO_DB_MODE=1` (the exact env var name used is `COURTZON_NO_DB_MODE=1`) for the diagnostic backend; no production secrets/env files.
2. Copy the production manifest (`/var/lib/courtzon/rollback/manifest.json`) read-only as reference; create a disposable drill Compose file using the current manifest `current` source image refs for frontend/backend with `pull_policy: never`, internal network only.
3. Start the drill stack (`docker compose -p cz-oi05-drill -f <drill-compose> up -d`), wait until both containers are `healthy`; record initial container/image IDs, digests, backend baked commit, `/health/live`, frontend HTTP 200/index hash.
4. Restore the previous pair using the production helper (read-only manifest, isolated compose project, evidence directory outside `/var/lib/courtzon/rollback/evidence` or under drill workspace):

   ```bash
   /usr/local/sbin/courtzon-rollback --state-dir /var/lib/courtzon/rollback restore \
     --role previous \
     --compose-file /tmp/cz-oi05/drill/compose.yml \
     --compose-project cz-oi05-drill \
     --override-file /tmp/cz-oi05/drill/work/restore-previous.override.yml \
     --evidence-dir /tmp/cz-oi05/drill/evidence \
     --apply --wait-seconds 180
   ```

5. Verify: restored container `.Image`/`.Config.Image` match the manifest previous image IDs and retained refs; backend baked commit matches previous commit; `COURTZON_SKIP_STARTUP_DB_SYNC=1`; `/health/live` HTTP 200 `status: ok`; frontend HTTP 200 with manifest index hash; retained image `Created`/IDs/digests unchanged before/after (proves no rebuild); production container IDs/images unchanged before/after; drill restore evidence `result: PASS`, `no_rebuild: true`.
6. Cleanup **only** the drill containers and external drill network (`docker compose -p cz-oi05-drill -f <drill-compose> down --remove-orphans`; `docker network rm cz-oi05-drill-net`) — never `-v`, never images/volumes/production resources. Record zero leftover drill containers/networks.
7. **Cadence:** run the isolated drill monthly, aligned with the existing monthly restore-drill cadence in `docs/database/backup_recovery.md` ("Testing Backups Regularly — Monthly restore drill"). Record each execution's evidence and outcome; a failed/blocked drill keeps OI-05 verification open until corrected.
8. **Executed training evidence (2026-12-16):** initial drill passed all checks — restore deployment `1554` commit `83a08ca9...` from retained tags over simulated current deployment `1555`/`7bf27fe9...`; 75 TCP attempts/0 connected on default bridge and internal drill network; diagnostic backend health 200/ok; frontend HTTP 200 with index hash match; backend baked commit `83a08ca9...`; `COURTZON_SKIP_STARTUP_DB_SYNC=1`; image IDs/digests/Created unchanged (no rebuild); production unaffected; 0 leftover drill containers/networks. Detailed evidence is recorded in `docs/release/OI-05_REMEDIATION_2026-12-16.md`.

## 6. Verification checklist (copy into operation record)

- [ ] `courtzon-rollback verify` → `PASS`
- [ ] Selected previous entry has one deployment id/commit and both retained frontend/backend refs
- [ ] Image IDs and `RepoDigests` match manifest
- [ ] Backend baked commit + required TLS/migration/security files + expected migration verified
- [ ] `COURTZON_SKIP_STARTUP_DB_SYNC=1` in restore override; no DB rollback
- [ ] Compose `config --images` resolves exact retained refs
- [ ] Restore command uses `--no-build`, only `frontend`/`backend`, `pull_policy: never`
- [ ] Containers healthy; `/health/live` 200/ok; frontend HTTP 200; public `/` 200
- [ ] Running image IDs, retained tags, backend commit and frontend index hash match manifest
- [ ] Evidence JSON saved; no secrets exposed
- [ ] Forward-recovery path documented; no image/volume/backup deletion
- [ ] For drill: isolation probes 0 connections; production untouched; cleanup leftovers 0

## 7. References

- `scripts/rollback-release.py` — implementation (installed as `/usr/local/sbin/courtzon-rollback`)
- `scripts/tests/rollback-release.test.py` — regression tests (8 tests)
- `/var/lib/courtzon/rollback/manifest.json` — deployment-to-image mapping and retention metadata
- `docs/release/OI-05_REMEDIATION_2026-12-16.md` — remediation and drill evidence report
- `docs/release/DEPLOYMENT_GOVERNANCE.md` — image identity and release rules
- `docs/release/OUTSTANDING_ISSUES.md` (OI-05), `docs/release/TECHNICAL_DEBT.md` (TD-08), `docs/release/COURTZON_RELEASE_PROGRESS.md` (status authority)
- `docs/adr/006-deployment-strategy.md` — additive-only migration and rollback-by-image-tag policy
