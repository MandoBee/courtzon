#!/usr/bin/env python3
"""CourtZon OI-05 rollback image retention and restoration helper.

Implements deterministic, immutable pre-deployment image snapshots and a
manifest mapping successful Coolify deployments to exact frontend/backend
image references and digests. Restoration uses the already-built local images
with an explicit Compose override and never rebuilds or guesses image ids.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Callable

PROJECT_DEFAULT = "k10fyzmeoemrg9agnrr90zfk"
STATE_DIR_DEFAULT = Path("/var/lib/courtzon/rollback")
COMPOSE_DIR_DEFAULT = Path("/data/coolify/applications")
HOST_PRUNE_CRON_DEFAULT = Path("/etc/cron.d/docker-image-prune")
DOCKER_BIN = os.environ.get("COURTZON_DOCKER_BIN", "docker")
SCHEMA_VERSION = 1
COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
TAG_RE = re.compile(r"^predeploy-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}$")
IMAGE_ID_RE = re.compile(r"^sha256:[0-9a-f]{64}$")
PROJECT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")

REQUIRED_BACKEND_FILES = [
    "/app/git-commit.txt",
    "/app/build-time.txt",
    "/app/expected-migration.txt",
    "/app/version.txt",
    "/app/scripts/db-tls.sh",
    "/app/scripts/db-tls.js",
    "/app/scripts/migrate.sh",
    "/app/scripts/migrate.js",
    "/app/scripts/load-file-secrets.sh",
    "/app/scripts/startup-db-sync.sh",
    "/app/scripts/migration-guard.sh",
    "/app/scripts/sync-role-permissions.mjs",
    "/app/scripts/role-permission-templates.mjs",
]
REQUIRED_BACKEND_EXECUTABLES = [
    "/app/scripts/db-tls.sh",
    "/app/scripts/migrate.sh",
    "/app/scripts/load-file-secrets.sh",
    "/app/scripts/startup-db-sync.sh",
    "/app/scripts/migration-guard.sh",
]

ROLE_ORDER = ["current", "previous", "previous_2"]


class RollbackError(RuntimeError):
    pass


def docker_capture(args: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [DOCKER_BIN, *args],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )


def docker_check(args: list[str], what: str) -> subprocess.CompletedProcess[str]:
    proc = docker_capture(args)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RollbackError(f"{what} failed (exit {proc.returncode}): {detail[:500]}")
    return proc


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_project(project: str) -> str:
    if not PROJECT_RE.match(project):
        raise RollbackError(f"invalid project identifier: {project!r}")
    return project


def validate_commit(commit: str) -> str:
    if not COMMIT_RE.match(commit):
        raise RollbackError(
            f"mutable or invalid commit/tag identifier rejected: {commit!r}; expected full 40-char lowercase hex SHA"
        )
    return commit


def make_predeploy_tag(finished_at: str, commit: str) -> tuple[str, str]:
    validate_commit(commit)
    m = re.match(
        r"^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})",
        str(finished_at or "").strip(),
    )
    if not m:
        raise RollbackError(f"cannot derive UTC timestamp from deployment time: {finished_at!r}")
    y, mo, d, hh, mm, ss = m.groups()
    stamp = f"{y}{mo}{d}T{hh}{mm}{ss}Z"
    tag = f"predeploy-{stamp}-{commit[:12]}"
    if not TAG_RE.match(tag):
        raise RollbackError(f"generated invalid immutable tag: {tag!r}")
    return tag, f"{y}-{mo}-{d}T{hh}:{mm}:{ss}Z"


def inspect_image(ref: str) -> dict[str, Any] | None:
    proc = docker_capture(
        ["image", "inspect", ref, "--format", "{{.Id}}|{{json .RepoDigests}}|{{.Created}}"]
    )
    if proc.returncode != 0:
        return None
    out = proc.stdout.strip()
    parts = out.split("|", 2)
    if len(parts) != 3:
        raise RollbackError(f"unexpected docker image inspect output for {ref}: {out[:200]}")
    image_id, repo_digests_raw, created = parts
    if not IMAGE_ID_RE.match(image_id):
        raise RollbackError(f"unexpected image id for {ref}: {image_id!r}")
    try:
        repo_digests = json.loads(repo_digests_raw or "[]")
    except json.JSONDecodeError as exc:
        raise RollbackError(f"cannot parse RepoDigests for {ref}: {exc}") from exc
    if not isinstance(repo_digests, list):
        repo_digests = []
    return {"id": image_id, "repo_digests": repo_digests, "created": created}


def run_image_file(ref: str, path: str) -> str:
    proc = docker_check(
        ["run", "--rm", "--network", "none", "--entrypoint", "cat", ref, path],
        f"read {path} from {ref}",
    )
    return proc.stdout.strip()


def run_image_shell(ref: str, script: str, what: str) -> str:
    proc = docker_check(
        ["run", "--rm", "--network", "none", "--entrypoint", "sh", ref, "-c", script],
        what,
    )
    return proc.stdout


def verify_backend_image(ref: str, expected_commit: str) -> dict[str, Any]:
    validate_commit(expected_commit)
    baked = run_image_file(ref, "/app/git-commit.txt")
    if baked != expected_commit:
        raise RollbackError(
            f"backend image {ref} baked commit {baked!r} does not match deployment commit {expected_commit}"
        )
    files = " ".join(REQUIRED_BACKEND_FILES)
    executables = " ".join(REQUIRED_BACKEND_EXECUTABLES)
    script = (
        "set -eu; "
        f'for f in {files}; do test -e "$f" || {{ echo "missing:$f"; exit 1; }}; done; '
        f'for f in {executables}; do test -x "$f" || {{ echo "not-executable:$f"; exit 1; }}; done; '
        "grep -q -- '--confirm-host' /app/scripts/sync-role-permissions.mjs; "
        "grep -q -- '--confirm-db' /app/scripts/sync-role-permissions.mjs; "
        "printf '%s\\n' \"$(cat /app/expected-migration.txt)\" \"$(cat /app/build-time.txt)\" \"$(cat /app/version.txt)\""
    )
    out = run_image_shell(ref, script, f"verify required security/migration files in {ref}")
    lines = [ln.strip() for ln in out.splitlines()]
    if len(lines) < 3 or not all(lines[:3]):
        raise RollbackError(f"backend image {ref} did not report expected migration/build/version metadata")
    expected_migration, build_time, version = lines[0], lines[1], lines[2]
    if not expected_migration or not build_time or not version:
        raise RollbackError(f"backend image {ref} has empty build metadata")
    return {
        "baked_commit": baked,
        "expected_migration": expected_migration,
        "build_time": build_time,
        "version": version,
        "required_files_verified": True,
        "required_files": REQUIRED_BACKEND_FILES,
    }


def verify_frontend_image(ref: str) -> dict[str, Any]:
    script = (
        "set -eu; test -f /usr/share/nginx/html/index.html; "
        "test -d /usr/share/nginx/html/assets; "
        "ls /usr/share/nginx/html/assets/index-*.js >/dev/null 2>&1; "
        "sha256sum /usr/share/nginx/html/index.html | awk '{print $1}'; "
        "ls -1 /usr/share/nginx/html/assets | grep -E '^index-.*\\.(js|css)$' | sort"
    )
    out = run_image_shell(ref, script, f"verify frontend image contents in {ref}")
    lines = [ln.strip() for ln in out.splitlines() if ln.strip()]
    if len(lines) < 2:
        raise RollbackError(f"frontend image {ref} missing index/assets metadata")
    index_hash = lines[0]
    if not re.match(r"^[0-9a-f]{64}$", index_hash):
        raise RollbackError(f"frontend image {ref} invalid index.html hash: {index_hash!r}")
    assets = lines[1:]
    if not any(a.endswith(".js") for a in assets):
        raise RollbackError(f"frontend image {ref} no index JS asset found")
    return {
        "index_html_sha256": index_hash,
        "index_assets": assets,
        "required_files_verified": True,
    }


def create_or_verify_retained_tag(
    source_ref: str, retained_ref: str, expected_id: str
) -> None:
    existing = inspect_image(retained_ref)
    if existing is not None:
        if existing["id"] != expected_id:
            raise RollbackError(
                f"retained tag collision: {retained_ref} exists with image {existing['id']}, expected {expected_id}; refusing overwrite"
            )
        return
    docker_check(["tag", source_ref, retained_ref], f"create retained tag {retained_ref}")
    after = inspect_image(retained_ref)
    if after is None or after["id"] != expected_id:
        got = after["id"] if after else None
        raise RollbackError(
            f"retained tag verification failed for {retained_ref}: id={got!r} expected={expected_id!r}"
        )


def check_host_prune_cron(path: Path = HOST_PRUNE_CRON_DEFAULT) -> dict[str, Any]:
    if not path.exists():
        return {"path": str(path), "present": False, "safe": True, "sha256": None, "reason": "file absent"}
    text = path.read_text(encoding="utf-8", errors="replace")
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    active = [
        ln for ln in text.splitlines()
        if ln.strip() and not ln.lstrip().startswith("#") and "docker" in ln and "prune" in ln
    ]
    unsafe: list[str] = []
    for line in active:
        if re.search(r"docker\s+image\s+prune", line):
            # Reject -a/--all on image prune; -af and -a are both destructive to tagged images.
            if re.search(r"(?:^|\s)-[A-Za-z]*a[A-Za-z]*(?:\s|$)", line) or "--all" in line:
                unsafe.append(line.strip())
    return {
        "path": str(path),
        "present": True,
        "safe": len(unsafe) == 0,
        "unsafe_lines": unsafe,
        "sha256": digest,
        "active_prune_lines": [ln.strip() for ln in active],
    }


def assert_host_prune_safe(path: Path) -> dict[str, Any]:
    info = check_host_prune_cron(path)
    if not info["safe"]:
        raise RollbackError(
            "host Docker prune cron can delete tagged rollback images (-a/--all detected in "
            f"{path}); replace with dangling-only prune (docker image prune -f) before proceeding"
        )
    return info


def psql_query(sql: str) -> str:
    proc = docker_check(
        [
            "exec",
            "coolify-db",
            "psql",
            "-U",
            "coolify",
            "-d",
            "coolify",
            "-F",
            "|",
            "-A",
            "-t",
            "-c",
            sql,
        ],
        "read Coolify metadata",
    )
    return proc.stdout.strip()


def load_coolify_deployments(project: str) -> tuple[int, int, list[dict[str, Any]]]:
    validate_project(project)
    app_id_text = psql_query(f"select id from applications where uuid='{project}';")
    if not app_id_text.isdigit():
        raise RollbackError(f"Coolify application not found for uuid={project}: {app_id_text!r}")
    app_id = int(app_id_text)
    keep_text = psql_query(
        f"select docker_images_to_keep from application_settings where application_id={app_id};"
    )
    if not keep_text.isdigit() or int(keep_text) < 2:
        raise RollbackError(
            f"Coolify docker_images_to_keep must be an integer >=2 for rollback retention; got {keep_text!r}"
        )
    retention_previous = int(keep_text)
    limit = retention_previous + 1
    rows_text = psql_query(
        "select id,deployment_uuid,commit,coalesce(finished_at,updated_at,created_at) "
        "from application_deployment_queues "
        f"where application_id='{app_id}' and status='finished' and commit ~ '^[0-9a-f]{{40}}$' "
        f"order by id desc limit {limit};"
    )
    deployments: list[dict[str, Any]] = []
    for line in rows_text.splitlines():
        if not line.strip():
            continue
        parts = line.split("|")
        if len(parts) != 4:
            raise RollbackError(f"unexpected deployment metadata row: {line!r}")
        dep_id, uuid, commit, finished = parts
        if not dep_id.isdigit():
            raise RollbackError(f"unexpected deployment id: {dep_id!r}")
        validate_commit(commit)
        deployments.append(
            {
                "deployment_id": int(dep_id),
                "deployment_uuid": uuid,
                "commit": commit,
                "finished_at_raw": finished,
            }
        )
    if not deployments:
        raise RollbackError("no finished Coolify deployments found for rollback snapshot")
    return app_id, retention_previous, deployments


def verify_manifest_entry(
    entry: dict[str, Any], project: str, *, verify_images: bool = True
) -> list[str]:
    errors: list[str] = []
    if entry.get("project") != project:
        errors.append(f"entry project mismatch: {entry.get('project')!r} != {project!r}")
    commit = entry.get("commit")
    try:
        validate_commit(str(commit))
    except RollbackError as exc:
        errors.append(str(exc))
    if entry.get("role") not in ROLE_ORDER:
        errors.append(f"invalid role: {entry.get('role')!r}")
    services = entry.get("services") or {}
    for svc in ("frontend", "backend"):
        item = services.get(svc) or {}
        for key in ("source_ref", "retained_ref", "image_id"):
            if not item.get(key):
                errors.append(f"{svc}: missing {key}")
        image_id = item.get("image_id")
        if image_id and not IMAGE_ID_RE.match(str(image_id)):
            errors.append(f"{svc}: invalid image_id {image_id!r}")
        tag = item.get("tag")
        if not tag or not TAG_RE.match(str(tag)):
            errors.append(f"{svc}: invalid immutable tag {tag!r}")
        if not (item.get("repo_digests") or []):
            errors.append(f"{svc}: missing repo digests")
    if not verify_images or errors:
        return errors

    for svc in ("frontend", "backend"):
        item = services[svc]
        retained = inspect_image(item["retained_ref"])
        if retained is None:
            errors.append(f"{svc}: retained image missing: {item['retained_ref']}")
            continue
        if retained["id"] != item["image_id"]:
            errors.append(
                f"{svc}: retained image id mismatch: {retained['id']} != {item['image_id']}"
            )
        for digest in item.get("repo_digests") or []:
            if digest not in (retained.get("repo_digests") or []):
                errors.append(f"{svc}: recorded repo digest missing on image: {digest}")
        source = inspect_image(item["source_ref"])
        if source is not None and source["id"] != item["image_id"]:
            errors.append(
                f"{svc}: source tag moved/collision: {item['source_ref']} -> {source['id']} != {item['image_id']}"
            )
        if svc == "backend":
            try:
                verified = verify_backend_image(item["retained_ref"], commit)
                if verified["baked_commit"] != item.get("baked_commit"):
                    errors.append("backend: baked commit metadata changed")
                if verified["expected_migration"] != item.get("expected_migration"):
                    errors.append("backend: expected migration metadata changed")
            except RollbackError as exc:
                errors.append(str(exc))
        else:
            try:
                verified = verify_frontend_image(item["retained_ref"])
                if verified["index_html_sha256"] != item.get("index_html_sha256"):
                    errors.append("frontend: index.html hash changed")
            except RollbackError as exc:
                errors.append(str(exc))
    return errors


def write_json_atomic(path: Path, payload: dict[str, Any], mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(path.parent, 0o755)
    except OSError:
        pass
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2, sort_keys=True)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def load_manifest(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise RollbackError(f"rollback manifest not found: {path}")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise RollbackError(f"invalid manifest JSON {path}: {exc}") from exc
    if data.get("schema_version") != SCHEMA_VERSION:
        raise RollbackError(f"unsupported manifest schema_version: {data.get('schema_version')!r}")
    if not isinstance(data.get("deployments"), list) or not data["deployments"]:
        raise RollbackError(f"manifest has no deployments: {path}")
    return data


def select_entry(manifest: dict[str, Any], role: str | None, deployment_id: int | None) -> dict[str, Any]:
    deployments = manifest["deployments"]
    if deployment_id is not None:
        for entry in deployments:
            if int(entry.get("deployment_id", -1)) == deployment_id:
                return entry
        raise RollbackError(f"deployment id {deployment_id} not found in manifest")
    wanted = role or "previous"
    for entry in deployments:
        if entry.get("role") == wanted:
            return entry
    raise RollbackError(f"role {wanted!r} not found in manifest")


def generate_override_yaml(entry: dict[str, Any]) -> str:
    frontend = entry["services"]["frontend"]["retained_ref"]
    backend = entry["services"]["backend"]["retained_ref"]
    return (
        "# Generated by scripts/rollback-release.py (OI-05)\n"
        f"# deployment_id: {entry['deployment_id']}\n"
        f"# deployment_uuid: {entry['deployment_uuid']}\n"
        f"# role: {entry['role']}\n"
        f"# commit: {entry['commit']}\n"
        f"# frontend_image_id: {entry['services']['frontend']['image_id']}\n"
        f"# backend_image_id: {entry['services']['backend']['image_id']}\n"
        "services:\n"
        "  frontend:\n"
        f"    image: \"{frontend}\"\n"
        "    pull_policy: never\n"
        "  backend:\n"
        f"    image: \"{backend}\"\n"
        "    pull_policy: never\n"
        "    environment:\n"
        "      COURTZON_SKIP_STARTUP_DB_SYNC: \"1\"\n"
    )


def find_compose_containers(project: str, service: str) -> list[str]:
    proc = docker_check(
        [
            "ps",
            "-q",
            "--filter",
            f"label=com.docker.compose.project={project}",
            "--filter",
            f"label=com.docker.compose.service={service}",
        ],
        f"list {service} containers",
    )
    return [x.strip() for x in proc.stdout.splitlines() if x.strip()]


def inspect_container(cid: str) -> dict[str, Any]:
    proc = docker_check(
        [
            "inspect",
            cid,
            "--format",
            "{{.Id}}|{{.Name}}|{{.Image}}|{{.Config.Image}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}nohealth{{end}}",
        ],
        f"inspect container {cid}",
    )
    parts = proc.stdout.strip().split("|", 5)
    if len(parts) != 6:
        raise RollbackError(f"unexpected container inspect output for {cid}")
    return {
        "container_id": parts[0],
        "name": parts[1].lstrip("/"),
        "image_id": parts[2],
        "config_image": parts[3],
        "status": parts[4],
        "health": parts[5],
    }


def collect_compose_container_states(project: str) -> dict[str, Any]:
    state: dict[str, Any] = {}
    for svc in ("frontend", "backend"):
        ids = find_compose_containers(project, svc)
        state[svc] = [inspect_container(cid) for cid in ids]
    return state


def compose_command(
    project: str, compose_file: Path, override_file: Path | None = None
) -> list[str]:
    cmd = ["compose", "-p", project, "-f", str(compose_file)]
    if override_file is not None:
        cmd += ["-f", str(override_file)]
    return cmd


def run_backend_node_health(cid: str) -> dict[str, Any]:
    js = (
        "const http=require('http');"
        "function get(p){return new Promise((res,rej)=>{"
        "const r=http.get({host:'127.0.0.1',port:3000,path:p,timeout:10000},x=>{let d='';x.on('data',c=>d+=c);x.on('end',()=>res({status:x.statusCode,body:d}));});"
        "r.on('timeout',()=>r.destroy(new Error('timeout')));r.on('error',rej);});}"
        "(async()=>{const live=await get('/health/live');let version=null;"
        "try{version=await get('/health/version')}catch(e){}"
        "console.log(JSON.stringify({live,version}));})().catch(e=>{console.error(String(e));process.exit(1);});"
    )
    proc = docker_check(
        ["exec", cid, "node", "-e", js],
        "check backend health inside restored container",
    )
    try:
        return json.loads(proc.stdout.strip())
    except json.JSONDecodeError as exc:
        raise RollbackError(f"invalid backend health output: {proc.stdout[:300]!r}") from exc


def run_frontend_http_check(cid: str, expected_index_hash: str) -> dict[str, Any]:
    proc = docker_check(
        [
            "exec",
            cid,
            "sh",
            "-c",
            "code=$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1/); "
            "hash=$(sha256sum /usr/share/nginx/html/index.html | awk '{print $1}'); "
            "printf '%s\\n%s\\n' \"$code\" \"$hash\"",
        ],
        "check frontend HTTP inside restored container",
    )
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    if len(lines) < 2:
        raise RollbackError("unexpected frontend health output")
    result = {"http_status": int(lines[0]), "index_html_sha256": lines[1]}
    if result["http_status"] != 200:
        raise RollbackError(f"frontend restored container returned HTTP {result['http_status']}")
    if result["index_html_sha256"] != expected_index_hash:
        raise RollbackError(
            f"frontend index.html hash mismatch after restore: {result['index_html_sha256']} != {expected_index_hash}"
        )
    return result


def cmd_sync(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    state_dir = Path(args.state_dir)
    manifest_path = Path(args.manifest) if args.manifest else state_dir / "manifest.json"
    host_guard = assert_host_prune_safe(Path(args.host_prune_cron))
    app_id, retention_previous, deployments = load_coolify_deployments(project)
    if len(deployments) < retention_previous + 1:
        raise RollbackError(
            f"expected at least {retention_previous + 1} finished deployments for retention window; found {len(deployments)}"
        )
    entries: list[dict[str, Any]] = []
    for idx, dep in enumerate(deployments[: retention_previous + 1]):
        role = ROLE_ORDER[idx]
        commit = validate_commit(dep["commit"])
        tag, finished_iso = make_predeploy_tag(dep["finished_at_raw"], commit)
        frontend_source = f"{project}_frontend:{commit}"
        backend_source = f"{project}_backend:{commit}"
        frontend_meta = inspect_image(frontend_source)
        if frontend_meta is None:
            raise RollbackError(f"required source image missing: {frontend_source}")
        backend_meta = inspect_image(backend_source)
        if backend_meta is None:
            raise RollbackError(f"required source image missing: {backend_source}")
        frontend_verified = verify_frontend_image(frontend_source)
        backend_verified = verify_backend_image(backend_source, commit)
        frontend_retained = f"{project}_frontend:{tag}"
        backend_retained = f"{project}_backend:{tag}"
        create_or_verify_retained_tag(frontend_source, frontend_retained, frontend_meta["id"])
        create_or_verify_retained_tag(backend_source, backend_retained, backend_meta["id"])
        entries.append(
            {
                "project": project,
                "role": role,
                "deployment_id": dep["deployment_id"],
                "deployment_uuid": dep["deployment_uuid"],
                "commit": commit,
                "finished_at": finished_iso,
                "finished_at_raw": dep["finished_at_raw"],
                "services": {
                    "frontend": {
                        "source_ref": frontend_source,
                        "retained_ref": frontend_retained,
                        "tag": tag,
                        "image_id": frontend_meta["id"],
                        "repo_digests": frontend_meta["repo_digests"],
                        "created": frontend_meta["created"],
                        **frontend_verified,
                    },
                    "backend": {
                        "source_ref": backend_source,
                        "retained_ref": backend_retained,
                        "tag": tag,
                        "image_id": backend_meta["id"],
                        "repo_digests": backend_meta["repo_digests"],
                        "created": backend_meta["created"],
                        **backend_verified,
                    },
                },
            }
        )
    manifest = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "project": project,
        "coolify_application_id": app_id,
        "retention": {
            "previous_deployments_retained": retention_previous,
            "total_retained_deployments": retention_previous + 1,
            "window": f"current deployment + {retention_previous} previous successful deployments",
            "basis": [
                f"application_settings.docker_images_to_keep={retention_previous} (Coolify built-in application image cleanup)",
                "docs/release/DEPLOYMENT_GOVERNANCE.md section 2: Retain the last two pre-deploy snapshots",
            ],
            "host_prune_guard": host_guard,
            "restore_note": "Restoration uses retained immutable tags and never rebuilds previous releases; DB is not rolled back (additive-only migrations).",
        },
        "deployments": entries,
    }
    changed = True
    if manifest_path.exists():
        try:
            existing = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(existing, dict):
                a = {k: v for k, v in existing.items() if k != "generated_at"}
                b = {k: v for k, v in manifest.items() if k != "generated_at"}
                if a == b:
                    manifest = existing
                    changed = False
        except (json.JSONDecodeError, OSError):
            changed = True
    if changed:
        write_json_atomic(manifest_path, manifest)
    if (not args.quiet) or changed:
        payload = {
            "changed": changed,
            "manifest": str(manifest_path),
            "project": project,
            "deployments": [
                {
                    "deployment_id": e["deployment_id"],
                    "commit": e["commit"],
                    "role": e["role"],
                    "frontend": e["services"]["frontend"]["retained_ref"],
                    "backend": e["services"]["backend"]["retained_ref"],
                    "frontend_image_id": e["services"]["frontend"]["image_id"],
                    "backend_image_id": e["services"]["backend"]["image_id"],
                }
                for e in entries
            ],
        }
        if args.quiet:
            print(json.dumps(payload, sort_keys=True))
        else:
            print(json.dumps(payload, indent=2, sort_keys=True))
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    manifest_path = Path(args.manifest) if args.manifest else Path(args.state_dir) / "manifest.json"
    host_guard = assert_host_prune_safe(Path(args.host_prune_cron))
    manifest = load_manifest(manifest_path)
    if manifest.get("project") != project:
        raise RollbackError(f"manifest project {manifest.get('project')!r} != {project!r}")
    deployments = manifest["deployments"]
    if args.deployment_id is not None or args.role:
        selected = [select_entry(manifest, args.role, args.deployment_id)]
    else:
        selected = deployments
    results: list[dict[str, Any]] = []
    any_error = False
    for entry in selected:
        errors = verify_manifest_entry(entry, project, verify_images=True)
        results.append(
            {
                "deployment_id": entry.get("deployment_id"),
                "deployment_uuid": entry.get("deployment_uuid"),
                "commit": entry.get("commit"),
                "role": entry.get("role"),
                "verified": len(errors) == 0,
                "errors": errors,
            }
        )
        any_error = any_error or bool(errors)
    payload = {
        "manifest": str(manifest_path),
        "project": project,
        "checked_at": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "host_prune_guard": host_guard,
        "results": results,
        "verdict": "FAIL" if any_error else "PASS",
    }
    print(json.dumps(payload, indent=2, sort_keys=True))
    return 1 if any_error else 0


def cmd_select(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    manifest_path = Path(args.manifest) if args.manifest else Path(args.state_dir) / "manifest.json"
    manifest = load_manifest(manifest_path)
    if manifest.get("project") != project:
        raise RollbackError(f"manifest project {manifest.get('project')!r} != {project!r}")
    entry = select_entry(manifest, args.role, args.deployment_id)
    errors = verify_manifest_entry(entry, project, verify_images=True)
    if errors:
        raise RollbackError("; ".join(errors))
    print(json.dumps(entry, indent=2, sort_keys=True))
    return 0


def cmd_render_restore(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    manifest_path = Path(args.manifest) if args.manifest else Path(args.state_dir) / "manifest.json"
    manifest = load_manifest(manifest_path)
    if manifest.get("project") != project:
        raise RollbackError(f"manifest project {manifest.get('project')!r} != {project!r}")
    entry = select_entry(manifest, args.role, args.deployment_id)
    errors = verify_manifest_entry(entry, project, verify_images=True)
    if errors:
        raise RollbackError("; ".join(errors))
    out_path = Path(args.output) if args.output else Path(args.state_dir) / f"restore-{entry['role']}.override.yml"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    content = generate_override_yaml(entry)
    out_path.write_text(content, encoding="utf-8")
    print(
        json.dumps(
            {
                "override_file": str(out_path),
                "sha256": hashlib.sha256(content.encode("utf-8")).hexdigest(),
                "deployment_id": entry["deployment_id"],
                "role": entry["role"],
                "commit": entry["commit"],
                "frontend_image": entry["services"]["frontend"]["retained_ref"],
                "backend_image": entry["services"]["backend"]["retained_ref"],
            },
            indent=2,
            sort_keys=True,
        )
    )
    return 0


def cmd_restore(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    compose_project = validate_project(args.compose_project or project)
    state_dir = Path(args.state_dir)
    manifest_path = Path(args.manifest) if args.manifest else state_dir / "manifest.json"
    host_guard = assert_host_prune_safe(Path(args.host_prune_cron))
    manifest = load_manifest(manifest_path)
    if manifest.get("project") != project:
        raise RollbackError(f"manifest project {manifest.get('project')!r} != {project!r}")
    entry = select_entry(manifest, args.role, args.deployment_id)
    errors = verify_manifest_entry(entry, project, verify_images=True)
    if errors:
        raise RollbackError("; ".join(errors))
    compose_file = Path(args.compose_file) if args.compose_file else COMPOSE_DIR_DEFAULT / project / "docker-compose.yaml"
    if not compose_file.exists():
        raise RollbackError(f"compose file not found: {compose_file}")
    override_file = (
        Path(args.override_file)
        if args.override_file
        else state_dir / f"restore-{entry['role']}.override.yml"
    )
    override_file.parent.mkdir(parents=True, exist_ok=True)
    override_content = generate_override_yaml(entry)
    override_file.write_text(override_content, encoding="utf-8")
    compose_hash_before = sha256_file(compose_file)
    override_hash = hashlib.sha256(override_content.encode("utf-8")).hexdigest()

    # Validate merged compose config without creating or starting anything.
    config_images_proc = docker_capture(
        [*compose_command(compose_project, compose_file, override_file), "config", "--images"]
    )
    if config_images_proc.returncode != 0:
        raise RollbackError(
            "docker compose config validation failed: "
            + (config_images_proc.stderr or config_images_proc.stdout)[:500]
        )
    configured_images = [ln.strip().strip('"') for ln in config_images_proc.stdout.splitlines() if ln.strip()]
    for svc in ("frontend", "backend"):
        expected_ref = entry["services"][svc]["retained_ref"]
        if expected_ref not in configured_images:
            raise RollbackError(
                f"compose validation did not resolve {svc} to expected immutable image {expected_ref}; resolved={configured_images}"
            )

    before_state = collect_compose_container_states(compose_project)
    plan = {
        "project": project,
        "compose_project": compose_project,
        "role": entry["role"],
        "deployment_id": entry["deployment_id"],
        "deployment_uuid": entry["deployment_uuid"],
        "commit": entry["commit"],
        "compose_file": str(compose_file),
        "compose_sha256": compose_hash_before,
        "override_file": str(override_file),
        "override_sha256": override_hash,
        "target_images": {
            svc: {
                "ref": entry["services"][svc]["retained_ref"],
                "image_id": entry["services"][svc]["image_id"],
            }
            for svc in ("frontend", "backend")
        },
        "compose_config_images": configured_images,
        "containers_before": before_state,
        "apply_requested": bool(args.apply),
    }
    if not args.apply:
        print(json.dumps({**plan, "apply": False, "note": "dry-run; pass --apply to recreate frontend/backend"}, indent=2, sort_keys=True))
        return 0

    evidence: dict[str, Any] = {
        "schema_version": 1,
        "operation": "restore",
        "started_at": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "host_prune_guard": host_guard,
        **plan,
        "result": "FAIL",
        "checks": {},
    }
    evidence_dir = Path(args.evidence_dir) if args.evidence_dir else state_dir / "evidence"
    evidence_dir.mkdir(parents=True, exist_ok=True)
    try:
        up_cmd = [
            *compose_command(compose_project, compose_file, override_file),
            "up",
            "-d",
            "--no-deps",
            "--no-build",
            "--force-recreate",
            "frontend",
            "backend",
        ]
        started = time.time()
        up = docker_capture(up_cmd)
        evidence["compose_up"] = {
            "exit_code": up.returncode,
            "output": (up.stdout + ("\n" + up.stderr if up.stderr else "")).strip()[:4000],
        }
        if up.returncode != 0:
            raise RollbackError(f"rollback compose up failed (exit {up.returncode}): {up.stderr[:500]}")
        deadline = time.time() + args.wait_seconds
        target_containers: dict[str, dict[str, Any]] = {}
        while True:
            states = collect_compose_container_states(compose_project)
            ready = True
            for svc in ("frontend", "backend"):
                svc_states = states.get(svc) or []
                if len(svc_states) != 1:
                    ready = False
                    break
                st = svc_states[0]
                if st["status"] != "running" or st["health"] not in ("healthy",):
                    ready = False
                    break
                target_containers[svc] = st
            if ready:
                break
            if time.time() >= deadline:
                raise RollbackError(
                    f"timed out after {args.wait_seconds}s waiting for restored containers healthy; states={states}"
                )
            time.sleep(2)
        evidence["containers_after"] = collect_compose_container_states(compose_project)
        # Verify actual running identities, not just compose config.
        for svc in ("frontend", "backend"):
            st = target_containers[svc]
            expected_id = entry["services"][svc]["image_id"]
            expected_ref = entry["services"][svc]["retained_ref"]
            if st["image_id"] != expected_id:
                raise RollbackError(
                    f"restored {svc} container image id mismatch: {st['image_id']} != {expected_id}"
                )
            if st["config_image"] != expected_ref:
                raise RollbackError(
                    f"restored {svc} container config image mismatch: {st['config_image']} != {expected_ref}"
                )
        backend_cid = target_containers["backend"]["container_id"]
        frontend_cid = target_containers["frontend"]["container_id"]
        baked_commit = docker_check(
            ["exec", backend_cid, "cat", "/app/git-commit.txt"],
            "read restored backend git-commit.txt",
        ).stdout.strip()
        if baked_commit != entry["commit"]:
            raise RollbackError(
                f"restored backend baked commit {baked_commit!r} != expected {entry['commit']}"
            )
        backend_health = run_backend_node_health(backend_cid)
        live_status = (backend_health.get("live") or {}).get("status")
        if live_status != 200:
            raise RollbackError(f"restored backend /health/live HTTP {live_status}")
        live_body = json.loads((backend_health.get("live") or {}).get("body") or "{}")
        if live_body.get("status") != "ok":
            raise RollbackError(f"restored backend /health/live not ok: {live_body}")
        version_check: dict[str, Any] = {"present": False}
        version_resp = backend_health.get("version") or {}
        if version_resp.get("status") == 200:
            try:
                version_body = json.loads(version_resp.get("body") or "{}")
            except json.JSONDecodeError:
                version_body = {}
            version_check = {"present": True, "body": version_body}
            if version_body.get("gitCommit") and version_body.get("gitCommit") != entry["commit"]:
                raise RollbackError(
                    f"restored backend /health/version gitCommit {version_body.get('gitCommit')!r} != expected {entry['commit']}"
                )
        elif version_resp.get("status") == 404:
            version_check = {"present": False, "status": 404, "note": "diagnostic/no-DB drill mode"}
        else:
            raise RollbackError(f"unexpected /health/version status: {version_resp.get('status')}")
        frontend_health = run_frontend_http_check(
            frontend_cid, entry["services"]["frontend"]["index_html_sha256"]
        )
        evidence["checks"] = {
            "frontend_image_id_matches_manifest": True,
            "backend_image_id_matches_manifest": True,
            "frontend_config_image_matches_manifest": True,
            "backend_config_image_matches_manifest": True,
            "backend_baked_commit_matches": True,
            "backend_baked_commit": baked_commit,
            "backend_health_live": {"http_status": live_status, "body": live_body},
            "backend_health_version": version_check,
            "frontend_health": frontend_health,
            "no_rebuild": True,
        }
        evidence["elapsed_seconds"] = round(time.time() - started, 2)
        evidence["result"] = "PASS"
        evidence["finished_at"] = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        ts = _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        out_file = evidence_dir / f"restore-{ts}-{entry['role']}-{entry['deployment_id']}.json"
        write_json_atomic(out_file, evidence)
        write_json_atomic(evidence_dir / "last-restore.json", evidence)
        print(json.dumps({"evidence_file": str(out_file), "result": "PASS", "summary": evidence}, indent=2, sort_keys=True))
        return 0
    except Exception as exc:
        evidence["finished_at"] = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        evidence["error"] = str(exc)
        evidence["result"] = "FAIL"
        ts = _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        out_file = evidence_dir / f"restore-{ts}-{entry['role']}-{entry['deployment_id']}.json"
        try:
            write_json_atomic(out_file, evidence)
        finally:
            raise RollbackError(str(exc)) from exc


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="CourtZon OI-05 immutable rollback image helper")
    p.add_argument("--project", default=PROJECT_DEFAULT)
    p.add_argument("--state-dir", default=str(STATE_DIR_DEFAULT))
    p.add_argument("--manifest", default=None)
    p.add_argument("--host-prune-cron", default=str(HOST_PRUNE_CRON_DEFAULT))
    sub = p.add_subparsers(dest="command", required=True)

    s_sync = sub.add_parser("sync", help="Snapshot latest Coolify deployments and retain immutable dated tags")
    s_sync.add_argument("--quiet", action="store_true")
    s_sync.set_defaults(func=cmd_sync)

    s_verify = sub.add_parser("verify", help="Verify manifest entries, immutable tags, digests and image compatibility")
    s_verify.add_argument("--role", choices=ROLE_ORDER)
    s_verify.add_argument("--deployment-id", type=int)
    s_verify.set_defaults(func=cmd_verify)

    s_select = sub.add_parser("select", help="Select and verify a retained deployment image pair")
    s_select.add_argument("--role", choices=ROLE_ORDER, default="previous")
    s_select.add_argument("--deployment-id", type=int)
    s_select.set_defaults(func=cmd_select)

    s_render = sub.add_parser("render-restore", help="Render Compose override for the selected retained image pair")
    s_render.add_argument("--role", choices=ROLE_ORDER, default="previous")
    s_render.add_argument("--deployment-id", type=int)
    s_render.add_argument("--output")
    s_render.set_defaults(func=cmd_render_restore)

    s_restore = sub.add_parser("restore", help="Restore frontend/backend from retained immutable images (never rebuilds)")
    s_restore.add_argument("--role", choices=ROLE_ORDER, default="previous")
    s_restore.add_argument("--deployment-id", type=int)
    s_restore.add_argument("--compose-file")
    s_restore.add_argument("--compose-project")
    s_restore.add_argument("--override-file")
    s_restore.add_argument("--evidence-dir")
    s_restore.add_argument("--apply", action="store_true")
    s_restore.add_argument("--wait-seconds", type=int, default=180)
    s_restore.set_defaults(func=cmd_restore)
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.func(args))
    except RollbackError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
