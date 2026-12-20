#!/usr/bin/env python3
"""CourtZon OI-05 rollback image retention and restoration helper.

Implements deterministic, immutable pre-deployment image snapshots and a
manifest mapping successful Coolify deployments to exact frontend/backend
image references and digests. Restoration uses the already-built local images
with an explicit Compose override and never rebuilds or guesses image ids.
"""

from __future__ import annotations

import argparse
import contextlib
import copy
import datetime as _dt
import hashlib
import importlib.util
import json
import os
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import time
import types
from pathlib import Path
from typing import Any

try:  # POSIX Production host; tests run in isolated Linux container.
    import fcntl
except ImportError:  # pragma: no cover - Windows developer hosts only
    fcntl = None  # type: ignore[assignment]

try:  # Windows fallback for local development; Production uses fcntl.
    import msvcrt
except ImportError:  # pragma: no cover - POSIX Production host
    msvcrt = None  # type: ignore[assignment]

PROJECT_DEFAULT = "k10fyzmeoemrg9agnrr90zfk"
STATE_DIR_DEFAULT = Path("/var/lib/courtzon/rollback")
COMPOSE_DIR_DEFAULT = Path("/data/coolify/applications")
HOST_PRUNE_CRON_DEFAULT = Path("/etc/cron.d/docker-image-prune")
DOCKER_BIN = "/usr/bin/docker"
DOCKER_CLI_ENV = {
    "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
}
DOCKER_COMMAND_TIMEOUT_SECONDS = 60
DOCKER_VERIFY_TIMEOUT_SECONDS = 30
DOCKER_VERIFY_USER = "65534:65534"
DOCKER_VERIFY_PIDS_LIMIT = "64"
DOCKER_VERIFY_MEMORY = "256m"
DOCKER_VERIFY_CPUS = "1"
DOCKER_VERIFY_TMPFS = "/tmp:rw,noexec,nosuid,nodev,size=16m"
DOCKER_VERIFY_COMMON_ARGS = (
    "--rm",
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--user",
    DOCKER_VERIFY_USER,
    "--pids-limit",
    DOCKER_VERIFY_PIDS_LIMIT,
    "--memory",
    DOCKER_VERIFY_MEMORY,
    "--cpus",
    DOCKER_VERIFY_CPUS,
    "--tmpfs",
    DOCKER_VERIFY_TMPFS,
    "--env",
    "HOME=/tmp",
)
SCHEMA_VERSION = 2
LEGACY_SCHEMA_VERSION = 1
SUPPORTED_SCHEMA_VERSIONS = {LEGACY_SCHEMA_VERSION, SCHEMA_VERSION}
MANIFEST_READ_ONLY_SCHEMAS = frozenset({LEGACY_SCHEMA_VERSION})
MANIFEST_WRITABLE_SCHEMAS = frozenset({SCHEMA_VERSION})
STATUS_SCHEMA_VERSION = 2
SUPPORTED_DESTINATION_TYPES = {
    "App\\Models\\StandaloneDocker",
    "StandaloneDocker",
}
COMMIT_RE = re.compile(r"^[0-9a-f]{40}$")
TAG_RE = re.compile(r"^predeploy-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}$")
IMAGE_ID_RE = re.compile(r"^sha256:[0-9a-f]{64}$")
PROJECT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
DEPLOYMENT_UUID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
ISO_UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
DOCKER_CREATED_RE = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:Z|\+00:00)$"
)
IMAGE_REF_RE = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9_.-]*_(?:frontend|backend):"
    r"(?:[0-9a-f]{40}|predeploy-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12})$"
)
EXPECTED_CLEANUP_FREQUENCY = "0 0 * * *"
ROLLBACK_ROLE_ORDER = ("current", "previous", "previous_2")
ROLE_ORDER = list(ROLLBACK_ROLE_ORDER)
ROLLBACK_PREVIOUS_DEPLOYMENTS = 2
ROLLBACK_TOTAL_DEPLOYMENTS = len(ROLLBACK_ROLE_ORDER)
ROLLBACK_SERVICES = ("frontend", "backend")
ROLLBACK_TAGS_PER_DEPLOYMENT_PER_SERVICE = 2
REQUIRED_COOLIFY_NON_CURRENT_TAGS = (
    ROLLBACK_TAGS_PER_DEPLOYMENT_PER_SERVICE * ROLLBACK_TOTAL_DEPLOYMENTS - 1
)
ROLLBACK_HISTORY_LIMIT = 200
STATUS_MAX_AGE_SECONDS = 300
STATUS_FUTURE_SKEW_SECONDS = 60
LOCK_TIMEOUT_SECONDS = 30.0
LOCK_POLL_SECONDS = 0.2
LOCK_FILE_NAME = ".courtzon-rollback.lock"
STATUS_HEALTHY = "HEALTHY"
STATUS_DEGRADED_CONFIG_MISMATCH = "DEGRADED_CONFIG_MISMATCH"
STATUS_DEGRADED_MISSING_IMAGES = "DEGRADED_MISSING_IMAGES"
STATUS_DEGRADED_METADATA_UNAVAILABLE = "DEGRADED_METADATA_UNAVAILABLE"
STATUS_DEGRADED_HOST_PRUNE_UNSAFE = "DEGRADED_HOST_PRUNE_UNSAFE"
STATUS_SYNC_FAILED = "SYNC_FAILED"
STATUS_MANIFEST_INVALID = "MANIFEST_INVALID"
STATUS_PRIORITY = (
    STATUS_MANIFEST_INVALID,
    STATUS_DEGRADED_HOST_PRUNE_UNSAFE,
    STATUS_DEGRADED_METADATA_UNAVAILABLE,
    STATUS_DEGRADED_CONFIG_MISMATCH,
    STATUS_DEGRADED_MISSING_IMAGES,
    STATUS_SYNC_FAILED,
)
EXIT_HEALTHY = 0
EXIT_DEGRADED_PERSISTED = 1
EXIT_INVALID_OR_UNEXPECTED = 2
EXIT_STATUS_PERSIST_FAILURE = 3

# Gate 3C Stage 2: repository-only cleanup-quiescence orchestration contract.
# No real host/Coolify/Docker/cron/process adapter is implemented or enabled
# here. Default adapters are unavailable and fail closed.
QUIESCENCE_STATE_SCHEMA_VERSION = 1
QUIESCENCE_EVIDENCE_SCHEMA_VERSION = 1
QUIESCENCE_STATE_IDLE = "IDLE"
QUIESCENCE_STATE_ACQUIRING = "ACQUIRING"
QUIESCENCE_STATE_DRAINING = "DRAINING"
QUIESCENCE_STATE_VERIFYING = "VERIFYING"
QUIESCENCE_STATE_HELD = "HELD"
QUIESCENCE_STATE_RELEASING = "RELEASING"
QUIESCENCE_STATE_RECOVERY_REQUIRED = "RECOVERY_REQUIRED"
QUIESCENCE_STATE_FAILED = "FAILED"
QUIESCENCE_STATES = (
    QUIESCENCE_STATE_IDLE,
    QUIESCENCE_STATE_ACQUIRING,
    QUIESCENCE_STATE_DRAINING,
    QUIESCENCE_STATE_VERIFYING,
    QUIESCENCE_STATE_HELD,
    QUIESCENCE_STATE_RELEASING,
    QUIESCENCE_STATE_RECOVERY_REQUIRED,
    QUIESCENCE_STATE_FAILED,
)
QUIESCENCE_LEGAL_TRANSITIONS = {
    QUIESCENCE_STATE_IDLE: {QUIESCENCE_STATE_ACQUIRING},
    QUIESCENCE_STATE_ACQUIRING: {
        QUIESCENCE_STATE_DRAINING,
        QUIESCENCE_STATE_FAILED,
        QUIESCENCE_STATE_RECOVERY_REQUIRED,
    },
    QUIESCENCE_STATE_DRAINING: {
        QUIESCENCE_STATE_VERIFYING,
        QUIESCENCE_STATE_FAILED,
        QUIESCENCE_STATE_RECOVERY_REQUIRED,
    },
    QUIESCENCE_STATE_VERIFYING: {
        QUIESCENCE_STATE_HELD,
        QUIESCENCE_STATE_FAILED,
        QUIESCENCE_STATE_RECOVERY_REQUIRED,
    },
    QUIESCENCE_STATE_HELD: {
        QUIESCENCE_STATE_RELEASING,
        QUIESCENCE_STATE_RECOVERY_REQUIRED,
    },
    QUIESCENCE_STATE_RELEASING: {
        QUIESCENCE_STATE_IDLE,
        QUIESCENCE_STATE_RECOVERY_REQUIRED,
    },
    QUIESCENCE_STATE_RECOVERY_REQUIRED: {
        QUIESCENCE_STATE_RELEASING,
    },
    QUIESCENCE_STATE_FAILED: {
        QUIESCENCE_STATE_RELEASING,
        QUIESCENCE_STATE_RECOVERY_REQUIRED,
    },
}
QUIESCENCE_LEASE_SECONDS = 300.0
QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS = 300.0
QUIESCENCE_FUTURE_SKEW_SECONDS = 60.0
QUIESCENCE_RECOVERY_CONFIRMATION = "EXPLICIT_QUIESCENCE_RECOVERY_CONFIRMED"
QUIESCENCE_ACQUISITION_ID_RE = re.compile(r"^acq-[0-9a-f]{32}$")
QUIESCENCE_STATE_DIR_NAME = "quiescence"
QUIESCENCE_LOCK_FILE_NAME = "owner.lock"
QUIESCENCE_STATE_FILE_NAME = "state.json"
QUIESCENCE_EVIDENCE_DIR_NAME = "evidence"
QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES = (
    "/etc/cron.d/courtzon-rollback-sync",
    "/etc/cron.d/docker-image-prune",
    "/etc/cron.d/docker-builder-prune",
)
QUIESCENCE_SAFE_TOKEN_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,254}$")
QUIESCENCE_SAFE_PATH_RE = re.compile(r"^/[A-Za-z0-9._/@:+-]{1,511}$")
QUIESCENCE_EVIDENCE_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
QUIESCENCE_RECOVERY_OPERATOR_IDENTITY = "operator:rollback-helper-explicit-recovery"
# Gate 3E Canonical Package Architecture: one Python source artifact is both
# the CLI helper and the imported rollback library. The installed helper and
# library copies must be byte-identical, and the fixed root-owned package
# manifest is the single authoritative artifact-identity metadata source.
# There is no CLI flag, environment variable, paths argument, adapter selector,
# or fallback to a legacy package in Production.
QUIESCENCE_PACKAGE_FORMAT = "courtzon-quiescence-package"
QUIESCENCE_PACKAGE_FORMAT_VERSION = 1
QUIESCENCE_PACKAGE_VERSION = "3e-canonical-1"
QUIESCENCE_ADAPTER_CONTRACT_VERSION = 2
QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES = ("4.7.12",)
QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES = 16 * 1024 * 1024
PRODUCTION_QUIESCENCE_HELPER_PATH = Path("/usr/local/sbin/courtzon-rollback")
PRODUCTION_QUIESCENCE_ADAPTER_PATH = Path("/usr/local/sbin/courtzon-quiescence")
PRODUCTION_QUIESCENCE_LIBRARY_PATH = Path("/usr/local/lib/courtzon-quiescence/rollback-release.py")
PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH = Path("/usr/local/lib/courtzon-quiescence/package-manifest.json")
PRODUCTION_QUIESCENCE_STATE_DIR = Path("/var/lib/courtzon/rollback/quiescence")
PRODUCTION_ROLLBACK_MANIFEST_PATH = Path("/var/lib/courtzon/rollback/manifest.json")
_ROLLBACK_MANIFEST_WRITE_PATHS: set[str] = set()
QUIESCENCE_CONTROL_ADAPTER_REQUIRED_METHODS = (
    "ensure_available",
    "host_identity",
    "prevent_new_cleanup_admission",
    "verify_control_plane_stopped",
    "verify_host_cleanup_gates",
    "inspect_cleanup_processes",
    "drain_admitted_cleanup",
    "verify_docker_operations_complete",
    "verify_no_unaccounted_cleanup_actors",
    "compensate_partial_acquisition",
    "release_cleanup_gates",
    "preflight_target",
)
QUIESCENCE_VERIFIER_REQUIRED_METHODS = (
    "ensure_available",
    "verify_quiescence",
    "verify_post_rollback",
    "verify_release_complete",
)
TARGET_DESCRIPTOR_CONTRACT_VERSION = 2
TARGET_DESCRIPTOR_ROLES = ("current", "previous", "previous_2")
# Gate 3E Phase 2 remediation (F-P2-03): fixed expected cleanup-gate-set identity.
# This SHA-256 is the canonical digest of the adapter's fixed EXPECTED_GATES
# metadata (paths, content hashes, sizes, modes, owners, mtimes). It is enforced
# independently by both the helper descriptor validator and the repository
# adapter descriptor validation; custom/partial/extra gate sets are rejected.
QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256 = (
    "98beeacec513bf510644cddcf4ba7ecec8c68af4654f068a09ce8918a2facce4"
)
# Explicit trust statement: target descriptor "evidence_hash" / state
# "state_integrity_hash" / evidence "evidence_hash" are unkeyed SHA-256
# integrity digests, not cryptographic signatures or HMACs. They detect
# corruption and inconsistent field substitution. Provenance/authenticity rely
# on the verified root-owned fixed adapter artifact loaded through the hardened
# loader, trusted adapter preflight, and manager binding to acquisition/host.
QUIESCENCE_TARGET_DESCRIPTOR_TRUST_MODEL = (
    "unkeyed_integrity_digest_with_root_owned_fixed_adapter_preflight_provenance"
)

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

class RollbackError(RuntimeError):
    code = "unexpected_error"

    def __init__(self, message: str, *, code: str | None = None, details: list[dict[str, Any]] | None = None):
        super().__init__(message)
        if code is not None:
            self.code = code
        self.details = details or []


class ConfigMismatchError(RollbackError):
    code = "config_mismatch"


class MetadataUnavailableError(RollbackError):
    code = "metadata_unavailable"


class MissingImageError(RollbackError):
    code = "missing_image"


class HostPruneUnsafeError(RollbackError):
    code = "host_prune_unsafe"


class ManifestInvalidError(RollbackError):
    code = "manifest_invalid"


class LockTimeoutError(RollbackError):
    code = "helper_lock_timeout"


class StatusPersistenceError(RollbackError):
    code = "status_persistence_failure"


class LegacyPhase0RestrictionError(RollbackError):
    code = "legacy_phase0_mutation_blocked"


def enforce_phase0_legacy_destructive_restriction(command: str) -> None:
    """Gate 3E Phase 0 default-unavailable fail-closed guard.

    Legacy mutating commands have no approved authorization mechanism in this
    phase. This function intentionally always raises: there is no CLI flag,
    environment variable, boolean flag, or caller-supplied state/JSON bypass.
    Isolated unit tests may patch this function only to exercise historical
    internal behavior; the Production helper must fail closed.
    """
    raise LegacyPhase0RestrictionError(
        f"legacy destructive command {command!r} is blocked in Gate 3E Phase 0: "
        "no approved quiescence-aware mutation authorization is available"
    )


class QuiescenceError(RollbackError):
    code = "quiescence_error"


class QuiescenceAdapterUnavailableError(QuiescenceError):
    code = "quiescence_adapter_unavailable"


class QuiescenceConfigError(QuiescenceError):
    code = "quiescence_config_invalid"


class QuiescenceTransitionError(QuiescenceError):
    code = "quiescence_illegal_transition"


class QuiescencePersistenceError(QuiescenceError):
    code = "quiescence_persistence_failure"


class QuiescenceStateCorruptError(QuiescenceError):
    code = "quiescence_state_corrupt"


class QuiescenceLockTimeoutError(QuiescenceError):
    code = "quiescence_lock_timeout"


class QuiescenceOwnershipError(QuiescenceError):
    code = "quiescence_ownership_invalid"


class QuiescenceNotHeldError(QuiescenceError):
    code = "quiescence_not_held"


class QuiescenceEvidenceError(QuiescenceError):
    code = "quiescence_evidence_invalid"


class QuiescenceStateStaleError(QuiescenceError):
    code = "quiescence_state_stale"


class QuiescenceReleaseError(QuiescenceError):
    code = "quiescence_release_failed"


class QuiescenceRecoveryError(QuiescenceError):
    code = "quiescence_recovery_invalid"


STATUS_REFRESH_RESULT_HEALTHY = "HEALTHY"
STATUS_REFRESH_RESULT_DEGRADED = "DEGRADED"
STATUS_REFRESH_RESULT_INVALID = "INVALID"
STATUS_REFRESH_RESULT_PERSISTENCE_FAILURE = "PERSISTENCE_FAILURE"


def docker_capture(
    args: list[str], *, timeout: int = DOCKER_COMMAND_TIMEOUT_SECONDS
) -> subprocess.CompletedProcess[str]:
    cmd = [DOCKER_BIN, *args]
    try:
        return subprocess.run(
            cmd,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=timeout,
            env=dict(DOCKER_CLI_ENV),
        )
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(
            cmd,
            124,
            "",
            f"docker command timed out after {timeout}s",
        )


def docker_check(
    args: list[str],
    what: str,
    *,
    timeout: int = DOCKER_COMMAND_TIMEOUT_SECONDS,
) -> subprocess.CompletedProcess[str]:
    proc = docker_capture(args, timeout=timeout)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RollbackError(f"{what} failed (exit {proc.returncode}): {detail[:500]}")
    return proc


def helper_lock_path(lock_dir: Path) -> Path:
    return lock_dir / LOCK_FILE_NAME


@contextlib.contextmanager
def helper_lock(
    lock_dir: Path,
    *,
    timeout: float = LOCK_TIMEOUT_SECONDS,
    poll: float = LOCK_POLL_SECONDS,
):
    """Exclusive inter-process lock for helper writers.

    This serializes helper processes only; it cannot serialize Coolify's own
    cleanup process. Residual Coolify cleanup races must be handled by
    revalidation and are documented as a limitation.
    """
    lock_dir = Path(lock_dir)
    lock_dir.mkdir(parents=True, exist_ok=True)
    lock_path = helper_lock_path(lock_dir)
    if lock_path.is_symlink():
        raise RollbackError(f"refusing symlink lock file: {lock_path}")
    fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR, 0o600)
    locked = False
    try:
        try:
            os.chmod(lock_path, 0o600)
        except OSError:
            pass
        deadline = time.monotonic() + max(0.0, timeout)
        while True:
            try:
                if fcntl is not None:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                elif msvcrt is not None:  # pragma: no cover - local Windows only
                    os.lseek(fd, 0, os.SEEK_SET)
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                else:  # pragma: no cover - no supported locking primitive
                    raise LockTimeoutError("no supported inter-process locking primitive")
                locked = True
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise LockTimeoutError(
                        f"timed out after {timeout}s waiting for helper lock {lock_path}"
                    )
                time.sleep(poll)
            except OSError as exc:
                if isinstance(exc, LockTimeoutError):
                    raise
                if time.monotonic() >= deadline:
                    raise LockTimeoutError(
                        f"timed out after {timeout}s waiting for helper lock {lock_path}: {exc}"
                    ) from exc
                time.sleep(poll)
        yield lock_path
    finally:
        if locked:
            try:
                if fcntl is not None:
                    fcntl.flock(fd, fcntl.LOCK_UN)
                elif msvcrt is not None:  # pragma: no cover - local Windows only
                    os.lseek(fd, 0, os.SEEK_SET)
                    msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
            except OSError:
                pass
        try:
            os.close(fd)
        except OSError:
            pass


def _parse_docker_created_key(value: Any) -> tuple[int, int, int, int, int, int, str]:
    if not isinstance(value, str) or not value.strip():
        raise RollbackError(f"invalid Docker image Created timestamp: {value!r}")
    m = DOCKER_CREATED_RE.match(value.strip())
    if not m:
        raise RollbackError(f"unsupported Docker image Created timestamp: {value!r}")
    y, mo, d, hh, mm, ss, frac = m.groups()
    fraction = (frac or "")[:9].ljust(9, "0")
    return (
        int(y),
        int(mo),
        int(d),
        int(hh),
        int(mm),
        int(ss),
        fraction,
    )


def validate_runtime_image_ref(ref: Any) -> str:
    if not isinstance(ref, str) or not IMAGE_REF_RE.match(ref):
        raise RollbackError(
            f"unsafe or invalid image reference rejected: {ref!r}; "
            "expected <project>_(frontend|backend):<full-sha>|predeploy-<UTC>-<sha12>"
        )
    return ref


def validate_state_file_path(path: Path, label: str, *, must_be_absolute: bool = False) -> Path:
    if not isinstance(path, Path):
        path = Path(path)
    raw = str(path)
    if not raw or "\x00" in raw:
        raise RollbackError(f"invalid {label} path: {raw!r}")
    if ".." in path.parts:
        raise RollbackError(f"unsafe path traversal in {label} path: {raw!r}")
    if must_be_absolute and not path.is_absolute():
        raise RollbackError(f"{label} path must be absolute: {raw!r}")
    if path.is_symlink():
        raise RollbackError(f"refusing symlink for {label}: {path}")
    return path


def write_text_atomic_safe(path: Path, content: str, mode: int = 0o644) -> None:
    validate_state_file_path(path, "output")
    write_bytes_atomic(path, content.encode("utf-8"), mode=mode)


def load_manifest(
    path: Path,
    expected_project: str | None = None,
) -> dict[str, Any]:
    path = validate_state_file_path(Path(path), "manifest")
    _register_rollback_manifest_path(path)
    if not path.exists():
        raise ManifestInvalidError(
            f"rollback manifest not found: {path}",
            code="manifest_missing",
        )
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError, UnicodeError) as exc:
        raise ManifestInvalidError(
            f"invalid manifest JSON {path}: {exc}",
            code="manifest_invalid_json",
        ) from exc
    if not isinstance(data, dict):
        raise ManifestInvalidError(
            f"invalid manifest root {path}: expected object",
            code="manifest_invalid_structure",
        )
    errors = validate_manifest_data(data, expected_project)
    if errors:
        raise ManifestInvalidError(
            "; ".join(item["detail"] for item in errors[:8]),
            code=errors[0].get("code") or "manifest_invalid_structure",
            details=errors,
        )
    return data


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
    validate_runtime_image_ref(ref)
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
    validate_runtime_image_ref(ref)
    if not isinstance(path, str) or not path.startswith("/") or ".." in Path(path).parts:
        raise RollbackError(f"unsafe image file path rejected: {path!r}")
    proc = docker_check(
        [
            "run",
            *DOCKER_VERIFY_COMMON_ARGS,
            "--entrypoint",
            "cat",
            ref,
            path,
        ],
        f"read {path} from {ref}",
        timeout=DOCKER_VERIFY_TIMEOUT_SECONDS,
    )
    return proc.stdout.strip()


def run_image_shell(ref: str, script: str, what: str) -> str:
    validate_runtime_image_ref(ref)
    if not isinstance(script, str) or not script:
        raise RollbackError("empty or invalid verification script rejected")
    proc = docker_check(
        [
            "run",
            *DOCKER_VERIFY_COMMON_ARGS,
            "--entrypoint",
            "sh",
            ref,
            "-c",
            script,
        ],
        what,
        timeout=DOCKER_VERIFY_TIMEOUT_SECONDS,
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
    validate_runtime_image_ref(source_ref)
    validate_runtime_image_ref(retained_ref)
    if source_ref == retained_ref:
        raise RollbackError("source_ref and retained_ref must be distinct immutable references")
    if not isinstance(expected_id, str) or not IMAGE_ID_RE.match(expected_id):
        raise RollbackError(f"invalid expected image id: {expected_id!r}")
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
        raise HostPruneUnsafeError(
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


def utc_now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def make_error(
    status: str,
    code: str,
    detail: str,
    *,
    role: str | None = None,
    service: str | None = None,
    tag: str | None = None,
) -> dict[str, Any]:
    result: dict[str, Any] = {
        "status": status,
        "code": code,
        "detail": str(detail),
    }
    if role is not None:
        result["role"] = role
    if service is not None:
        result["service"] = service
    if tag is not None:
        result["tag"] = tag
    return result


def _parse_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in ("t", "true", "1", "yes", "on")


def _non_negative_int(value: Any) -> int | None:
    """Parse zero-based identifiers used by Coolify (0 is a valid id)."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, str):
        text = value.strip()
        if not re.fullmatch(r"[0-9]+", text):
            return None
        return int(text)
    return None


def _positive_int(value: Any) -> int | None:
    parsed = _non_negative_int(value)
    return parsed if parsed is not None and parsed > 0 else None


def _parse_json_rows(text: str, what: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in text.splitlines():
        if not line.strip():
            continue
        try:
            parsed = json.loads(line)
        except json.JSONDecodeError as exc:
            raise MetadataUnavailableError(
                f"malformed {what} JSON metadata: {exc}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_metadata_malformed",
                        f"malformed {what} metadata row",
                    )
                ],
            ) from exc
        if not isinstance(parsed, dict):
            raise MetadataUnavailableError(
                f"malformed {what} metadata: expected JSON object",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_metadata_malformed",
                        f"{what} row is not an object",
                    )
                ],
            )
        rows.append(parsed)
    return rows


def _resolve_destination_server_id(
    destination_id: int, destination_type: Any = None
) -> int:
    destination_id = _non_negative_int(destination_id)
    if destination_id is None:
        raise MetadataUnavailableError(
            f"invalid Coolify destination id: {destination_id!r}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_application_server_unresolved",
                    "invalid destination_id",
                )
            ],
        )
    if destination_type is not None:
        if (
            not isinstance(destination_type, str)
            or destination_type not in SUPPORTED_DESTINATION_TYPES
        ):
            raise MetadataUnavailableError(
                f"unsupported Coolify destination type: {destination_type!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_destination_type_unsupported",
                        f"destination_type={destination_type!r}",
                    )
                ],
            )
        tables: tuple[str, ...] = ("standalone_dockers",)
    else:
        tables = ("standalone_dockers", "destinations")
    last_error = "no supported Coolify destination table found"
    for table in tables:
        try:
            text = psql_query(
                f"select to_jsonb(d)::text from {table} d where d.id={destination_id};"
            )
        except RollbackError as exc:
            last_error = str(exc)
            continue
        if not text.strip():
            last_error = f"destination {destination_id} not found in {table}"
            continue
        rows = _parse_json_rows(text, f"{table} destination")
        if len(rows) != 1:
            raise MetadataUnavailableError(
                f"ambiguous Coolify destination metadata for id={destination_id}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_application_server_ambiguous",
                        f"destination id={destination_id} returned {len(rows)} rows from {table}",
                    )
                ],
            )
        row = rows[0]
        row_id = _non_negative_int(row.get("id"))
        if row_id is not None and row_id != destination_id:
            raise MetadataUnavailableError(
                f"Coolify destination metadata id mismatch for id={destination_id}: {row_id!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_application_server_unresolved",
                        f"destination metadata id={row_id!r} != {destination_id}",
                    )
                ],
            )
        server_id = _non_negative_int(row.get("server_id"))
        if server_id is None:
            raise MetadataUnavailableError(
                f"Coolify destination {destination_id} has no server association",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_application_server_unresolved",
                        f"destination {destination_id} missing/invalid server_id",
                    )
                ],
            )
        return server_id
    raise MetadataUnavailableError(
        f"Coolify application destination association unavailable: {last_error}",
        details=[
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "coolify_application_server_unresolved",
                last_error[:250],
            )
        ],
    )


def _load_server_record(server_id: int) -> dict[str, Any]:
    parsed_server_id = _non_negative_int(server_id)
    if parsed_server_id is None:
        raise MetadataUnavailableError(
            f"invalid Coolify server id: {server_id!r}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_application_server_unresolved",
                    "invalid server_id",
                )
            ],
        )
    try:
        server_text = psql_query(
            f"select to_jsonb(s)::text from servers s where s.id={parsed_server_id};"
        )
    except RollbackError as exc:
        raise MetadataUnavailableError(
            f"Coolify server metadata unavailable for id={parsed_server_id}: {exc}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_server_missing",
                    str(exc)[:250],
                )
            ],
        ) from exc
    rows = _parse_json_rows(server_text, "Coolify server")
    if len(rows) != 1:
        raise MetadataUnavailableError(
            f"Coolify server id={parsed_server_id} resolved to {len(rows)} rows",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_server_ambiguous" if len(rows) > 1 else "coolify_server_missing",
                    f"server_id={parsed_server_id} candidates={len(rows)}",
                )
            ],
        )
    row = rows[0]
    row_id = _non_negative_int(row.get("id"))
    if row_id is None or row_id != parsed_server_id:
        raise MetadataUnavailableError(
            f"Coolify server metadata id mismatch for id={parsed_server_id}: {row_id!r}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_server_missing",
                    f"server metadata id={row_id!r} != {parsed_server_id}",
                )
            ],
        )
    return row


def _resolve_application_server_id(project: str) -> tuple[int, int]:
    try:
        app_text = psql_query(
            f"select to_jsonb(a)::text from applications a where a.uuid='{project}';"
        )
    except RollbackError as exc:
        raise MetadataUnavailableError(
            f"Coolify application metadata unavailable: {exc}",
            details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "coolify_metadata_unavailable", str(exc))],
        ) from exc
    rows = _parse_json_rows(app_text, "Coolify application")
    if len(rows) != 1:
        raise MetadataUnavailableError(
            f"Coolify application not found or ambiguous for uuid={project}: {len(rows)} rows",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_application_not_found",
                    f"uuid={project} rows={len(rows)}",
                )
            ],
        )
    app = rows[0]
    app_id = _positive_int(app.get("id"))
    if app_id is None:
        raise MetadataUnavailableError(
            f"Coolify application has invalid id for uuid={project}: {app.get('id')!r}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_application_not_found",
                    f"uuid={project} invalid id",
                )
            ],
        )
    if "server_id" in app:
        direct_server = _non_negative_int(app.get("server_id"))
        if direct_server is None:
            raise MetadataUnavailableError(
                f"Coolify application {app_id} has invalid server_id: {app.get('server_id')!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_application_server_unresolved",
                        f"application_id={app_id} invalid server_id",
                    )
                ],
            )
        _load_server_record(direct_server)
        return app_id, direct_server
    if "destination_id" in app and app.get("destination_id") is not None:
        destination_id = _non_negative_int(app.get("destination_id"))
        if destination_id is None:
            raise MetadataUnavailableError(
                f"Coolify application {app_id} has invalid destination_id: {app.get('destination_id')!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_application_server_unresolved",
                        f"application_id={app_id} invalid destination_id",
                    )
                ],
            )
        server_id = _resolve_destination_server_id(
            destination_id, app.get("destination_type")
        )
        _load_server_record(server_id)
        return app_id, server_id
    raise MetadataUnavailableError(
        f"Coolify application {app_id} has no unambiguous server association "
        "(neither server_id nor destination_id resolved)",
        details=[
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "coolify_application_server_unresolved",
                f"application_id={app_id} has neither server_id nor destination_id",
            )
        ],
    )


def _load_server_settings_for_server(server_id: int) -> dict[str, Any]:
    parsed_server_id = _non_negative_int(server_id)
    if parsed_server_id is None:
        raise MetadataUnavailableError(
            f"invalid Coolify server id for settings lookup: {server_id!r}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_server_settings_missing",
                    "invalid server_id",
                )
            ],
        )
    try:
        server_text = psql_query(
            "select to_jsonb(s)::text from server_settings s order by s.id;"
        )
    except RollbackError as exc:
        raise MetadataUnavailableError(
            f"Coolify server_settings metadata unavailable: {exc}",
            details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "coolify_config_unavailable", str(exc))],
        ) from exc
    rows = _parse_json_rows(server_text, "Coolify server_settings")
    if not rows:
        raise MetadataUnavailableError(
            "Coolify server_settings metadata absent",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_server_settings_missing",
                    "server_settings table has no rows",
                )
            ],
        )
    with_server_key = [row for row in rows if "server_id" in row]
    if with_server_key and len(with_server_key) != len(rows):
        raise MetadataUnavailableError(
            "Coolify server_settings metadata mixes server_id and non-server_id rows",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "coolify_server_settings_ambiguous",
                    "mixed server_settings schema rows",
                )
            ],
        )
    if with_server_key:
        parsed_row_ids = [_non_negative_int(row.get("server_id")) for row in rows]
        if any(row_id is None for row_id in parsed_row_ids):
            raise MetadataUnavailableError(
                "Coolify server_settings contains invalid server_id values",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_server_settings_ambiguous",
                        "invalid server_id in server_settings rows",
                    )
                ],
            )
        candidates = [
            row for row, row_id in zip(rows, parsed_row_ids) if row_id == parsed_server_id
        ]
    else:
        parsed_row_ids = [_non_negative_int(row.get("id")) for row in rows]
        if any(row_id is None for row_id in parsed_row_ids):
            raise MetadataUnavailableError(
                "Coolify server_settings contains invalid legacy id values",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_server_settings_ambiguous",
                        "invalid id in legacy server_settings rows",
                    )
                ],
            )
        candidates = [
            row for row, row_id in zip(rows, parsed_row_ids) if row_id == parsed_server_id
        ]
    if len(candidates) != 1:
        code = (
            "coolify_server_settings_ambiguous"
            if len(candidates) > 1
            else "coolify_server_settings_missing"
        )
        raise MetadataUnavailableError(
            f"Coolify server_settings for server_id={parsed_server_id} resolved to {len(candidates)} rows",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    code,
                    f"server_id={parsed_server_id} candidates={len(candidates)}",
                )
            ],
        )
    return candidates[0]


def load_coolify_config(project: str) -> dict[str, Any]:
    """Read Coolify retention config from the application's resolved server."""
    validate_project(project)
    app_id, server_id = _resolve_application_server_id(project)
    try:
        keep_text = psql_query(
            f"select docker_images_to_keep from application_settings where application_id={app_id};"
        ).strip()
    except RollbackError as exc:
        raise MetadataUnavailableError(
            f"Coolify application_settings metadata unavailable: {exc}",
            details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "coolify_config_unavailable", str(exc))],
        ) from exc
    server_row = _load_server_settings_for_server(server_id)
    force_cleanup = _parse_bool(server_row.get("force_docker_cleanup", ""))
    cleanup_frequency = str(server_row.get("docker_cleanup_frequency") or "").strip()
    disable_retention = _parse_bool(server_row.get("disable_application_image_retention", ""))

    config_errors: list[dict[str, Any]] = []
    keep_value: int | None = None
    if not keep_text.isdigit():
        config_errors.append(
            make_error(
                STATUS_DEGRADED_CONFIG_MISMATCH,
                "docker_images_to_keep_invalid",
                f"docker_images_to_keep must be an integer; got {keep_text!r}",
            )
        )
    else:
        keep_value = int(keep_text)
        if keep_value < REQUIRED_COOLIFY_NON_CURRENT_TAGS:
            config_errors.append(
                make_error(
                    STATUS_DEGRADED_CONFIG_MISMATCH,
                    "docker_images_to_keep_below_required",
                    f"docker_images_to_keep={keep_value} < required {REQUIRED_COOLIFY_NON_CURRENT_TAGS} non-current tags",
                )
            )

    if disable_retention:
        config_errors.append(
            make_error(
                STATUS_DEGRADED_CONFIG_MISMATCH,
                "application_image_retention_disabled",
                "server_settings.disable_application_image_retention must be false",
            )
        )
    if not force_cleanup:
        config_errors.append(
            make_error(
                STATUS_DEGRADED_CONFIG_MISMATCH,
                "force_docker_cleanup_disabled",
                "server_settings.force_docker_cleanup must be true for the verified daily cleanup policy",
            )
        )
    if cleanup_frequency != EXPECTED_CLEANUP_FREQUENCY:
        config_errors.append(
            make_error(
                STATUS_DEGRADED_CONFIG_MISMATCH,
                "cleanup_frequency_unsupported",
                f"docker_cleanup_frequency={cleanup_frequency!r} != expected {EXPECTED_CLEANUP_FREQUENCY!r}",
            )
        )

    return {
        "app_id": app_id,
        "server_id": server_id,
        "docker_images_to_keep_raw": keep_text,
        "docker_images_to_keep": keep_value,
        "required_coolify_non_current_tags": REQUIRED_COOLIFY_NON_CURRENT_TAGS,
        "force_docker_cleanup": force_cleanup,
        "docker_cleanup_frequency": cleanup_frequency,
        "disable_application_image_retention": disable_retention,
        "config_errors": config_errors,
        "config_valid": len(config_errors) == 0,
    }


def require_valid_coolify_config(project: str) -> dict[str, Any]:
    config = load_coolify_config(project)
    if config["config_errors"]:
        message = "; ".join(
            f"{item['code']}: {item['detail']}" for item in config["config_errors"]
        )
        raise ConfigMismatchError(message, details=config["config_errors"])
    return config


def load_coolify_deployment_history(
    project: str,
    config: dict[str, Any] | None = None,
    *,
    limit: int = ROLLBACK_HISTORY_LIMIT,
) -> list[dict[str, Any]]:
    """Load recent finished deployments for active-window and historical classification."""
    validate_project(project)
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1:
        raise RollbackError(f"invalid deployment history limit: {limit!r}")
    if config is None:
        config = load_coolify_config(project)
    app_id = config["app_id"]
    try:
        rows_text = psql_query(
            "select id,deployment_uuid,commit,coalesce(finished_at,updated_at,created_at) "
            "from application_deployment_queues "
            f"where application_id='{app_id}' and status='finished' and commit ~ '^[0-9a-f]{{40}}$' "
            f"order by id desc limit {limit};"
        )
    except RollbackError as exc:
        raise MetadataUnavailableError(
            f"Coolify deployment metadata unavailable: {exc}",
            details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "coolify_metadata_unavailable", str(exc))],
        ) from exc

    deployments: list[dict[str, Any]] = []
    for line in rows_text.splitlines():
        if not line.strip():
            continue
        parts = line.split("|")
        if len(parts) != 4:
            raise MetadataUnavailableError(
                f"unexpected deployment metadata row: {line!r}",
                details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "invalid_deployment_metadata", "malformed deployment row")],
            )
        dep_id, uuid, commit, finished = parts
        if not dep_id.isdigit():
            raise MetadataUnavailableError(
                f"unexpected deployment id: {dep_id!r}",
                details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "invalid_deployment_metadata", f"deployment_id={dep_id!r}")],
            )
        if not DEPLOYMENT_UUID_RE.match(uuid or ""):
            raise MetadataUnavailableError(
                f"unexpected deployment uuid: {uuid!r}",
                details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "invalid_deployment_metadata", f"deployment_uuid={uuid!r}")],
            )
        try:
            validate_commit(commit)
        except RollbackError as exc:
            raise MetadataUnavailableError(
                str(exc),
                details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "invalid_deployment_metadata", str(exc))],
            ) from exc
        deployments.append(
            {
                "deployment_id": int(dep_id),
                "deployment_uuid": uuid,
                "commit": commit,
                "finished_at_raw": finished,
            }
        )
    return deployments


def load_coolify_deployments(
    project: str, config: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    """Load exactly the fixed three finished deployment roles from Coolify."""
    deployments = load_coolify_deployment_history(
        project, config, limit=ROLLBACK_TOTAL_DEPLOYMENTS
    )
    if len(deployments) < ROLLBACK_TOTAL_DEPLOYMENTS:
        raise MetadataUnavailableError(
            f"expected {ROLLBACK_TOTAL_DEPLOYMENTS} finished deployments for rollback policy; found {len(deployments)}",
            details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "insufficient_finished_deployments", f"found={len(deployments)} required={ROLLBACK_TOTAL_DEPLOYMENTS}")],
        )
    return deployments[:ROLLBACK_TOTAL_DEPLOYMENTS]


def list_repository_tags() -> dict[str, list[dict[str, str]]]:
    """Enumerate actual repo:tag rows (duplicate aliases are separate rows)."""
    proc = docker_capture(
        ["images", "--no-trunc", "--format", "{{.Repository}}|{{.Tag}}|{{.ID}}"]
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise MetadataUnavailableError(
            f"list local Docker repository tags failed (exit {proc.returncode}): {detail[:500]}",
            details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "docker_image_inventory_unavailable", detail[:250])],
        )
    repositories: dict[str, list[dict[str, str]]] = {}
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        parts = line.split("|")
        if len(parts) != 3:
            raise MetadataUnavailableError(
                f"unexpected docker images output: {line!r}",
                details=[make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "docker_image_inventory_unavailable", "malformed docker images row")],
            )
        repository, tag, image_id = parts
        if repository == "<none>" or tag == "<none>" or not repository or not tag:
            continue
        repositories.setdefault(repository, []).append(
            {"repository": repository, "tag": tag, "image_id": image_id, "ref": f"{repository}:{tag}"}
        )
    return repositories


def list_running_project_containers(project: str) -> list[dict[str, Any]]:
    """Return observable running project containers and their resolved image identity.

    Only running containers labelled with the project compose project are
    considered. A tag is not considered protected merely because a stopped or
    unrelated container references it or its image ID.
    """
    validate_project(project)
    proc = docker_capture(
        [
            "ps",
            "--filter",
            f"label=com.docker.compose.project={project}",
            "--format",
            "{{.ID}}",
        ]
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise MetadataUnavailableError(
            f"inspect running project containers failed (exit {proc.returncode}): {detail[:500]}",
            details=[
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "docker_container_inventory_unavailable",
                    detail[:250],
                )
            ],
        )
    containers: list[dict[str, Any]] = []
    for cid in [line.strip() for line in proc.stdout.splitlines() if line.strip()]:
        if not re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$", cid):
            raise MetadataUnavailableError(
                f"unexpected container id metadata: {cid!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "docker_container_metadata_invalid",
                        f"container_id={cid!r}",
                    )
                ],
            )
        detail_proc = docker_capture(
            [
                "inspect",
                cid,
                "--format",
                "{{.Id}}|{{.Image}}|{{.Config.Image}}|{{.State.Running}}|"
                '{{index .Config.Labels "com.docker.compose.service"}}',
            ]
        )
        if detail_proc.returncode != 0:
            detail = (detail_proc.stderr or detail_proc.stdout or "").strip()
            raise MetadataUnavailableError(
                f"inspect container metadata failed for {cid}: {detail[:250]}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "docker_container_metadata_invalid",
                        detail[:250],
                    )
                ],
            )
        parts = detail_proc.stdout.strip().split("|", 4)
        if len(parts) != 5:
            raise MetadataUnavailableError(
                f"unexpected container inspect metadata for {cid}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "docker_container_metadata_invalid",
                        f"container_id={cid}",
                    )
                ],
            )
        full_id, image_id, config_image, running_text, service = parts
        if not IMAGE_ID_RE.match(image_id):
            raise MetadataUnavailableError(
                f"unexpected container image id metadata for {cid}: {image_id!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "docker_container_metadata_invalid",
                        f"container_id={cid}",
                    )
                ],
            )
        containers.append(
            {
                "container_id": full_id,
                "image_id": image_id,
                "config_image": config_image,
                "running": running_text.strip().lower() == "true",
                "service": service.strip(),
            }
        )
    return containers


def _current_source_in_use(
    svc: str,
    current_item: dict[str, Any],
    running_containers: list[dict[str, Any]],
) -> tuple[bool, dict[str, Any] | None]:
    source_ref = current_item.get("source_ref")
    image_id = current_item.get("image_id")
    if not isinstance(source_ref, str) or not isinstance(image_id, str):
        return False, None
    for container in running_containers:
        if not isinstance(container, dict):
            continue
        if container.get("running") is not True:
            continue
        if container.get("service") != svc:
            continue
        if container.get("image_id") != image_id:
            continue
        if container.get("config_image") != source_ref:
            continue
        return True, container
    return False, None


def build_historical_tag_catalog(
    project: str, historical_deployments: list[dict[str, Any]]
) -> dict[str, dict[str, dict[str, Any]]]:
    """Map only tags derivable from known finished Coolify deployments."""
    validate_project(project)
    catalog: dict[str, dict[str, dict[str, Any]]] = {
        f"{project}_{svc}": {} for svc in ROLLBACK_SERVICES
    }
    for dep in historical_deployments:
        commit = validate_commit(str(dep.get("commit", "")))
        dep_id = _positive_int(dep.get("deployment_id"))
        if dep_id is None:
            raise MetadataUnavailableError(
                f"historical deployment has invalid id: {dep.get('deployment_id')!r}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "invalid_historical_deployment_metadata",
                        "invalid deployment_id",
                    )
                ],
            )
        for svc in ROLLBACK_SERVICES:
            repo = f"{project}_{svc}"
            tags = catalog[repo]
            descriptor = {
                "deployment_id": dep_id,
                "commit": commit,
                "kind": "source",
            }
            if commit in tags and tags[commit].get("commit") != commit:
                raise MetadataUnavailableError(
                    f"conflicting historical source tag metadata: {repo}:{commit}",
                    details=[
                        make_error(
                            STATUS_DEGRADED_METADATA_UNAVAILABLE,
                            "historical_deployment_metadata_conflict",
                            f"{repo}:{commit}",
                        )
                    ],
                )
            tags[commit] = descriptor
            try:
                postdeploy_tag, _ = make_predeploy_tag(
                    str(dep.get("finished_at_raw", "")), commit
                )
            except RollbackError:
                postdeploy_tag = None
            if postdeploy_tag is None:
                continue
            existing = tags.get(postdeploy_tag)
            if existing is not None and (
                existing.get("commit") != commit
                or existing.get("deployment_id") != dep_id
            ):
                raise MetadataUnavailableError(
                    f"conflicting historical retained tag metadata: {repo}:{postdeploy_tag}",
                    details=[
                        make_error(
                            STATUS_DEGRADED_METADATA_UNAVAILABLE,
                            "historical_deployment_metadata_conflict",
                            f"{repo}:{postdeploy_tag}",
                        )
                    ],
                )
            tags[postdeploy_tag] = {
                "deployment_id": dep_id,
                "commit": commit,
                "kind": "retained",
            }
    return catalog


def inspect_present_historical_tags(
    project: str,
    repository_tags: dict[str, list[dict[str, str]]],
    catalog: dict[str, dict[str, dict[str, Any]]],
) -> dict[str, dict[str, dict[str, Any]]]:
    """Inspect only historical tags that are actually present, without execution."""
    enriched: dict[str, dict[str, dict[str, Any]]] = {
        f"{project}_{svc}": {} for svc in ROLLBACK_SERVICES
    }
    for repo, known in catalog.items():
        present_tags = {
            row.get("tag")
            for row in repository_tags.get(repo, [])
            if isinstance(row, dict) and row.get("tag")
        }
        for tag, descriptor in known.items():
            if tag not in present_tags:
                continue
            ref = f"{repo}:{tag}"
            meta = inspect_image(ref)
            if meta is None:
                raise MetadataUnavailableError(
                    f"historical tag disappeared or metadata unavailable: {ref}",
                    details=[
                        make_error(
                            STATUS_DEGRADED_METADATA_UNAVAILABLE,
                            "historical_tag_metadata_unavailable",
                            f"{ref} listed by Docker but image inspect failed",
                        )
                    ],
                )
            try:
                _parse_docker_created_key(meta.get("created"))
            except RollbackError as exc:
                raise MetadataUnavailableError(
                    f"historical image Created timestamp invalid for {ref}: {exc}",
                    details=[
                        make_error(
                            STATUS_DEGRADED_METADATA_UNAVAILABLE,
                            "historical_tag_metadata_invalid",
                            f"{ref}: {exc}",
                        )
                    ],
                ) from exc
            enriched[repo][tag] = {
                **descriptor,
                "tag": tag,
                "ref": ref,
                "image_id": meta["id"],
                "created": meta["created"],
            }
    # Source and retained aliases for one historical deployment must resolve to one image.
    for repo, tags in enriched.items():
        by_dep: dict[int, str] = {}
        for tag, info in tags.items():
            dep_id = info["deployment_id"]
            existing = by_dep.get(dep_id)
            if existing is not None and existing != info["image_id"]:
                raise ConfigMismatchError(
                    f"historical tags for deployment {dep_id} resolve to conflicting images in {repo}",
                    details=[
                        make_error(
                            STATUS_DEGRADED_CONFIG_MISMATCH,
                            "historical_tag_identity_mismatch",
                            f"{repo} deployment {dep_id}: {existing} != {info['image_id']}",
                        )
                    ],
                )
            by_dep[dep_id] = info["image_id"]
    return enriched


def _manifest_entry_error(
    errors: list[dict[str, Any]],
    code: str,
    details: str,
    *,
    role: str | None = None,
    service: str | None = None,
    tag: str | None = None,
) -> None:
    errors.append(
        make_error(
            STATUS_MANIFEST_INVALID,
            code,
            details,
            role=role,
            service=service,
            tag=tag,
        )
    )


def manifest_entry_structural_errors(
    entry: Any, project: str
) -> list[dict[str, Any]]:
    """Complete structural/reference validation before any Docker operation."""
    errors: list[dict[str, Any]] = []
    if not isinstance(entry, dict):
        _manifest_entry_error(errors, "manifest_entry_not_object", "manifest deployment entry is not an object")
        return errors
    role_raw = entry.get("role")
    role = str(role_raw) if role_raw is not None else None
    if entry.get("project") != project:
        _manifest_entry_error(
            errors,
            "entry_project_mismatch",
            f"entry project mismatch: {entry.get('project')!r} != {project!r}",
            role=role,
        )
    commit_raw = entry.get("commit")
    commit: str | None = None
    if not isinstance(commit_raw, str):
        _manifest_entry_error(
            errors,
            "invalid_commit",
            f"mutable or invalid commit/tag identifier rejected: {commit_raw!r}; expected full 40-char lowercase hex SHA",
            role=role,
        )
    else:
        try:
            commit = validate_commit(commit_raw)
        except RollbackError as exc:
            _manifest_entry_error(errors, "invalid_commit", str(exc), role=role)
    if role_raw not in ROLE_ORDER:
        _manifest_entry_error(errors, "invalid_role", f"invalid role: {role_raw!r}", role=role)
    dep_id = entry.get("deployment_id")
    if type(dep_id) is not int or dep_id <= 0:
        _manifest_entry_error(
            errors, "invalid_deployment_id", f"invalid deployment_id: {dep_id!r}", role=role
        )
    dep_uuid = entry.get("deployment_uuid")
    if not isinstance(dep_uuid, str) or not DEPLOYMENT_UUID_RE.match(dep_uuid):
        _manifest_entry_error(
            errors, "invalid_deployment_uuid", f"invalid deployment_uuid: {dep_uuid!r}", role=role
        )
    finished_raw = entry.get("finished_at_raw")
    expected_tag: str | None = None
    expected_iso: str | None = None
    if not isinstance(finished_raw, str) or not finished_raw.strip():
        _manifest_entry_error(
            errors,
            "invalid_finished_at",
            f"missing/invalid finished_at_raw: {finished_raw!r}",
            role=role,
        )
    else:
        try:
            if commit is None:
                raise RollbackError("cannot derive tag without valid commit")
            expected_tag, expected_iso = make_predeploy_tag(finished_raw, commit)
        except RollbackError as exc:
            _manifest_entry_error(
                errors,
                "invalid_finished_at",
                f"invalid immutable tag timestamp: {exc}",
                role=role,
            )
    finished_iso_raw = entry.get("finished_at")
    if (
        not isinstance(finished_iso_raw, str)
        or not ISO_UTC_RE.match(finished_iso_raw)
        or (expected_iso is not None and finished_iso_raw != expected_iso)
    ):
        _manifest_entry_error(
            errors,
            "invalid_finished_at",
            f"invalid finished_at: {finished_iso_raw!r}",
            role=role,
        )

    services = entry.get("services")
    if not isinstance(services, dict):
        _manifest_entry_error(errors, "invalid_services", "services must be an object", role=role)
        services = {}
    else:
        for extra in sorted(set(services) - set(ROLLBACK_SERVICES)):
            _manifest_entry_error(
                errors,
                "unexpected_service",
                f"unexpected service entry: {extra!r}",
                role=role,
                service=str(extra),
            )
        for missing in sorted(set(ROLLBACK_SERVICES) - set(services)):
            _manifest_entry_error(
                errors,
                "missing_service",
                f"missing required service entry: {missing}",
                role=role,
                service=missing,
            )

    for svc in ROLLBACK_SERVICES:
        item = services.get(svc)
        if not isinstance(item, dict):
            _manifest_entry_error(
                errors,
                "invalid_service_entry",
                f"{svc}: service entry must be an object",
                role=role,
                service=svc,
            )
            continue
        repo = f"{project}_{svc}"
        expected_source = f"{repo}:{commit}" if commit is not None else None
        source_ref = item.get("source_ref")
        if not isinstance(source_ref, str) or not source_ref:
            _manifest_entry_error(
                errors,
                "manifest_entry_missing_field",
                f"{svc}: missing source_ref",
                role=role,
                service=svc,
            )
        elif expected_source is None or source_ref != expected_source:
            _manifest_entry_error(
                errors,
                "invalid_source_ref",
                f"{svc}: invalid source_ref {source_ref!r}; expected {expected_source!r}",
                role=role,
                service=svc,
            )
        tag = item.get("tag")
        if not isinstance(tag, str) or not TAG_RE.match(tag):
            _manifest_entry_error(
                errors,
                "invalid_immutable_tag",
                f"{svc}: invalid immutable tag {tag!r}",
                role=role,
                service=svc,
            )
        elif expected_tag is None or tag != expected_tag:
            _manifest_entry_error(
                errors,
                "invalid_immutable_tag",
                f"{svc}: invalid immutable tag {tag!r}; expected {expected_tag!r}",
                role=role,
                service=svc,
            )
        retained_ref = item.get("retained_ref")
        expected_retained = (
            f"{repo}:{expected_tag}" if expected_tag is not None else None
        )
        if not isinstance(retained_ref, str) or not retained_ref:
            _manifest_entry_error(
                errors,
                "manifest_entry_missing_field",
                f"{svc}: missing retained_ref",
                role=role,
                service=svc,
            )
        elif expected_retained is None or retained_ref != expected_retained:
            _manifest_entry_error(
                errors,
                "invalid_retained_ref",
                f"{svc}: invalid retained_ref {retained_ref!r}; expected {expected_retained!r}",
                role=role,
                service=svc,
            )
        image_id = item.get("image_id")
        if not isinstance(image_id, str) or not IMAGE_ID_RE.match(image_id):
            _manifest_entry_error(
                errors,
                "invalid_image_id",
                f"{svc}: invalid image_id {image_id!r}",
                role=role,
                service=svc,
            )
        digests = item.get("repo_digests")
        if not isinstance(digests, list) or not digests:
            _manifest_entry_error(
                errors,
                "missing_repo_digests",
                f"{svc}: missing repo digests",
                role=role,
                service=svc,
            )
        else:
            digest_re = re.compile(
                rf"^{re.escape(repo)}@sha256:[0-9a-f]{{64}}$"
            )
            for digest in digests:
                if not isinstance(digest, str) or not digest_re.match(digest):
                    _manifest_entry_error(
                        errors,
                        "invalid_repo_digest",
                        f"{svc}: invalid repo digest {digest!r}",
                        role=role,
                        service=svc,
                    )
        created = item.get("created")
        if not isinstance(created, str) or not created.strip():
            _manifest_entry_error(
                errors,
                "invalid_created_metadata",
                f"{svc}: invalid created metadata",
                role=role,
                service=svc,
            )
        else:
            try:
                _parse_docker_created_key(created)
            except RollbackError as exc:
                _manifest_entry_error(
                    errors,
                    "invalid_created_metadata",
                    f"{svc}: {exc}",
                    role=role,
                    service=svc,
                )
        verified_flag = item.get("required_files_verified")
        if type(verified_flag) is not bool:
            _manifest_entry_error(
                errors,
                "invalid_verified_flag",
                f"{svc}: required_files_verified must be boolean",
                role=role,
                service=svc,
            )
        if svc == "frontend":
            index_hash = item.get("index_html_sha256")
            if not isinstance(index_hash, str) or not re.match(r"^[0-9a-f]{64}$", index_hash):
                _manifest_entry_error(
                    errors,
                    "invalid_frontend_metadata",
                    f"frontend: invalid index_html_sha256 {index_hash!r}",
                    role=role,
                    service=svc,
                )
            assets = item.get("index_assets")
            if (
                not isinstance(assets, list)
                or not assets
                or not all(isinstance(asset, str) and asset for asset in assets)
            ):
                _manifest_entry_error(
                    errors,
                    "invalid_frontend_metadata",
                    "frontend: invalid index_assets metadata",
                    role=role,
                    service=svc,
                )
        else:
            baked = item.get("baked_commit")
            if (
                not isinstance(baked, str)
                or not COMMIT_RE.match(baked)
                or (commit is not None and baked != commit)
            ):
                _manifest_entry_error(
                    errors,
                    "invalid_backend_metadata",
                    f"backend: invalid baked_commit {baked!r}",
                    role=role,
                    service=svc,
                )
            for key in ("expected_migration", "build_time", "version"):
                value = item.get(key)
                if not isinstance(value, str) or not value.strip():
                    _manifest_entry_error(
                        errors,
                        "invalid_backend_metadata",
                        f"backend: invalid {key} metadata",
                        role=role,
                        service=svc,
                    )
    return errors


def _manifest_strict_value_matches(actual: Any, expected: Any) -> bool:
    if type(expected) is bool:
        return type(actual) is bool and actual is expected
    if type(expected) is int:
        return type(actual) is int and actual == expected
    if type(expected) is str:
        return type(actual) is str and actual == expected
    if isinstance(expected, list):
        return (
            isinstance(actual, list)
            and len(actual) == len(expected)
            and all(
                _manifest_strict_value_matches(a, e)
                for a, e in zip(actual, expected)
            )
        )
    if isinstance(expected, dict):
        if not isinstance(actual, dict) or set(actual) != set(expected):
            return False
        return all(
            _manifest_strict_value_matches(actual.get(key), value)
            for key, value in expected.items()
        )
    return actual == expected


def validate_manifest_data(
    data: Any, expected_project: str | None = None
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    if not isinstance(data, dict):
        _manifest_entry_error(errors, "manifest_invalid_structure", "manifest root must be an object")
        return errors
    schema_version = data.get("schema_version")
    if type(schema_version) is not int or schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        _manifest_entry_error(
            errors,
            "manifest_unsupported_schema",
            f"unsupported manifest schema_version: {schema_version!r}",
        )
    project_raw = data.get("project")
    project: str | None = None
    if not isinstance(project_raw, str) or not PROJECT_RE.match(project_raw):
        _manifest_entry_error(
            errors,
            "manifest_project_invalid",
            f"invalid manifest project: {project_raw!r}",
        )
    else:
        project = project_raw
        if expected_project is not None and project != expected_project:
            _manifest_entry_error(
                errors,
                "manifest_project_mismatch",
                f"manifest project {project!r} != expected {expected_project!r}",
            )
    generated_at = data.get("generated_at")
    if not isinstance(generated_at, str) or not ISO_UTC_RE.match(generated_at):
        _manifest_entry_error(
            errors,
            "manifest_generated_at_invalid",
            f"invalid manifest generated_at: {generated_at!r}",
        )
    app_id_raw = data.get("coolify_application_id")
    app_id = app_id_raw if type(app_id_raw) is int and app_id_raw > 0 else None
    if app_id is None:
        _manifest_entry_error(
            errors,
            "manifest_application_id_invalid",
            f"invalid coolify_application_id: {app_id_raw!r}",
        )
    deployments = data.get("deployments")
    if not isinstance(deployments, list) or len(deployments) != ROLLBACK_TOTAL_DEPLOYMENTS:
        _manifest_entry_error(
            errors,
            "manifest_invalid_structure",
            f"manifest must contain exactly {ROLLBACK_TOTAL_DEPLOYMENTS} deployments",
        )
        deployments = deployments if isinstance(deployments, list) else []
    for entry in deployments:
        if not isinstance(entry, dict):
            _manifest_entry_error(
                errors,
                "manifest_entry_not_object",
                "manifest deployment entry is not an object",
            )
            continue
        entry_project = expected_project or project or str(entry.get("project"))
        errors.extend(manifest_entry_structural_errors(entry, entry_project))
    roles = [
        entry.get("role") if isinstance(entry, dict) else None
        for entry in deployments
    ]
    if sorted(str(role) for role in roles) != sorted(ROLLBACK_ROLE_ORDER) or len(set(roles)) != len(roles):
        _manifest_entry_error(
            errors,
            "manifest_roles_invalid",
            f"manifest roles must be exactly {ROLLBACK_ROLE_ORDER}: {roles!r}",
        )
    if len(deployments) == ROLLBACK_TOTAL_DEPLOYMENTS and all(isinstance(e, dict) for e in deployments):
        for field_name, code in (
            ("deployment_id", "manifest_duplicate_deployment_id"),
            ("deployment_uuid", "manifest_duplicate_deployment_uuid"),
            ("commit", "manifest_duplicate_commit"),
        ):
            values = [entry.get(field_name) for entry in deployments]
            if len(set(str(v) for v in values)) != len(values):
                _manifest_entry_error(
                    errors,
                    code,
                    f"manifest contains duplicate/contradictory {field_name} entries",
                )
    if schema_version == SCHEMA_VERSION:
        policy = data.get("policy")
        expected_policy = policy_descriptor()
        if not isinstance(policy, dict):
            _manifest_entry_error(
                errors,
                "manifest_policy_mismatch",
                "schema v2 manifest policy missing or inconsistent with fixed three-role policy",
            )
        else:
            required_policy_fields = (
                "total_retained_deployments",
                "previous_deployments_retained",
                "roles",
                "services",
                "tags_per_deployment_per_service",
                "required_coolify_non_current_tags",
                "rollback_policy_independent_of_coolify_retention",
            )
            policy_invalid = any(
                not _manifest_strict_value_matches(
                    policy.get(key), expected_policy.get(key)
                )
                for key in required_policy_fields
            )
            for optional_key in ("coolify_cleanup_semantics", "historical_tag_policy", "history_query_limit"):
                if optional_key in policy and not _manifest_strict_value_matches(
                    policy.get(optional_key), expected_policy.get(optional_key)
                ):
                    policy_invalid = True
            if policy_invalid:
                _manifest_entry_error(
                    errors,
                    "manifest_policy_mismatch",
                    "schema v2 manifest policy missing or inconsistent with fixed three-role policy",
                )
        retention = data.get("retention")
        if not isinstance(retention, dict):
            _manifest_entry_error(
                errors,
                "manifest_retention_invalid",
                "schema v2 manifest missing retention metadata",
            )
        else:
            if not (
                type(retention.get("previous_deployments_retained")) is int
                and retention.get("previous_deployments_retained") == ROLLBACK_PREVIOUS_DEPLOYMENTS
            ):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.previous_deployments_retained mismatch")
            if not (
                type(retention.get("total_retained_deployments")) is int
                and retention.get("total_retained_deployments") == ROLLBACK_TOTAL_DEPLOYMENTS
            ):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.total_retained_deployments mismatch")
            if not (
                type(retention.get("required_coolify_non_current_tags")) is int
                and retention.get("required_coolify_non_current_tags") == REQUIRED_COOLIFY_NON_CURRENT_TAGS
            ):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.required_coolify_non_current_tags mismatch")
            configured = retention.get("configured_docker_images_to_keep")
            if (
                type(configured) is not int
                or configured < REQUIRED_COOLIFY_NON_CURRENT_TAGS
            ):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.configured_docker_images_to_keep invalid")
            if not isinstance(retention.get("window"), str) or not retention.get("window"):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.window missing")
            basis = retention.get("basis")
            if not isinstance(basis, list) or not basis or not all(isinstance(x, str) and x for x in basis):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.basis invalid")
            guard = retention.get("host_prune_guard")
            if (
                not isinstance(guard, dict)
                or type(guard.get("safe")) is not bool
                or guard.get("safe") is not True
            ):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.host_prune_guard invalid or unsafe")
            if not isinstance(retention.get("restore_note"), str) or not retention.get("restore_note"):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.restore_note missing")
            if "historical_tag_policy" in retention and not isinstance(retention.get("historical_tag_policy"), str):
                _manifest_entry_error(errors, "manifest_retention_invalid", "retention.historical_tag_policy invalid")
    return errors


def assert_manifest_schema_writable(manifest: Any) -> dict[str, Any]:
    """Schema 1 is read-only compatible; rewriting always requires schema 2.

    Legacy helpers read only schema 1 and reject schema 2, so they cannot
    silently downgrade a manifest rewritten by this helper. This helper never
    rewrites a schema-1 manifest in place; its sync writer produces schema 2.
    """
    if not isinstance(manifest, dict):
        raise ManifestInvalidError(
            "manifest document must be an object before write",
            code="manifest_write_invalid_document",
        )
    schema_version = manifest.get("schema_version")
    if schema_version in MANIFEST_READ_ONLY_SCHEMAS:
        raise ManifestInvalidError(
            f"manifest schema_version={schema_version!r} is read-only compatible; "
            f"rewrite requires schema_version {SCHEMA_VERSION}",
            code="manifest_schema_read_only",
        )
    if schema_version not in MANIFEST_WRITABLE_SCHEMAS:
        raise ManifestInvalidError(
            f"manifest schema_version={schema_version!r} is not writable; "
            f"supported writable schema is {SCHEMA_VERSION}",
            code="manifest_write_schema_unsupported",
        )
    return manifest


def write_manifest_atomic(
    path: Path,
    manifest: dict[str, Any],
    *,
    expected_project: str | None = None,
) -> dict[str, Any]:
    """Validate and atomically write only a writable-schema manifest."""
    _register_rollback_manifest_path(Path(path))
    assert_manifest_schema_writable(manifest)
    errors = validate_manifest_data(manifest, expected_project)
    if errors:
        raise ManifestInvalidError(
            "; ".join(str(item.get("detail")) for item in errors[:8]),
            code=errors[0].get("code") or "manifest_write_invalid",
            details=errors,
        )
    write_json_atomic(path, manifest)
    return manifest


def evaluate_manifest_entry(
    entry: dict[str, Any],
    project: str,
    *,
    verify_images: bool = True,
    execute_image_checks: bool = True,
) -> dict[str, Any]:
    role = entry.get("role") if isinstance(entry, dict) else None
    errors: list[str] = []
    error_items: list[dict[str, Any]] = []
    missing_tags: set[str] = set()
    services_state: dict[str, dict[str, Any]] = {}

    def add_error(
        status: str,
        code: str,
        message: str,
        *,
        service: str | None = None,
        tag: str | None = None,
        role_override: str | None = None,
    ) -> None:
        errors.append(message)
        error_items.append(
            make_error(
                status,
                code,
                message,
                role=str(role) if role is not None else role_override,
                service=service,
                tag=tag,
            )
        )
        if tag:
            missing_tags.add(tag)

    structural_items = manifest_entry_structural_errors(entry, project)
    for item in structural_items:
        errors.append(str(item.get("detail")))
        error_items.append(item)
    entry_services = entry.get("services") if isinstance(entry, dict) else {}
    if not isinstance(entry_services, dict):
        entry_services = {}
    for svc in ROLLBACK_SERVICES:
        item = entry_services.get(svc) if isinstance(entry_services.get(svc), dict) else {}
        services_state[svc] = {
            "source_ref": item.get("source_ref"),
            "retained_ref": item.get("retained_ref"),
            "tag": item.get("tag"),
            "image_id": item.get("image_id"),
            "source_present": False,
            "retained_present": False,
            "verified": False,
        }
    if structural_items:
        return {
            "verified": False,
            "errors": errors,
            "error_items": error_items,
            "missing_tags": sorted(missing_tags),
            "services": services_state,
        }
    if not verify_images:
        return {
            "verified": False,
            "errors": errors,
            "error_items": error_items,
            "missing_tags": sorted(missing_tags),
            "services": services_state,
        }

    commit = entry["commit"]
    services = entry["services"]
    for svc in ROLLBACK_SERVICES:
        item = services[svc]
        state = services_state[svc]
        retained_ref = item["retained_ref"]
        source_ref = item["source_ref"]
        retained = inspect_image(retained_ref)
        if retained is None:
            state["retained_present"] = False
            add_error(
                STATUS_DEGRADED_MISSING_IMAGES,
                "retained_image_missing",
                f"{svc}: retained image missing: {retained_ref}",
                service=svc,
                tag=retained_ref,
            )
        else:
            state["retained_present"] = True
            if retained["id"] != item["image_id"]:
                add_error(
                    STATUS_DEGRADED_MISSING_IMAGES,
                    "image_id_mismatch",
                    f"{svc}: retained image id mismatch: {retained['id']} != {item['image_id']}",
                    service=svc,
                )
            for digest in item.get("repo_digests") or []:
                if digest not in (retained.get("repo_digests") or []):
                    add_error(
                        STATUS_DEGRADED_MISSING_IMAGES,
                        "recorded_repo_digest_missing",
                        f"{svc}: recorded repo digest missing on image: {digest}",
                        service=svc,
                    )
        source = inspect_image(source_ref)
        if source is None:
            state["source_present"] = False
            add_error(
                STATUS_DEGRADED_MISSING_IMAGES,
                "source_image_missing",
                f"{svc}: source image missing: {source_ref}",
                service=svc,
                tag=source_ref,
            )
        else:
            state["source_present"] = True
            if source["id"] != item["image_id"]:
                add_error(
                    STATUS_DEGRADED_MISSING_IMAGES,
                    "source_tag_moved_or_collision",
                    f"{svc}: source tag moved/collision: {source_ref} -> {source['id']} != {item['image_id']}",
                    service=svc,
                )
        if retained is not None and execute_image_checks:
            state["image_contents_verified"] = True
            if svc == "backend":
                try:
                    verified = verify_backend_image(retained_ref, commit)
                    if verified["baked_commit"] != item.get("baked_commit"):
                        add_error(
                            STATUS_DEGRADED_MISSING_IMAGES,
                            "backend_metadata_changed",
                            "backend: baked commit metadata changed",
                            service=svc,
                        )
                    if verified["expected_migration"] != item.get("expected_migration"):
                        add_error(
                            STATUS_DEGRADED_MISSING_IMAGES,
                            "backend_metadata_changed",
                            "backend: expected migration metadata changed",
                            service=svc,
                        )
                except RollbackError as exc:
                    add_error(
                        STATUS_DEGRADED_MISSING_IMAGES,
                        "backend_metadata_verification_failed",
                        str(exc),
                        service=svc,
                    )
            else:
                try:
                    verified = verify_frontend_image(retained_ref)
                    if verified["index_html_sha256"] != item.get("index_html_sha256"):
                        add_error(
                            STATUS_DEGRADED_MISSING_IMAGES,
                            "frontend_metadata_changed",
                            "frontend: index.html hash changed",
                            service=svc,
                        )
                except RollbackError as exc:
                    add_error(
                        STATUS_DEGRADED_MISSING_IMAGES,
                        "frontend_metadata_verification_failed",
                        str(exc),
                        service=svc,
                    )
    verified_ok = len(error_items) == 0
    for svc in ROLLBACK_SERVICES:
        services_state[svc]["verified"] = verified_ok
        services_state[svc].setdefault("image_contents_verified", False)
    return {
        "verified": verified_ok,
        "image_contents_verified": bool(execute_image_checks),
        "errors": errors,
        "error_items": error_items,
        "missing_tags": sorted(missing_tags),
        "services": services_state,
    }


def verify_manifest_entry(
    entry: dict[str, Any],
    project: str,
    *,
    verify_images: bool = True,
    execute_image_checks: bool = True,
) -> list[str]:
    return evaluate_manifest_entry(
        entry,
        project,
        verify_images=verify_images,
        execute_image_checks=execute_image_checks,
    )["errors"]


def _manifest_path_key(path: Path) -> str:
    return os.path.normcase(os.path.abspath(str(path)))


def _register_rollback_manifest_path(path: Path) -> None:
    _ROLLBACK_MANIFEST_WRITE_PATHS.add(_manifest_path_key(Path(path)))


def _is_registered_or_canonical_manifest_path(path: Path) -> bool:
    key = _manifest_path_key(path)
    if key in _ROLLBACK_MANIFEST_WRITE_PATHS:
        return True
    try:
        return key == _manifest_path_key(PRODUCTION_ROLLBACK_MANIFEST_PATH)
    except Exception:
        return False


def _is_manifest_like_destination_name(path: Path) -> bool:
    stem = Path(path).stem.lower()
    return re.search(r"(?:^|[-_.])manifest(?:[-_.]|$)", stem) is not None


def _is_content_addressed_manifest_archive(path: Path, raw: bytes) -> bool:
    p = Path(path)
    if p.parent.name != "evidence":
        return False
    match = re.fullmatch(r"manifest-([0-9a-f]{16})\.json", p.name)
    if match is None:
        return False
    return hashlib.sha256(raw).hexdigest().startswith(match.group(1))


_MANIFEST_MARKER_KEYS = {
    "schema_version",
    "project",
    "deployments",
    "generated_at",
    "coolify_application_id",
    "policy",
    "retention",
}


def _parse_json_object_bytes(raw: bytes) -> tuple[bool, Any]:
    try:
        text = raw.decode("utf-8")
    except UnicodeError:
        return False, None
    try:
        parsed = json.loads(text, object_pairs_hook=_reject_duplicate_json_keys)
    except (ValueError, json.JSONDecodeError):
        return False, None
    return True, parsed


def _looks_like_rollback_manifest_json(raw: bytes) -> bool:
    valid, parsed = _parse_json_object_bytes(raw)
    if not valid or not isinstance(parsed, dict):
        return False
    keys = set(parsed.keys())
    if keys & {"deployments", "coolify_application_id", "generated_at"}:
        return True
    if "policy" in keys and "retention" in keys:
        return True
    if "schema_version" in keys and "project" in keys:
        known_other_shapes = {
            "evaluated_at", "verdict", "status", "operation", "started_at",
            "lifecycle_phase",
        }
        if not (keys & known_other_shapes):
            return True
    return False


def _validate_parsed_rollback_manifest_for_write(path: Path, parsed: Any) -> None:
    if not isinstance(parsed, dict):
        raise ManifestInvalidError(
            f"rollback manifest write root must be an object: {path}",
            code="manifest_write_invalid_structure",
        )
    assert_manifest_schema_writable(parsed)
    errors = validate_manifest_data(parsed, None)
    if errors:
        raise ManifestInvalidError(
            "; ".join(str(item.get("detail")) for item in errors[:8]),
            code=str(errors[0].get("code") or "manifest_write_invalid"),
            details=errors,
        )


def _validate_rollback_manifest_write_bytes(path: Path, raw: bytes) -> None:
    valid, parsed = _parse_json_object_bytes(raw)
    if not valid:
        raise ManifestInvalidError(
            f"invalid rollback manifest JSON before write {path}",
            code="manifest_write_invalid_json",
        )
    _validate_parsed_rollback_manifest_for_write(path, parsed)


def _enforce_rollback_manifest_write_policy(path: Path, raw: bytes) -> None:
    archive = _is_content_addressed_manifest_archive(path, raw)
    if archive and not _is_registered_or_canonical_manifest_path(path):
        return
    if _is_registered_or_canonical_manifest_path(path):
        _validate_rollback_manifest_write_bytes(path, raw)
        return
    if _is_manifest_like_destination_name(path):
        valid, parsed = _parse_json_object_bytes(raw)
        if not valid:
            raise ManifestInvalidError(
                f"invalid rollback manifest content for manifest destination {path}",
                code="manifest_write_invalid_json",
            )
        if isinstance(parsed, dict) and (set(parsed.keys()) & _MANIFEST_MARKER_KEYS):
            _validate_parsed_rollback_manifest_for_write(path, parsed)
        elif not isinstance(parsed, dict):
            raise ManifestInvalidError(
                f"rollback manifest destination content must be an object: {path}",
                code="manifest_write_invalid_structure",
            )
        return
    if _looks_like_rollback_manifest_json(raw):
        _validate_rollback_manifest_write_bytes(path, raw)


def write_bytes_atomic(
    path: Path,
    data: bytes,
    mode: int = 0o644,
    *,
    exclusive: bool = False,
    parent_mode: int | None = 0o755,
) -> None:
    path = validate_state_file_path(path, "output")
    raw_data = bytes(data)
    _enforce_rollback_manifest_write_policy(path, raw_data)
    path.parent.mkdir(parents=True, exist_ok=True)
    if parent_mode is not None:
        try:
            os.chmod(path.parent, parent_mode)
        except OSError:
            pass
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw_data)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, mode)
        if exclusive:
            # Hard-link gives atomic no-clobber publication on POSIX: raises
            # FileExistsError when the destination already exists, preserving
            # every prior evidence record byte-for-byte.
            os.link(tmp, path)
            os.unlink(tmp)
        else:
            os.replace(tmp, path)
        try:
            dir_fd = os.open(str(path.parent), os.O_RDONLY)
        except OSError:
            dir_fd = None
        if dir_fd is not None:
            try:
                os.fsync(dir_fd)
            except OSError:
                pass
            finally:
                os.close(dir_fd)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def write_json_atomic(
    path: Path,
    payload: dict[str, Any],
    mode: int = 0o644,
    *,
    exclusive: bool = False,
    parent_mode: int | None = 0o755,
) -> None:
    encoded = (json.dumps(payload, indent=2, sort_keys=True) + "\n").encode("utf-8")
    write_bytes_atomic(
        path, encoded, mode=mode, exclusive=exclusive, parent_mode=parent_mode
    )


def manifest_descriptor(
    manifest_path: Path,
    manifest_data: dict[str, Any] | None = None,
    *,
    manifest_valid: bool = True,
) -> dict[str, Any]:
    present = manifest_path.exists()
    sha = sha256_file(manifest_path) if present else None
    schema_version = None
    generated_at = None
    if isinstance(manifest_data, dict):
        schema_version = manifest_data.get("schema_version")
        generated_at = manifest_data.get("generated_at")
    elif present:
        try:
            parsed = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                schema_version = parsed.get("schema_version")
                generated_at = parsed.get("generated_at")
        except (json.JSONDecodeError, OSError, UnicodeError):
            manifest_valid = False
    return {
        "path": str(manifest_path),
        "present": present,
        "sha256": sha,
        "schema_version": schema_version,
        "generated_at": generated_at,
        "valid": bool(present and manifest_valid),
    }


def preserve_manifest_snapshot(manifest_path: Path) -> dict[str, str] | None:
    if not manifest_path.exists():
        return None
    data = manifest_path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    evidence_dir = manifest_path.parent / "evidence"
    destination = evidence_dir / f"manifest-{sha[:16]}.json"
    if destination.exists():
        if sha256_file(destination) != sha:
            raise RollbackError(
                f"manifest evidence collision at {destination} for sha256 {sha}"
            )
    else:
        write_bytes_atomic(destination, data)
        if sha256_file(destination) != sha:
            raise RollbackError(f"manifest evidence verification failed for {destination}")
    return {"path": str(destination), "sha256": sha}


def preserve_status_snapshot(status_path: Path) -> dict[str, str] | None:
    """Archive exact existing status bytes before status-only replacement."""
    status_path = validate_state_file_path(status_path, "status")
    if not status_path.exists():
        return None
    if not status_path.is_file():
        raise StatusPersistenceError(
            f"existing status path is not a regular file: {status_path}"
        )
    try:
        data = status_path.read_bytes()
    except OSError as exc:
        raise StatusPersistenceError(
            f"cannot read existing status for archive: {exc}"
        ) from exc
    sha = hashlib.sha256(data).hexdigest()
    evidence_dir = status_path.parent / "evidence"
    destination = evidence_dir / f"status-{sha[:16]}.json"
    destination = validate_state_file_path(destination, "status archive")
    try:
        if destination.exists():
            if not destination.is_file():
                raise StatusPersistenceError(
                    f"status evidence collision at {destination} for sha256 {sha}"
                )
            if sha256_file(destination) != sha:
                raise StatusPersistenceError(
                    f"status evidence collision at {destination} for sha256 {sha}"
                )
        else:
            write_bytes_atomic(destination, data)
            if sha256_file(destination) != sha:
                raise StatusPersistenceError(
                    f"status evidence verification failed for {destination}"
                )
    except StatusPersistenceError:
        raise
    except Exception as exc:
        raise StatusPersistenceError(
            f"failed to preserve existing status archive: {exc}"
        ) from exc
    return {"path": str(destination), "sha256": sha}


def policy_descriptor() -> dict[str, Any]:
    return {
        "total_retained_deployments": ROLLBACK_TOTAL_DEPLOYMENTS,
        "previous_deployments_retained": ROLLBACK_PREVIOUS_DEPLOYMENTS,
        "roles": list(ROLLBACK_ROLE_ORDER),
        "services": list(ROLLBACK_SERVICES),
        "tags_per_deployment_per_service": ROLLBACK_TAGS_PER_DEPLOYMENT_PER_SERVICE,
        "required_coolify_non_current_tags": REQUIRED_COOLIFY_NON_CURRENT_TAGS,
        "rollback_policy_independent_of_coolify_retention": True,
        "coolify_cleanup_semantics": "non-current Docker tag rows per repository (Coolify 4.7.12)",
        "historical_tag_policy": (
            "only tags derivable from known older finished Coolify deployments are "
            "classified historical; they must be strictly older than the oldest "
            "required active-window non-current image and capacity pressure is reported"
        ),
        "history_query_limit": ROLLBACK_HISTORY_LIMIT,
    }


def classify_error_status(errors: list[dict[str, Any]]) -> str:
    present = {str(item.get("status")) for item in errors if item.get("status")}
    for candidate in STATUS_PRIORITY:
        if candidate in present:
            return candidate
    return STATUS_HEALTHY


def make_status_payload(
    project: str,
    manifest_path: Path,
    status_code: str,
    errors: list[dict[str, Any]],
    *,
    config: dict[str, Any] | None = None,
    roles: dict[str, Any] | None = None,
    repository_state: dict[str, Any] | None = None,
    manifest_data: dict[str, Any] | None = None,
    manifest_valid: bool = True,
    manifest_matches_current_state: bool = False,
) -> dict[str, Any]:
    sorted_errors = sorted(
        errors,
        key=lambda item: (
            str(item.get("status", "")),
            str(item.get("code", "")),
            str(item.get("role", "")),
            str(item.get("service", "")),
            str(item.get("tag", "")),
            str(item.get("detail", "")),
        ),
    )
    error_codes = sorted({str(item.get("code")) for item in sorted_errors if item.get("code")})
    missing_roles = sorted(
        {
            str(item.get("role"))
            for item in sorted_errors
            if item.get("role") and item.get("status") == STATUS_DEGRADED_MISSING_IMAGES
        }
    )
    missing_tags = sorted({str(item.get("tag")) for item in sorted_errors if item.get("tag")})
    descriptor = manifest_descriptor(
        manifest_path, manifest_data if manifest_valid else None, manifest_valid=manifest_valid
    )
    descriptor["matches_current_state"] = bool(manifest_matches_current_state)
    config_safe = None
    configured_keep = None
    if config is not None:
        configured_keep = config.get("docker_images_to_keep", config.get("docker_images_to_keep_raw"))
        config_safe = {
            "server_id": config.get("server_id"),
            "docker_images_to_keep": configured_keep,
            "docker_images_to_keep_raw": config.get("docker_images_to_keep_raw"),
            "required_coolify_non_current_tags": REQUIRED_COOLIFY_NON_CURRENT_TAGS,
            "force_docker_cleanup": config.get("force_docker_cleanup"),
            "docker_cleanup_frequency": config.get("docker_cleanup_frequency"),
            "disable_application_image_retention": config.get("disable_application_image_retention"),
            "config_valid": config.get("config_valid"),
        }
    status_payload = {
        "schema_version": STATUS_SCHEMA_VERSION,
        "project": project,
        "evaluated_at": utc_now_iso(),
        "verdict": "PASS" if status_code == STATUS_HEALTHY else "FAIL",
        "status": status_code,
        "policy": policy_descriptor(),
        "required_coolify_non_current_tags": REQUIRED_COOLIFY_NON_CURRENT_TAGS,
        "configured_docker_images_to_keep": configured_keep,
        "coolify_config": config_safe,
        "roles": roles or {},
        "repository_state": repository_state or {},
        "missing_roles": missing_roles,
        "missing_tags": missing_tags,
        "error_codes": error_codes,
        "errors": sorted_errors,
        "manifest": descriptor,
        "last_known_good_manifest": (
            {
                **manifest_descriptor(
                    manifest_path,
                    manifest_data if manifest_valid else None,
                    manifest_valid=manifest_valid,
                ),
                "matches_current_state": bool(manifest_matches_current_state),
            }
            if manifest_valid and manifest_path.exists()
            else None
        ),
        "last_successful_sync_at": None,
        "consecutive_failure_count": 0,
        "last_state_fingerprint": None,
        "last_transition_at": None,
    }
    return status_payload


STATUS_FINGERPRINT_FIELDS = (
    "project",
    "verdict",
    "status",
    "policy",
    "required_coolify_non_current_tags",
    "configured_docker_images_to_keep",
    "coolify_config",
    "roles",
    "repository_state",
    "missing_roles",
    "missing_tags",
    "error_codes",
    "errors",
    "manifest",
)


def status_semantic_fingerprint(payload: dict[str, Any]) -> str:
    semantic = {key: payload.get(key) for key in STATUS_FINGERPRINT_FIELDS}
    return hashlib.sha256(
        json.dumps(semantic, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()


def persist_status(
    status_path: Path, new_status: dict[str, Any]
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    status_path = validate_state_file_path(status_path, "status")
    previous = None
    if status_path.exists():
        try:
            parsed = json.loads(status_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                previous = parsed
        except (json.JSONDecodeError, OSError, UnicodeError):
            previous = None
    now = new_status.get("evaluated_at") or utc_now_iso()
    new_status["evaluated_at"] = now
    fingerprint = status_semantic_fingerprint(new_status)
    previous_fingerprint = previous.get("last_state_fingerprint") if previous else None
    transition = None
    if previous and previous_fingerprint == fingerprint:
        new_status["last_transition_at"] = previous.get("last_transition_at") or now
        if new_status.get("verdict") == "FAIL":
            new_status["consecutive_failure_count"] = int(previous.get("consecutive_failure_count", 0)) + 1
        else:
            new_status["consecutive_failure_count"] = 0
        new_status["last_successful_sync_at"] = (
            now
            if new_status.get("verdict") == "PASS"
            else previous.get("last_successful_sync_at")
        )
    else:
        new_status["last_transition_at"] = now
        new_status["consecutive_failure_count"] = 1 if new_status.get("verdict") == "FAIL" else 0
        new_status["last_successful_sync_at"] = (
            now
            if new_status.get("verdict") == "PASS"
            else (previous.get("last_successful_sync_at") if previous else None)
        )
        transition = {
            "event": "state_transition",
            "evaluated_at": now,
            "verdict": new_status.get("verdict"),
            "status": new_status.get("status"),
            "error_codes": new_status.get("error_codes", []),
            "missing_roles": new_status.get("missing_roles", []),
            "configured_docker_images_to_keep": new_status.get("configured_docker_images_to_keep"),
            "required_coolify_non_current_tags": new_status.get("required_coolify_non_current_tags"),
            "manifest_sha256": (new_status.get("manifest") or {}).get("sha256"),
            "manifest_matches_current_state": (new_status.get("manifest") or {}).get(
                "matches_current_state"
            ),
        }
    new_status["last_state_fingerprint"] = fingerprint
    write_json_atomic(status_path, new_status)
    return new_status, transition


def validate_repository_capacity(
    project: str,
    entries: list[dict[str, Any]],
    config: dict[str, Any],
    *,
    repository_tags: dict[str, list[dict[str, str]]] | None = None,
    container_refs: list[str] | None = None,
    running_containers: list[dict[str, Any]] | None = None,
    historical_tags: dict[str, dict[str, dict[str, Any]]] | None = None,
    require_all_tags: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Validate actual tag cardinality, legitimate historical tags and capacity."""
    errors: list[dict[str, Any]] = []
    report: dict[str, Any] = {}
    if repository_tags is None:
        repository_tags = list_repository_tags()
    if running_containers is None and container_refs is None:
        running_containers = list_running_project_containers(project)
    entries_by_role = {
        str(entry.get("role")): entry for entry in entries if isinstance(entry, dict)
    }
    required_tag_rows = REQUIRED_COOLIFY_NON_CURRENT_TAGS + 1
    for svc in ROLLBACK_SERVICES:
        repo = f"{project}_{svc}"
        actual_rows = repository_tags.get(repo, [])
        row_tags: list[str] = []
        row_metadata_errors: list[str] = []
        for row in actual_rows:
            if not isinstance(row, dict):
                row_metadata_errors.append("non-object tag row")
                continue
            if row.get("repository") != repo:
                row_metadata_errors.append(f"wrong repository {row.get('repository')!r}")
            tag_value = row.get("tag")
            if not isinstance(tag_value, str) or not tag_value:
                row_metadata_errors.append("missing tag")
                continue
            image_id_value = row.get("image_id")
            if not isinstance(image_id_value, str) or not IMAGE_ID_RE.match(image_id_value):
                row_metadata_errors.append(f"{tag_value}: invalid image_id metadata")
            row_tags.append(tag_value)
        actual_tags = set(row_tags)
        if len(row_tags) != len(actual_tags):
            row_metadata_errors.append("duplicate identical repo:tag rows")
        if row_metadata_errors:
            errors.append(
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "docker_tag_metadata_invalid",
                    f"{svc}: invalid repository tag metadata: {row_metadata_errors[:5]}",
                    service=svc,
                )
            )
        expected_tags: set[str] = set()
        issues: list[str] = []
        for role in ROLLBACK_ROLE_ORDER:
            entry = entries_by_role.get(role) or {}
            item = (entry.get("services") or {}).get(svc) or {}
            commit = entry.get("commit")
            for key in ("source_ref", "retained_ref"):
                ref = item.get(key)
                if not isinstance(ref, str) or ":" not in ref:
                    issues.append(f"{role}:{key}")
                    continue
                try:
                    validate_runtime_image_ref(ref)
                except RollbackError:
                    issues.append(f"{role}:{key}:unsafe_reference")
                    continue
                repo_part, tag_part = ref.rsplit(":", 1)
                if repo_part != repo:
                    issues.append(f"{role}:{key}:wrong_repository")
                    continue
                if key == "source_ref":
                    if not isinstance(commit, str) or tag_part != commit:
                        issues.append(f"{role}:{key}:commit_tag_mismatch")
                        continue
                else:
                    declared_tag = item.get("tag")
                    if declared_tag != tag_part or not TAG_RE.match(tag_part):
                        issues.append(f"{role}:{key}:retained_tag_mismatch")
                        continue
                expected_tags.add(tag_part)
        if issues:
            errors.append(
                make_error(
                    STATUS_MANIFEST_INVALID,
                    "manifest_tag_scheme_invalid",
                    f"{svc}: invalid/missing expected tag references: {issues}",
                    service=svc,
                )
            )
        if len(expected_tags) != required_tag_rows:
            errors.append(
                make_error(
                    STATUS_MANIFEST_INVALID,
                    "manifest_tag_scheme_invalid",
                    f"{svc}: expected {required_tag_rows} distinct tags for 3 roles and 2 tags/deployment, got {len(expected_tags)}",
                    service=svc,
                )
            )
        hist_map = {}
        if isinstance(historical_tags, dict):
            raw_hist = historical_tags.get(repo)
            if isinstance(raw_hist, dict):
                hist_map = raw_hist
        known_hist_tags = set(hist_map)
        unexpected_raw = actual_tags - expected_tags
        historical_present = sorted(unexpected_raw & known_hist_tags)
        unknown_tags = sorted(unexpected_raw - known_hist_tags)
        if unknown_tags:
            errors.append(
                make_error(
                    STATUS_DEGRADED_CONFIG_MISMATCH,
                    "unexpected_extra_tags",
                    f"{svc}: untrusted/unexpected repository tags not derivable from known Coolify deployments: {unknown_tags[:10]}",
                    service=svc,
                )
            )
        if require_all_tags:
            for missing_tag in sorted(expected_tags - actual_tags):
                errors.append(
                    make_error(
                        STATUS_DEGRADED_MISSING_IMAGES,
                        "expected_tag_missing",
                        f"{svc}: expected tag missing after sync: {repo}:{missing_tag}",
                        service=svc,
                        tag=f"{repo}:{missing_tag}",
                    )
                )

        current_entry = entries_by_role.get("current") or {}
        current_item = (current_entry.get("services") or {}).get(svc) or {}
        current_source_ref = current_item.get("source_ref")
        current_image_id = current_item.get("image_id")
        evidence_mode = "running_project_container"
        if running_containers is not None:
            current_source_in_use, evidence = _current_source_in_use(
                svc, current_item, running_containers
            )
        else:
            evidence_mode = "legacy_container_refs"
            evidence = None
            legacy_refs = container_refs or []
            current_source_in_use = isinstance(current_source_ref, str) and (
                current_source_ref in legacy_refs
                or (
                    isinstance(current_image_id, str)
                    and any(
                        used == current_image_id
                        or (
                            used.startswith("sha256:")
                            and current_image_id.startswith("sha256:")
                            and used == current_image_id
                        )
                        for used in legacy_refs
                    )
                )
            )
        if not current_source_in_use:
            errors.append(
                make_error(
                    STATUS_DEGRADED_CONFIG_MISMATCH,
                    "current_source_tag_not_in_use",
                    f"{svc}: current source tag is not observably in use by a running "
                    f"project {svc} container with matching image ID/config image: {current_source_ref}",
                    service=svc,
                )
            )

        current_source_tag = None
        if isinstance(current_source_ref, str) and current_source_ref.startswith(f"{repo}:"):
            current_source_tag = current_source_ref.rsplit(":", 1)[1]

        active_created_keys: list[tuple[int, int, int, int, int, int, str]] = []
        active_created_error = False
        for role in ROLLBACK_ROLE_ORDER:
            entry = entries_by_role.get(role) or {}
            item = (entry.get("services") or {}).get(svc) or {}
            keys_for_role = ["retained_ref"]
            if role != "current":
                keys_for_role.append("source_ref")
            for _ in keys_for_role:
                try:
                    active_created_keys.append(
                        _parse_docker_created_key(item.get("created"))
                    )
                except RollbackError as exc:
                    active_created_error = True
                    errors.append(
                        make_error(
                            STATUS_DEGRADED_METADATA_UNAVAILABLE,
                            "active_image_created_invalid",
                            f"{svc}: cannot establish active-window image Created metadata: {exc}",
                            service=svc,
                        )
                    )
        if historical_present:
            min_active_key = min(active_created_keys) if active_created_keys else None
            for hist_tag in historical_present:
                info = hist_map.get(hist_tag) or {}
                try:
                    hist_key = _parse_docker_created_key(info.get("created"))
                except RollbackError as exc:
                    errors.append(
                        make_error(
                            STATUS_DEGRADED_METADATA_UNAVAILABLE,
                            "historical_tag_metadata_invalid",
                            f"{svc}: historical tag {hist_tag} lacks valid Created metadata: {exc}",
                            service=svc,
                            tag=f"{repo}:{hist_tag}",
                        )
                    )
                    continue
                if min_active_key is not None and not (hist_key < min_active_key):
                    errors.append(
                        make_error(
                            STATUS_DEGRADED_CONFIG_MISMATCH,
                            "historical_tags_not_older_than_active_window",
                            f"{svc}: historical tag {hist_tag} image is not strictly older than oldest required active-window image; cleanup ordering cannot safely delete it",
                            service=svc,
                            tag=f"{repo}:{hist_tag}",
                        )
                    )

        projected_tags = set(actual_tags) | set(expected_tags)
        actual_non_current = sum(1 for tag in actual_tags if tag != current_source_tag)
        projected_non_current = sum(
            1 for tag in projected_tags if tag != current_source_tag
        )
        configured_keep = config.get("docker_images_to_keep")
        if not isinstance(configured_keep, int) or isinstance(configured_keep, bool):
            errors.append(
                make_error(
                    STATUS_DEGRADED_CONFIG_MISMATCH,
                    "docker_images_to_keep_invalid",
                    f"{svc}: docker_images_to_keep must be integer; got {configured_keep!r}",
                    service=svc,
                )
            )
            configured_keep = None
        elif configured_keep < REQUIRED_COOLIFY_NON_CURRENT_TAGS:
            errors.append(
                make_error(
                    STATUS_DEGRADED_CONFIG_MISMATCH,
                    "non_current_tags_exceed_capacity",
                    f"{svc}: configured keep={configured_keep} below required {REQUIRED_COOLIFY_NON_CURRENT_TAGS} active-window non-current tags",
                    service=svc,
                )
            )
        if configured_keep is not None and projected_non_current > configured_keep:
            if historical_present:
                errors.append(
                    make_error(
                        STATUS_DEGRADED_CONFIG_MISMATCH,
                        "historical_tags_pending_cleanup",
                        f"{svc}: {projected_non_current} projected non-current tag rows exceed docker_images_to_keep={configured_keep}; "
                        f"known historical tags waiting for Coolify cleanup: {historical_present[:10]}",
                        service=svc,
                    )
                )
            else:
                errors.append(
                    make_error(
                        STATUS_DEGRADED_CONFIG_MISMATCH,
                        "non_current_tags_exceed_capacity",
                        f"{svc}: projected {projected_non_current} non-current tag rows exceed docker_images_to_keep={configured_keep}",
                        service=svc,
                    )
                )
        report[svc] = {
            "repository": repo,
            "actual_tag_count": len(actual_tags),
            "expected_tag_count": len(expected_tags),
            "actual_non_current_tag_rows": actual_non_current,
            "observed_non_current_tag_rows": actual_non_current,
            "projected_non_current_tag_rows": projected_non_current,
            "required_non_current_tag_rows": REQUIRED_COOLIFY_NON_CURRENT_TAGS,
            "configured_docker_images_to_keep": configured_keep,
            "historical_tags_present": [
                {
                    "tag": tag,
                    "ref": f"{repo}:{tag}",
                    "deployment_id": (hist_map.get(tag) or {}).get("deployment_id"),
                    "commit": (hist_map.get(tag) or {}).get("commit"),
                    "kind": (hist_map.get(tag) or {}).get("kind"),
                    "image_id": (hist_map.get(tag) or {}).get("image_id"),
                    "created": (hist_map.get(tag) or {}).get("created"),
                }
                for tag in historical_present
            ],
            "historical_tag_count": len(historical_present),
            "unexpected_tags": unknown_tags,
            "capacity_pressure": bool(
                configured_keep is not None
                and projected_non_current > configured_keep
            ),
            "current_source_ref": current_source_ref,
            "current_source_in_use": current_source_in_use,
            "current_source_evidence_mode": evidence_mode,
            "current_source_evidence": evidence,
        }
    return errors, report


def validate_repository_capacity_live(
    project: str,
    entries: list[dict[str, Any]],
    config: dict[str, Any],
    *,
    require_all_tags: bool = False,
    history: list[dict[str, Any]] | None = None,
    repository_tags: dict[str, list[dict[str, str]]] | None = None,
    container_refs: list[str] | None = None,
    running_containers: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if repository_tags is None:
        repository_tags = list_repository_tags()
    if running_containers is None and container_refs is None:
        running_containers = list_running_project_containers(project)
    if history is None:
        history = load_coolify_deployment_history(project, config)
    catalog = build_historical_tag_catalog(
        project, history[ROLLBACK_TOTAL_DEPLOYMENTS:]
    )
    historical_metadata = inspect_present_historical_tags(
        project, repository_tags, catalog
    )
    return validate_repository_capacity(
        project,
        entries,
        config,
        repository_tags=repository_tags,
        container_refs=container_refs,
        running_containers=running_containers,
        historical_tags=historical_metadata,
        require_all_tags=require_all_tags,
    )


def evaluate_existing_manifest_state(
    project: str,
    manifest_path: Path,
    *,
    verify_images: bool = True,
    execute_image_checks: bool = True,
    host_prune_cron: Path = HOST_PRUNE_CRON_DEFAULT,
    repository_tags: dict[str, list[dict[str, str]]] | None = None,
    container_refs: list[str] | None = None,
    running_containers: list[dict[str, Any]] | None = None,
    history: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    errors: list[dict[str, Any]] = []
    manifest: dict[str, Any] | None = None
    config: dict[str, Any] | None = None
    role_states: dict[str, Any] = {}
    results: list[dict[str, Any]] = []
    repo_report: dict[str, Any] = {}
    manifest_path = validate_state_file_path(Path(manifest_path), "manifest")
    host_guard = check_host_prune_cron(host_prune_cron)
    if not host_guard["safe"]:
        errors.append(
            make_error(
                STATUS_DEGRADED_HOST_PRUNE_UNSAFE,
                "host_prune_unsafe",
                f"host Docker prune cron unsafe: {host_prune_cron}",
            )
        )
    try:
        manifest = load_manifest(manifest_path, expected_project=project)
    except ManifestInvalidError as exc:
        errors.extend(
            exc.details
            or [
                make_error(
                    STATUS_MANIFEST_INVALID,
                    exc.code or "manifest_invalid",
                    str(exc),
                )
            ]
        )
    if manifest is not None:
        try:
            config = load_coolify_config(project)
            if config["config_errors"]:
                errors.extend(config["config_errors"])
        except MetadataUnavailableError as exc:
            errors.extend(exc.details or [make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "coolify_metadata_unavailable", str(exc))])
            config = None
        except RollbackError as exc:
            errors.extend(exc.details or [make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "coolify_metadata_unavailable", str(exc))])
            config = None

    if manifest is not None and config is not None:
        manifest_app_id = manifest.get("coolify_application_id")
        if manifest_app_id != config.get("app_id"):
            errors.append(
                make_error(
                    STATUS_MANIFEST_INVALID,
                    "manifest_application_id_mismatch",
                    f"manifest application id {manifest_app_id!r} != live Coolify application id {config.get('app_id')!r}",
                )
            )

    if config is not None:
        try:
            if history is None:
                history = load_coolify_deployment_history(project, config)
        except MetadataUnavailableError as exc:
            errors.extend(
                exc.details
                or [
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_metadata_unavailable",
                        str(exc),
                    )
                ]
            )
            history = None
        except RollbackError as exc:
            errors.extend(
                exc.details
                or [
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "coolify_metadata_unavailable",
                        str(exc),
                    )
                ]
            )
            history = None
        if history is not None and len(history) < ROLLBACK_TOTAL_DEPLOYMENTS:
            errors.append(
                make_error(
                    STATUS_DEGRADED_METADATA_UNAVAILABLE,
                    "insufficient_finished_deployments",
                    f"found {len(history)} finished deployments; required {ROLLBACK_TOTAL_DEPLOYMENTS}",
                )
            )

    if manifest is not None:
        if history is not None and len(history) >= ROLLBACK_TOTAL_DEPLOYMENTS:
            entries_by_role = {entry["role"]: entry for entry in manifest["deployments"]}
            for idx, role in enumerate(ROLLBACK_ROLE_ORDER):
                live_dep = history[idx]
                entry = entries_by_role.get(role) or {}
                if (
                    entry.get("deployment_id") != live_dep.get("deployment_id")
                    or entry.get("commit") != live_dep.get("commit")
                ):
                    errors.append(
                        make_error(
                            STATUS_DEGRADED_CONFIG_MISMATCH,
                            "manifest_stale_against_coolify_history",
                            f"{role}: manifest deployment {entry.get('deployment_id')}/{entry.get('commit')} != latest Coolify deployment {live_dep.get('deployment_id')}/{live_dep.get('commit')}",
                            role=role,
                        )
                    )
        for entry in manifest["deployments"]:
            role = str(entry.get("role"))
            evaluation = evaluate_manifest_entry(
                entry,
                project,
                verify_images=verify_images,
                execute_image_checks=execute_image_checks,
            )
            errors.extend(evaluation["error_items"])
            role_states[role] = {
                "deployment_id": entry.get("deployment_id"),
                "deployment_uuid": entry.get("deployment_uuid"),
                "commit": entry.get("commit"),
                "verified": evaluation["verified"],
                "image_contents_verified": evaluation.get("image_contents_verified", False),
                "services": evaluation["services"],
            }
            results.append(
                {
                    "deployment_id": entry.get("deployment_id"),
                    "deployment_uuid": entry.get("deployment_uuid"),
                    "commit": entry.get("commit"),
                    "role": entry.get("role"),
                    "verified": evaluation["verified"],
                    "image_contents_verified": evaluation.get("image_contents_verified", False),
                    "errors": evaluation["errors"],
                }
            )
        if config is not None:
            try:
                capacity_errors, repo_report = validate_repository_capacity_live(
                    project,
                    manifest["deployments"],
                    config,
                    repository_tags=repository_tags,
                    container_refs=container_refs,
                    running_containers=running_containers,
                    history=history,
                    require_all_tags=True,
                )
                errors.extend(capacity_errors)
            except MetadataUnavailableError as exc:
                errors.extend(exc.details or [make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "docker_image_inventory_unavailable", str(exc))])
            except RollbackError as exc:
                errors.extend(exc.details or [make_error(STATUS_DEGRADED_METADATA_UNAVAILABLE, "docker_metadata_unavailable", str(exc))])

    status_code = classify_error_status(errors)
    manifest_valid = manifest is not None
    status = make_status_payload(
        project,
        manifest_path,
        status_code,
        errors,
        config=config,
        roles=role_states,
        repository_state=repo_report,
        manifest_data=manifest,
        manifest_valid=manifest_valid,
        manifest_matches_current_state=status_code == STATUS_HEALTHY,
    )
    return {
        "status": status,
        "results": results,
        "manifest": manifest,
        "config": config,
        "roles": role_states,
        "repository_state": repo_report,
        "host_prune_guard": host_guard,
        "errors": sorted(
            errors,
            key=lambda item: (
                str(item.get("status", "")),
                str(item.get("code", "")),
                str(item.get("role", "")),
                str(item.get("service", "")),
                str(item.get("tag", "")),
                str(item.get("detail", "")),
            ),
        ),
        "error_codes": status["error_codes"],
    }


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


def _error_status_for_exception(exc: Exception) -> str:
    if isinstance(exc, ManifestInvalidError):
        return STATUS_MANIFEST_INVALID
    if isinstance(exc, HostPruneUnsafeError):
        return STATUS_DEGRADED_HOST_PRUNE_UNSAFE
    if isinstance(exc, MetadataUnavailableError):
        return STATUS_DEGRADED_METADATA_UNAVAILABLE
    if isinstance(exc, ConfigMismatchError):
        return STATUS_DEGRADED_CONFIG_MISMATCH
    if isinstance(exc, MissingImageError):
        return STATUS_DEGRADED_MISSING_IMAGES
    return STATUS_SYNC_FAILED


def _exception_error_items(
    exc: Exception,
    *,
    role: str | None = None,
    service: str | None = None,
    default_status: str | None = None,
) -> list[dict[str, Any]]:
    status = default_status or _error_status_for_exception(exc)
    code = getattr(exc, "code", None) or "unexpected_sync_failure"
    details = list(getattr(exc, "details", None) or [])
    if details:
        adjusted = []
        for item in details:
            copied = dict(item)
            if role is not None and not copied.get("role"):
                copied["role"] = role
            if service is not None and not copied.get("service"):
                copied["service"] = service
            adjusted.append(copied)
        return adjusted
    return [make_error(status, code, str(exc), role=role, service=service)]


def _role_state_from_entry(entry: dict[str, Any], *, verified: bool) -> dict[str, Any]:
    services_state: dict[str, Any] = {}
    for svc in ROLLBACK_SERVICES:
        item = (entry.get("services") or {}).get(svc) or {}
        services_state[svc] = {
            "source_ref": item.get("source_ref"),
            "retained_ref": item.get("retained_ref"),
            "tag": item.get("tag"),
            "image_id": item.get("image_id"),
            "source_present": bool(item.get("source_ref")),
            "retained_present": bool(item.get("retained_ref")),
            "verified": verified,
        }
    return {
        "deployment_id": entry.get("deployment_id"),
        "deployment_uuid": entry.get("deployment_uuid"),
        "commit": entry.get("commit"),
        "verified": verified,
        "services": services_state,
    }


def _role_state_from_failure(project: str, role: str, dep: dict[str, Any]) -> dict[str, Any]:
    commit = str(dep.get("commit", ""))
    services_state: dict[str, Any] = {}
    try:
        tag, _ = make_predeploy_tag(dep.get("finished_at_raw", ""), commit)
    except RollbackError:
        tag = None
    for svc in ROLLBACK_SERVICES:
        services_state[svc] = {
            "source_ref": f"{project}_{svc}:{commit}" if commit else None,
            "retained_ref": f"{project}_{svc}:{tag}" if tag else None,
            "tag": tag,
            "image_id": None,
            "source_present": False,
            "retained_present": False,
            "verified": False,
        }
    return {
        "deployment_id": dep.get("deployment_id"),
        "deployment_uuid": dep.get("deployment_uuid"),
        "commit": commit or None,
        "verified": False,
        "services": services_state,
    }


def _build_sync_entry(project: str, role: str, dep: dict[str, Any]) -> dict[str, Any]:
    commit = validate_commit(str(dep["commit"]))
    tag, finished_iso = make_predeploy_tag(str(dep["finished_at_raw"]), commit)
    frontend_source = f"{project}_frontend:{commit}"
    backend_source = f"{project}_backend:{commit}"
    frontend_meta = inspect_image(frontend_source)
    if frontend_meta is None:
        raise MissingImageError(
            f"required source image missing: {frontend_source}",
            details=[
                make_error(
                    STATUS_DEGRADED_MISSING_IMAGES,
                    "source_image_missing",
                    f"required source image missing: {frontend_source}",
                    role=role,
                    service="frontend",
                    tag=frontend_source,
                )
            ],
        )
    backend_meta = inspect_image(backend_source)
    if backend_meta is None:
        raise MissingImageError(
            f"required source image missing: {backend_source}",
            details=[
                make_error(
                    STATUS_DEGRADED_MISSING_IMAGES,
                    "source_image_missing",
                    f"required source image missing: {backend_source}",
                    role=role,
                    service="backend",
                    tag=backend_source,
                )
            ],
        )
    try:
        frontend_verified = verify_frontend_image(frontend_source)
    except RollbackError as exc:
        raise MissingImageError(
            str(exc),
            details=[
                make_error(
                    STATUS_DEGRADED_MISSING_IMAGES,
                    "frontend_metadata_verification_failed",
                    str(exc),
                    role=role,
                    service="frontend",
                )
            ],
        ) from exc
    try:
        backend_verified = verify_backend_image(backend_source, commit)
    except RollbackError as exc:
        raise MissingImageError(
            str(exc),
            details=[
                make_error(
                    STATUS_DEGRADED_MISSING_IMAGES,
                    "backend_metadata_verification_failed",
                    str(exc),
                    role=role,
                    service="backend",
                )
            ],
        ) from exc
    frontend_retained = f"{project}_frontend:{tag}"
    backend_retained = f"{project}_backend:{tag}"
    return {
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


def _emit_sync_result(args: argparse.Namespace, status: dict[str, Any], transition: dict[str, Any] | None) -> None:
    if getattr(args, "quiet", False):
        if transition is not None:
            print(json.dumps(transition, sort_keys=True))
        return
    print(json.dumps(status, indent=2, sort_keys=True))


def _manifest_content_equal(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return {k: v for k, v in a.items() if k != "generated_at"} == {
        k: v for k, v in b.items() if k != "generated_at"
    }


def _raise_capacity_errors(
    errors: list[dict[str, Any]],
    *,
    allow_pending_cleanup: bool = False,
) -> list[dict[str, Any]]:
    pending = [
        item
        for item in errors
        if allow_pending_cleanup and item.get("code") == "historical_tags_pending_cleanup"
    ]
    blocking = [item for item in errors if item not in pending]
    if blocking:
        message = "; ".join(str(item.get("detail")) for item in blocking)
        if any(item.get("status") == STATUS_DEGRADED_CONFIG_MISMATCH for item in blocking):
            raise ConfigMismatchError(message, details=blocking)
        if all(item.get("status") == STATUS_MANIFEST_INVALID for item in blocking):
            raise ManifestInvalidError(message, details=blocking)
        raise RollbackError(message, details=blocking)
    return pending


def _precheck_retained_tags(planned_entries: list[dict[str, Any]]) -> None:
    errors: list[dict[str, Any]] = []
    for entry in planned_entries:
        role = str(entry.get("role"))
        for svc in ROLLBACK_SERVICES:
            item = entry["services"][svc]
            retained_ref = item["retained_ref"]
            existing = inspect_image(retained_ref)
            if existing is not None and existing.get("id") != item["image_id"]:
                errors.append(
                    make_error(
                        STATUS_DEGRADED_MISSING_IMAGES,
                        "retained_tag_collision",
                        f"retained tag collision before creation: {retained_ref} has {existing.get('id')} expected {item['image_id']}",
                        role=role,
                        service=svc,
                        tag=retained_ref,
                    )
                )
    if errors:
        raise MissingImageError(
            f"{len(errors)} retained tag collision(s) detected before any tag creation",
            details=errors,
        )


def _verify_planned_image_identities(planned_entries: list[dict[str, Any]]) -> None:
    errors: list[dict[str, Any]] = []
    for entry in planned_entries:
        role = str(entry.get("role"))
        for svc in ROLLBACK_SERVICES:
            item = entry["services"][svc]
            for key in ("source_ref", "retained_ref"):
                ref = item[key]
                meta = inspect_image(ref)
                if meta is None:
                    errors.append(
                        make_error(
                            STATUS_DEGRADED_MISSING_IMAGES,
                            "image_missing_revalidation",
                            f"{svc}: {key} missing during revalidation: {ref}",
                            role=role,
                            service=svc,
                            tag=ref,
                        )
                    )
                    continue
                if meta.get("id") != item["image_id"]:
                    errors.append(
                        make_error(
                            STATUS_DEGRADED_MISSING_IMAGES,
                            "image_identity_changed_revalidation",
                            f"{svc}: {key} image identity changed: {meta.get('id')} != {item['image_id']}",
                            role=role,
                            service=svc,
                            tag=ref,
                        )
                    )
                for digest in item.get("repo_digests") or []:
                    if digest not in (meta.get("repo_digests") or []):
                        errors.append(
                            make_error(
                                STATUS_DEGRADED_MISSING_IMAGES,
                                "repo_digest_changed_revalidation",
                                f"{svc}: {key} missing repo digest {digest}",
                                role=role,
                                service=svc,
                                tag=ref,
                            )
                        )
    if errors:
        raise MissingImageError(
            f"{len(errors)} image revalidation error(s)",
            details=errors,
        )


def _build_manifest_document(
    project: str,
    config: dict[str, Any],
    host_guard: dict[str, Any],
    entries: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "project": project,
        "coolify_application_id": config["app_id"],
        "policy": policy_descriptor(),
        "retention": {
            "previous_deployments_retained": ROLLBACK_PREVIOUS_DEPLOYMENTS,
            "total_retained_deployments": ROLLBACK_TOTAL_DEPLOYMENTS,
            "window": f"current deployment + {ROLLBACK_PREVIOUS_DEPLOYMENTS} previous successful deployments",
            "required_coolify_non_current_tags": REQUIRED_COOLIFY_NON_CURRENT_TAGS,
            "configured_docker_images_to_keep": config["docker_images_to_keep"],
            "historical_tag_policy": (
                "known older Coolify deployment tags are reported and tolerated only "
                "while strictly older than the oldest required active-window non-current "
                "image and within configured cleanup capacity or pending safe cleanup"
            ),
            "basis": [
                f"Fixed rollback policy: {ROLLBACK_TOTAL_DEPLOYMENTS} deployment sets independent of application_settings.docker_images_to_keep",
                f"Coolify 4.7.12 cleanup counts non-current Docker tag rows per repository; current two-tag scheme requires {REQUIRED_COOLIFY_NON_CURRENT_TAGS} non-current tag slots",
                f"application_settings.docker_images_to_keep={config['docker_images_to_keep']} validated against required {REQUIRED_COOLIFY_NON_CURRENT_TAGS}",
                "docs/release/DEPLOYMENT_GOVERNANCE.md section 2: Retain the last two pre-deploy snapshots",
            ],
            "host_prune_guard": host_guard,
            "restore_note": "Restoration uses retained immutable tags and never rebuilds previous releases; DB is not rolled back (additive-only migrations).",
        },
        "deployments": entries,
    }


def cmd_sync(args: argparse.Namespace) -> int:
    enforce_phase0_legacy_destructive_restriction("sync")
    project = validate_project(args.project)
    state_dir = Path(args.state_dir)
    manifest_path = Path(args.manifest) if args.manifest else state_dir / "manifest.json"
    status_path = Path(args.status) if getattr(args, "status", None) else manifest_path.parent / "status.json"
    try:
        with helper_lock(manifest_path.parent):
            return _cmd_sync_locked(args, project, state_dir, manifest_path, status_path)
    except Exception as exc:
        print(f"ERROR: rollback sync failed before status handling: {exc}", file=sys.stderr)
        return EXIT_INVALID_OR_UNEXPECTED


def _cmd_sync_locked(
    args: argparse.Namespace,
    project: str,
    state_dir: Path,
    manifest_path: Path,
    status_path: Path,
) -> int:
    enforce_phase0_legacy_destructive_restriction("sync")
    existing_manifest: dict[str, Any] | None = None
    config: dict[str, Any] | None = None
    role_states: dict[str, Any] = {}
    planned_entries: list[dict[str, Any]] = []
    archive_record: dict[str, str] | None = None
    last_repository_state: dict[str, Any] = {}
    manifest_path = validate_state_file_path(manifest_path, "manifest")
    status_path = validate_state_file_path(status_path, "status")
    try:
        if manifest_path.exists():
            existing_manifest = load_manifest(manifest_path, expected_project=project)
        host_guard = assert_host_prune_safe(Path(args.host_prune_cron))
        config = load_coolify_config(project)
        if config["config_errors"]:
            raise ConfigMismatchError(
                "; ".join(f"{item['code']}: {item['detail']}" for item in config["config_errors"]),
                details=config["config_errors"],
            )
        history = load_coolify_deployment_history(project, config)
        if len(history) < ROLLBACK_TOTAL_DEPLOYMENTS:
            raise MetadataUnavailableError(
                f"expected {ROLLBACK_TOTAL_DEPLOYMENTS} finished deployments for rollback policy; found {len(history)}",
                details=[
                    make_error(
                        STATUS_DEGRADED_METADATA_UNAVAILABLE,
                        "insufficient_finished_deployments",
                        f"found={len(history)} required={ROLLBACK_TOTAL_DEPLOYMENTS}",
                    )
                ],
            )
        deployments = history[:ROLLBACK_TOTAL_DEPLOYMENTS]
        role_errors: list[dict[str, Any]] = []
        for role, dep in zip(ROLLBACK_ROLE_ORDER, deployments):
            try:
                entry = _build_sync_entry(project, role, dep)
            except RollbackError as exc:
                role_errors.extend(_exception_error_items(exc, role=role))
                role_states[role] = _role_state_from_failure(project, role, dep)
                continue
            planned_entries.append(entry)
            role_states[role] = _role_state_from_entry(entry, verified=True)
        if role_errors:
            raise MissingImageError(
                f"{len(role_errors)} rollback role/preflight error(s)",
                details=role_errors,
            )
        if len(planned_entries) != ROLLBACK_TOTAL_DEPLOYMENTS:
            raise MissingImageError(
                f"expected {ROLLBACK_TOTAL_DEPLOYMENTS} rollback entries; got {len(planned_entries)}",
                details=[
                    make_error(
                        STATUS_DEGRADED_MISSING_IMAGES,
                        "incomplete_rollback_entries",
                        "not all three rollback roles could be prepared",
                    )
                ],
            )
        preview_manifest = _build_manifest_document(
            project, config, host_guard, planned_entries
        )
        preview_errors = validate_manifest_data(preview_manifest, project)
        if preview_errors:
            raise ManifestInvalidError(
                "; ".join(str(item.get("detail")) for item in preview_errors),
                details=preview_errors,
            )
        repository_tags_pre = list_repository_tags()
        running_pre = list_running_project_containers(project)
        historical_catalog = build_historical_tag_catalog(
            project, history[ROLLBACK_TOTAL_DEPLOYMENTS:]
        )
        historical_meta_pre = inspect_present_historical_tags(
            project, repository_tags_pre, historical_catalog
        )
        preflight_errors, preflight_report = validate_repository_capacity(
            project,
            planned_entries,
            config,
            repository_tags=repository_tags_pre,
            running_containers=running_pre,
            historical_tags=historical_meta_pre,
            require_all_tags=False,
        )
        last_repository_state = preflight_report
        _raise_capacity_errors(preflight_errors, allow_pending_cleanup=True)
        _precheck_retained_tags(planned_entries)
        for entry in planned_entries:
            for svc in ROLLBACK_SERVICES:
                item = entry["services"][svc]
                try:
                    create_or_verify_retained_tag(
                        item["source_ref"], item["retained_ref"], item["image_id"]
                    )
                except RollbackError as exc:
                    raise MissingImageError(
                        str(exc),
                        details=[
                            make_error(
                                STATUS_DEGRADED_MISSING_IMAGES,
                                "retained_tag_creation_failed",
                                str(exc),
                                role=entry.get("role"),
                                service=svc,
                                tag=item["retained_ref"],
                            )
                        ],
                    ) from exc
                retained_meta = inspect_image(item["retained_ref"])
                if retained_meta is None:
                    raise MissingImageError(
                        f"retained image missing after tag creation: {item['retained_ref']}",
                        details=[
                            make_error(
                                STATUS_DEGRADED_MISSING_IMAGES,
                                "retained_image_missing",
                                f"retained image missing after tag creation: {item['retained_ref']}",
                                role=entry.get("role"),
                                service=svc,
                                tag=item["retained_ref"],
                            )
                        ],
                    )
                if retained_meta["id"] != item["image_id"]:
                    raise MissingImageError(
                        f"retained image id mismatch: {retained_meta['id']} != {item['image_id']}",
                        details=[
                            make_error(
                                STATUS_DEGRADED_MISSING_IMAGES,
                                "image_id_mismatch",
                                f"retained image id mismatch: {retained_meta['id']} != {item['image_id']}",
                                role=entry.get("role"),
                                service=svc,
                                tag=item["retained_ref"],
                            )
                        ],
                    )
                for digest in item.get("repo_digests") or []:
                    if digest not in (retained_meta.get("repo_digests") or []):
                        raise MissingImageError(
                            f"recorded repo digest missing on retained image: {digest}",
                            details=[
                                make_error(
                                    STATUS_DEGRADED_MISSING_IMAGES,
                                    "recorded_repo_digest_missing",
                                    f"recorded repo digest missing on retained image: {digest}",
                                    role=entry.get("role"),
                                    service=svc,
                                )
                            ],
                        )
        repository_tags_final = list_repository_tags()
        running_final = list_running_project_containers(project)
        historical_meta_final = inspect_present_historical_tags(
            project, repository_tags_final, historical_catalog
        )
        final_errors, final_report = validate_repository_capacity(
            project,
            planned_entries,
            config,
            repository_tags=repository_tags_final,
            running_containers=running_final,
            historical_tags=historical_meta_final,
            require_all_tags=True,
        )
        last_repository_state = final_report
        pending_final = _raise_capacity_errors(final_errors, allow_pending_cleanup=True)
        if pending_final:
            raise ConfigMismatchError(
                "; ".join(str(item.get("detail")) for item in pending_final),
                details=pending_final,
            )
        entries = planned_entries
        manifest = _build_manifest_document(project, config, host_guard, entries)
        manifest_errors = validate_manifest_data(manifest, project)
        if manifest_errors:
            raise ManifestInvalidError(
                "; ".join(str(item.get("detail")) for item in manifest_errors),
                details=manifest_errors,
            )
        # Narrow the cleanup race window with a fresh pre-write revalidation.
        prewrite_tags = list_repository_tags()
        prewrite_running = list_running_project_containers(project)
        prewrite_historical = inspect_present_historical_tags(
            project, prewrite_tags, historical_catalog
        )
        prewrite_errors, prewrite_report = validate_repository_capacity(
            project,
            entries,
            config,
            repository_tags=prewrite_tags,
            running_containers=prewrite_running,
            historical_tags=prewrite_historical,
            require_all_tags=True,
        )
        last_repository_state = prewrite_report
        _raise_capacity_errors(prewrite_errors, allow_pending_cleanup=False)
        _verify_planned_image_identities(entries)
        changed = True
        if existing_manifest is not None and _manifest_content_equal(existing_manifest, manifest):
            manifest = existing_manifest
            changed = False
        else:
            manifest_errors = validate_manifest_data(manifest, project)
            if manifest_errors:
                raise ManifestInvalidError(
                    "; ".join(str(item.get("detail")) for item in manifest_errors),
                    details=manifest_errors,
                )
        if changed:
            if manifest_path.exists():
                archive_record = preserve_manifest_snapshot(manifest_path)
            write_manifest_atomic(manifest_path, manifest, expected_project=project)
        for entry in entries:
            role_states[str(entry["role"])] = _role_state_from_entry(entry, verified=True)
        status = make_status_payload(
            project,
            manifest_path,
            STATUS_HEALTHY,
            [],
            config=config,
            roles=role_states,
            repository_state=last_repository_state,
            manifest_data=manifest,
            manifest_valid=True,
            manifest_matches_current_state=True,
        )
        if archive_record is not None:
            status["preserved_manifest"] = archive_record
        try:
            status, transition = persist_status(status_path, status)
        except Exception as status_exc:
            print(f"ERROR: failed to persist rollback status: {status_exc}", file=sys.stderr)
            return EXIT_STATUS_PERSIST_FAILURE
        _emit_sync_result(args, status, transition)
        return EXIT_HEALTHY
    except Exception as exc:  # fail closed, persist status, never write partial manifest
        if isinstance(exc, RollbackError):
            errors = _exception_error_items(exc)
            status_code = classify_error_status(errors)
            unexpected = status_code == STATUS_SYNC_FAILED
        else:
            errors = [
                make_error(
                    STATUS_SYNC_FAILED,
                    "unexpected_sync_failure",
                    f"{type(exc).__name__}: {exc}",
                )
            ]
            status_code = STATUS_SYNC_FAILED
            unexpected = True
        for role_state in role_states.values():
            if isinstance(role_state, dict):
                role_state["verified"] = False
                for svc_state in (role_state.get("services") or {}).values():
                    if isinstance(svc_state, dict):
                        svc_state["verified"] = False
        status = make_status_payload(
            project,
            manifest_path,
            status_code,
            errors,
            config=config,
            roles=role_states,
            repository_state=last_repository_state,
            manifest_data=existing_manifest,
            manifest_valid=existing_manifest is not None,
            manifest_matches_current_state=False,
        )
        try:
            status, transition = persist_status(status_path, status)
            _emit_sync_result(args, status, transition)
        except Exception as status_exc:
            print(f"ERROR: failed to persist rollback status: {status_exc}", file=sys.stderr)
            return EXIT_STATUS_PERSIST_FAILURE
        return EXIT_INVALID_OR_UNEXPECTED if unexpected else EXIT_DEGRADED_PERSISTED


def cmd_verify(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    manifest_path = Path(args.manifest) if args.manifest else Path(args.state_dir) / "manifest.json"
    state = evaluate_existing_manifest_state(
        project,
        manifest_path,
        verify_images=True,
        host_prune_cron=Path(args.host_prune_cron),
    )
    status = state["status"]
    results = state["results"]
    if args.deployment_id is not None or args.role:
        selected_entry = None
        if state["manifest"] is not None:
            try:
                selected_entry = select_entry(state["manifest"], args.role, args.deployment_id)
            except RollbackError as exc:
                status = make_status_payload(
                    project,
                    manifest_path,
                    STATUS_MANIFEST_INVALID,
                    [make_error(STATUS_MANIFEST_INVALID, "invalid_role_or_deployment", str(exc))],
                    config=state["config"],
                    roles=state["roles"],
                    repository_state=state["repository_state"],
                    manifest_data=state["manifest"],
                    manifest_valid=True,
                    manifest_matches_current_state=False,
                )
                results = []
            if selected_entry is not None:
                results = [
                    item for item in results if item.get("deployment_id") == selected_entry.get("deployment_id")
                    and item.get("role") == selected_entry.get("role")
                ]
    payload = {
        "manifest": str(manifest_path),
        "project": project,
        "checked_at": status["evaluated_at"],
        "host_prune_guard": state["host_prune_guard"],
        "results": results,
        "verdict": status["verdict"],
        "status": status["status"],
        "error_codes": status["error_codes"],
        "errors": status["errors"],
        "missing_roles": status["missing_roles"],
        "missing_tags": status["missing_tags"],
        "policy": status["policy"],
        "required_coolify_non_current_tags": status["required_coolify_non_current_tags"],
        "configured_docker_images_to_keep": status["configured_docker_images_to_keep"],
        "coolify_config": status["coolify_config"],
        "roles": status["roles"],
        "repository_state": state["repository_state"],
    }
    print(json.dumps(payload, indent=2, sort_keys=True))
    return 0 if status["verdict"] == "PASS" and status["status"] == STATUS_HEALTHY else 1


def _status_failure_payload(
    project: str, code: str, errors: list[dict[str, Any]]
) -> dict[str, Any]:
    return {
        "schema_version": STATUS_SCHEMA_VERSION,
        "project": project,
        "evaluated_at": utc_now_iso(),
        "status": code,
        "verdict": "FAIL",
        "error_codes": sorted(
            {str(item.get("code")) for item in errors if item.get("code")}
        ),
        "errors": errors,
    }


ALLOWED_STATUS_CODES = {
    STATUS_HEALTHY,
    STATUS_DEGRADED_CONFIG_MISMATCH,
    STATUS_DEGRADED_MISSING_IMAGES,
    STATUS_DEGRADED_METADATA_UNAVAILABLE,
    STATUS_DEGRADED_HOST_PRUNE_UNSAFE,
    STATUS_SYNC_FAILED,
    STATUS_MANIFEST_INVALID,
}


def validate_status_payload_structure(
    payload: dict[str, Any], project: str, manifest_path: Path
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add(code: str, detail: str, status: str = STATUS_SYNC_FAILED) -> None:
        errors.append(make_error(status, code, detail))

    if payload.get("schema_version") != STATUS_SCHEMA_VERSION:
        add("status_schema_invalid", f"unsupported status schema_version: {payload.get('schema_version')!r}")
    if payload.get("project") != project:
        add("status_project_mismatch", f"status project {payload.get('project')!r} != expected {project!r}")
    evaluated_at = payload.get("evaluated_at")
    if not isinstance(evaluated_at, str) or not ISO_UTC_RE.match(evaluated_at):
        add("status_evaluated_at_invalid", f"invalid evaluated_at: {evaluated_at!r}")
    if payload.get("verdict") not in ("PASS", "FAIL"):
        add("status_verdict_invalid", f"invalid verdict: {payload.get('verdict')!r}")
    if payload.get("status") not in ALLOWED_STATUS_CODES:
        add("status_code_invalid", f"invalid status code: {payload.get('status')!r}")
    if payload.get("policy") != policy_descriptor():
        add("status_policy_mismatch", "status policy metadata inconsistent with fixed policy")
    if payload.get("required_coolify_non_current_tags") != REQUIRED_COOLIFY_NON_CURRENT_TAGS:
        add("status_retention_mismatch", "status required retention value mismatch")
    if not isinstance(payload.get("roles"), dict):
        add("status_roles_invalid", "status roles must be an object")
    if not isinstance(payload.get("repository_state"), dict):
        add("status_repository_state_invalid", "status repository_state must be an object")
    if not isinstance(payload.get("errors"), list):
        add("status_errors_invalid", "status errors must be a list")
    if not isinstance(payload.get("error_codes"), list) or not all(
        isinstance(x, str) for x in payload.get("error_codes", [])
    ):
        add("status_error_codes_invalid", "status error_codes must be a list of strings")
    try:
        count = payload.get("consecutive_failure_count")
        if not isinstance(count, int) or isinstance(count, bool) or count < 0:
            raise ValueError("invalid count")
    except (TypeError, ValueError):
        add("status_failure_count_invalid", "invalid consecutive_failure_count")
    expected_fp = status_semantic_fingerprint(payload)
    recorded_fp = payload.get("last_state_fingerprint")
    if not isinstance(recorded_fp, str) or recorded_fp != expected_fp:
        add("status_fingerprint_mismatch", "status fingerprint does not match status fields")
    manifest_info = payload.get("manifest")
    if not isinstance(manifest_info, dict):
        add(
            "status_manifest_descriptor_invalid",
            "status manifest descriptor missing/invalid",
            STATUS_MANIFEST_INVALID,
        )
    else:
        for key in ("present", "valid", "matches_current_state"):
            if not isinstance(manifest_info.get(key), bool):
                add(
                    f"status_manifest_{key}_invalid",
                    f"status manifest.{key} must be boolean",
                    STATUS_MANIFEST_INVALID,
                )
        if not isinstance(manifest_info.get("path"), str) or not manifest_info.get("path"):
            add(
                "status_manifest_path_invalid",
                "status manifest.path missing",
                STATUS_MANIFEST_INVALID,
            )
        else:
            recorded_raw = manifest_info.get("path")
            try:
                recorded_path = validate_state_file_path(
                    Path(recorded_raw), "status manifest reference"
                )
                if recorded_path.resolve() != Path(manifest_path).resolve():
                    add(
                        "status_manifest_path_mismatch",
                        f"status manifest.path {recorded_raw!r} != configured manifest {manifest_path}",
                        STATUS_MANIFEST_INVALID,
                    )
            except RollbackError as exc:
                add(
                    "status_manifest_path_invalid",
                    str(exc),
                    STATUS_MANIFEST_INVALID,
                )
        sha_value = manifest_info.get("sha256")
        if sha_value is not None and (
            not isinstance(sha_value, str) or not re.match(r"^[0-9a-f]{64}$", sha_value)
        ):
            add(
                "status_manifest_sha_invalid",
                "status manifest.sha256 invalid",
                STATUS_MANIFEST_INVALID,
            )
    migration_info = payload.get("migration")
    if migration_info is not None and not isinstance(migration_info, dict):
        add(
            "status_migration_invalid",
            "status migration metadata must be an object when present",
        )
    return errors


def check_status_freshness(payload: dict[str, Any]) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    value = payload.get("evaluated_at")
    if not isinstance(value, str) or not ISO_UTC_RE.match(value):
        return [
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "status_evaluated_at_invalid",
                f"invalid status evaluated_at: {value!r}",
            )
        ]
    try:
        evaluated = _dt.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=_dt.timezone.utc
        )
    except ValueError as exc:
        return [
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "status_evaluated_at_invalid",
                f"invalid status evaluated_at: {exc}",
            )
        ]
    now = _dt.datetime.now(_dt.timezone.utc)
    age = (now - evaluated).total_seconds()
    if age > STATUS_MAX_AGE_SECONDS:
        errors.append(
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "status_stale",
                f"status evaluated_at is {int(age)}s old; max allowed {STATUS_MAX_AGE_SECONDS}s",
            )
        )
    if age < -STATUS_FUTURE_SKEW_SECONDS:
        errors.append(
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "status_future_dated",
                f"status evaluated_at is {-int(age)}s in the future",
            )
        )
    return errors


def cmd_status(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    state_dir = Path(args.state_dir)
    manifest_path = validate_state_file_path(
        Path(args.manifest) if args.manifest else state_dir / "manifest.json", "manifest"
    )
    status_path = validate_state_file_path(
        Path(args.status) if getattr(args, "status", None) else manifest_path.parent / "status.json",
        "status",
    )
    check = bool(getattr(args, "check", False))
    payload: dict[str, Any]
    if not status_path.exists():
        payload = _status_failure_payload(
            project,
            STATUS_SYNC_FAILED,
            [
                make_error(
                    STATUS_SYNC_FAILED,
                    "status_missing",
                    f"rollback status file missing: {status_path}",
                )
            ],
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    try:
        parsed = json.loads(status_path.read_text(encoding="utf-8"))
        if not isinstance(parsed, dict):
            raise ValueError("status root is not an object")
    except (json.JSONDecodeError, OSError, UnicodeError, ValueError) as exc:
        payload = _status_failure_payload(
            project,
            STATUS_SYNC_FAILED,
            [
                make_error(
                    STATUS_SYNC_FAILED,
                    "status_invalid",
                    f"rollback status file unreadable: {exc}",
                )
            ],
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    if not check:
        print(json.dumps(parsed, indent=2, sort_keys=True))
        return EXIT_HEALTHY

    structural_errors = validate_status_payload_structure(
        parsed, project, manifest_path
    )
    if structural_errors:
        payload = _status_failure_payload(
            project,
            classify_error_status(structural_errors),
            structural_errors,
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    if parsed.get("status") != STATUS_HEALTHY or parsed.get("verdict") != "PASS":
        print(json.dumps(parsed, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    freshness_errors = check_status_freshness(parsed)
    if freshness_errors:
        payload = _status_failure_payload(
            project, classify_error_status(freshness_errors), freshness_errors
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    manifest_info = parsed["manifest"]
    if (
        not manifest_info.get("present")
        or not manifest_info.get("valid")
        or manifest_info.get("matches_current_state") is not True
    ):
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "status_manifest_claims_false",
                "persisted status claims manifest is not present/valid/current",
            )
        ]
        payload = _status_failure_payload(project, STATUS_MANIFEST_INVALID, errors)
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    try:
        manifest = load_manifest(manifest_path, expected_project=project)
    except ManifestInvalidError as exc:
        errors = exc.details or [
            make_error(STATUS_MANIFEST_INVALID, exc.code or "manifest_invalid", str(exc))
        ]
        payload = _status_failure_payload(
            project, STATUS_MANIFEST_INVALID, errors
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    actual_sha = sha256_file(manifest_path)
    if manifest_info.get("sha256") != actual_sha:
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "manifest_hash_mismatch",
                f"manifest sha256 {actual_sha} != status recorded {manifest_info.get('sha256')}",
            )
        ]
        payload = _status_failure_payload(project, STATUS_MANIFEST_INVALID, errors)
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    if manifest_info.get("schema_version") != manifest.get("schema_version"):
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "manifest_schema_mismatch",
                "status descriptor schema_version differs from actual manifest",
            )
        ]
        payload = _status_failure_payload(project, STATUS_MANIFEST_INVALID, errors)
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    try:
        live_state = evaluate_existing_manifest_state(
            project,
            manifest_path,
            verify_images=True,
            execute_image_checks=False,
            host_prune_cron=Path(
                getattr(args, "host_prune_cron", str(HOST_PRUNE_CRON_DEFAULT))
            ),
        )
    except MetadataUnavailableError as exc:
        errors = exc.details or [
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "live_reconciliation_unavailable",
                str(exc),
            )
        ]
        payload = _status_failure_payload(
            project, classify_error_status(errors), errors
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    except RollbackError as exc:
        errors = exc.details or [
            make_error(
                STATUS_DEGRADED_METADATA_UNAVAILABLE,
                "live_reconciliation_unavailable",
                str(exc),
            )
        ]
        payload = _status_failure_payload(
            project, classify_error_status(errors), errors
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    live_status = live_state["status"]
    if (
        live_status.get("status") != STATUS_HEALTHY
        or live_status.get("verdict") != "PASS"
        or live_state["errors"]
    ):
        errors = live_state["errors"] or [
            make_error(
                live_status.get("status") or STATUS_SYNC_FAILED,
                "live_state_not_healthy",
                "live reconciliation is not HEALTHY",
            )
        ]
        payload = _status_failure_payload(
            project,
            live_status.get("status") or classify_error_status(errors),
            errors,
        )
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    live_manifest_sha = (live_status.get("manifest") or {}).get("sha256")
    if live_manifest_sha != actual_sha:
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "live_manifest_hash_mismatch",
                "live manifest hash differs from persisted status hash",
            )
        ]
        payload = _status_failure_payload(project, STATUS_MANIFEST_INVALID, errors)
        print(json.dumps(payload, indent=2, sort_keys=True))
        return EXIT_DEGRADED_PERSISTED
    print(json.dumps(parsed, indent=2, sort_keys=True))
    return EXIT_HEALTHY


def _build_status_refresh_output(
    result: str,
    *,
    manifest_path: Path | None,
    status_path: Path | None,
    manifest_sha256_before: str | None = None,
    manifest_sha256_after: str | None = None,
    status_payload: dict[str, Any] | None = None,
    errors: list[dict[str, Any]] | None = None,
    preserved_status: dict[str, str] | None = None,
    status_persisted: bool = False,
    idempotent_noop: bool = False,
) -> dict[str, Any]:
    status_payload = status_payload if isinstance(status_payload, dict) else {}
    error_list = errors if errors is not None else list(status_payload.get("errors") or [])
    error_codes = (
        status_payload.get("error_codes")
        if status_payload
        else sorted({str(item.get("code")) for item in error_list if item.get("code")})
    )
    payload: dict[str, Any] = {
        "command": "status-refresh",
        "mode": "status-only",
        "result": result,
        "status_schema_version": STATUS_SCHEMA_VERSION,
        "status": status_payload.get("status"),
        "verdict": status_payload.get("verdict"),
        "error_codes": error_codes or [],
        "errors": error_list,
        "manifest_path": str(manifest_path) if manifest_path is not None else None,
        "status_path": str(status_path) if status_path is not None else None,
        "manifest_sha256_before": manifest_sha256_before,
        "manifest_sha256_after": manifest_sha256_after,
        "manifest_unchanged": bool(
            manifest_sha256_before is not None
            and manifest_sha256_before == manifest_sha256_after
        ),
        "preserved_status": preserved_status,
        "status_persisted": bool(status_persisted),
        "idempotent_noop": bool(idempotent_noop),
    }
    if status_payload.get("migration") is not None:
        payload["migration"] = status_payload.get("migration")
    return payload


def _emit_status_refresh(payload: dict[str, Any], exit_code: int) -> int:
    print(json.dumps(payload, indent=2, sort_keys=True))
    return exit_code


def cmd_status_refresh(args: argparse.Namespace) -> int:
    try:
        project = validate_project(getattr(args, "project", ""))
        state_dir = Path(args.state_dir)
        manifest_path = validate_state_file_path(
            Path(args.manifest) if getattr(args, "manifest", None) else state_dir / "manifest.json",
            "manifest",
        )
        status_path = validate_state_file_path(
            Path(args.status)
            if getattr(args, "status", None)
            else manifest_path.parent / "status.json",
            "status",
        )
        # Reject malformed/missing/symlinked manifests before acquiring/writing lock or status state.
        load_manifest(manifest_path, expected_project=project)
    except RollbackError as exc:
        errors = exc.details or [
            make_error(
                STATUS_MANIFEST_INVALID,
                getattr(exc, "code", None) or "invalid_status_refresh_path",
                str(exc),
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=None,
            status_path=None,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)
    try:
        with helper_lock(manifest_path.parent):
            return _cmd_status_refresh_locked(args, project, manifest_path, status_path)
    except LockTimeoutError as exc:
        errors = [
            make_error(
                STATUS_SYNC_FAILED,
                "helper_lock_timeout",
                str(exc),
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)
    except ManifestInvalidError as exc:
        errors = exc.details or [
            make_error(
                STATUS_MANIFEST_INVALID,
                exc.code or "manifest_invalid",
                str(exc),
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)
    except StatusPersistenceError as exc:
        errors = exc.details or [
            make_error(
                STATUS_SYNC_FAILED,
                exc.code or "status_persistence_failure",
                str(exc),
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_PERSISTENCE_FAILURE,
            manifest_path=manifest_path,
            status_path=status_path,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_STATUS_PERSIST_FAILURE)
    except RollbackError as exc:
        errors = exc.details or [
            make_error(
                STATUS_SYNC_FAILED,
                getattr(exc, "code", None) or "status_refresh_failed",
                str(exc),
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)
    except Exception as exc:
        errors = [
            make_error(
                STATUS_SYNC_FAILED,
                "unexpected_status_refresh_failure",
                f"{type(exc).__name__}: {exc}",
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)


def _cmd_status_refresh_locked(
    args: argparse.Namespace,
    project: str,
    manifest_path: Path,
    status_path: Path,
) -> int:
    host_prune_cron = Path(
        getattr(args, "host_prune_cron", str(HOST_PRUNE_CRON_DEFAULT))
    )
    # Pre-validate manifest completely before any evaluation or write path.
    load_manifest(manifest_path, expected_project=project)
    try:
        manifest_bytes_before = manifest_path.read_bytes()
    except OSError as exc:
        raise ManifestInvalidError(
            f"cannot read manifest bytes before status refresh: {exc}",
            code="manifest_unreadable",
        ) from exc
    manifest_sha_before = hashlib.sha256(manifest_bytes_before).hexdigest()

    state = evaluate_existing_manifest_state(
        project,
        manifest_path,
        verify_images=True,
        execute_image_checks=False,
        host_prune_cron=host_prune_cron,
    )
    status_payload = state["status"]
    status_code = status_payload.get("status")
    if status_code == STATUS_MANIFEST_INVALID:
        errors = state["errors"] or status_payload.get("errors") or [
            make_error(
                STATUS_MANIFEST_INVALID,
                "manifest_invalid",
                "manifest/live metadata produced MANIFEST_INVALID",
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            manifest_sha256_before=manifest_sha_before,
            manifest_sha256_after=sha256_file(manifest_path) if manifest_path.exists() else None,
            status_payload=status_payload,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)

    result_label = (
        STATUS_REFRESH_RESULT_HEALTHY
        if status_code == STATUS_HEALTHY
        else STATUS_REFRESH_RESULT_DEGRADED
    )
    manifest_sha_now = sha256_file(manifest_path) if manifest_path.exists() else None
    if manifest_sha_now != manifest_sha_before:
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "manifest_changed_during_status_evaluation",
                "manifest bytes/hash changed during read-only status evaluation",
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            manifest_sha256_before=manifest_sha_before,
            manifest_sha256_after=manifest_sha_now,
            status_payload=status_payload,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)

    # Idempotent no-op if an existing current-schema, fresh, semantically
    # identical status already represents this exact evaluated state.
    existing_status: dict[str, Any] | None = None
    if status_path.exists():
        try:
            parsed_existing = json.loads(status_path.read_text(encoding="utf-8"))
            if isinstance(parsed_existing, dict):
                existing_status = parsed_existing
        except (json.JSONDecodeError, OSError, UnicodeError):
            existing_status = None
    if existing_status is not None:
        existing_errors = validate_status_payload_structure(
            existing_status, project, manifest_path
        )
        if not existing_errors and not check_status_freshness(existing_status):
            if (
                existing_status.get("status") == status_payload.get("status")
                and existing_status.get("verdict") == status_payload.get("verdict")
                and status_semantic_fingerprint(existing_status)
                == status_semantic_fingerprint(status_payload)
            ):
                manifest_sha_after = sha256_file(manifest_path)
                payload = _build_status_refresh_output(
                    result_label,
                    manifest_path=manifest_path,
                    status_path=status_path,
                    manifest_sha256_before=manifest_sha_before,
                    manifest_sha256_after=manifest_sha_after,
                    status_payload=existing_status,
                    preserved_status=None,
                    status_persisted=True,
                    idempotent_noop=True,
                )
                return _emit_status_refresh(
                    payload,
                    EXIT_HEALTHY if result_label == STATUS_REFRESH_RESULT_HEALTHY else EXIT_DEGRADED_PERSISTED,
                )

    manifest_sha_prewrite = sha256_file(manifest_path)
    if manifest_sha_prewrite != manifest_sha_before:
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "manifest_changed_during_status_evaluation",
                "manifest bytes/hash changed before status persistence",
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            manifest_sha256_before=manifest_sha_before,
            manifest_sha256_after=manifest_sha_prewrite,
            status_payload=status_payload,
            errors=errors,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)

    preserved_status: dict[str, str] | None = None
    if status_path.exists():
        preserved_status = preserve_status_snapshot(status_path)
    status_payload["migration"] = {
        "mode": "status-only",
        "tool": "status-refresh",
        "status_schema_version": STATUS_SCHEMA_VERSION,
        "manifest_sha256": manifest_sha_before,
        "manifest_unchanged": True,
        "preserved_status": preserved_status,
    }
    try:
        persisted_status, _transition = persist_status(status_path, status_payload)
    except Exception as exc:
        raise StatusPersistenceError(
            f"failed to persist status-only refresh: {exc}"
        ) from exc
    manifest_sha_after = sha256_file(manifest_path)
    if manifest_sha_after != manifest_sha_before:
        errors = [
            make_error(
                STATUS_MANIFEST_INVALID,
                "manifest_changed_during_status_refresh",
                "manifest bytes/hash changed during status-only persistence",
            )
        ]
        payload = _build_status_refresh_output(
            STATUS_REFRESH_RESULT_INVALID,
            manifest_path=manifest_path,
            status_path=status_path,
            manifest_sha256_before=manifest_sha_before,
            manifest_sha256_after=manifest_sha_after,
            status_payload=persisted_status,
            errors=errors,
            preserved_status=preserved_status,
            status_persisted=True,
        )
        return _emit_status_refresh(payload, EXIT_INVALID_OR_UNEXPECTED)
    payload = _build_status_refresh_output(
        result_label,
        manifest_path=manifest_path,
        status_path=status_path,
        manifest_sha256_before=manifest_sha_before,
        manifest_sha256_after=manifest_sha_after,
        status_payload=persisted_status,
        preserved_status=preserved_status,
        status_persisted=True,
        idempotent_noop=False,
    )
    return _emit_status_refresh(
        payload,
        EXIT_HEALTHY if result_label == STATUS_REFRESH_RESULT_HEALTHY else EXIT_DEGRADED_PERSISTED,
    )


def require_valid_capacity(
    project: str, entries: list[dict[str, Any]], config: dict[str, Any]
) -> dict[str, Any]:
    errors, report = validate_repository_capacity_live(
        project, entries, config, require_all_tags=False
    )
    if errors:
        message = "; ".join(str(item.get("detail")) for item in errors)
        raise ConfigMismatchError(message, details=errors)
    return report


def cmd_select(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    manifest_path = validate_state_file_path(
        Path(args.manifest) if args.manifest else Path(args.state_dir) / "manifest.json",
        "manifest",
    )
    manifest = load_manifest(manifest_path, expected_project=project)
    if manifest.get("project") != project:
        raise ManifestInvalidError(f"manifest project {manifest.get('project')!r} != {project!r}")
    assert_host_prune_safe(Path(args.host_prune_cron))
    config = require_valid_coolify_config(project)
    entry = select_entry(manifest, args.role, args.deployment_id)
    require_valid_capacity(project, manifest["deployments"], config)
    evaluation = evaluate_manifest_entry(entry, project, verify_images=True)
    if not evaluation["verified"]:
        raise MissingImageError(
            "; ".join(evaluation["errors"]),
            details=evaluation["error_items"],
        )
    print(json.dumps(entry, indent=2, sort_keys=True))
    return 0


def cmd_render_restore(args: argparse.Namespace) -> int:
    enforce_phase0_legacy_destructive_restriction("render-restore")
    project = validate_project(args.project)
    manifest_path = validate_state_file_path(
        Path(args.manifest) if args.manifest else Path(args.state_dir) / "manifest.json",
        "manifest",
    )
    try:
        with helper_lock(manifest_path.parent):
            return _cmd_render_restore_locked(args, project, manifest_path)
    except LockTimeoutError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return EXIT_INVALID_OR_UNEXPECTED


def _cmd_render_restore_locked(
    args: argparse.Namespace, project: str, manifest_path: Path
) -> int:
    enforce_phase0_legacy_destructive_restriction("render-restore")
    manifest = load_manifest(manifest_path, expected_project=project)
    if manifest.get("project") != project:
        raise ManifestInvalidError(f"manifest project {manifest.get('project')!r} != {project!r}")
    assert_host_prune_safe(Path(args.host_prune_cron))
    config = require_valid_coolify_config(project)
    entry = select_entry(manifest, args.role, args.deployment_id)
    require_valid_capacity(project, manifest["deployments"], config)
    evaluation = evaluate_manifest_entry(entry, project, verify_images=True)
    if not evaluation["verified"]:
        raise MissingImageError(
            "; ".join(evaluation["errors"]),
            details=evaluation["error_items"],
        )
    out_path = Path(args.output) if args.output else Path(args.state_dir) / f"restore-{entry['role']}.override.yml"
    content = generate_override_yaml(entry)
    write_text_atomic_safe(out_path, content)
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


def revalidate_restore_target(
    project: str,
    manifest_path: Path,
    entry: dict[str, Any],
    *,
    host_prune_cron: Path,
    config: dict[str, Any],
    compose_file: Path,
    override_file: Path,
    compose_sha256: str,
    override_sha256: str,
    execute_image_checks: bool = True,
) -> dict[str, Any]:
    fresh_manifest = load_manifest(manifest_path, expected_project=project)
    if fresh_manifest.get("project") != project:
        raise ManifestInvalidError(
            f"manifest project {fresh_manifest.get('project')!r} != {project!r}"
        )
    fresh_entry = select_entry(
        fresh_manifest, entry.get("role"), entry.get("deployment_id")
    )
    if (
        fresh_entry.get("commit") != entry.get("commit")
        or fresh_entry.get("deployment_uuid") != entry.get("deployment_uuid")
        or fresh_entry.get("deployment_id") != entry.get("deployment_id")
    ):
        raise ManifestInvalidError(
            "manifest selected deployment identity changed before restore execution"
        )
    for svc in ROLLBACK_SERVICES:
        old_item = (entry.get("services") or {}).get(svc) or {}
        new_item = (fresh_entry.get("services") or {}).get(svc) or {}
        for key in ("source_ref", "retained_ref", "tag", "image_id"):
            if old_item.get(key) != new_item.get(key):
                raise MissingImageError(
                    f"{svc}: manifest {key} changed before restore execution: "
                    f"{old_item.get(key)!r} -> {new_item.get(key)!r}"
                )
    assert_host_prune_safe(host_prune_cron)
    fresh_config = require_valid_coolify_config(project)
    if fresh_config.get("app_id") != config.get("app_id"):
        raise ConfigMismatchError("Coolify application id changed before restore execution")
    require_valid_capacity(project, fresh_manifest["deployments"], fresh_config)
    evaluation = evaluate_manifest_entry(
        fresh_entry,
        project,
        verify_images=True,
        execute_image_checks=execute_image_checks,
    )
    if not evaluation["verified"]:
        raise MissingImageError(
            "; ".join(evaluation["errors"]),
            details=evaluation["error_items"],
        )
    if not compose_file.exists():
        raise RollbackError(f"compose file disappeared before restore: {compose_file}")
    if not override_file.exists():
        raise RollbackError(f"override file disappeared before restore: {override_file}")
    if sha256_file(compose_file) != compose_sha256:
        raise RollbackError("compose file changed before restore execution; refusing to proceed")
    if sha256_file(override_file) != override_sha256:
        raise RollbackError("override file changed before restore execution; refusing to proceed")
    return fresh_entry


# ---------------------------------------------------------------------------
# Gate 3C Stage 2: repository-only cleanup-quiescence contract
# ---------------------------------------------------------------------------


def _quiescence_now_utc() -> _dt.datetime:
    return _dt.datetime.now(_dt.timezone.utc)


def _quiescence_format_utc(value: _dt.datetime) -> str:
    if not isinstance(value, _dt.datetime) or value.tzinfo is None:
        raise QuiescenceConfigError("timezone-aware datetime required")
    return value.astimezone(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _quiescence_try_parse_utc(value: Any) -> _dt.datetime | None:
    if not isinstance(value, str) or not ISO_UTC_RE.match(value):
        return None
    try:
        return _dt.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=_dt.timezone.utc
        )
    except ValueError:
        return None


def _quiescence_parse_utc(value: Any, label: str) -> _dt.datetime:
    parsed = _quiescence_try_parse_utc(value)
    if parsed is None:
        raise QuiescenceConfigError(f"invalid {label} timestamp: {value!r}")
    return parsed


def _canonical_json_bytes(payload: Any) -> bytes:
    return json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    ).encode("utf-8")


def _payload_digest_without_field(payload: dict[str, Any], field: str) -> str:
    body = {key: value for key, value in payload.items() if key != field}
    return hashlib.sha256(_canonical_json_bytes(body)).hexdigest()


def _safe_quiescence_token(value: Any, label: str) -> str:
    if (
        not isinstance(value, str)
        or not QUIESCENCE_SAFE_TOKEN_RE.match(value)
        or ".." in value
        or "\n" in value
        or "\r" in value
    ):
        raise QuiescenceConfigError(f"invalid safe {label}: {value!r}")
    return value


def _is_safe_quiescence_token(value: Any) -> bool:
    try:
        _safe_quiescence_token(value, "token")
        return True
    except QuiescenceConfigError:
        return False


def _validate_quiescence_gate_path(value: Any, label: str = "gate path") -> str:
    if (
        not isinstance(value, str)
        or not QUIESCENCE_SAFE_PATH_RE.match(value)
        or "//" in value
        or ".." in value.split("/")
        or value.endswith("/")
    ):
        raise QuiescenceConfigError(f"unsafe or invalid {label}: {value!r}")
    return value


def _validate_quiescence_path(path: Path, label: str) -> Path:
    """Reject traversal and symlink components for quiescence state/evidence."""
    if not isinstance(path, Path):
        path = Path(path)
    raw = str(path)
    if not raw or "\x00" in raw:
        raise QuiescencePersistenceError(f"invalid {label} path: {raw!r}")
    if ".." in path.parts:
        raise QuiescencePersistenceError(f"unsafe path traversal in {label}: {raw!r}")
    if path.is_absolute():
        parts = path.parts
        current = Path(parts[0])
        rest = parts[1:]
    else:
        current = Path(".")
        rest = path.parts
    for part in rest:
        if part in ("", "."):
            continue
        current = current / part
        try:
            if current.is_symlink():
                raise QuiescencePersistenceError(
                    f"refusing symlink component for {label}: {current}"
                )
        except OSError as exc:
            raise QuiescencePersistenceError(
                f"cannot validate {label} path component {current}: {exc}"
            ) from exc
    return path


def _write_quiescence_atomic(path: Path, data: bytes, *, mode: int = 0o600) -> None:
    """Atomic, fsynced persistence for quiescence state/evidence files."""
    path = _validate_quiescence_path(path, "quiescence output")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise QuiescencePersistenceError(f"cannot create quiescence directory {path.parent}: {exc}") from exc
    if path.parent.is_symlink():
        raise QuiescencePersistenceError(f"refusing symlink quiescence directory: {path.parent}")
    tmp_path: str | None = None
    try:
        fd, tmp_path = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp_path, mode)
        os.replace(tmp_path, path)
        tmp_path = None
        try:
            dir_fd = os.open(str(path.parent), os.O_RDONLY)
        except OSError:
            dir_fd = None
        if dir_fd is not None:
            try:
                os.fsync(dir_fd)
            except OSError:
                pass
            finally:
                os.close(dir_fd)
    except OSError as exc:
        raise QuiescencePersistenceError(f"failed to persist {path}: {exc}") from exc
    finally:
        if tmp_path is not None:
            try:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
            except OSError:
                pass


def _validate_quiescence_transition(current_state: str, target_state: str) -> None:
    if current_state not in QUIESCENCE_STATES:
        raise QuiescenceTransitionError(f"unknown current quiescence state: {current_state!r}")
    if target_state not in QUIESCENCE_STATES:
        raise QuiescenceTransitionError(f"unknown target quiescence state: {target_state!r}")
    if target_state not in QUIESCENCE_LEGAL_TRANSITIONS.get(current_state, set()):
        raise QuiescenceTransitionError(
            f"illegal quiescence transition: {current_state} -> {target_state}"
        )


def _seal_state_payload(payload: dict[str, Any]) -> dict[str, Any]:
    stamped = copy.deepcopy(payload)
    stamped.pop("state_integrity_hash", None)
    stamped["state_integrity_hash"] = _payload_digest_without_field(
        stamped, "state_integrity_hash"
    )
    return stamped


def quiescence_state_payload_errors(payload: Any) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add(code: str, detail: str) -> None:
        errors.append({"code": code, "detail": detail})

    if not isinstance(payload, dict):
        add("state_not_object", "quiescence state root must be an object")
        return errors
    if payload.get("schema_version") != QUIESCENCE_STATE_SCHEMA_VERSION:
        add("state_schema_invalid", f"unsupported schema_version: {payload.get('schema_version')!r}")
    state_value = payload.get("state")
    if state_value not in QUIESCENCE_STATES:
        add("state_value_invalid", f"invalid state: {state_value!r}")
    for key in (
        "acquisition_id",
        "owner",
        "host_identity",
        "created_at",
        "last_verified_at",
        "lease_expires_at",
        "evidence_digest",
        "evidence_path",
        "context",
        "transition_history",
        "release",
        "recovery_reason",
        "failure_reason",
        "state_integrity_hash",
    ):
        if key not in payload:
            add("state_missing_field", f"missing state field: {key}")
    recorded_hash = payload.get("state_integrity_hash")
    if not isinstance(recorded_hash, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(recorded_hash):
        add("state_integrity_hash_invalid", "state_integrity_hash must be 64 lowercase hex chars")
    else:
        expected_hash = _payload_digest_without_field(payload, "state_integrity_hash")
        if recorded_hash != expected_hash:
            add("state_integrity_hash_mismatch", "state integrity hash does not match state payload")
    created_at = payload.get("created_at")
    if _quiescence_try_parse_utc(created_at) is None:
        add("state_created_at_invalid", f"invalid created_at: {created_at!r}")
    for key in ("last_verified_at", "lease_expires_at"):
        value = payload.get(key)
        if value is not None and _quiescence_try_parse_utc(value) is None:
            add(f"state_{key}_invalid", f"invalid {key}: {value!r}")
    history = payload.get("transition_history")
    if not isinstance(history, list) or not history:
        add("state_history_invalid", "transition_history must be a non-empty list")
    else:
        previous_target: str | None = None
        for index, item in enumerate(history):
            if not isinstance(item, dict):
                add("state_history_entry_invalid", f"history entry {index} is not an object")
                continue
            from_state = item.get("from")
            to_state = item.get("to")
            if not isinstance(to_state, str) or to_state not in QUIESCENCE_STATES:
                add("state_history_to_invalid", f"history entry {index} has invalid to state")
            if from_state == "UNKNOWN":
                if to_state != QUIESCENCE_STATE_RECOVERY_REQUIRED:
                    add("state_history_unknown_transition_invalid", "UNKNOWN history entry must target RECOVERY_REQUIRED")
            elif not isinstance(from_state, str) or from_state not in QUIESCENCE_STATES:
                add("state_history_from_invalid", f"history entry {index} has invalid from state")
            else:
                try:
                    _validate_quiescence_transition(from_state, str(to_state))
                except QuiescenceTransitionError:
                    add("state_history_illegal_transition", f"history entry {index} is not a legal transition")
            if index == 0 and from_state not in (QUIESCENCE_STATE_IDLE, "UNKNOWN"):
                add("state_history_initial_invalid", "first history entry must start from IDLE or UNKNOWN")
            if previous_target is not None and from_state != previous_target:
                add("state_history_continuity_invalid", f"history entry {index} does not continue prior state")
            previous_target = str(to_state) if isinstance(to_state, str) else None
            if _quiescence_try_parse_utc(item.get("at")) is None:
                add("state_history_at_invalid", f"history entry {index} has invalid timestamp")
            if not isinstance(item.get("reason"), str) or not item.get("reason", "").strip():
                add("state_history_reason_invalid", f"history entry {index} missing reason")
            if not isinstance(item.get("actor"), str) or not item.get("actor", "").strip():
                add("state_history_actor_invalid", f"history entry {index} missing actor")
        if isinstance(state_value, str) and previous_target != state_value:
            add("state_history_final_mismatch", "last transition target does not match current state")
    acq_id = payload.get("acquisition_id")
    if acq_id is not None and (
        not isinstance(acq_id, str) or not QUIESCENCE_ACQUISITION_ID_RE.match(acq_id)
    ):
        add("state_acquisition_id_invalid", f"invalid acquisition_id: {acq_id!r}")
    owner = payload.get("owner")
    if owner is not None:
        if not isinstance(owner, dict):
            add("state_owner_invalid", "owner must be an object or null")
        else:
            for key in ("identity", "role", "instance_id", "process_start", "boot_id"):
                if not _is_safe_quiescence_token(owner.get(key)):
                    add("state_owner_field_invalid", f"owner.{key} invalid")
            if not isinstance(owner.get("pid"), int) or isinstance(owner.get("pid"), bool) or owner.get("pid", 0) <= 0:
                add("state_owner_pid_invalid", "owner.pid must be positive int")
            if not isinstance(owner.get("uid"), int) or isinstance(owner.get("uid"), bool) or owner.get("uid", -1) < 0:
                add("state_owner_uid_invalid", "owner.uid must be non-negative int")
    host_identity = payload.get("host_identity")
    if host_identity is not None and not isinstance(host_identity, dict):
        add("state_host_identity_invalid", "host_identity must be object or null")
    context = payload.get("context")
    if context is not None and not isinstance(context, dict):
        add("state_context_invalid", "context must be object or null")
    elif isinstance(context, dict):
        try:
            normalized_state_context = _normalize_quiescence_context(context)
            if (
                normalized_state_context.get("target_aware_contract_version")
                == TARGET_DESCRIPTOR_CONTRACT_VERSION
            ):
                target_desc = quiescence_target_descriptor(normalized_state_context)
                if target_desc.get("acquisition_id") != acq_id:
                    add(
                        "state_target_acquisition_mismatch",
                        "state target descriptor acquisition_id does not match state acquisition_id",
                    )
                if host_identity is not None and target_desc.get("host_identity") != host_identity:
                    add(
                        "state_target_host_mismatch",
                        "state target descriptor host identity does not match state host identity",
                    )
        except Exception as exc:
            add("state_context_target_invalid", f"state context target descriptor invalid: {exc}")
    evidence_digest = payload.get("evidence_digest")
    if evidence_digest is not None and (
        not isinstance(evidence_digest, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(evidence_digest)
    ):
        add("state_evidence_digest_invalid", "evidence_digest invalid")
    evidence_path = payload.get("evidence_path")
    if evidence_path is not None and (not isinstance(evidence_path, str) or not evidence_path):
        add("state_evidence_path_invalid", "evidence_path invalid")
    if state_value == QUIESCENCE_STATE_IDLE:
        if acq_id is not None or owner is not None or host_identity is not None or evidence_digest is not None or evidence_path is not None or context is not None:
            add("state_idle_not_clean", "IDLE state must not retain active acquisition/evidence fields")
        if payload.get("recovery_reason") is not None or payload.get("failure_reason") is not None:
            add("state_idle_failure_fields", "IDLE state must not retain active failure/recovery reason")
    elif state_value in (QUIESCENCE_STATE_HELD, QUIESCENCE_STATE_RELEASING):
        if acq_id is None or owner is None or host_identity is None or context is None:
            add("state_held_fields_missing", f"{state_value} state requires acquisition owner/context")
        if evidence_digest is None or evidence_path is None:
            add("state_held_evidence_missing", f"{state_value} state requires evidence binding")
        if payload.get("last_verified_at") is None or payload.get("lease_expires_at") is None:
            add("state_held_lease_missing", f"{state_value} state requires last_verified_at and lease_expires_at")
    elif state_value == QUIESCENCE_STATE_RECOVERY_REQUIRED and acq_id is None:
        if not isinstance(payload.get("recovery_reason"), str) or not payload.get("recovery_reason"):
            add("state_recovery_reason_missing", "RECOVERY_REQUIRED must record recovery_reason")
    else:
        if acq_id is not None and (owner is None or host_identity is None or context is None):
            add("state_owner_context_missing", f"{state_value} with acquisition_id requires owner/host/context")
    release = payload.get("release")
    if release is not None and not isinstance(release, dict):
        add("state_release_invalid", "release must be object or null")
    for key in ("recovery_reason", "failure_reason"):
        value = payload.get(key)
        if value is not None and (not isinstance(value, str) or not value.strip()):
            add(f"state_{key}_invalid", f"{key} must be non-empty string or null")
    return errors


def _validate_quiescence_state_payload(payload: Any) -> dict[str, Any]:
    errors = quiescence_state_payload_errors(payload)
    if errors:
        raise QuiescenceStateCorruptError(
            "; ".join(err["detail"] for err in errors[:6]),
            details=errors,
        )
    return payload


class QuiescenceOwnerLockHandle:
    """Keeps an exclusive owner flock alive across the HELD critical section."""

    def __init__(self, path: Path, fd: int):
        self.path = path
        self._fd: int | None = fd
        self._detached = False

    def detach(self) -> None:
        """Prevent the context manager finally-block from unlocking on exit."""
        self._detached = True

    @property
    def is_detached(self) -> bool:
        return self._detached

    def release(self) -> None:
        fd = self._fd
        self._fd = None
        if fd is None:
            return
        try:
            if fcntl is not None:
                fcntl.flock(fd, fcntl.LOCK_UN)
            elif msvcrt is not None:  # pragma: no cover - Windows local only
                os.lseek(fd, 0, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        try:
            os.close(fd)
        except OSError:
            pass


class QuiescenceStateStore:
    """Testable durable state/evidence store for a future root-owned state dir.

    Stage 2 uses only temporary/synthetic directories in tests. No Production
    state directory is created or touched by this implementation alone.
    """

    def __init__(
        self,
        state_dir: Path,
        *,
        lock_timeout: float | None = None,
        poll: float = LOCK_POLL_SECONDS,
    ):
        self.state_dir = Path(state_dir)
        self.state_path = self.state_dir / QUIESCENCE_STATE_FILE_NAME
        self.lock_path = self.state_dir / QUIESCENCE_LOCK_FILE_NAME
        self.evidence_dir = self.state_dir / QUIESCENCE_EVIDENCE_DIR_NAME
        self.lock_timeout = float(
            LOCK_TIMEOUT_SECONDS if lock_timeout is None else lock_timeout
        )
        self.poll = float(poll)

    def _secure(self, path: Path, label: str) -> Path:
        return _validate_quiescence_path(path, label)

    def ensure_directories(self) -> None:
        self._secure(self.state_dir, "quiescence state directory")
        try:
            self.state_dir.mkdir(parents=True, exist_ok=True)
            os.chmod(self.state_dir, 0o700)
        except OSError as exc:
            raise QuiescencePersistenceError(
                f"cannot prepare quiescence state directory {self.state_dir}: {exc}"
            ) from exc
        if not self.state_dir.is_dir():
            raise QuiescencePersistenceError(
                f"quiescence state path is not a directory: {self.state_dir}"
            )
        self._secure(self.evidence_dir, "quiescence evidence directory")
        try:
            self.evidence_dir.mkdir(parents=True, exist_ok=True)
            os.chmod(self.evidence_dir, 0o700)
        except OSError as exc:
            raise QuiescencePersistenceError(
                f"cannot prepare quiescence evidence directory {self.evidence_dir}: {exc}"
            ) from exc
        if not self.evidence_dir.is_dir():
            raise QuiescencePersistenceError(
                f"quiescence evidence path is not a directory: {self.evidence_dir}"
            )

    @contextlib.contextmanager
    def owner_lock(
        self,
        *,
        timeout: float | None = None,
        poll: float | None = None,
    ):
        self.ensure_directories()
        self._secure(self.lock_path, "quiescence owner lock")
        if self.lock_path.exists() and not self.lock_path.is_file():
            raise QuiescencePersistenceError(
                f"quiescence owner lock is not a regular file: {self.lock_path}"
            )
        flags = os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0)
        try:
            fd = os.open(str(self.lock_path), flags, 0o600)
        except OSError as exc:
            raise QuiescencePersistenceError(
                f"cannot open quiescence owner lock {self.lock_path}: {exc}"
            ) from exc
        lock_handle = QuiescenceOwnerLockHandle(self.lock_path, fd)
        locked = False
        effective_timeout = self.lock_timeout if timeout is None else float(timeout)
        effective_poll = self.poll if poll is None else float(poll)
        try:
            try:
                os.chmod(self.lock_path, 0o600)
            except OSError:
                pass
            deadline = time.monotonic() + max(0.0, effective_timeout)
            while True:
                try:
                    if fcntl is not None:
                        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    elif msvcrt is not None:  # pragma: no cover - Windows local only
                        os.lseek(fd, 0, os.SEEK_SET)
                        msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    else:  # pragma: no cover
                        raise QuiescenceLockTimeoutError("no supported locking primitive")
                    locked = True
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        raise QuiescenceLockTimeoutError(
                            f"timed out after {effective_timeout}s waiting for quiescence owner lock"
                        )
                    time.sleep(effective_poll)
                except OSError as exc:
                    if isinstance(exc, QuiescenceLockTimeoutError):
                        raise
                    if time.monotonic() >= deadline:
                        raise QuiescenceLockTimeoutError(
                            f"timed out waiting for quiescence owner lock: {exc}"
                        ) from exc
                    time.sleep(effective_poll)
            yield lock_handle
        finally:
            if locked and not lock_handle.is_detached:
                lock_handle.release()
            elif not locked:
                try:
                    os.close(fd)
                except OSError:
                    pass

    def load_state(self) -> dict[str, Any] | None:
        self._secure(self.state_path, "quiescence state")
        if not self.state_path.exists():
            return None
        if not self.state_path.is_file():
            raise QuiescenceStateCorruptError(
                f"quiescence state path is not a regular file: {self.state_path}"
            )
        try:
            raw = self.state_path.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as exc:
            raise QuiescenceStateCorruptError(
                f"corrupt quiescence state unreadable {self.state_path}: {exc}"
            ) from exc
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise QuiescenceStateCorruptError(
                f"corrupt quiescence state is not valid JSON {self.state_path}: {exc}"
            ) from exc
        return _validate_quiescence_state_payload(payload)

    def save_state(self, state: dict[str, Any]) -> dict[str, Any]:
        self.ensure_directories()
        self._secure(self.state_path, "quiescence state")
        if self.state_path.exists():
            if not self.state_path.is_file():
                raise QuiescencePersistenceError(
                    f"existing quiescence state is not a regular file: {self.state_path}"
                )
            try:
                existing = self.state_path.read_bytes()
            except OSError as exc:
                raise QuiescencePersistenceError(
                    f"cannot read existing quiescence state for archive: {exc}"
                ) from exc
            archive_sha = hashlib.sha256(existing).hexdigest()
            archive_path = self._secure(
                self.evidence_dir / f"quiescence-state-{archive_sha[:16]}.json",
                "quiescence state archive",
            )
            try:
                if archive_path.exists():
                    if not archive_path.is_file():
                        raise QuiescencePersistenceError(
                            f"quiescence state archive collision at {archive_path}"
                        )
                    if archive_path.read_bytes() != existing:
                        raise QuiescencePersistenceError(
                            f"quiescence state archive collision at {archive_path} for sha256 {archive_sha}"
                        )
                else:
                    _write_quiescence_atomic(archive_path, existing, mode=0o600)
            except QuiescencePersistenceError:
                raise
            except OSError as exc:
                raise QuiescencePersistenceError(
                    f"failed to archive previous quiescence state: {exc}"
                ) from exc
        stamped = _seal_state_payload(state)
        errors = quiescence_state_payload_errors(stamped)
        if errors:
            raise QuiescencePersistenceError(
                "refusing to persist invalid quiescence state: "
                + "; ".join(err["detail"] for err in errors[:4]),
                details=errors,
            )
        encoded = (json.dumps(stamped, indent=2, sort_keys=True) + "\n").encode("utf-8")
        _write_quiescence_atomic(self.state_path, encoded, mode=0o600)
        return stamped

    def store_evidence(self, evidence: dict[str, Any]) -> dict[str, str]:
        self.ensure_directories()
        acq_id = evidence.get("acquisition_id")
        if not isinstance(acq_id, str) or not QUIESCENCE_ACQUISITION_ID_RE.match(acq_id):
            raise QuiescencePersistenceError(
                f"invalid acquisition id for evidence storage: {acq_id!r}"
            )
        encoded = (json.dumps(evidence, indent=2, sort_keys=True) + "\n").encode("utf-8")
        evidence_hash = evidence.get("evidence_hash")
        if not isinstance(evidence_hash, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(evidence_hash):
            raise QuiescenceEvidenceError("evidence_hash missing or invalid")
        path = self._secure(
            self.evidence_dir / f"quiescence-evidence-{acq_id}-{evidence_hash[:16]}.json",
            "quiescence evidence",
        )
        try:
            if path.exists():
                if not path.is_file():
                    raise QuiescencePersistenceError(
                        f"quiescence evidence path collision at {path}"
                    )
                existing_bytes = path.read_bytes()
                if existing_bytes != encoded:
                    try:
                        parsed_existing = json.loads(existing_bytes.decode("utf-8"))
                    except Exception:
                        parsed_existing = None
                    if not isinstance(parsed_existing, dict) or parsed_existing.get("evidence_hash") != evidence_hash:
                        raise QuiescencePersistenceError(
                            f"quiescence evidence collision at {path} for acquisition {acq_id}"
                        )
                file_sha = hashlib.sha256(path.read_bytes()).hexdigest()
            else:
                _write_quiescence_atomic(path, encoded, mode=0o600)
                file_sha = hashlib.sha256(encoded).hexdigest()
        except QuiescencePersistenceError:
            raise
        except OSError as exc:
            raise QuiescencePersistenceError(
                f"failed to store quiescence evidence {path}: {exc}"
            ) from exc
        return {
            "path": str(path),
            "evidence_hash": evidence_hash,
            "file_sha256": file_sha,
        }

    def load_evidence(self, path: Path | str) -> dict[str, Any]:
        path = self._secure(Path(path), "quiescence evidence")
        try:
            resolved_parent = path.parent.resolve()
            expected_parent = self.evidence_dir.resolve()
        except OSError as exc:
            raise QuiescencePersistenceError(
                f"cannot resolve quiescence evidence path: {exc}"
            ) from exc
        if resolved_parent != expected_parent:
            raise QuiescenceEvidenceError(
                f"quiescence evidence path escapes evidence directory: {path}"
            )
        if not path.exists():
            raise QuiescenceEvidenceError(f"quiescence evidence file missing: {path}")
        if not path.is_file():
            raise QuiescenceEvidenceError(f"quiescence evidence is not a regular file: {path}")
        try:
            raw = path.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as exc:
            raise QuiescenceEvidenceError(
                f"cannot read quiescence evidence {path}: {exc}"
            ) from exc
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise QuiescenceEvidenceError(
                f"quiescence evidence is not valid JSON {path}: {exc}"
            ) from exc
        if not isinstance(parsed, dict):
            raise QuiescenceEvidenceError("quiescence evidence root is not an object")
        return parsed

    def enter_recovery_from_corruption(self, reason: str) -> dict[str, Any]:
        self.ensure_directories()
        now = _quiescence_format_utc(_quiescence_now_utc())
        recovery_state = {
            "schema_version": QUIESCENCE_STATE_SCHEMA_VERSION,
            "state": QUIESCENCE_STATE_RECOVERY_REQUIRED,
            "acquisition_id": None,
            "owner": None,
            "host_identity": None,
            "created_at": now,
            "acquired_at": None,
            "held_at": None,
            "last_verified_at": None,
            "lease_expires_at": None,
            "evidence_digest": None,
            "evidence_path": None,
            "context": None,
            "transition_history": [
                {
                    "from": "UNKNOWN",
                    "to": QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    "at": now,
                    "reason": str(reason or "corrupt quiescence state detected"),
                    "actor": "quiescence_state_store",
                    "acquisition_id": None,
                }
            ],
            "release": None,
            "recovery_reason": str(reason or "corrupt quiescence state detected"),
            "failure_reason": None,
        }
        return self.save_state(recovery_state)


def load_quiescence_evidence_file(
    path: Path, *, allowed_dir: Path | None = None
) -> dict[str, Any]:
    """Safe evidence-file loader for synthetic tests; rejects traversal/symlinks."""
    path = _validate_quiescence_path(path, "quiescence evidence")
    if allowed_dir is not None:
        allowed = _validate_quiescence_path(allowed_dir, "quiescence evidence directory")
        try:
            if path.parent.resolve() != allowed.resolve():
                raise QuiescenceEvidenceError(
                    f"quiescence evidence path escapes allowed directory: {path}"
                )
        except OSError as exc:
            raise QuiescenceEvidenceError(f"cannot validate evidence path: {exc}") from exc
    if not path.exists() or not path.is_file():
        raise QuiescenceEvidenceError(f"quiescence evidence file missing/not regular: {path}")
    try:
        parsed = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise QuiescenceEvidenceError(f"invalid quiescence evidence file {path}: {exc}") from exc
    if not isinstance(parsed, dict):
        raise QuiescenceEvidenceError("quiescence evidence root is not an object")
    return parsed


def _target_descriptor_require_keys(value: Any, keys: tuple[str, ...], label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise QuiescenceConfigError(f"{label} must be an object")
    missing = [key for key in keys if key not in value]
    if missing:
        raise QuiescenceConfigError(f"{label} missing required fields: {missing}")
    extra = sorted(set(value.keys()) - set(keys))
    if extra:
        raise QuiescenceConfigError(f"{label} contains unexpected fields: {extra}")
    return value


def _target_descriptor_validate_image_id(value: Any, label: str) -> str:
    if not isinstance(value, str) or not IMAGE_ID_RE.match(value):
        raise QuiescenceConfigError(f"{label} invalid image_id: {value!r}")
    return value


def _target_descriptor_validate_ref(value: Any, label: str) -> str:
    try:
        return validate_runtime_image_ref(value)
    except RollbackError as exc:
        raise QuiescenceConfigError(f"{label} invalid image ref: {exc}") from exc


def _target_descriptor_validate_inventory_entry(value: Any, label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise QuiescenceConfigError(f"{label} must be an object")
    for required in ("container_id", "name", "config_image", "image_id"):
        if required not in value:
            raise QuiescenceConfigError(f"{label} missing required field: {required}")
    for key in ("container_id", "name"):
        if not _is_safe_quiescence_token(value.get(key)):
            raise QuiescenceConfigError(f"{label}.{key} invalid")
    config_image = value.get("config_image")
    if (
        not isinstance(config_image, str)
        or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./:@-]{0,255}", config_image)
        or ".." in config_image
    ):
        raise QuiescenceConfigError(f"{label}.config_image invalid")
    _target_descriptor_validate_image_id(value.get("image_id"), f"{label}.image_id")
    if "network_volume" in value:
        nv = value.get("network_volume")
        if not isinstance(nv, dict):
            raise QuiescenceConfigError(f"{label}.network_volume must be an object")
        if not _is_safe_quiescence_token(nv.get("network_mode")):
            raise QuiescenceConfigError(f"{label}.network_volume.network_mode invalid")
        mounts_sha = nv.get("mounts_sha256")
        if not isinstance(mounts_sha, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(mounts_sha):
            raise QuiescenceConfigError(f"{label}.network_volume.mounts_sha256 invalid")
    return value


def _validate_sealed_target_descriptor(descriptor: Any) -> dict[str, Any]:
    """Validate the target descriptor contract v2 and its unkeyed self-digest.

    SECURITY NOTE (F-P2-03): ``evidence_hash`` is an unkeyed SHA-256 integrity
    digest, NOT a signature or HMAC. Validation detects corruption and
    inconsistent field substitution and enforces fixed gate-set/acquisition
    bindings, but authenticity/provenance rely on the verified root-owned fixed
    adapter artifact, trusted adapter preflight return, and manager binding to
    the acquisition identity/host (see QUIESCENCE_TARGET_DESCRIPTOR_TRUST_MODEL).
    """
    top_keys = (
        "contract_version",
        "acquisition_id",
        "project",
        "host_identity",
        "manifest_schema_version",
        "manifest_sha256",
        "selected_target",
        "protected_fleet_invariants",
        "cleanup_gate_set",
        "evidence_hash",
    )
    desc = _target_descriptor_require_keys(descriptor, top_keys, "target descriptor")
    if (
        type(desc.get("contract_version")) is not int
        or desc.get("contract_version") != TARGET_DESCRIPTOR_CONTRACT_VERSION
    ):
        raise QuiescenceConfigError(
            f"unsupported target descriptor contract_version: {desc.get('contract_version')!r}"
        )
    acquisition_id = desc.get("acquisition_id")
    if (
        not isinstance(acquisition_id, str)
        or not QUIESCENCE_ACQUISITION_ID_RE.match(acquisition_id)
    ):
        raise QuiescenceConfigError(
            f"target descriptor acquisition_id invalid: {acquisition_id!r}"
        )
    try:
        validate_project(desc.get("project"))
    except RollbackError as exc:
        raise QuiescenceConfigError(f"target descriptor project invalid: {exc}") from exc
    _validate_quiescence_host_identity(desc.get("host_identity"))
    schema_version = desc.get("manifest_schema_version")
    if type(schema_version) is not int or schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        raise QuiescenceConfigError(f"target descriptor manifest_schema_version invalid: {schema_version!r}")
    manifest_sha = desc.get("manifest_sha256")
    if not isinstance(manifest_sha, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(manifest_sha):
        raise QuiescenceConfigError("target descriptor manifest_sha256 invalid")
    selected = _target_descriptor_require_keys(
        desc.get("selected_target"),
        ("role", "deployment_id", "commit", "source_images", "protected_images", "expected_transition"),
        "target descriptor.selected_target",
    )
    role = selected.get("role")
    if role not in TARGET_DESCRIPTOR_ROLES:
        raise QuiescenceConfigError(f"target descriptor unsupported rollback role: {role!r}")
    dep_id = selected.get("deployment_id")
    if type(dep_id) is not int or dep_id <= 0:
        raise QuiescenceConfigError("target descriptor deployment_id invalid")
    try:
        commit = validate_commit(selected.get("commit"))
    except RollbackError as exc:
        raise QuiescenceConfigError(f"target descriptor commit invalid: {exc}") from exc
    source_images = _target_descriptor_require_keys(
        selected.get("source_images"),
        ("frontend", "backend"),
        "target descriptor.selected_target.source_images",
    )
    protected_images = _target_descriptor_require_keys(
        selected.get("protected_images"),
        ("frontend", "backend"),
        "target descriptor.selected_target.protected_images",
    )
    for svc in ROLLBACK_SERVICES:
        source = _target_descriptor_require_keys(
            source_images.get(svc), ("source_ref", "image_id"), f"source_images.{svc}"
        )
        source_ref = _target_descriptor_validate_ref(source.get("source_ref"), f"source_images.{svc}.source_ref")
        expected_source_ref = f"{desc['project']}_{svc}:{commit}"
        if source_ref != expected_source_ref:
            raise QuiescenceConfigError(
                f"source_images.{svc}.source_ref {source_ref!r} != trusted manifest form {expected_source_ref!r}"
            )
        _target_descriptor_validate_image_id(source.get("image_id"), f"source_images.{svc}.image_id")
        protected = _target_descriptor_require_keys(
            protected_images.get(svc), ("ref", "image_id"), f"protected_images.{svc}"
        )
        protected_ref = _target_descriptor_validate_ref(protected.get("ref"), f"protected_images.{svc}.ref")
        if not re.match(rf"^{re.escape(desc['project'])}_{svc}:predeploy-[0-9]{{8}}T[0-9]{{6}}Z-[0-9a-f]{{12}}$", protected_ref):
            raise QuiescenceConfigError(
                f"protected_images.{svc}.ref is not a retained immutable tag: {protected_ref!r}"
            )
        protected_id = _target_descriptor_validate_image_id(protected.get("image_id"), f"protected_images.{svc}.image_id")
        if source.get("image_id") != protected_id:
            raise QuiescenceConfigError(
                f"source_images.{svc}.image_id differs from protected_images.{svc}.image_id"
            )
    invariants = _target_descriptor_require_keys(
        desc.get("protected_fleet_invariants"),
        ("mysql", "redis", "supporting_controls", "application_baseline", "coolify_control_plane"),
        "target descriptor.protected_fleet_invariants",
    )
    _target_descriptor_validate_inventory_entry(invariants.get("mysql"), "protected_fleet_invariants.mysql")
    _target_descriptor_validate_inventory_entry(invariants.get("redis"), "protected_fleet_invariants.redis")
    _target_descriptor_validate_inventory_entry(
        invariants.get("coolify_control_plane"),
        "protected_fleet_invariants.coolify_control_plane",
    )
    supporting = invariants.get("supporting_controls")
    if not isinstance(supporting, dict) or not supporting:
        raise QuiescenceConfigError("protected_fleet_invariants.supporting_controls must be a non-empty object")
    for name, entry in supporting.items():
        if not _is_safe_quiescence_token(name):
            raise QuiescenceConfigError(f"invalid supporting control name: {name!r}")
        _target_descriptor_validate_inventory_entry(entry, f"protected_fleet_invariants.supporting_controls.{name}")
    baseline = _target_descriptor_require_keys(
        invariants.get("application_baseline"),
        ("frontend", "backend"),
        "protected_fleet_invariants.application_baseline",
    )
    for svc in ROLLBACK_SERVICES:
        _target_descriptor_validate_inventory_entry(
            baseline.get(svc),
            f"protected_fleet_invariants.application_baseline.{svc}",
        )
    transition = _target_descriptor_require_keys(
        selected.get("expected_transition"),
        ("frontend", "backend"),
        "target descriptor.selected_target.expected_transition",
    )
    transition_keys = (
        "role",
        "deployment_id",
        "commit",
        "from_container_id",
        "from_config_image",
        "from_image_id",
        "to_config_image",
        "to_image_id",
    )
    for svc in ROLLBACK_SERVICES:
        item = _target_descriptor_require_keys(
            transition.get(svc), transition_keys, f"expected_transition.{svc}"
        )
        if (
            item.get("role") != role
            or item.get("deployment_id") != dep_id
            or item.get("commit") != commit
        ):
            raise QuiescenceConfigError(f"expected_transition.{svc} selected target identity mismatch")
        if not _is_safe_quiescence_token(item.get("from_container_id")):
            raise QuiescenceConfigError(f"expected_transition.{svc}.from_container_id invalid")
        _target_descriptor_validate_ref(item.get("from_config_image"), f"expected_transition.{svc}.from_config_image")
        _target_descriptor_validate_image_id(item.get("from_image_id"), f"expected_transition.{svc}.from_image_id")
        _target_descriptor_validate_ref(item.get("to_config_image"), f"expected_transition.{svc}.to_config_image")
        _target_descriptor_validate_image_id(item.get("to_image_id"), f"expected_transition.{svc}.to_image_id")
        if item["from_container_id"] != baseline[svc]["container_id"]:
            raise QuiescenceConfigError(f"expected_transition.{svc}.from_container_id differs from baseline")
        if item["from_config_image"] != baseline[svc]["config_image"]:
            raise QuiescenceConfigError(f"expected_transition.{svc}.from_config_image differs from baseline")
        if item["from_image_id"] != baseline[svc]["image_id"]:
            raise QuiescenceConfigError(f"expected_transition.{svc}.from_image_id differs from baseline")
        if item["to_config_image"] != protected_images[svc]["ref"]:
            raise QuiescenceConfigError(f"expected_transition.{svc}.to_config_image differs from protected ref")
        if item["to_image_id"] != protected_images[svc]["image_id"]:
            raise QuiescenceConfigError(f"expected_transition.{svc}.to_image_id differs from protected image_id")
    gate_set = _target_descriptor_require_keys(
        desc.get("cleanup_gate_set"),
        ("paths", "gate_set_sha256"),
        "target descriptor.cleanup_gate_set",
    )
    paths = gate_set.get("paths")
    if not isinstance(paths, list) or not paths:
        raise QuiescenceConfigError("cleanup_gate_set.paths must be a non-empty list")
    normalized_paths = [_validate_quiescence_gate_path(item, "cleanup gate path") for item in paths]
    if len(set(normalized_paths)) != len(normalized_paths):
        raise QuiescenceConfigError("cleanup_gate_set.paths contains duplicates")
    if normalized_paths != list(QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES):
        raise QuiescenceConfigError(
            "cleanup_gate_set.paths does not match the fixed expected cleanup gate set"
        )
    gate_hash = gate_set.get("gate_set_sha256")
    if not isinstance(gate_hash, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(gate_hash):
        raise QuiescenceConfigError("cleanup_gate_set.gate_set_sha256 invalid")
    if gate_hash != QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256:
        raise QuiescenceConfigError(
            "cleanup_gate_set.gate_set_sha256 does not match the fixed expected cleanup gate set identity"
        )
    recorded_hash = desc.get("evidence_hash")
    if not isinstance(recorded_hash, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(recorded_hash):
        raise QuiescenceConfigError("target descriptor evidence_hash invalid")
    try:
        expected_hash = _payload_digest_without_field(desc, "evidence_hash")
    except (TypeError, ValueError) as exc:
        raise QuiescenceConfigError(f"target descriptor hash uncomputable: {exc}") from exc
    if recorded_hash != expected_hash:
        raise QuiescenceConfigError("target descriptor integrity hash mismatch")
    return copy.deepcopy(desc)


def validate_sealed_target_descriptor(descriptor: Any) -> dict[str, Any]:
    return _validate_sealed_target_descriptor(descriptor)


def seal_target_descriptor(payload: dict[str, Any]) -> dict[str, Any]:
    return _seal_quiescence_evidence(payload)


_TARGET_DESCRIPTOR_LIFECYCLE_PROVENANCE = object()


def _make_quiescence_context_internal(
    *,
    project: str,
    role: str,
    deployment_id: int,
    commit: str,
    manifest_sha256: str,
    protected_images: dict[str, Any],
    expected_host_gates: list[str] | tuple[str, ...] | None = None,
    target_descriptor: dict[str, Any] | None = None,
    target_aware_contract_version: int | None = None,
    _lifecycle_provenance: object | None = None,
) -> dict[str, Any]:
    validate_project(project)
    if role not in ROLLBACK_ROLE_ORDER:
        raise QuiescenceConfigError(f"invalid quiescence role: {role!r}")
    if type(deployment_id) is not int or deployment_id <= 0:
        raise QuiescenceConfigError(f"invalid quiescence deployment_id: {deployment_id!r}")
    parsed_dep_id = deployment_id
    validate_commit(commit)
    if not isinstance(manifest_sha256, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(manifest_sha256):
        raise QuiescenceConfigError("invalid quiescence manifest_sha256")
    if not isinstance(protected_images, dict):
        raise QuiescenceConfigError("protected_images must be an object")
    normalized_images: dict[str, dict[str, str]] = {}
    for svc in ROLLBACK_SERVICES:
        item = protected_images.get(svc)
        if not isinstance(item, dict):
            raise QuiescenceConfigError(f"protected_images.{svc} missing")
        ref = item.get("ref")
        image_id = item.get("image_id")
        if not isinstance(ref, str):
            raise QuiescenceConfigError(f"protected_images.{svc}.ref invalid")
        validate_runtime_image_ref(ref)
        if not isinstance(image_id, str) or not IMAGE_ID_RE.match(image_id):
            raise QuiescenceConfigError(f"protected_images.{svc}.image_id invalid")
        normalized_images[svc] = {"ref": ref, "image_id": image_id}
    gates_raw = (
        QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES
        if expected_host_gates is None
        else expected_host_gates
    )
    if not isinstance(gates_raw, (list, tuple)) or not gates_raw:
        raise QuiescenceConfigError("expected_host_gates must be a non-empty list")
    gates: list[str] = []
    for gate in gates_raw:
        parsed_gate = _validate_quiescence_gate_path(gate, "expected host gate path")
        if parsed_gate in gates:
            raise QuiescenceConfigError(
                f"duplicate expected host gate path rejected: {parsed_gate!r}"
            )
        gates.append(parsed_gate)
    if target_aware_contract_version is not None:
        if (
            not isinstance(target_aware_contract_version, int)
            or isinstance(target_aware_contract_version, bool)
            or target_aware_contract_version != TARGET_DESCRIPTOR_CONTRACT_VERSION
        ):
            raise QuiescenceConfigError(
                f"invalid target_aware_contract_version: {target_aware_contract_version!r}"
            )
    result: dict[str, Any] = {
        "project": project,
        "role": role,
        "deployment_id": parsed_dep_id,
        "commit": commit,
        "manifest_sha256": manifest_sha256,
        "protected_images": normalized_images,
        "expected_host_gates": gates,
    }
    if target_descriptor is not None:
        if _lifecycle_provenance is not _TARGET_DESCRIPTOR_LIFECYCLE_PROVENANCE:
            raise QuiescenceConfigError(
                "caller-supplied target descriptor rejected by public quiescence context factory; "
                "descriptor attachment is restricted to the validated manager acquisition lifecycle"
            )
        validated = _validate_sealed_target_descriptor(target_descriptor)
        selected = validated["selected_target"]
        if (
            validated["project"] != project
            or validated["manifest_sha256"] != manifest_sha256
            or selected["role"] != role
            or selected["deployment_id"] != parsed_dep_id
            or selected["commit"] != commit
            or selected["protected_images"] != normalized_images
            or list(validated["cleanup_gate_set"]["paths"]) != list(gates)
        ):
            raise QuiescenceConfigError(
                "sealed target descriptor does not match quiescence context fields"
            )
        result["target_descriptor"] = validated
        result["target_aware_contract_version"] = TARGET_DESCRIPTOR_CONTRACT_VERSION
    elif target_aware_contract_version is not None:
        result["target_aware_contract_version"] = target_aware_contract_version
    return result


def make_quiescence_context(
    *,
    project: str,
    role: str,
    deployment_id: int,
    commit: str,
    manifest_sha256: str,
    protected_images: dict[str, Any],
    expected_host_gates: list[str] | tuple[str, ...] | None = None,
    target_descriptor: dict[str, Any] | None = None,
    target_aware_contract_version: int | None = TARGET_DESCRIPTOR_CONTRACT_VERSION,
) -> dict[str, Any]:
    """Build a target-aware quiescence request; the public factory never attaches descriptors.

    Target-aware descriptor attachment is a manager-acquisition lifecycle
    operation (adapter preflight return -> manager validation/binding). A
    caller-created descriptor is rejected here even if its unkeyed digest is
    internally self-consistent. Production lifecycle acquisition requires the
    manager-issued sealed descriptor v2.
    """
    if target_descriptor is not None:
        raise QuiescenceConfigError(
            "caller-supplied target descriptor rejected by public quiescence context factory; "
            "descriptor attachment is restricted to the validated manager acquisition lifecycle"
        )
    return _make_quiescence_context_internal(
        project=project,
        role=role,
        deployment_id=deployment_id,
        commit=commit,
        manifest_sha256=manifest_sha256,
        protected_images=protected_images,
        expected_host_gates=expected_host_gates,
        target_descriptor=None,
        target_aware_contract_version=target_aware_contract_version,
    )


def _normalize_quiescence_context(context: Any) -> dict[str, Any]:
    if not isinstance(context, dict):
        raise QuiescenceConfigError("quiescence context must be an object")
    try:
        return _make_quiescence_context_internal(
            project=context.get("project"),
            role=context.get("role"),
            deployment_id=context.get("deployment_id"),
            commit=context.get("commit"),
            manifest_sha256=context.get("manifest_sha256"),
            protected_images=context.get("protected_images"),
            expected_host_gates=context.get("expected_host_gates"),
            target_descriptor=context.get("target_descriptor"),
            target_aware_contract_version=context.get("target_aware_contract_version"),
            _lifecycle_provenance=(
                _TARGET_DESCRIPTOR_LIFECYCLE_PROVENANCE
                if context.get("target_descriptor") is not None
                else None
            ),
        )
    except QuiescenceConfigError:
        raise
    except Exception as exc:
        raise QuiescenceConfigError(f"invalid quiescence context: {exc}") from exc


def is_target_aware_quiescence_context(context: dict[str, Any]) -> bool:
    normalized = _normalize_quiescence_context(context)
    return (
        normalized.get("target_aware_contract_version")
        == TARGET_DESCRIPTOR_CONTRACT_VERSION
    )


def quiescence_target_descriptor(context: dict[str, Any]) -> dict[str, Any]:
    """Return the sealed target descriptor for target-aware contexts.

    A target-aware context without a sealed descriptor is a pre-acquisition
    preflight request only; it is never accepted wherever an authoritative
    target is required. Legacy descriptor-less contexts (no target-aware
    contract marker) retain their historical normalized-context target.
    """
    normalized = _normalize_quiescence_context(context)
    if normalized.get("target_aware_contract_version") == TARGET_DESCRIPTOR_CONTRACT_VERSION:
        descriptor = normalized.get("target_descriptor")
        if descriptor is None:
            raise QuiescenceConfigError(
                "target-aware context requires a sealed target descriptor; descriptor-less target-aware path rejected"
            )
        return _validate_sealed_target_descriptor(descriptor)
    if normalized.get("target_descriptor") is not None:
        return _validate_sealed_target_descriptor(normalized["target_descriptor"])
    return copy.deepcopy(normalized)


def _bind_target_aware_context(
    context: dict[str, Any],
    *,
    acquisition_id: str,
    host_identity: dict[str, Any] | None,
    label: str,
) -> dict[str, Any]:
    """Fail-closed binding of target-aware context descriptor to acquisition/host.

    Target descriptor v2 acquisition/host/project/gate binding is mandatory on
    every Production lifecycle boundary; descriptor-less legacy contexts are
    rejected for lifecycle authority.
    """
    normalized = _normalize_quiescence_context(context)
    if (
        normalized.get("target_aware_contract_version")
        != TARGET_DESCRIPTOR_CONTRACT_VERSION
    ):
        raise QuiescenceConfigError(
            f"{label}: descriptor-less legacy lifecycle context rejected; "
            "sealed target descriptor contract v2 required"
        )
    descriptor = quiescence_target_descriptor(normalized)
    if (
        not isinstance(acquisition_id, str)
        or not QUIESCENCE_ACQUISITION_ID_RE.match(acquisition_id)
        or descriptor.get("acquisition_id") != acquisition_id
    ):
        raise QuiescenceConfigError(
            f"{label}: sealed target descriptor acquisition binding mismatch"
        )
    if host_identity is not None and descriptor.get("host_identity") != host_identity:
        raise QuiescenceConfigError(
            f"{label}: sealed target descriptor host identity binding mismatch"
        )
    if descriptor.get("project") != normalized.get("project"):
        raise QuiescenceConfigError(
            f"{label}: sealed target descriptor project binding mismatch"
        )
    selected = descriptor.get("selected_target") or {}
    if (
        selected.get("role") != normalized.get("role")
        or selected.get("deployment_id") != normalized.get("deployment_id")
        or selected.get("commit") != normalized.get("commit")
    ):
        raise QuiescenceConfigError(
            f"{label}: sealed target descriptor selected target binding mismatch"
        )
    return normalized


def _validate_quiescence_host_identity(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise QuiescenceEvidenceError("host identity must be an object")
    for key in ("hostname", "boot_id"):
        _safe_quiescence_token(value.get(key), f"host_identity.{key}")
    if not value.get("hostname") or not value.get("boot_id"):
        raise QuiescenceEvidenceError("host identity hostname/boot_id missing")
    for key, item in value.items():
        if not _is_safe_quiescence_token(key):
            raise QuiescenceEvidenceError(f"unsafe host identity key: {key!r}")
        if not isinstance(item, (str, int, float, bool)) or (
            isinstance(item, str) and (not item or len(item) > 512 or "\n" in item or "\r" in item)
        ):
            raise QuiescenceEvidenceError(f"unsafe host identity value for key: {key!r}")
    return copy.deepcopy(value)


def _validate_quiescence_owner(
    owner: Any, host_identity: dict[str, Any]
) -> dict[str, Any]:
    if not isinstance(owner, dict):
        raise QuiescenceOwnershipError("owner must be an object")
    for key in ("identity", "role", "instance_id", "process_start", "boot_id"):
        _safe_quiescence_token(owner.get(key), f"owner.{key}")
    if not isinstance(owner.get("pid"), int) or isinstance(owner.get("pid"), bool) or owner.get("pid", 0) <= 0:
        raise QuiescenceOwnershipError("owner.pid must be a positive integer")
    if not isinstance(owner.get("uid"), int) or isinstance(owner.get("uid"), bool) or owner.get("uid", -1) < 0:
        raise QuiescenceOwnershipError("owner.uid must be a non-negative integer")
    if owner.get("boot_id") != host_identity.get("boot_id"):
        raise QuiescenceOwnershipError("owner boot_id does not match host identity")
    return copy.deepcopy(owner)


def _process_start_marker() -> str:
    try:
        data = Path("/proc/self/stat").read_text(encoding="utf-8", errors="replace")
        end = data.rfind(")")
        if end != -1:
            fields = data[end + 2 :].split()
            if len(fields) > 19:
                return f"start:{fields[19]}"
    except OSError:
        pass
    return f"pid:{os.getpid()}"


def _default_quiescence_owner(
    instance_id: str, host_identity: dict[str, Any]
) -> dict[str, Any]:
    return {
        "role": "rollback_helper",
        "identity": f"rollback-helper:{instance_id}",
        "instance_id": instance_id,
        "pid": max(1, int(os.getpid())),
        "uid": int(getattr(os, "geteuid", lambda: 0)()),
        "process_start": _process_start_marker(),
        "boot_id": host_identity["boot_id"],
    }


def _adapt_context(
    context: dict[str, Any],
    *,
    owner: dict[str, Any],
    host_identity: dict[str, Any],
    acquisition_id: str,
    action: str,
) -> dict[str, Any]:
    augmented = copy.deepcopy(context)
    augmented["quiescence"] = {
        "owner": copy.deepcopy(owner),
        "host_identity": copy.deepcopy(host_identity),
        "acquisition_id": acquisition_id,
        "action": action,
    }
    return augmented


def _require_structured_observation(value: Any, name: str) -> dict[str, Any]:
    if not isinstance(value, dict) or not value:
        raise QuiescenceEvidenceError(
            f"adapter {name} must return a non-empty structured evidence object, not {type(value).__name__}"
        )
    return copy.deepcopy(value)


def _transition_quiescence_state(
    store: QuiescenceStateStore,
    current: dict[str, Any] | None,
    target: str,
    *,
    actor: str,
    reason: str,
    acquisition_id: str | None,
    now: _dt.datetime,
    updates: dict[str, Any] | None = None,
) -> dict[str, Any]:
    current_state = current.get("state") if isinstance(current, dict) else QUIESCENCE_STATE_IDLE
    _validate_quiescence_transition(str(current_state), target)
    if current is None:
        base: dict[str, Any] = {
            "schema_version": QUIESCENCE_STATE_SCHEMA_VERSION,
            "state": QUIESCENCE_STATE_IDLE,
            "acquisition_id": None,
            "owner": None,
            "host_identity": None,
            "created_at": _quiescence_format_utc(now),
            "acquired_at": None,
            "held_at": None,
            "last_verified_at": None,
            "lease_expires_at": None,
            "evidence_digest": None,
            "evidence_path": None,
            "context": None,
            "transition_history": [],
            "release": None,
            "recovery_reason": None,
            "failure_reason": None,
        }
    else:
        base = copy.deepcopy(current)
    if updates:
        base.update(copy.deepcopy(updates))
    history = base.setdefault("transition_history", [])
    history.append(
        {
            "from": str(current_state),
            "to": target,
            "at": _quiescence_format_utc(now),
            "reason": str(reason),
            "actor": str(actor),
            "acquisition_id": acquisition_id,
        }
    )
    base["state"] = target
    return store.save_state(base)


def _seal_quiescence_evidence(payload: dict[str, Any]) -> dict[str, Any]:
    sealed = copy.deepcopy(payload)
    sealed.pop("evidence_hash", None)
    sealed["evidence_hash"] = _payload_digest_without_field(sealed, "evidence_hash")
    return sealed


def seal_quiescence_evidence(payload: dict[str, Any]) -> dict[str, Any]:
    return _seal_quiescence_evidence(payload)


def _evidence_error(errors: list[dict[str, Any]], code: str, detail: str) -> None:
    errors.append({"code": code, "detail": str(detail)})


def _common_quiescence_evidence_errors(
    evidence: Any,
    *,
    expected_type: str,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None,
    max_age_seconds: float,
    future_skew_seconds: float,
    errors: list[dict[str, Any]],
) -> None:
    if not isinstance(evidence, dict):
        _evidence_error(errors, "evidence_not_object", "evidence root must be an object")
        return
    required = (
        "schema_version",
        "evidence_type",
        "acquisition_id",
        "target",
        "host_identity",
        "owner",
        "verifier",
        "verified_at",
        "result",
        "evidence_hash",
    )
    for key in required:
        if key not in evidence:
            _evidence_error(errors, "evidence_missing_field", f"missing evidence field: {key}")
    if evidence.get("schema_version") != QUIESCENCE_EVIDENCE_SCHEMA_VERSION:
        _evidence_error(errors, "evidence_schema_invalid", f"unsupported evidence schema: {evidence.get('schema_version')!r}")
    if evidence.get("evidence_type") != expected_type:
        _evidence_error(errors, "evidence_type_invalid", f"evidence_type {evidence.get('evidence_type')!r} != {expected_type!r}")
    if not isinstance(expected_acquisition_id, str) or not QUIESCENCE_ACQUISITION_ID_RE.match(expected_acquisition_id):
        _evidence_error(errors, "expected_acquisition_invalid", "expected acquisition id invalid")
    if evidence.get("acquisition_id") != expected_acquisition_id:
        _evidence_error(errors, "evidence_acquisition_mismatch", "evidence acquisition_id mismatch")
    try:
        expected_target = quiescence_target_descriptor(expected_context)
    except QuiescenceConfigError as exc:
        _evidence_error(errors, "expected_context_invalid", str(exc))
        expected_target = None
    if expected_target is not None and evidence.get("target") != expected_target:
        _evidence_error(errors, "evidence_target_conflict", "evidence target does not match acquisition context")
    if (
        isinstance(expected_target, dict)
        and expected_target.get("contract_version") == TARGET_DESCRIPTOR_CONTRACT_VERSION
    ):
        if expected_target.get("acquisition_id") != expected_acquisition_id:
            _evidence_error(
                errors,
                "evidence_target_acquisition_mismatch",
                "sealed target descriptor acquisition_id does not match expected acquisition",
            )
        if expected_target.get("host_identity") != expected_host_identity:
            _evidence_error(
                errors,
                "evidence_target_host_mismatch",
                "sealed target descriptor host identity does not match expected host identity",
            )
    host_identity = evidence.get("host_identity")
    if not isinstance(host_identity, dict):
        _evidence_error(errors, "host_identity_missing", "host_identity missing/invalid")
    else:
        for key in ("hostname", "boot_id"):
            if not _is_safe_quiescence_token(host_identity.get(key)):
                _evidence_error(errors, "host_identity_invalid", f"host_identity.{key} missing/invalid")
        if host_identity != expected_host_identity:
            _evidence_error(errors, "host_identity_conflict", "evidence host_identity conflicts with expected host identity")
    owner = evidence.get("owner")
    if not isinstance(owner, dict):
        _evidence_error(errors, "owner_missing", "owner missing/invalid")
    else:
        if owner != expected_owner:
            _evidence_error(errors, "owner_conflict", "evidence owner conflicts with acquisition owner")
        for key in ("identity", "role", "instance_id", "process_start", "boot_id"):
            if not _is_safe_quiescence_token(owner.get(key)):
                _evidence_error(errors, "owner_field_invalid", f"owner.{key} invalid")
        if not isinstance(owner.get("pid"), int) or isinstance(owner.get("pid"), bool) or owner.get("pid", 0) <= 0:
            _evidence_error(errors, "owner_pid_invalid", "owner.pid invalid")
        if not isinstance(owner.get("uid"), int) or isinstance(owner.get("uid"), bool) or owner.get("uid", -1) < 0:
            _evidence_error(errors, "owner_uid_invalid", "owner.uid invalid")
    verifier = evidence.get("verifier")
    if not isinstance(verifier, dict):
        _evidence_error(errors, "verifier_missing", "verifier identity/method missing")
    else:
        for key in ("identity", "method", "source"):
            if not _is_safe_quiescence_token(verifier.get(key)):
                _evidence_error(errors, "verifier_field_invalid", f"verifier.{key} invalid")
        if verifier.get("independent") is not True:
            _evidence_error(errors, "verifier_not_independent", "verifier.independent must be true")
        owner_identity = owner.get("identity") if isinstance(owner, dict) else None
        if not isinstance(verifier.get("identity"), str) or verifier.get("identity") == owner_identity:
            _evidence_error(errors, "verifier_not_separate", "verifier identity must be distinct from operation owner")
        if verifier.get("source") == "control_operation":
            _evidence_error(errors, "verifier_source_untrusted", "control operation cannot be its own independent verifier source")
    if evidence.get("result") != "VERIFIED":
        _evidence_error(errors, "evidence_result_invalid", f"evidence result must be VERIFIED, got {evidence.get('result')!r}")
    verified_at = _quiescence_try_parse_utc(evidence.get("verified_at"))
    if verified_at is None:
        _evidence_error(errors, "evidence_timestamp_invalid", f"invalid verified_at: {evidence.get('verified_at')!r}")
    else:
        reference_now = (now or _quiescence_now_utc()).astimezone(_dt.timezone.utc)
        age = (reference_now - verified_at).total_seconds()
        if age > max_age_seconds:
            _evidence_error(errors, "evidence_stale", f"evidence is {int(age)}s old; max {max_age_seconds}s")
        if age < -future_skew_seconds:
            _evidence_error(errors, "evidence_future_dated", f"evidence timestamp is {-age:.0f}s in the future")
    recorded_hash = evidence.get("evidence_hash")
    if not isinstance(recorded_hash, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(recorded_hash):
        _evidence_error(errors, "evidence_hash_invalid", "evidence_hash must be 64 lowercase hex chars")
    else:
        try:
            expected_hash = _payload_digest_without_field(evidence, "evidence_hash")
        except (TypeError, ValueError) as exc:
            _evidence_error(errors, "evidence_hash_uncomputable", f"cannot compute evidence hash: {exc}")
        else:
            if recorded_hash != expected_hash:
                _evidence_error(errors, "evidence_hash_mismatch", "evidence hash does not match evidence payload")


def quiescence_evidence_errors(
    evidence: Any,
    *,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None = None,
    max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
    future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    _common_quiescence_evidence_errors(
        evidence,
        expected_type="court_quiescence_verification",
        expected_host_identity=expected_host_identity,
        expected_owner=expected_owner,
        expected_acquisition_id=expected_acquisition_id,
        expected_context=expected_context,
        now=now,
        max_age_seconds=max_age_seconds,
        future_skew_seconds=future_skew_seconds,
        errors=errors,
    )
    if not isinstance(evidence, dict):
        return errors
    # --- Container control-plane evidence ---
    containers = evidence.get("coolify_containers")
    if not isinstance(containers, dict):
        _evidence_error(errors, "coolify_containers_missing", "coolify_containers evidence missing")
    else:
        if containers.get("inventory_complete") is not True:
            _evidence_error(errors, "container_inventory_incomplete", "container inventory must be complete")
        if containers.get("all_stopped") is not True:
            _evidence_error(errors, "container_stop_unverified", "all expected containers must be stopped")
        if containers.get("any_restarting") is not False:
            _evidence_error(errors, "container_restarting", "no container may be restarting")
        if containers.get("missing") != []:
            _evidence_error(errors, "container_missing", "expected container inventory has missing entries")
        if containers.get("unexpected") != []:
            _evidence_error(errors, "container_unexpected", "unexpected container inventory entries present")
        expected_list = containers.get("expected")
        observed_list = containers.get("observed")
        if not isinstance(expected_list, list) or not expected_list:
            _evidence_error(errors, "container_expected_missing", "expected container inventory must be non-empty")
            expected_list = []
        if not isinstance(observed_list, list) or not observed_list:
            _evidence_error(errors, "container_observed_missing", "observed container inventory must be non-empty")
            observed_list = []

        def parse_container_rows(rows: list[Any], label: str) -> dict[str, dict[str, Any]]:
            parsed: dict[str, dict[str, Any]] = {}
            for idx, row in enumerate(rows):
                if not isinstance(row, dict):
                    _evidence_error(errors, "container_entry_invalid", f"{label}[{idx}] not an object")
                    continue
                cid = row.get("id")
                if not _is_safe_quiescence_token(cid):
                    _evidence_error(errors, "container_id_invalid", f"{label}[{idx}].id invalid")
                    continue
                if cid in parsed:
                    _evidence_error(errors, "container_duplicate", f"duplicate {label} container id {cid!r}")
                if not _is_safe_quiescence_token(row.get("name")):
                    _evidence_error(errors, "container_field_invalid", f"{label}[{idx}].name invalid")
                image_ref = row.get("image_ref")
                if not isinstance(image_ref, str) or not re.fullmatch(
                    r"[A-Za-z0-9][A-Za-z0-9_./:@-]{0,255}", image_ref
                ) or ".." in image_ref:
                    _evidence_error(errors, "container_field_invalid", f"{label}[{idx}].image_ref invalid")
                if not isinstance(row.get("image_id"), str) or not IMAGE_ID_RE.match(str(row.get("image_id"))):
                    _evidence_error(errors, "container_image_id_invalid", f"{label}[{idx}].image_id invalid")
                if label == "observed":
                    if row.get("running") is not False:
                        _evidence_error(errors, "container_running", f"observed container {cid!r} still running")
                    if row.get("paused") is not False:
                        _evidence_error(errors, "container_paused", f"observed container {cid!r} is paused")
                    if row.get("restarting") is not False:
                        _evidence_error(errors, "container_restarting", f"observed container {cid!r} restarting")
                    if row.get("status") not in ("exited", "stopped"):
                        _evidence_error(errors, "container_status_invalid", f"observed container {cid!r} status is not stopped")
                    if row.get("restart_suppressed") is not True:
                        _evidence_error(errors, "container_restart_not_suppressed", f"observed container {cid!r} restart not suppressed")
                    if row.get("restart_policy") not in ("no", "unless-stopped"):
                        _evidence_error(errors, "container_restart_policy_invalid", f"observed container {cid!r} restart policy unsafe: {row.get('restart_policy')!r}")
                    suppression_evidence = row.get("restart_suppression_evidence")
                    if not _is_safe_quiescence_token(suppression_evidence):
                        _evidence_error(errors, "container_restart_evidence_invalid", f"observed container {cid!r} restart suppression evidence invalid")
                parsed[cid] = row
            return parsed

        expected_map = parse_container_rows(expected_list, "expected")
        observed_map = parse_container_rows(observed_list, "observed")
        if set(expected_map) != set(observed_map):
            _evidence_error(errors, "container_inventory_conflict", "observed container IDs differ from expected container IDs")
        for cid in set(expected_map) & set(observed_map):
            for key in ("name", "image_ref", "image_id"):
                if expected_map[cid].get(key) != observed_map[cid].get(key):
                    _evidence_error(errors, "container_identity_conflict", f"container {cid!r} {key} conflicts with expected")
        restart = evidence.get("restart_suppression")
        if not isinstance(restart, dict):
            _evidence_error(errors, "restart_suppression_missing", "restart_suppression evidence missing")
        else:
            if restart.get("verified") is not True:
                _evidence_error(errors, "restart_suppression_unverified", "restart suppression not verified")
            if restart.get("automatic_restart_blocked") is not True:
                _evidence_error(errors, "restart_suppression_not_blocked", "automatic restart not blocked")
            if restart.get("external_watchdog_absent") is not True:
                _evidence_error(errors, "restart_watchdog_unknown", "external watchdog absence not verified")
            if not _is_safe_quiescence_token(restart.get("evidence")):
                _evidence_error(errors, "restart_suppression_evidence_invalid", "restart suppression evidence invalid")
            policies = restart.get("policies")
            if not isinstance(policies, dict):
                _evidence_error(errors, "restart_policies_missing", "restart policies map missing")
            else:
                for cid in expected_map:
                    policy = policies.get(cid)
                    if policy not in ("no", "unless-stopped"):
                        _evidence_error(errors, "restart_policy_not_suppressed", f"restart policy for {cid!r} unsafe/unknown: {policy!r}")
    # --- Process inventory / drain / docker completion / unaccounted actors ---
    processes = evidence.get("cleanup_processes")
    if not isinstance(processes, dict):
        _evidence_error(errors, "cleanup_processes_missing", "cleanup process inventory missing")
    else:
        if processes.get("inventory_complete") is not True:
            _evidence_error(errors, "cleanup_process_inventory_incomplete", "cleanup process inventory must be complete")
        if processes.get("running") != []:
            _evidence_error(errors, "cleanup_process_running", "cleanup process still running")
        if processes.get("unaccounted") != []:
            _evidence_error(errors, "cleanup_process_unaccounted", "unaccounted cleanup process present")
        if processes.get("expected_absent") is not True:
            _evidence_error(errors, "cleanup_process_absence_unverified", "expected cleanup process absence not verified")
        sources = processes.get("inspected_sources")
        if not isinstance(sources, list) or not sources or not all(_is_safe_quiescence_token(x) for x in sources):
            _evidence_error(errors, "cleanup_process_sources_invalid", "cleanup process inspection sources missing/invalid")
    drain = evidence.get("drain")
    if not isinstance(drain, dict):
        _evidence_error(errors, "drain_evidence_missing", "drain evidence missing")
    else:
        if drain.get("drained") is not True:
            _evidence_error(errors, "drain_not_complete", "previously admitted cleanup not drained")
        if drain.get("timeout_occurred") is not False:
            _evidence_error(errors, "drain_timeout", "drain timeout occurred")
        if drain.get("pending") != []:
            _evidence_error(errors, "drain_pending", "pending cleanup operations remain")
        if _quiescence_try_parse_utc(drain.get("completed_at")) is None:
            _evidence_error(errors, "drain_completed_at_invalid", "drain completed_at invalid")
        quiet = drain.get("quiet_period_seconds")
        if not isinstance(quiet, int) or isinstance(quiet, bool) or quiet < 0:
            _evidence_error(errors, "drain_quiet_period_invalid", "drain quiet_period_seconds invalid")
        if not isinstance(drain.get("evidence"), (str, dict)) or not drain.get("evidence"):
            _evidence_error(errors, "drain_evidence_invalid", "drain evidence payload missing")
        prev = drain.get("previously_admitted_cleanup")
        if not isinstance(prev, list):
            _evidence_error(errors, "drain_inventory_invalid", "previously_admitted_cleanup must be a list")
        else:
            for idx, item in enumerate(prev):
                if not isinstance(item, dict):
                    _evidence_error(errors, "drain_entry_invalid", f"drain entry {idx} invalid")
                    continue
                if item.get("drained") is not True or item.get("status") not in ("completed", "drained"):
                    _evidence_error(errors, "drain_entry_not_completed", f"previously admitted cleanup {idx} not drained/completed")
                if not _is_safe_quiescence_token(item.get("id")):
                    _evidence_error(errors, "drain_entry_id_invalid", f"drain entry {idx} id invalid")
    docker_ops = evidence.get("docker_operations")
    if not isinstance(docker_ops, dict):
        _evidence_error(errors, "docker_operations_missing", "Docker daemon operation completion evidence missing")
    else:
        if docker_ops.get("daemon_reachable") is not True:
            _evidence_error(errors, "docker_daemon_unreachable", "Docker daemon reachability not verified")
        if docker_ops.get("cleanup_operations_complete") is not True:
            _evidence_error(errors, "docker_cleanup_not_complete", "Docker cleanup operation completion not verified")
        if docker_ops.get("in_flight") != []:
            _evidence_error(errors, "docker_operations_in_flight", "Docker cleanup operations still in flight")
        if not isinstance(docker_ops.get("inventory_hash"), str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(docker_ops.get("inventory_hash")):
            _evidence_error(errors, "docker_inventory_hash_invalid", "Docker inventory hash missing/invalid")
        if not isinstance(docker_ops.get("evidence"), (str, dict)) or not docker_ops.get("evidence"):
            _evidence_error(errors, "docker_evidence_missing", "Docker operation evidence missing")
    unaccounted = evidence.get("unaccounted_cleanup_actors")
    if unaccounted != []:
        _evidence_error(errors, "unaccounted_cleanup_actor", "unknown cleanup actor remains")
    # --- Host cleanup gate evidence ---
    host_gates = evidence.get("host_gates")
    if not isinstance(host_gates, dict):
        _evidence_error(errors, "host_gates_missing", "host cleanup gate evidence missing")
    else:
        if host_gates.get("inventory_complete") is not True:
            _evidence_error(errors, "host_gate_inventory_incomplete", "host cleanup gate inventory must be complete")
        if host_gates.get("unknown_actors") != []:
            _evidence_error(errors, "host_unknown_actor", "unknown host cleanup actor present")
        gates = host_gates.get("gates")
        active_paths: set[str] = set()
        if not isinstance(gates, list) or not gates:
            _evidence_error(errors, "host_gate_list_missing", "host gate list missing/empty")
        else:
            for idx, gate in enumerate(gates):
                if not isinstance(gate, dict):
                    _evidence_error(errors, "host_gate_entry_invalid", f"host gate {idx} invalid")
                    continue
                try:
                    gate_path = _validate_quiescence_gate_path(gate.get("path"), "gate evidence path")
                except QuiescenceConfigError as exc:
                    _evidence_error(errors, "host_gate_path_invalid", str(exc))
                    gate_path = None
                if not _is_safe_quiescence_token(gate.get("gate_type")):
                    _evidence_error(errors, "host_gate_type_invalid", f"host gate {idx} gate_type invalid")
                if gate.get("active") is not True:
                    _evidence_error(errors, "host_gate_not_active", f"host gate {idx} is not active")
                if not isinstance(gate.get("sha256"), str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(gate.get("sha256")):
                    _evidence_error(errors, "host_gate_sha_invalid", f"host gate {idx} sha256 invalid")
                if gate_path and gate.get("active") is True:
                    active_paths.add(gate_path)
        old_cron = host_gates.get("old_schema1_rollback_sync")
        if not isinstance(old_cron, dict):
            _evidence_error(errors, "old_schema1_cron_missing", "old schema-1 rollback-sync cron treatment missing")
        else:
            try:
                _validate_quiescence_gate_path(old_cron.get("path"), "old schema-1 cron path")
            except QuiescenceConfigError as exc:
                _evidence_error(errors, "old_schema1_cron_path_invalid", str(exc))
            if not isinstance(old_cron.get("present"), bool):
                _evidence_error(errors, "old_schema1_cron_presence_invalid", "old schema-1 cron presence must be boolean")
            if old_cron.get("gated") is not True:
                _evidence_error(errors, "old_schema1_cron_ungated", "old schema-1 rollback-sync cron must be explicitly gated")
            if old_cron.get("treatment") not in ("gated_by_host_gate", "updated", "disabled"):
                _evidence_error(errors, "old_schema1_cron_treatment_invalid", "old schema-1 cron treatment must be gated/updated/disabled")
        try:
            expected_gates = _normalize_quiescence_context(expected_context)["expected_host_gates"]
        except QuiescenceConfigError as exc:
            _evidence_error(errors, "expected_context_invalid", str(exc))
            expected_gates = []
        for expected_path in expected_gates:
            if expected_path not in active_paths:
                _evidence_error(errors, "host_gate_required_missing", f"expected host cleanup gate not active: {expected_path}")
    return errors


def validate_quiescence_evidence(
    evidence: Any,
    *,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None = None,
    max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
    future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
) -> dict[str, Any]:
    errors = quiescence_evidence_errors(
        evidence,
        expected_host_identity=expected_host_identity,
        expected_owner=expected_owner,
        expected_acquisition_id=expected_acquisition_id,
        expected_context=expected_context,
        now=now,
        max_age_seconds=max_age_seconds,
        future_skew_seconds=future_skew_seconds,
    )
    if errors:
        raise QuiescenceEvidenceError(
            "quiescence evidence NOT VERIFIED: " + "; ".join(item["detail"] for item in errors[:6]),
            details=errors,
        )
    assert isinstance(evidence, dict)
    return evidence


def post_rollback_evidence_errors(
    evidence: Any,
    *,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None = None,
    max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
    future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    _common_quiescence_evidence_errors(
        evidence,
        expected_type="court_post_rollback_verification",
        expected_host_identity=expected_host_identity,
        expected_owner=expected_owner,
        expected_acquisition_id=expected_acquisition_id,
        expected_context=expected_context,
        now=now,
        max_age_seconds=max_age_seconds,
        future_skew_seconds=future_skew_seconds,
        errors=errors,
    )
    if not isinstance(evidence, dict):
        return errors
    if evidence.get("critical_section_completed") is not True:
        _evidence_error(errors, "critical_section_not_completed", "rollback critical section completion not confirmed")
    expected_images = _normalize_quiescence_context(expected_context)["protected_images"]
    protected = evidence.get("protected_images")
    if not isinstance(protected, dict):
        _evidence_error(errors, "protected_images_missing", "protected image verification missing")
    else:
        for svc in ROLLBACK_SERVICES:
            item = protected.get(svc)
            if not isinstance(item, dict):
                _evidence_error(errors, "protected_image_missing", f"protected image verification missing for {svc}")
                continue
            if item.get("ref") != expected_images[svc]["ref"] or item.get("image_id") != expected_images[svc]["image_id"]:
                _evidence_error(errors, "protected_image_conflict", f"protected image ref/id mismatch for {svc}")
            if item.get("observed_image_id") != expected_images[svc]["image_id"]:
                _evidence_error(errors, "protected_image_not_valid", f"protected image reference not independently verified for {svc}")
            try:
                validate_runtime_image_ref(item.get("ref"))
            except RollbackError as exc:
                _evidence_error(errors, "protected_image_ref_invalid", str(exc))
    container_verification = evidence.get("container_verification")
    if not isinstance(container_verification, dict):
        _evidence_error(errors, "container_verification_missing", "post-operation container verification missing")
    else:
        for svc in ROLLBACK_SERVICES:
            item = container_verification.get(svc)
            if not isinstance(item, dict):
                _evidence_error(errors, "container_verification_missing", f"post-operation container verification missing for {svc}")
                continue
            if item.get("running") is not True or item.get("status") != "running":
                _evidence_error(errors, "container_not_running", f"post-operation container not running for {svc}")
            if item.get("healthy") is not True:
                _evidence_error(errors, "container_not_healthy", f"post-operation container not healthy for {svc}")
            if item.get("image_id") != expected_images[svc]["image_id"]:
                _evidence_error(errors, "container_image_mismatch", f"post-operation container image id mismatch for {svc}")
            if item.get("config_image") != expected_images[svc]["ref"]:
                _evidence_error(errors, "container_config_image_mismatch", f"post-operation container config image mismatch for {svc}")
    return errors


def validate_post_rollback_evidence(
    evidence: Any,
    *,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None = None,
    max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
    future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
) -> dict[str, Any]:
    errors = post_rollback_evidence_errors(
        evidence,
        expected_host_identity=expected_host_identity,
        expected_owner=expected_owner,
        expected_acquisition_id=expected_acquisition_id,
        expected_context=expected_context,
        now=now,
        max_age_seconds=max_age_seconds,
        future_skew_seconds=future_skew_seconds,
    )
    if errors:
        raise QuiescenceEvidenceError(
            "post-rollback evidence NOT VERIFIED: " + "; ".join(item["detail"] for item in errors[:6]),
            details=errors,
        )
    assert isinstance(evidence, dict)
    return evidence


def release_evidence_errors(
    evidence: Any,
    *,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None = None,
    max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
    future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []
    _common_quiescence_evidence_errors(
        evidence,
        expected_type="court_quiescence_release_verification",
        expected_host_identity=expected_host_identity,
        expected_owner=expected_owner,
        expected_acquisition_id=expected_acquisition_id,
        expected_context=expected_context,
        now=now,
        max_age_seconds=max_age_seconds,
        future_skew_seconds=future_skew_seconds,
        errors=errors,
    )
    if not isinstance(evidence, dict):
        return errors
    if evidence.get("release_action_completed") is not True:
        _evidence_error(errors, "release_action_incomplete", "release action completion not verified")
    expected_gates = set(_normalize_quiescence_context(expected_context)["expected_host_gates"])
    released = evidence.get("gates_released")
    if not isinstance(released, list) or not all(isinstance(x, str) for x in released):
        _evidence_error(errors, "released_gates_invalid", "gates_released must be a list of paths")
    else:
        try:
            normalized_released = {_validate_quiescence_gate_path(x, "released gate path") for x in released}
        except QuiescenceConfigError as exc:
            _evidence_error(errors, "released_gate_path_invalid", str(exc))
            normalized_released = set()
        if normalized_released != expected_gates:
            _evidence_error(errors, "released_gates_mismatch", "released gates do not match gates acquired by this acquisition")
    remaining = evidence.get("gates_remaining")
    if remaining != []:
        _evidence_error(errors, "gates_remaining", "cleanup gates still held after release")
    if evidence.get("no_cleanup_admission_control_left") is not True:
        _evidence_error(errors, "release_residual_gate", "residual cleanup admission control not independently checked")
    return errors


def validate_release_evidence(
    evidence: Any,
    *,
    expected_host_identity: dict[str, Any],
    expected_owner: dict[str, Any],
    expected_acquisition_id: str,
    expected_context: dict[str, Any],
    now: _dt.datetime | None = None,
    max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
    future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
) -> dict[str, Any]:
    errors = release_evidence_errors(
        evidence,
        expected_host_identity=expected_host_identity,
        expected_owner=expected_owner,
        expected_acquisition_id=expected_acquisition_id,
        expected_context=expected_context,
        now=now,
        max_age_seconds=max_age_seconds,
        future_skew_seconds=future_skew_seconds,
    )
    if errors:
        raise QuiescenceEvidenceError(
            "release evidence NOT VERIFIED: " + "; ".join(item["detail"] for item in errors[:6]),
            details=errors,
        )
    assert isinstance(evidence, dict)
    return evidence


class QuiescenceControlAdapter:
    """Narrow external-control interface for a future host-level adapter.

    Stage 2 deliberately provides no real host implementation. The default
    adapter raises QuiescenceAdapterUnavailableError and therefore fails closed.
    """

    def ensure_available(self) -> None:
        raise QuiescenceAdapterUnavailableError(
            "real host cleanup-quiescence control adapter is not installed/enabled in Gate 3C Stage 2"
        )

    def host_identity(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("quiescence host identity adapter unavailable")

    def prevent_new_cleanup_admission(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("cleanup admission control adapter unavailable")

    def verify_control_plane_stopped(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("control-plane verification adapter unavailable")

    def verify_host_cleanup_gates(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("host cleanup gate adapter unavailable")

    def inspect_cleanup_processes(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("cleanup process inventory adapter unavailable")

    def drain_admitted_cleanup(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("cleanup drain adapter unavailable")

    def verify_docker_operations_complete(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("Docker operation verification adapter unavailable")

    def verify_no_unaccounted_cleanup_actors(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("unaccounted cleanup actor verification adapter unavailable")

    def compensate_partial_acquisition(
        self, context: dict[str, Any], failed_state: str, reason: str
    ) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("partial acquisition compensation adapter unavailable")

    def release_cleanup_gates(self, context: dict[str, Any]) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("cleanup gate release adapter unavailable")

    def preflight_target(
        self, context: dict[str, Any], host_identity: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Optional target-aware preflight; None preserves legacy synthetic adapters."""
        return None


class IndependentQuiescenceVerifier:
    """Separate verifier contract; evidence must not be self-attested by owner."""

    def ensure_available(self) -> None:
        raise QuiescenceAdapterUnavailableError(
            "independent cleanup-quiescence verifier is not installed/enabled in Gate 3C Stage 2"
        )

    def verify_quiescence(
        self, context: dict[str, Any], observations: dict[str, Any]
    ) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("independent quiescence verifier unavailable")

    def verify_post_rollback(
        self,
        context: dict[str, Any],
        *,
        protected_images: dict[str, Any],
        container_states: dict[str, Any],
    ) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("independent post-rollback verifier unavailable")

    def verify_release_complete(
        self, context: dict[str, Any], release_observations: dict[str, Any]
    ) -> dict[str, Any]:
        raise QuiescenceAdapterUnavailableError("independent release verifier unavailable")


class UnavailableQuiescenceControlAdapter(QuiescenceControlAdapter):
    def preflight_target(
        self, context: dict[str, Any], host_identity: dict[str, Any]
    ) -> dict[str, Any] | None:
        raise QuiescenceAdapterUnavailableError("quiescence target preflight adapter unavailable")


class UnavailableQuiescenceVerifier(IndependentQuiescenceVerifier):
    pass


_DEFAULT_QUIESCENCE_CONTROL_ADAPTER = UnavailableQuiescenceControlAdapter()
_DEFAULT_QUIESCENCE_VERIFIER = UnavailableQuiescenceVerifier()


def _safe_lstat(path: Path):
    return Path(path).lstat()


def _safe_open_fd(path: Path) -> int:
    flags = (
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_CLOEXEC", 0)
        | getattr(os, "O_BINARY", 0)
    )
    return os.open(str(path), flags)


def _safe_fstat(fd: int):
    return os.fstat(fd)


def _validate_trusted_root_metadata(path: Path) -> None:
    """Validate fixed root-owned artifact file, immediate parent, and every ancestor."""
    if not isinstance(path, Path) or not (
        path.is_absolute() or path.anchor in ("/", "\\")
    ):
        raise QuiescenceAdapterUnavailableError("fixed quiescence adapter artifact path is not absolute")
    try:
        st = _safe_lstat(path)
        parent_st = _safe_lstat(path.parent)
    except OSError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact unavailable: {path}"
        ) from exc
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact is not a regular non-symlink file: {path}"
        )
    if st.st_uid != 0 or st.st_gid != 0:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact must be root-owned: {path}"
        )
    if st.st_mode & 0o022:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact must not be group/world writable: {path}"
        )
    if getattr(st, "st_nlink", 1) != 1:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact hardlink policy rejected (nlink != 1): {path}"
        )
    if stat.S_ISLNK(parent_st.st_mode) or not stat.S_ISDIR(parent_st.st_mode):
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact parent is not a regular directory: {path.parent}"
        )
    if parent_st.st_uid != 0 or parent_st.st_gid != 0 or (parent_st.st_mode & 0o022):
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact parent is not root-owned/non-writable: {path.parent}"
        )
    # Reject symlink/non-root/writable ancestors from root down to the parent.
    current = Path(path.anchor or "/")
    for part in path.parent.parts[1:]:
        current = current / part
        try:
            anc = _safe_lstat(current)
        except OSError as exc:
            raise QuiescenceAdapterUnavailableError(
                f"verified quiescence adapter ancestor unavailable: {current}"
            ) from exc
        if stat.S_ISLNK(anc.st_mode) or not stat.S_ISDIR(anc.st_mode):
            raise QuiescenceAdapterUnavailableError(
                f"verified quiescence adapter ancestor is not a regular non-symlink directory: {current}"
            )
        if anc.st_uid != 0 or anc.st_gid != 0 or (anc.st_mode & 0o022):
            raise QuiescenceAdapterUnavailableError(
                f"verified quiescence adapter ancestor is not root-owned/non-writable: {current}"
            )


def _validate_trusted_root_artifact(path: Path, expected_sha256: str) -> str:
    """Validate fixed root-owned adapter artifact metadata and path hash."""
    _validate_trusted_root_metadata(path)
    try:
        digest = sha256_file(path)
    except OSError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"cannot hash verified quiescence adapter artifact: {path}"
        ) from exc
    if not isinstance(expected_sha256, str) or digest != expected_sha256:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact hash mismatch or unapproved artifact: {path}"
        )
    return digest


def _read_verified_artifact_bytes(
    path: Path,
    expected_sha256: str,
    *,
    max_bytes: int = QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES,
    expected_size: int | None = None,
) -> tuple[bytes, str]:
    """Descriptor-based bounded read: validate metadata, open O_NOFOLLOW, fstat identity, hash exact fd bytes."""
    if type(max_bytes) is not int or max_bytes <= 0:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact read limit invalid: {path}"
        )
    if expected_size is not None and (
        type(expected_size) is not int
        or expected_size < 0
        or expected_size >= max_bytes
    ):
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact expected size invalid for read limit: {path}"
        )
    _validate_trusted_root_metadata(path)
    lstat_identity = _safe_lstat(path)
    try:
        fd = _safe_open_fd(path)
    except OSError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact unavailable: {path}"
        ) from exc
    try:
        fd_stat = _safe_fstat(fd)
        if stat.S_ISLNK(fd_stat.st_mode) or not stat.S_ISREG(fd_stat.st_mode):
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence adapter artifact is not a regular non-symlink file: {path}"
            )
        if fd_stat.st_uid != 0 or fd_stat.st_gid != 0:
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence adapter artifact must be root-owned: {path}"
            )
        if fd_stat.st_mode & 0o022:
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence adapter artifact must not be group/world writable: {path}"
            )
        if getattr(fd_stat, "st_nlink", 1) != 1:
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence adapter artifact hardlink policy rejected (nlink != 1): {path}"
            )
        if (
            getattr(fd_stat, "st_dev", None) != getattr(lstat_identity, "st_dev", None)
            or getattr(fd_stat, "st_ino", None) != getattr(lstat_identity, "st_ino", None)
        ):
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence adapter artifact file identity changed after lstat: {path}"
            )
        stat_size = getattr(fd_stat, "st_size", None)
        if type(stat_size) is int and stat_size > max_bytes:
            raise QuiescenceAdapterUnavailableError(
                f"verified quiescence adapter artifact exceeds maximum read limit "
                f"({max_bytes} bytes) / hash mismatch or size mismatch: {path}"
            )
        chunks = []
        total = 0
        while total < max_bytes:
            read_size = min(65536, max_bytes - total)
            chunk = os.read(fd, read_size)
            if not chunk:
                break
            total += len(chunk)
            chunks.append(chunk)
        raw = b"".join(chunks)
    except QuiescenceAdapterUnavailableError:
        raise
    except OSError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"cannot read verified quiescence adapter artifact: {path}"
        ) from exc
    finally:
        try:
            os.close(fd)
        except OSError:
            pass
    if expected_size is not None and len(raw) != expected_size:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact size mismatch "
            f"(read {len(raw)}, expected {expected_size}; expected-size-plus-one "
            f"maximum read limit {max_bytes} bytes) / hash mismatch: {path}"
        )
    digest = hashlib.sha256(raw).hexdigest()
    if not isinstance(expected_sha256, str) or digest != expected_sha256:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact hash mismatch or unapproved artifact: {path}"
        )
    return raw, digest


def _package_manifest_expected_contracts() -> dict[str, Any]:
    return {
        "adapter_contract_version": QUIESCENCE_ADAPTER_CONTRACT_VERSION,
        "target_descriptor_contract_version": TARGET_DESCRIPTOR_CONTRACT_VERSION,
        "manifest_schema_read": sorted(SUPPORTED_SCHEMA_VERSIONS),
        "manifest_schema_write": SCHEMA_VERSION,
        "quiescence_state_schema": QUIESCENCE_STATE_SCHEMA_VERSION,
        "quiescence_evidence_schema": QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
        "supported_coolify_runtime_profiles": list(
            QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES
        ),
    }


def build_quiescence_package_manifest(
    helper_bytes: bytes,
    adapter_bytes: bytes,
    *,
    helper_path: Path | None = None,
    library_path: Path | None = None,
    adapter_path: Path | None = None,
    package_version: str = QUIESCENCE_PACKAGE_VERSION,
) -> dict[str, Any]:
    """Build deterministic canonical package metadata from exact artifact bytes.

    In the single-file architecture the helper and library are exact copies of
    the same Python artifact; both roles therefore carry the same hash and size.
    Unkeyed SHA-256 is an integrity identity, not cryptographic authenticity.
    """
    if not isinstance(helper_bytes, (bytes, bytearray)) or not isinstance(
        adapter_bytes, (bytes, bytearray)
    ):
        raise QuiescenceConfigError("package manifest builder requires artifact bytes")
    helper_data = bytes(helper_bytes)
    adapter_data = bytes(adapter_bytes)
    helper_file = Path(helper_path) if helper_path is not None else PRODUCTION_QUIESCENCE_HELPER_PATH
    library_file = Path(library_path) if library_path is not None else PRODUCTION_QUIESCENCE_LIBRARY_PATH
    adapter_file = Path(adapter_path) if adapter_path is not None else PRODUCTION_QUIESCENCE_ADAPTER_PATH
    helper_sha = hashlib.sha256(helper_data).hexdigest()
    adapter_sha = hashlib.sha256(adapter_data).hexdigest()
    return {
        "schema_version": 1,
        "package_format": QUIESCENCE_PACKAGE_FORMAT,
        "package_version": package_version,
        "contracts": _package_manifest_expected_contracts(),
        "artifacts": {
            "helper": {
                "path": helper_file.as_posix(),
                "size": len(helper_data),
                "sha256": helper_sha,
            },
            "library": {
                "path": library_file.as_posix(),
                "size": len(helper_data),
                "sha256": helper_sha,
            },
            "adapter": {
                "path": adapter_file.as_posix(),
                "size": len(adapter_data),
                "sha256": adapter_sha,
            },
        },
    }


def build_quiescence_package_manifest_bytes(
    helper_bytes: bytes,
    adapter_bytes: bytes,
    *,
    helper_path: Path | None = None,
    library_path: Path | None = None,
    adapter_path: Path | None = None,
    package_version: str = QUIESCENCE_PACKAGE_VERSION,
) -> bytes:
    payload = build_quiescence_package_manifest(
        helper_bytes,
        adapter_bytes,
        helper_path=helper_path,
        library_path=library_path,
        adapter_path=adapter_path,
        package_version=package_version,
    )
    return (json.dumps(payload, indent=2, sort_keys=True) + "\n").encode("utf-8")


def _require_exact_package_keys(value: Any, keys: tuple[str, ...], label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise QuiescenceAdapterUnavailableError(
            f"invalid quiescence package manifest: {label} must be an object"
        )
    missing = [key for key in keys if key not in value]
    extra = sorted(set(value.keys()) - set(keys))
    if missing or extra:
        raise QuiescenceAdapterUnavailableError(
            f"invalid quiescence package manifest: {label} keys invalid "
            f"(missing={missing}, unexpected={extra})"
        )
    return value


def validate_quiescence_package_manifest(
    manifest: Any,
    *,
    expected_helper_path: Path | None = None,
    expected_library_path: Path | None = None,
    expected_adapter_path: Path | None = None,
    helper_bytes: bytes | None = None,
    library_bytes: bytes | None = None,
    adapter_bytes: bytes | None = None,
) -> dict[str, Any]:
    """Validate canonical manifest schema, contracts, paths, and artifact hashes."""
    desc = _require_exact_package_keys(
        manifest,
        ("schema_version", "package_format", "package_version", "contracts", "artifacts"),
        "root",
    )
    schema_version = desc.get("schema_version")
    if type(schema_version) is not int or schema_version != QUIESCENCE_PACKAGE_FORMAT_VERSION:
        raise QuiescenceAdapterUnavailableError(
            "invalid quiescence package manifest: unsupported schema_version"
        )
    if desc.get("package_format") != QUIESCENCE_PACKAGE_FORMAT:
        raise QuiescenceAdapterUnavailableError(
            "invalid quiescence package manifest: package_format mismatch"
        )
    package_version = desc.get("package_version")
    if (
        not isinstance(package_version, str)
        or not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", package_version)
        or package_version != QUIESCENCE_PACKAGE_VERSION
    ):
        raise QuiescenceAdapterUnavailableError(
            "invalid quiescence package manifest: package_version invalid or unsupported"
        )
    contracts = _require_exact_package_keys(
        desc.get("contracts"),
        (
            "adapter_contract_version",
            "target_descriptor_contract_version",
            "manifest_schema_read",
            "manifest_schema_write",
            "quiescence_state_schema",
            "quiescence_evidence_schema",
            "supported_coolify_runtime_profiles",
        ),
        "contracts",
    )
    expected_contracts = _package_manifest_expected_contracts()
    integer_contract_keys = (
        "adapter_contract_version",
        "target_descriptor_contract_version",
        "manifest_schema_write",
        "quiescence_state_schema",
        "quiescence_evidence_schema",
    )
    for key, expected in expected_contracts.items():
        actual = contracts.get(key)
        if key == "supported_coolify_runtime_profiles":
            if (
                not isinstance(actual, list)
                or not actual
                or any(not isinstance(item, str) for item in actual)
                or actual != expected
            ):
                raise QuiescenceAdapterUnavailableError(
                    "invalid quiescence package manifest: supported_coolify_runtime_profiles mismatch"
                )
        elif key == "manifest_schema_read":
            if (
                not isinstance(actual, list)
                or any(type(item) is not int for item in actual)
                or actual != expected
            ):
                raise QuiescenceAdapterUnavailableError(
                    "invalid quiescence package manifest: contract mismatch for manifest_schema_read"
                )
        elif key in integer_contract_keys:
            if type(actual) is not int or actual != expected:
                raise QuiescenceAdapterUnavailableError(
                    f"invalid quiescence package manifest: contract mismatch for {key}"
                )
        elif actual != expected:
            raise QuiescenceAdapterUnavailableError(
                f"invalid quiescence package manifest: contract mismatch for {key}"
            )
    artifacts = _require_exact_package_keys(
        desc.get("artifacts"), ("helper", "library", "adapter"), "artifacts"
    )
    expected_paths = {
        "helper": (
            Path(expected_helper_path)
            if expected_helper_path is not None
            else PRODUCTION_QUIESCENCE_HELPER_PATH
        ).as_posix(),
        "library": (
            Path(expected_library_path)
            if expected_library_path is not None
            else PRODUCTION_QUIESCENCE_LIBRARY_PATH
        ).as_posix(),
        "adapter": (
            Path(expected_adapter_path)
            if expected_adapter_path is not None
            else PRODUCTION_QUIESCENCE_ADAPTER_PATH
        ).as_posix(),
    }
    validated_artifacts: dict[str, dict[str, Any]] = {}
    for role in ("helper", "library", "adapter"):
        entry = _require_exact_package_keys(
            artifacts.get(role), ("path", "size", "sha256"), f"artifacts.{role}"
        )
        path_value = entry.get("path")
        if not isinstance(path_value, str) or path_value != expected_paths[role]:
            raise QuiescenceAdapterUnavailableError(
                f"invalid quiescence package manifest: artifact {role} path mismatch"
            )
        size_value = entry.get("size")
        if (
            type(size_value) is not int
            or size_value < 0
            or size_value > QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES
        ):
            raise QuiescenceAdapterUnavailableError(
                f"invalid quiescence package manifest: artifact {role} size invalid"
            )
        sha_value = entry.get("sha256")
        if not isinstance(sha_value, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(sha_value):
            raise QuiescenceAdapterUnavailableError(
                f"invalid quiescence package manifest: artifact {role} sha256 invalid"
            )
        validated_artifacts[role] = {
            "path": path_value,
            "size": size_value,
            "sha256": sha_value,
        }
    if (
        validated_artifacts["helper"]["sha256"] != validated_artifacts["library"]["sha256"]
        or validated_artifacts["helper"]["size"] != validated_artifacts["library"]["size"]
    ):
        raise QuiescenceAdapterUnavailableError(
            "invalid quiescence package manifest: helper and library canonical artifact identity differs"
        )
    for role, data in (
        ("helper", helper_bytes),
        ("library", library_bytes),
        ("adapter", adapter_bytes),
    ):
        if data is None:
            continue
        if not isinstance(data, (bytes, bytearray)):
            raise QuiescenceAdapterUnavailableError(
                f"invalid quiescence package artifact bytes for {role}"
            )
        raw = bytes(data)
        entry = validated_artifacts[role]
        if len(raw) != entry["size"] or hashlib.sha256(raw).hexdigest() != entry["sha256"]:
            raise QuiescenceAdapterUnavailableError(
                f"canonical quiescence package artifact identity mismatch for {role} at {entry['path']}"
            )
    return copy.deepcopy(desc)


def _read_trusted_package_manifest_bytes(path: Path) -> bytes:
    """Read fixed root-owned package metadata with symlink/hardlink/identity checks."""
    _validate_trusted_root_metadata(path)
    lstat_identity = _safe_lstat(path)
    try:
        fd = _safe_open_fd(path)
    except OSError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence package manifest unavailable: {path}"
        ) from exc
    try:
        fd_stat = _safe_fstat(fd)
        if stat.S_ISLNK(fd_stat.st_mode) or not stat.S_ISREG(fd_stat.st_mode):
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence package manifest is not a regular non-symlink file: {path}"
            )
        if fd_stat.st_uid != 0 or fd_stat.st_gid != 0:
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence package manifest must be root-owned: {path}"
            )
        if fd_stat.st_mode & 0o022:
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence package manifest must not be group/world writable: {path}"
            )
        if getattr(fd_stat, "st_nlink", 1) != 1:
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence package manifest hardlink policy rejected (nlink != 1): {path}"
            )
        if (
            getattr(fd_stat, "st_dev", None) != getattr(lstat_identity, "st_dev", None)
            or getattr(fd_stat, "st_ino", None) != getattr(lstat_identity, "st_ino", None)
        ):
            raise QuiescenceAdapterUnavailableError(
                f"opened quiescence package manifest file identity changed after lstat: {path}"
            )
        chunks = []
        total = 0
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            total += len(chunk)
            if total > 2 * 1024 * 1024:
                raise QuiescenceAdapterUnavailableError(
                    f"quiescence package manifest exceeds maximum size: {path}"
                )
            chunks.append(chunk)
        return b"".join(chunks)
    except QuiescenceAdapterUnavailableError:
        raise
    except OSError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"cannot read verified quiescence package manifest: {path}"
        ) from exc
    finally:
        try:
            os.close(fd)
        except OSError:
            pass


def _reject_duplicate_json_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key!r}")
        result[key] = value
    return result


def _load_quiescence_package_manifest() -> dict[str, Any]:
    path = PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH
    raw = _read_trusted_package_manifest_bytes(path)
    try:
        parsed = json.loads(raw.decode("utf-8"), object_pairs_hook=_reject_duplicate_json_keys)
    except (UnicodeError, json.JSONDecodeError, ValueError) as exc:
        raise QuiescenceAdapterUnavailableError(
            f"invalid quiescence package manifest JSON {path}: {exc}"
        ) from exc
    return validate_quiescence_package_manifest(
        parsed,
        expected_helper_path=PRODUCTION_QUIESCENCE_HELPER_PATH,
        expected_library_path=PRODUCTION_QUIESCENCE_LIBRARY_PATH,
        expected_adapter_path=PRODUCTION_QUIESCENCE_ADAPTER_PATH,
    )


def _bounded_package_artifact_read_limit(role: str, entry: dict[str, Any]) -> int:
    expected_size = entry.get("size")
    if type(expected_size) is not int or expected_size < 0:
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence package artifact {role} size invalid"
        )
    if expected_size > QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES:
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence package artifact {role} size exceeds maximum "
            f"({QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES} bytes): {expected_size}"
        )
    return expected_size + 1


def _canonical_running_artifact_path(
    actual_path: Any, expected_path: Path, label: str
) -> Path:
    """Require the loaded script's lexical path to equal the fixed canonical artifact path."""
    if not isinstance(actual_path, str) or not actual_path:
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence {label} invocation path unavailable"
        )
    if not isinstance(expected_path, Path):
        expected_path = Path(expected_path)
    actual = Path(actual_path)
    if not actual.is_absolute() or not expected_path.is_absolute():
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence {label} invocation path must be absolute: {actual_path!r}"
        )
    if ".." in actual.parts or ".." in expected_path.parts:
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence {label} invocation path traversal rejected: {actual_path!r}"
        )
    if actual != expected_path:
        raise QuiescenceAdapterUnavailableError(
            f"noncanonical quiescence {label} invocation path rejected: "
            f"{actual_path!r} != {str(expected_path)!r}"
        )
    current = Path(actual.anchor or "/")
    for part in actual.parts[1:]:
        current = current / part
        try:
            st = _safe_lstat(current)
        except OSError as exc:
            raise QuiescenceAdapterUnavailableError(
                f"canonical quiescence {label} invocation path unavailable: {current}"
            ) from exc
        if stat.S_ISLNK(st.st_mode):
            raise QuiescenceAdapterUnavailableError(
                f"symlink quiescence {label} invocation path rejected: {actual_path!r}"
            )
    return actual


def _current_helper_artifact_path() -> Path:
    return _canonical_running_artifact_path(
        globals().get("__file__"),
        PRODUCTION_QUIESCENCE_HELPER_PATH,
        "helper",
    )


def _current_helper_artifact_bytes(
    expected_sha256: str,
    *,
    max_bytes: int = QUIESCENCE_PACKAGE_ARTIFACT_MAX_BYTES,
    expected_size: int | None = None,
) -> bytes:
    path = _current_helper_artifact_path()
    raw, _digest = _read_verified_artifact_bytes(
        path,
        expected_sha256,
        max_bytes=max_bytes,
        expected_size=expected_size,
    )
    return raw


def _read_package_artifact_file(
    role: str, path: Path, entry: dict[str, Any]
) -> tuple[bytes, str]:
    max_bytes = _bounded_package_artifact_read_limit(role, entry)
    try:
        raw, digest = _read_verified_artifact_bytes(
            path,
            entry["sha256"],
            max_bytes=max_bytes,
            expected_size=entry["size"],
        )
    except QuiescenceAdapterUnavailableError as exc:
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence package artifact {role} rejected at {path}: {exc}"
        ) from exc
    if len(raw) != entry["size"]:
        raise QuiescenceAdapterUnavailableError(
            f"canonical quiescence package artifact {role} size mismatch at {path}: "
            f"{len(raw)} != {entry['size']}"
        )
    return raw, digest


def _import_verified_adapter_module_from_bytes(raw: bytes, path: Path, digest: str):
    module = types.ModuleType("_courtzon_verified_production_quiescence_adapter")
    module.__file__ = str(path)
    module.__package__ = None
    module.__loader__ = None
    try:
        code_obj = compile(raw, str(path), "exec")
        exec(code_obj, module.__dict__)
    except Exception as exc:
        raise QuiescenceAdapterUnavailableError(
            f"verified quiescence adapter artifact failed to load: {type(exc).__name__}: {exc}"
        ) from exc
    module.__verified_artifact_sha256__ = digest
    return module


def _validate_adapter_module_package_contract(module: Any, manifest: dict[str, Any]) -> None:
    contracts = manifest["contracts"]
    expected_profiles = tuple(contracts["supported_coolify_runtime_profiles"])
    expected_attributes = {
        "PACKAGE_FORMAT": manifest["package_format"],
        "PACKAGE_FORMAT_VERSION": manifest["schema_version"],
        "PACKAGE_VERSION": manifest["package_version"],
        "ADAPTER_CONTRACT_VERSION": contracts["adapter_contract_version"],
        "TARGET_CONTRACT_VERSION": contracts["target_descriptor_contract_version"],
        "MANIFEST_SCHEMA_READ": tuple(contracts["manifest_schema_read"]),
        "MANIFEST_SCHEMA_WRITE": contracts["manifest_schema_write"],
        "QUIESCENCE_STATE_SCHEMA_VERSION": contracts["quiescence_state_schema"],
        "QUIESCENCE_EVIDENCE_SCHEMA_VERSION": contracts["quiescence_evidence_schema"],
    }
    for attr, expected in expected_attributes.items():
        actual = getattr(module, attr, None)
        if actual != expected or (
            type(expected) is int and type(actual) is not int
        ):
            raise QuiescenceAdapterUnavailableError(
                f"quiescence adapter package contract mismatch for {attr}: {actual!r} != {expected!r}"
            )
    supported_profiles = getattr(module, "SUPPORTED_COOLIFY_RUNTIME_PROFILES", None)
    if not isinstance(supported_profiles, tuple) or supported_profiles != expected_profiles:
        raise QuiescenceAdapterUnavailableError(
            "quiescence adapter supported Coolify runtime profiles differ from package manifest"
        )
    runtime_profile_id = getattr(module, "COOLIFY_RUNTIME_PROFILE_ID", None)
    if runtime_profile_id not in expected_profiles:
        raise QuiescenceAdapterUnavailableError(
            f"quiescence adapter Coolify runtime profile unsupported: {runtime_profile_id!r}"
        )
    runtime_profiles = getattr(module, "COOLIFY_RUNTIME_PROFILES", None)
    if (
        not isinstance(runtime_profiles, dict)
        or set(runtime_profiles.keys()) != set(expected_profiles)
    ):
        raise QuiescenceAdapterUnavailableError(
            "quiescence adapter runtime profile catalog differs from package manifest"
        )
    active_profile = runtime_profiles.get(runtime_profile_id)
    if (
        not isinstance(active_profile, dict)
        or active_profile.get("cleanup_semantics_verified") is not True
        or active_profile.get("version") != runtime_profile_id
    ):
        raise QuiescenceAdapterUnavailableError(
            "quiescence adapter active runtime profile metadata invalid or unsupported"
        )


def _validate_quiescence_adapter_pair(
    control_adapter: QuiescenceControlAdapter,
    verifier: IndependentQuiescenceVerifier,
) -> tuple[QuiescenceControlAdapter, IndependentQuiescenceVerifier]:
    if control_adapter is None or verifier is None:
        raise QuiescenceAdapterUnavailableError("quiescence control adapter or verifier is missing")
    if control_adapter is verifier:
        raise QuiescenceAdapterUnavailableError("control adapter and verifier must be separate objects")
    for method_name in QUIESCENCE_CONTROL_ADAPTER_REQUIRED_METHODS:
        if not callable(getattr(control_adapter, method_name, None)):
            raise QuiescenceAdapterUnavailableError(
                f"quiescence control adapter contract invalid: missing {method_name}"
            )
    for method_name in QUIESCENCE_VERIFIER_REQUIRED_METHODS:
        if not callable(getattr(verifier, method_name, None)):
            raise QuiescenceAdapterUnavailableError(
                f"quiescence verifier contract invalid: missing {method_name}"
            )
    return control_adapter, verifier


def _import_verified_adapter_module_from_path(path: Path, expected_sha256: str):
    raw, digest = _read_verified_artifact_bytes(path, expected_sha256)
    return _import_verified_adapter_module_from_bytes(raw, path, digest)


def _load_verified_production_quiescence_adapters():
    """Load the canonical verified Production package, or return None if absent.

    Gate 3E canonical package architecture: the helper executable and installed
    library must be exact copies of the same Python artifact, and the fixed
    manifest is the single authoritative expected-hash/contract metadata source.
    No environment variable, CLI flag, caller path, fallback, or arbitrary
    module can select a different package. Any missing/partial/mixed artifact,
    unsafe metadata, failed byte read, hash/size mismatch, malformed module, or
    contract mismatch fails closed before state/control/Docker mutation.
    """
    package_path = PRODUCTION_QUIESCENCE_PACKAGE_MANIFEST_PATH
    helper_path = PRODUCTION_QUIESCENCE_HELPER_PATH
    adapter_path = PRODUCTION_QUIESCENCE_ADAPTER_PATH
    library_path = PRODUCTION_QUIESCENCE_LIBRARY_PATH
    presence = {
        "package manifest": os.path.lexists(str(package_path)),
        "helper": os.path.lexists(str(helper_path)),
        "library": os.path.lexists(str(library_path)),
        "adapter": os.path.lexists(str(adapter_path)),
    }
    if not any(presence.values()):
        return None
    missing = [role for role, present in presence.items() if not present]
    if missing:
        raise QuiescenceAdapterUnavailableError(
            "incomplete canonical quiescence package artifact set: missing "
            + ", ".join(missing)
        )
    manifest = _load_quiescence_package_manifest()
    artifacts = manifest["artifacts"]
    helper_entry = artifacts["helper"]
    helper_max_bytes = _bounded_package_artifact_read_limit("helper", helper_entry)
    _current_helper_artifact_path()
    self_bytes = _current_helper_artifact_bytes(
        helper_entry["sha256"],
        max_bytes=helper_max_bytes,
        expected_size=helper_entry["size"],
    )
    if len(self_bytes) != helper_entry["size"]:
        raise QuiescenceAdapterUnavailableError(
            "canonical quiescence package artifact identity mismatch for helper: "
            f"running helper size {len(self_bytes)} != manifest size {helper_entry['size']}"
        )
    helper_raw, _helper_digest = _read_package_artifact_file(
        "helper", helper_path, helper_entry
    )
    if helper_raw != self_bytes:
        raise QuiescenceAdapterUnavailableError(
            "canonical quiescence package helper file differs from running helper artifact"
        )
    library_entry = artifacts["library"]
    library_raw, lib_digest = _read_package_artifact_file(
        "library", library_path, library_entry
    )
    if library_raw != helper_raw:
        raise QuiescenceAdapterUnavailableError(
            "canonical quiescence package library artifact differs from helper artifact"
        )
    adapter_entry = artifacts["adapter"]
    adapter_raw, adapter_digest = _read_package_artifact_file(
        "adapter", adapter_path, adapter_entry
    )
    validate_quiescence_package_manifest(
        manifest,
        expected_helper_path=helper_path,
        expected_library_path=library_path,
        expected_adapter_path=adapter_path,
        helper_bytes=helper_raw,
        library_bytes=library_raw,
        adapter_bytes=adapter_raw,
    )
    module = _import_verified_adapter_module_from_bytes(
        adapter_raw, adapter_path, adapter_digest
    )
    control_cls = getattr(module, "ProductionHostControlAdapter", None)
    verifier_cls = getattr(module, "ProductionIndependentQuiescenceVerifier", None)
    if not isinstance(control_cls, type) or not isinstance(verifier_cls, type):
        raise QuiescenceAdapterUnavailableError(
            "verified Production adapter artifact does not expose expected adapter classes"
        )
    _validate_adapter_module_package_contract(module, manifest)
    try:
        control_adapter = control_cls()
        verifier = verifier_cls()
    except Exception as exc:
        raise QuiescenceAdapterUnavailableError(
            f"cannot instantiate verified Production quiescence adapters: {type(exc).__name__}: {exc}"
        ) from exc
    pair = _validate_quiescence_adapter_pair(control_adapter, verifier)
    # Internal marker only set after fixed-artifact/package-manifest validation;
    # lets orchestration enforce canonical Production state/manifest paths.
    for component in pair:
        try:
            setattr(component, "_courtzon_verified_production_artifact", True)
            setattr(component, "_courtzon_verified_adapter_sha256", adapter_digest)
            setattr(component, "_courtzon_verified_library_sha256", lib_digest)
            setattr(component, "_courtzon_verified_package_version", manifest["package_version"])
        except Exception as exc:
            raise QuiescenceAdapterUnavailableError(
                "verified Production adapter cannot be bound to canonical state/manifest paths"
            ) from exc
    return pair


def _assert_verified_production_state_binding(
    control_adapter: Any, state_dir: Path
) -> None:
    if not getattr(control_adapter, "_courtzon_verified_production_artifact", False):
        return
    candidate = os.path.abspath(str(state_dir))
    if candidate != os.path.abspath(str(PRODUCTION_QUIESCENCE_STATE_DIR)):
        raise QuiescenceConfigError(
            "verified Production quiescence adapter requires canonical state directory "
            f"{PRODUCTION_QUIESCENCE_STATE_DIR}, got {state_dir}"
        )


def _assert_verified_production_manifest_binding(
    control_adapter: Any, manifest_path: Path
) -> None:
    if not getattr(control_adapter, "_courtzon_verified_production_artifact", False):
        return
    candidate = os.path.abspath(str(manifest_path))
    if candidate != os.path.abspath(str(PRODUCTION_ROLLBACK_MANIFEST_PATH)):
        raise QuiescenceConfigError(
            "verified Production quiescence adapter requires canonical manifest path "
            f"{PRODUCTION_ROLLBACK_MANIFEST_PATH}, got {manifest_path}"
        )


def get_active_quiescence_control_adapter() -> QuiescenceControlAdapter:
    """Return verified Production adapter only from fixed trusted artifact; else unavailable."""
    pair = _load_verified_production_quiescence_adapters()
    if pair is None:
        return _DEFAULT_QUIESCENCE_CONTROL_ADAPTER
    return pair[0]


def get_active_quiescence_verifier() -> IndependentQuiescenceVerifier:
    """Return verified Production verifier only from fixed trusted artifact; else unavailable."""
    pair = _load_verified_production_quiescence_adapters()
    if pair is None:
        return _DEFAULT_QUIESCENCE_VERIFIER
    return pair[1]


def resolve_quiescence_state_dir(args: argparse.Namespace, state_dir: Path) -> Path:
    override = getattr(args, "quiescence_state_dir", None)
    candidate = (
        Path(override)
        if override
        else Path(state_dir) / QUIESCENCE_STATE_DIR_NAME
    )
    return _validate_quiescence_path(candidate, "quiescence state directory")


def _coerce_now(now: _dt.datetime | None, now_fn) -> _dt.datetime:
    value = now if now is not None else now_fn()
    if not isinstance(value, _dt.datetime) or value.tzinfo is None:
        raise QuiescenceConfigError("quiescence time must be timezone-aware datetime")
    return value.astimezone(_dt.timezone.utc)


class QuiescenceManager:
    """Orchestration state machine for externally enforceable cleanup quiescence.

    Stage 2 implements the contract, independent evidence validation, durable
    state/ownership, fail-closed failures and explicit recovery. It performs no
    real host/Coolify/Docker/cron/process operations; all such behavior is
    delegated to explicitly injected adapters.
    """

    def __init__(
        self,
        store: QuiescenceStateStore,
        control_adapter: QuiescenceControlAdapter | None = None,
        verifier: IndependentQuiescenceVerifier | None = None,
        *,
        lease_seconds: float = QUIESCENCE_LEASE_SECONDS,
        evidence_max_age_seconds: float = QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
        future_skew_seconds: float = QUIESCENCE_FUTURE_SKEW_SECONDS,
        now_fn=None,
        owner_factory=None,
        instance_id: str | None = None,
    ):
        self.store = store
        self.control_adapter = (
            control_adapter
            if control_adapter is not None
            else get_active_quiescence_control_adapter()
        )
        self.verifier = (
            verifier if verifier is not None else get_active_quiescence_verifier()
        )
        _assert_verified_production_state_binding(self.control_adapter, self.store.state_dir)
        self.lease_seconds = float(lease_seconds)
        self.evidence_max_age_seconds = float(evidence_max_age_seconds)
        self.future_skew_seconds = float(future_skew_seconds)
        self.now_fn = now_fn or _quiescence_now_utc
        self.owner_factory = owner_factory or _default_quiescence_owner
        self.instance_id = instance_id or secrets.token_hex(8)
        self._active_acquisition_id: str | None = None
        self._active_owner: dict[str, Any] | None = None
        self._active_host_identity: dict[str, Any] | None = None
        self._active_context: dict[str, Any] | None = None
        self._owner_lock_handle: QuiescenceOwnerLockHandle | None = None

    def _now(self) -> _dt.datetime:
        return _coerce_now(None, self.now_fn)

    def _release_owner_lock_handle(self) -> None:
        handle = self._owner_lock_handle
        self._owner_lock_handle = None
        if handle is not None:
            handle.release()

    def _ensure_components_available(self) -> None:
        if self.control_adapter is None:
            raise QuiescenceAdapterUnavailableError("control adapter is absent")
        if self.verifier is None:
            raise QuiescenceAdapterUnavailableError("independent verifier is absent")
        for component, label in (
            (self.control_adapter, "control adapter"),
            (self.verifier, "independent verifier"),
        ):
            ensure = getattr(component, "ensure_available", None)
            if callable(ensure):
                ensure()
        _validate_quiescence_adapter_pair(self.control_adapter, self.verifier)

    def _active_lease(self, lease: Any) -> dict[str, Any]:
        if not isinstance(lease, dict):
            raise QuiescenceOwnershipError("quiescence lease must be an object")
        if self._active_acquisition_id is None or self._active_owner is None:
            raise QuiescenceNotHeldError(
                "no active acquisition owned by this manager/process; refusing to assume an old lease"
            )
        if (
            lease.get("manager_instance_id") != self.instance_id
            or lease.get("acquisition_id") != self._active_acquisition_id
            or lease.get("owner") != self._active_owner
        ):
            raise QuiescenceOwnershipError(
                "quiescence lease owner/acquisition does not match this manager"
            )
        if lease.get("host_identity") != self._active_host_identity:
            raise QuiescenceOwnershipError(
                "quiescence lease host identity does not match active acquisition"
            )
        try:
            lease_context = _normalize_quiescence_context(lease.get("context"))
        except QuiescenceConfigError as exc:
            raise QuiescenceOwnershipError(
                f"quiescence lease context invalid: {exc}"
            ) from exc
        if self._active_context is None or lease_context != self._active_context:
            raise QuiescenceOwnershipError(
                "quiescence lease context does not match active acquisition context"
            )
        return lease

    def _mark_recovery_from_state(
        self,
        state: dict[str, Any],
        reason: str,
        *,
        actor: str,
    ) -> dict[str, Any]:
        current = state.get("state")
        if current == QUIESCENCE_STATE_RECOVERY_REQUIRED:
            updated = copy.deepcopy(state)
            updated["recovery_reason"] = str(reason)
            return self.store.save_state(updated)
        _validate_quiescence_transition(str(current), QUIESCENCE_STATE_RECOVERY_REQUIRED)
        return _transition_quiescence_state(
            self.store,
            state,
            QUIESCENCE_STATE_RECOVERY_REQUIRED,
            actor=actor,
            reason=str(reason),
            acquisition_id=state.get("acquisition_id"),
            now=self._now(),
            updates={"recovery_reason": str(reason)},
        )

    def acquire(self, context: dict[str, Any]) -> dict[str, Any]:
        # F-P2-03 / Gate 3E remediation F-02: caller-supplied descriptors are
        # rejected and descriptor-less legacy acquisition is forbidden. The only
        # accepted descriptor is one returned by trusted adapter target preflight.
        if isinstance(context, dict) and context.get("target_descriptor") is not None:
            raise QuiescenceConfigError(
                "caller-supplied target descriptor rejected during acquisition; "
                "descriptor must originate from adapter preflight"
            )
        normalized = _normalize_quiescence_context(context)
        if (
            normalized.get("target_aware_contract_version")
            != TARGET_DESCRIPTOR_CONTRACT_VERSION
        ):
            raise QuiescenceConfigError(
                "descriptor-less lifecycle acquisition rejected: sealed target "
                "descriptor contract v2 is required"
            )
        if self.control_adapter is None:
            raise QuiescenceAdapterUnavailableError("control adapter is absent")
        if self.verifier is None:
            raise QuiescenceAdapterUnavailableError("independent verifier is absent")
        # Validate the contract pair without invoking availability checks yet;
        # target preflight (including read-only cleanup-gate validation) must
        # run before any Docker/Compose operation or durable state mutation.
        _validate_quiescence_adapter_pair(self.control_adapter, self.verifier)
        # One acquisition identity is generated before target preflight and is
        # bound into the sealed target descriptor, state, lease and evidence.
        acquisition_id = "acq-" + secrets.token_hex(16)
        # Step 1: validate configuration and host identity before any durable intent.
        host_context = _adapt_context(
            normalized,
            owner={"identity": "pending-owner", "role": "rollback_helper", "instance_id": self.instance_id, "pid": 1, "uid": 0, "process_start": "pending", "boot_id": "pending"},
            host_identity={"hostname": "pending", "boot_id": "pending"},
            acquisition_id=acquisition_id,
            action="host_identity",
        )
        try:
            host_identity = _validate_quiescence_host_identity(
                self.control_adapter.host_identity(host_context)
            )
        except QuiescenceError:
            raise
        except Exception as exc:
            raise QuiescenceEvidenceError(
                f"host identity validation failed closed: {type(exc).__name__}: {exc}"
            ) from exc
        # Gate 3E Phase 2/Remediation: target-aware preflight (including actual
        # fixed cleanup-gate validation) MUST complete before durable acquisition
        # intent/state, owner-lock state directory creation, adapter availability
        # Docker checks, or adapter control side effects. Invalid/unsupported
        # targets leave prior state intact.
        preflight_ctx = _adapt_context(
            normalized,
            owner={
                "identity": "pending-owner",
                "role": "rollback_helper",
                "instance_id": self.instance_id,
                "pid": 1,
                "uid": 0,
                "process_start": "pending",
                "boot_id": "pending",
            },
            host_identity=copy.deepcopy(host_identity),
            acquisition_id=acquisition_id,
            action="preflight_target",
        )
        try:
            descriptor = self.control_adapter.preflight_target(
                preflight_ctx, copy.deepcopy(host_identity)
            )
        except QuiescenceError:
            raise
        except Exception as exc:
            raise QuiescenceConfigError(
                f"target preflight failed closed: {type(exc).__name__}: {exc}"
            ) from exc
        if descriptor is None:
            raise QuiescenceConfigError(
                "descriptor-less path rejected: target-aware acquisition requires "
                "a sealed target descriptor v2 from adapter preflight"
            )
        validated_descriptor = _validate_sealed_target_descriptor(descriptor)
        if validated_descriptor.get("acquisition_id") != acquisition_id:
            raise QuiescenceOwnershipError(
                "sealed target descriptor acquisition_id does not match acquisition identity"
            )
        if validated_descriptor.get("host_identity") != host_identity:
            raise QuiescenceOwnershipError(
                "sealed target descriptor host identity does not match acquisition host identity"
            )
        normalized = _make_quiescence_context_internal(
            project=normalized["project"],
            role=normalized["role"],
            deployment_id=normalized["deployment_id"],
            commit=normalized["commit"],
            manifest_sha256=normalized["manifest_sha256"],
            protected_images=normalized["protected_images"],
            expected_host_gates=normalized["expected_host_gates"],
            target_descriptor=validated_descriptor,
            target_aware_contract_version=TARGET_DESCRIPTOR_CONTRACT_VERSION,
            _lifecycle_provenance=_TARGET_DESCRIPTOR_LIFECYCLE_PROVENANCE,
        )
        normalized = _bind_target_aware_context(
            normalized,
            acquisition_id=acquisition_id,
            host_identity=host_identity,
            label="target-aware acquisition preflight",
        )
        # Availability checks run after read-only target/gate preflight and
        # always before owner-lock/durable state/any mutation.
        self._ensure_components_available()
        with self.store.owner_lock() as owner_lock_handle:
            try:
                existing = self.store.load_state()
            except QuiescenceStateCorruptError as exc:
                self.store.enter_recovery_from_corruption(
                    f"corrupt quiescence state detected during acquisition: {exc}"
                )
                raise
            if existing is not None and existing.get("state") != QUIESCENCE_STATE_IDLE:
                existing_state = existing.get("state")
                if existing_state not in (
                    QUIESCENCE_STATE_RECOVERY_REQUIRED,
                    QUIESCENCE_STATE_FAILED,
                ):
                    # Lock is available, so no live process holds this abandoned
                    # acquisition. Convert stale non-IDLE state to RECOVERY_REQUIRED
                    # rather than adopting/renewing the old lease.
                    stale_reason = (
                        f"stale/abandoned quiescence state {existing_state} detected at acquisition; "
                        "explicit operator recovery required"
                    )
                    existing = _transition_quiescence_state(
                        self.store,
                        existing,
                        QUIESCENCE_STATE_RECOVERY_REQUIRED,
                        actor="quiescence_acquirer",
                        reason=stale_reason,
                        acquisition_id=existing.get("acquisition_id"),
                        now=self._now(),
                        updates={"recovery_reason": stale_reason},
                    )
                    existing_state = existing.get("state")
                raise QuiescenceStateStaleError(
                    f"quiescence state is {existing_state!r}; refusing concurrent/stale acquisition",
                    details=[
                        {
                            "code": "quiescence_state_not_idle",
                            "state": existing_state,
                            "acquisition_id": existing.get("acquisition_id"),
                        }
                    ],
                )
            now = self._now()
            owner = _validate_quiescence_owner(
                self.owner_factory(self.instance_id, host_identity), host_identity
            )
            if owner.get("instance_id") != self.instance_id:
                raise QuiescenceOwnershipError("owner factory instance_id does not match manager")
            # Step 2/3: exclusive ownership is held; persist durable acquisition intent.
            state = _transition_quiescence_state(
                self.store,
                existing,
                QUIESCENCE_STATE_ACQUIRING,
                actor=owner["identity"],
                reason="durable_acquisition_intent",
                acquisition_id=acquisition_id,
                now=now,
                updates={
                    "acquisition_id": acquisition_id,
                    "owner": copy.deepcopy(owner),
                    "host_identity": copy.deepcopy(host_identity),
                    "created_at": _quiescence_format_utc(now),
                    "acquired_at": None,
                    "held_at": None,
                    "last_verified_at": None,
                    "lease_expires_at": None,
                    "evidence_digest": None,
                    "evidence_path": None,
                    "context": copy.deepcopy(normalized),
                    "release": None,
                    "recovery_reason": None,
                    "failure_reason": None,
                },
            )
            current_state = QUIESCENCE_STATE_ACQUIRING
            observations: dict[str, Any] = {}

            def advance(target: str, reason: str, updates: dict[str, Any] | None = None) -> dict[str, Any]:
                nonlocal state, current_state
                state = _transition_quiescence_state(
                    self.store,
                    state,
                    target,
                    actor=owner["identity"],
                    reason=reason,
                    acquisition_id=acquisition_id,
                    now=self._now(),
                    updates=updates,
                )
                current_state = target
                return state

            try:
                # Step 4: prevent new cleanup admission through the adapter contract.
                admission_ctx = _adapt_context(
                    normalized,
                    owner=owner,
                    host_identity=host_identity,
                    acquisition_id=acquisition_id,
                    action="prevent_new_cleanup_admission",
                )
                observations["prevent_new_cleanup_admission"] = _require_structured_observation(
                    self.control_adapter.prevent_new_cleanup_admission(admission_ctx),
                    "prevent_new_cleanup_admission",
                )
                advance(QUIESCENCE_STATE_DRAINING, "admission_control_established")
                # Steps 5-10: independent state collection / drain contract.
                step_methods = (
                    ("verify_control_plane_stopped", self.control_adapter.verify_control_plane_stopped),
                    ("verify_host_cleanup_gates", self.control_adapter.verify_host_cleanup_gates),
                    ("inspect_cleanup_processes", self.control_adapter.inspect_cleanup_processes),
                    ("drain_admitted_cleanup", self.control_adapter.drain_admitted_cleanup),
                    ("verify_docker_operations_complete", self.control_adapter.verify_docker_operations_complete),
                    ("verify_no_unaccounted_cleanup_actors", self.control_adapter.verify_no_unaccounted_cleanup_actors),
                )
                for name, method in step_methods:
                    step_ctx = _adapt_context(
                        normalized,
                        owner=owner,
                        host_identity=host_identity,
                        acquisition_id=acquisition_id,
                        action=name,
                    )
                    observations[name] = _require_structured_observation(
                        method(step_ctx), name
                    )
                advance(
                    QUIESCENCE_STATE_VERIFYING,
                    "drain_and_observation_collection_complete",
                )
                verify_ctx = _adapt_context(
                    normalized,
                    owner=owner,
                    host_identity=host_identity,
                    acquisition_id=acquisition_id,
                    action="verify_quiescence",
                )
                candidate_evidence = self.verifier.verify_quiescence(
                    verify_ctx, copy.deepcopy(observations)
                )
                if not isinstance(candidate_evidence, dict):
                    raise QuiescenceEvidenceError(
                        "independent verifier must return structured evidence object"
                    )
                validate_quiescence_evidence(
                    candidate_evidence,
                    expected_host_identity=host_identity,
                    expected_owner=owner,
                    expected_acquisition_id=acquisition_id,
                    expected_context=normalized,
                    now=self._now(),
                    max_age_seconds=self.evidence_max_age_seconds,
                    future_skew_seconds=self.future_skew_seconds,
                )
                stored_info = self.store.store_evidence(candidate_evidence)
                held_now = self._now()
                validate_quiescence_evidence(
                    candidate_evidence,
                    expected_host_identity=host_identity,
                    expected_owner=owner,
                    expected_acquisition_id=acquisition_id,
                    expected_context=normalized,
                    now=held_now,
                    max_age_seconds=self.evidence_max_age_seconds,
                    future_skew_seconds=self.future_skew_seconds,
                )
                lease_expires = held_now + _dt.timedelta(seconds=self.lease_seconds)
                advance(
                    QUIESCENCE_STATE_HELD,
                    "independent_quiescence_evidence_verified",
                    {
                        "held_at": _quiescence_format_utc(held_now),
                        "last_verified_at": _quiescence_format_utc(held_now),
                        "lease_expires_at": _quiescence_format_utc(lease_expires),
                        "evidence_digest": stored_info["evidence_hash"],
                        "evidence_path": stored_info["path"],
                    },
                )
            except Exception as exc:
                compensation_clean = False
                compensation_evidence: Any = None
                try:
                    compensation_ctx = _adapt_context(
                        normalized,
                        owner=owner,
                        host_identity=host_identity,
                        acquisition_id=acquisition_id,
                        action="compensate_partial_acquisition",
                    )
                    compensation = self.control_adapter.compensate_partial_acquisition(
                        compensation_ctx, current_state, str(exc)
                    )
                    if (
                        isinstance(compensation, dict)
                        and compensation.get("compensated") is True
                        and compensation.get("remaining_gates") == []
                        and isinstance(compensation.get("evidence"), (str, dict))
                        and compensation.get("evidence")
                    ):
                        compensation_clean = True
                        compensation_evidence = copy.deepcopy(compensation.get("evidence"))
                except Exception:
                    compensation_clean = False
                target = (
                    QUIESCENCE_STATE_FAILED
                    if compensation_clean and current_state not in (
                        QUIESCENCE_STATE_HELD,
                        QUIESCENCE_STATE_RELEASING,
                    )
                    else QUIESCENCE_STATE_RECOVERY_REQUIRED
                )
                failure_reason = f"acquisition failed at {current_state}: {type(exc).__name__}: {exc}"
                updates: dict[str, Any] = {}
                if target == QUIESCENCE_STATE_FAILED:
                    updates["failure_reason"] = failure_reason
                    updates["release"] = {
                        "partial_acquisition_compensated": True,
                        "compensation_evidence": compensation_evidence,
                        "failed_state": current_state,
                    }
                else:
                    updates["recovery_reason"] = failure_reason
                try:
                    _transition_quiescence_state(
                        self.store,
                        state,
                        target,
                        actor=owner["identity"],
                        reason=failure_reason,
                        acquisition_id=acquisition_id,
                        now=self._now(),
                        updates=updates,
                    )
                except Exception as persist_exc:
                    raise QuiescencePersistenceError(
                        f"{failure_reason}; also failed to persist {target}: {persist_exc}"
                    ) from exc
                if isinstance(exc, QuiescenceError):
                    raise
                raise QuiescenceEvidenceError(
                    f"quiescence acquisition failed closed: {type(exc).__name__}: {exc}"
                ) from exc
            lease = {
                "manager_instance_id": self.instance_id,
                "acquisition_id": acquisition_id,
                "owner": copy.deepcopy(owner),
                "host_identity": copy.deepcopy(host_identity),
                "context": copy.deepcopy(normalized),
                "evidence_digest": stored_info["evidence_hash"],
                "evidence_path": stored_info["path"],
            }
            self._active_acquisition_id = acquisition_id
            self._active_owner = copy.deepcopy(owner)
            self._active_host_identity = copy.deepcopy(host_identity)
            self._active_context = copy.deepcopy(normalized)
            owner_lock_handle.detach()
            self._owner_lock_handle = owner_lock_handle
            return lease

    def restore_quiescence_context_from_lease(
        self, lease: dict[str, Any]
    ) -> dict[str, Any]:
        """Return context only for the active manager-issued acquisition lease."""
        active = self._active_lease(lease)
        normalized = _bind_target_aware_context(
            active.get("context"),
            acquisition_id=active["acquisition_id"],
            host_identity=active["host_identity"],
            label="restore quiescence lease",
        )
        if (
            normalized.get("target_aware_contract_version")
            != TARGET_DESCRIPTOR_CONTRACT_VERSION
            or normalized.get("target_descriptor") is None
        ):
            raise QuiescenceConfigError(
                "restore requires a sealed target-aware descriptor context from acquisition"
            )
        return normalized

    def verify_held_for_rollback(
        self,
        lease: dict[str, Any],
        *,
        expected_context: dict[str, Any] | None = None,
        now: _dt.datetime | None = None,
    ) -> dict[str, Any]:
        lease = self._active_lease(lease)
        self._ensure_components_available()
        lease_context = _bind_target_aware_context(
            lease.get("context"),
            acquisition_id=lease["acquisition_id"],
            host_identity=lease["host_identity"],
            label="HELD lease context",
        )
        expected = _normalize_quiescence_context(
            expected_context if expected_context is not None else lease_context
        )
        expected = _bind_target_aware_context(
            expected,
            acquisition_id=lease["acquisition_id"],
            host_identity=lease["host_identity"],
            label="HELD expected rollback context",
        )
        if expected != lease_context:
            raise QuiescenceConfigError(
                "expected rollback context differs from the acquired quiescence context"
            )
        if quiescence_target_descriptor(expected) != quiescence_target_descriptor(lease_context):
            raise QuiescenceConfigError(
                "expected rollback context differs from the acquired quiescence context"
            )
        try:
            state = self.store.load_state()
        except QuiescenceStateCorruptError as exc:
            try:
                self.store.enter_recovery_from_corruption(
                    f"corrupt quiescence state during rollback guard: {exc}"
                )
            except Exception as rec_exc:
                raise QuiescencePersistenceError(
                    f"corrupt state and failed to persist RECOVERY_REQUIRED: {rec_exc}"
                ) from exc
            self._release_owner_lock_handle()
            raise
        if state is None:
            raise QuiescenceNotHeldError("quiescence state file is missing; rollback refused")
        if state.get("state") != QUIESCENCE_STATE_HELD:
            raise QuiescenceNotHeldError(
                f"quiescence state is {state.get('state')!r}, not HELD; rollback refused"
            )
        if (
            state.get("acquisition_id") != lease["acquisition_id"]
            or state.get("owner") != lease["owner"]
            or state.get("host_identity") != lease["host_identity"]
        ):
            self._mark_recovery_from_state(
                state,
                "persisted quiescence owner/acquisition/host does not match active lease",
                actor=lease["owner"]["identity"],
            )
            self._release_owner_lock_handle()
            raise QuiescenceOwnershipError(
                "persisted quiescence state ownership does not match active lease; rollback refused"
            )
        try:
            persisted_context = _bind_target_aware_context(
                state.get("context"),
                acquisition_id=lease["acquisition_id"],
                host_identity=lease["host_identity"],
                label="persisted HELD state context",
            )
        except QuiescenceConfigError as exc:
            self._mark_recovery_from_state(
                state,
                f"persisted quiescence target context binding failed: {exc}",
                actor=lease["owner"]["identity"],
            )
            self._release_owner_lock_handle()
            raise
        if persisted_context != expected:
            self._mark_recovery_from_state(
                state,
                "persisted quiescence context differs from active target-aware lease context",
                actor=lease["owner"]["identity"],
            )
            self._release_owner_lock_handle()
            raise QuiescenceOwnershipError(
                "persisted quiescence context does not match active lease; rollback refused"
            )
        check_now = _coerce_now(now, self.now_fn)
        lease_expires = _quiescence_try_parse_utc(state.get("lease_expires_at"))
        last_verified = _quiescence_try_parse_utc(state.get("last_verified_at"))
        if (
            lease_expires is None
            or last_verified is None
            or check_now > lease_expires
            or (check_now - last_verified).total_seconds() > self.evidence_max_age_seconds
        ):
            self._mark_recovery_from_state(
                state,
                "quiescence lease expired or HELD state is stale",
                actor=lease["owner"]["identity"],
            )
            self._release_owner_lock_handle()
            raise QuiescenceStateStaleError(
                "quiescence HELD state/lease is expired or stale; rollback refused"
            )
        try:
            evidence_path = Path(str(state.get("evidence_path") or ""))
            evidence = self.store.load_evidence(evidence_path)
            if evidence.get("evidence_hash") != state.get("evidence_digest"):
                raise QuiescenceEvidenceError("quiescence evidence digest does not match state")
            validate_quiescence_evidence(
                evidence,
                expected_host_identity=lease["host_identity"],
                expected_owner=lease["owner"],
                expected_acquisition_id=lease["acquisition_id"],
                expected_context=expected,
                now=check_now,
                max_age_seconds=self.evidence_max_age_seconds,
                future_skew_seconds=self.future_skew_seconds,
            )
        except Exception as exc:
            self._mark_recovery_from_state(
                state,
                f"quiescence evidence failed independent verification: {exc}",
                actor=lease["owner"]["identity"],
            )
            self._release_owner_lock_handle()
            if isinstance(exc, QuiescenceEvidenceError):
                raise
            raise QuiescenceEvidenceError(
                f"quiescence evidence could not be verified: {type(exc).__name__}: {exc}"
            ) from exc
        return {
            "verified": True,
            "state": QUIESCENCE_STATE_HELD,
            "lease": lease,
            "state_payload": copy.deepcopy(state),
            "evidence": copy.deepcopy(evidence),
        }

    def verify_post_rollback(
        self,
        lease: dict[str, Any],
        *,
        protected_images: dict[str, Any],
        container_states: dict[str, Any],
    ) -> dict[str, Any]:
        lease = self._active_lease(lease)
        self._ensure_components_available()
        context = _bind_target_aware_context(
            lease.get("context"),
            acquisition_id=lease["acquisition_id"],
            host_identity=lease["host_identity"],
            label="post-rollback verification context",
        )
        post_ctx = _adapt_context(
            context,
            owner=lease["owner"],
            host_identity=lease["host_identity"],
            acquisition_id=lease["acquisition_id"],
            action="verify_post_rollback",
        )
        evidence = self.verifier.verify_post_rollback(
            post_ctx,
            protected_images=copy.deepcopy(protected_images),
            container_states=copy.deepcopy(container_states),
        )
        validate_post_rollback_evidence(
            evidence,
            expected_host_identity=lease["host_identity"],
            expected_owner=lease["owner"],
            expected_acquisition_id=lease["acquisition_id"],
            expected_context=context,
            now=self._now(),
            max_age_seconds=self.evidence_max_age_seconds,
            future_skew_seconds=self.future_skew_seconds,
        )
        return evidence

    def release(
        self,
        lease: dict[str, Any],
        *,
        post_rollback_evidence: dict[str, Any] | None = None,
        critical_section_completed: bool = False,
    ) -> dict[str, Any]:
        lease = self._active_lease(lease)
        self._ensure_components_available()
        context = _bind_target_aware_context(
            lease.get("context"),
            acquisition_id=lease["acquisition_id"],
            host_identity=lease["host_identity"],
            label="release context",
        )
        acquisition_id = lease["acquisition_id"]
        owner = lease["owner"]
        host_identity = lease["host_identity"]
        post_evidence: dict[str, Any] | None = None
        try:
            state = self.store.load_state()
            if state is None:
                raise QuiescenceNotHeldError("quiescence state missing during release")
            if state.get("state") != QUIESCENCE_STATE_HELD:
                raise QuiescenceNotHeldError(
                    f"quiescence state is {state.get('state')!r}, not HELD; release refused"
                )
            if (
                state.get("acquisition_id") != acquisition_id
                or state.get("owner") != owner
                or state.get("host_identity") != host_identity
            ):
                raise QuiescenceOwnershipError(
                    "persisted quiescence ownership does not match release lease"
                )
            now = self._now()
            lease_expires = _quiescence_try_parse_utc(state.get("lease_expires_at"))
            last_verified = _quiescence_try_parse_utc(state.get("last_verified_at"))
            if (
                lease_expires is None
                or last_verified is None
                or now > lease_expires
                or (now - last_verified).total_seconds() > self.evidence_max_age_seconds
            ):
                raise QuiescenceStateStaleError(
                    "quiescence lease/state is stale; release refused"
                )
            if critical_section_completed is not True:
                raise QuiescenceReleaseError(
                    "rollback critical section completion not confirmed; release refused"
                )
            if not isinstance(post_rollback_evidence, dict):
                raise QuiescenceEvidenceError(
                    "independent post-rollback verification evidence missing; release refused"
                )
            post_evidence = validate_post_rollback_evidence(
                post_rollback_evidence,
                expected_host_identity=host_identity,
                expected_owner=owner,
                expected_acquisition_id=acquisition_id,
                expected_context=context,
                now=now,
                max_age_seconds=self.evidence_max_age_seconds,
                future_skew_seconds=self.future_skew_seconds,
            )
            state = _transition_quiescence_state(
                self.store,
                state,
                QUIESCENCE_STATE_RELEASING,
                actor=owner["identity"],
                reason="release_requested_after_critical_section",
                acquisition_id=acquisition_id,
                now=now,
                updates={
                    "release": {
                        "started_at": _quiescence_format_utc(now),
                        "critical_section_completed": True,
                        "post_rollback_evidence_hash": post_evidence["evidence_hash"],
                    }
                },
            )
            release_ctx = _adapt_context(
                context,
                owner=owner,
                host_identity=host_identity,
                acquisition_id=acquisition_id,
                action="release_cleanup_gates",
            )
            release_obs = _require_structured_observation(
                self.control_adapter.release_cleanup_gates(release_ctx),
                "release_cleanup_gates",
            )
            verify_release_ctx = _adapt_context(
                context,
                owner=owner,
                host_identity=host_identity,
                acquisition_id=acquisition_id,
                action="verify_release_complete",
            )
            release_evidence = self.verifier.verify_release_complete(
                verify_release_ctx, copy.deepcopy(release_obs)
            )
            released_now = self._now()
            validate_release_evidence(
                release_evidence,
                expected_host_identity=host_identity,
                expected_owner=owner,
                expected_acquisition_id=acquisition_id,
                expected_context=context,
                now=released_now,
                max_age_seconds=self.evidence_max_age_seconds,
                future_skew_seconds=self.future_skew_seconds,
            )
            release_meta = {
                "acquisition_id": acquisition_id,
                "owner": copy.deepcopy(owner),
                "completed_at": _quiescence_format_utc(released_now),
                "critical_section_completed": True,
                "post_rollback_evidence_hash": post_evidence["evidence_hash"],
                "release_evidence_hash": release_evidence["evidence_hash"],
                "result": "RELEASED",
            }
            self.store_evidence_result = self.store.store_evidence(release_evidence)
            _transition_quiescence_state(
                self.store,
                state,
                QUIESCENCE_STATE_IDLE,
                actor=owner["identity"],
                reason="release_verified_idle",
                acquisition_id=None,
                now=released_now,
                updates={
                    "acquisition_id": None,
                    "owner": None,
                    "host_identity": None,
                    "context": None,
                    "evidence_digest": None,
                    "evidence_path": None,
                    "last_verified_at": None,
                    "lease_expires_at": None,
                    "release": release_meta,
                    "recovery_reason": None,
                    "failure_reason": None,
                },
            )
            self._active_acquisition_id = None
            self._active_owner = None
            self._active_host_identity = None
            self._active_context = None
            self._release_owner_lock_handle()
            return {
                "state": QUIESCENCE_STATE_IDLE,
                "released": True,
                "acquisition_id": acquisition_id,
                "release": release_meta,
                "post_rollback_evidence_hash": post_evidence["evidence_hash"],
                "release_evidence_hash": release_evidence["evidence_hash"],
                "release_evidence_path": self.store_evidence_result["path"],
            }
        except Exception as exc:
            # Release failures are persisted as RECOVERY_REQUIRED where safely possible.
            try:
                current = self.store.load_state()
                if isinstance(current, dict) and current.get("state") in (
                    QUIESCENCE_STATE_HELD,
                    QUIESCENCE_STATE_RELEASING,
                ):
                    if (
                        current.get("acquisition_id") == acquisition_id
                        and current.get("owner") == owner
                    ):
                        self._mark_recovery_from_state(
                            current,
                            f"release failed: {type(exc).__name__}: {exc}",
                            actor=owner["identity"],
                        )
            except QuiescenceStateCorruptError as corrupt_exc:
                try:
                    self.store.enter_recovery_from_corruption(
                        f"release failed with corrupt quiescence state: {corrupt_exc}"
                    )
                except Exception as rec_exc:
                    raise QuiescencePersistenceError(
                        f"release failed ({exc}); failed to persist RECOVERY_REQUIRED: {rec_exc}"
                    ) from exc
            except QuiescencePersistenceError:
                raise
            self._release_owner_lock_handle()
            if isinstance(exc, QuiescenceError):
                raise
            raise QuiescenceReleaseError(
                f"quiescence release failed closed: {type(exc).__name__}: {exc}"
            ) from exc

    def mark_recovery_required(
        self,
        lease: dict[str, Any],
        reason: str,
        *,
        actor: str | None = None,
    ) -> dict[str, Any]:
        lease = self._active_lease(lease)
        state = self.store.load_state()
        if state is None:
            raise QuiescenceNotHeldError("quiescence state missing while recording recovery")
        if state.get("state") in (QUIESCENCE_STATE_IDLE,):
            raise QuiescenceNotHeldError("quiescence state is IDLE; no active acquisition to recover")
        if (
            state.get("acquisition_id") != lease["acquisition_id"]
            or state.get("owner") != lease["owner"]
        ):
            raise QuiescenceOwnershipError(
                "persisted state ownership does not match active lease while recording recovery"
            )
        marked = self._mark_recovery_from_state(
            state,
            str(reason),
            actor=actor or lease["owner"]["identity"],
        )
        self._release_owner_lock_handle()
        return marked

    def explicit_recovery(
        self,
        *,
        acquisition_id: str | None,
        confirmation: str,
        operator_identity: str,
        project: str | None = None,
        post_rollback_evidence: dict[str, Any] | None = None,
        allow_idempotent_idle: bool = False,
    ) -> dict[str, Any]:
        if confirmation != QUIESCENCE_RECOVERY_CONFIRMATION:
            raise QuiescenceRecoveryError(
                "explicit separately authorized recovery confirmation is required; refusing automatic recovery"
            )
        if project is not None:
            try:
                project = validate_project(project)
            except RollbackError as exc:
                raise QuiescenceRecoveryError(f"invalid recovery project: {exc}") from exc
        _safe_quiescence_token(operator_identity, "operator identity")
        self._ensure_components_available()
        with self.store.owner_lock():
            try:
                state = self.store.load_state()
            except QuiescenceStateCorruptError as exc:
                self.store.enter_recovery_from_corruption(
                    f"corrupt quiescence state during explicit recovery: {exc}"
                )
                raise QuiescenceRecoveryError(
                    "corrupt state converted to RECOVERY_REQUIRED; persisted context unavailable for automatic release"
                ) from exc
            if state is None:
                raise QuiescenceRecoveryError("quiescence state file missing; manual recovery required")
            if state.get("state") == QUIESCENCE_STATE_IDLE:
                if allow_idempotent_idle:
                    release = state.get("release")
                    if (
                        isinstance(release, dict)
                        and acquisition_id is not None
                        and release.get("acquisition_id") == acquisition_id
                        and release.get("result") == "EXPLICIT_RECOVERY_RELEASED"
                    ):
                        persisted_project = release.get("project")
                        if project is not None and persisted_project != project:
                            raise QuiescenceRecoveryError(
                                "persisted explicit recovery project does not match requested project"
                            )
                        return {
                            "state": QUIESCENCE_STATE_IDLE,
                            "released": True,
                            "recovery_result": "ALREADY_RECOVERED_IDLE",
                            "idempotent_noop": True,
                            "acquisition_id": acquisition_id,
                            "project": persisted_project,
                            "release": copy.deepcopy(release),
                        }
                raise QuiescenceRecoveryError(
                    "quiescence state is IDLE; no active acquisition requires explicit recovery"
                )
            persisted_acq = state.get("acquisition_id")
            if acquisition_id is not None and persisted_acq != acquisition_id:
                raise QuiescenceOwnershipError("explicit recovery acquisition_id mismatch")
            if not persisted_acq or not state.get("owner") or not state.get("host_identity") or not state.get("context"):
                raise QuiescenceRecoveryError(
                    "persisted acquisition context/owner unavailable; manual operator recovery required"
                )
            context = _normalize_quiescence_context(state.get("context"))
            persisted_project = context.get("project")
            if not isinstance(persisted_project, str) or not persisted_project:
                raise QuiescenceRecoveryError("persisted acquisition project unavailable")
            if project is not None and persisted_project != project:
                raise QuiescenceOwnershipError(
                    "explicit recovery project mismatch: persisted context project differs from requested project"
                )
            owner = _validate_quiescence_owner(state.get("owner"), state.get("host_identity"))
            host_identity = _validate_quiescence_host_identity(state.get("host_identity"))
            if (
                context.get("target_aware_contract_version")
                != TARGET_DESCRIPTOR_CONTRACT_VERSION
            ):
                raise QuiescenceRecoveryError(
                    "explicit recovery requires sealed target descriptor contract v2; "
                    "descriptor-less legacy lifecycle state cannot release cleanup gates"
                )
            context = _bind_target_aware_context(
                context,
                acquisition_id=persisted_acq,
                host_identity=host_identity,
                label="explicit recovery persisted context",
            )
            now = self._now()
            try:
                current_recovery_state = state.get("state")
                if current_recovery_state == QUIESCENCE_STATE_RELEASING:
                    # Crashed/ambiguous release: explicit operator confirmation is the
                    # audited recovery path; proceed to release verification then IDLE.
                    pass
                else:
                    if current_recovery_state in (
                        QUIESCENCE_STATE_HELD,
                        QUIESCENCE_STATE_ACQUIRING,
                        QUIESCENCE_STATE_DRAINING,
                        QUIESCENCE_STATE_VERIFYING,
                    ):
                        state = _transition_quiescence_state(
                            self.store,
                            state,
                            QUIESCENCE_STATE_RECOVERY_REQUIRED,
                            actor=operator_identity,
                            reason="explicit_recovery_of_stale_or_crashed_state",
                            acquisition_id=persisted_acq,
                            now=now,
                            updates={
                                "recovery_reason": (
                                    f"explicit operator recovery from {current_recovery_state}"
                                )
                            },
                        )
                    state = _transition_quiescence_state(
                        self.store,
                        state,
                        QUIESCENCE_STATE_RELEASING,
                        actor=operator_identity,
                        reason="explicit_operator_recovery_confirmed",
                        acquisition_id=persisted_acq,
                        now=now,
                        updates={
                            "release": {
                                "started_at": _quiescence_format_utc(now),
                                "explicit_recovery": True,
                                "operator_identity": operator_identity,
                                "critical_section_completed": None,
                            }
                        },
                    )
                release_ctx = _adapt_context(
                    context,
                    owner=owner,
                    host_identity=host_identity,
                    acquisition_id=persisted_acq,
                    action="explicit_recovery_release",
                )
                release_obs = _require_structured_observation(
                    self.control_adapter.release_cleanup_gates(release_ctx),
                    "release_cleanup_gates",
                )
                verify_ctx = _adapt_context(
                    context,
                    owner=owner,
                    host_identity=host_identity,
                    acquisition_id=persisted_acq,
                    action="verify_release_complete",
                )
                release_evidence = self.verifier.verify_release_complete(
                    verify_ctx, copy.deepcopy(release_obs)
                )
                released_now = self._now()
                validate_release_evidence(
                    release_evidence,
                    expected_host_identity=host_identity,
                    expected_owner=owner,
                    expected_acquisition_id=persisted_acq,
                    expected_context=context,
                    now=released_now,
                    max_age_seconds=self.evidence_max_age_seconds,
                    future_skew_seconds=self.future_skew_seconds,
                )
                release_meta = {
                    "acquisition_id": persisted_acq,
                    "project": persisted_project,
                    "owner": copy.deepcopy(owner),
                    "completed_at": _quiescence_format_utc(released_now),
                    "critical_section_completed": None,
                    "explicit_recovery": True,
                    "operator_identity": operator_identity,
                    "release_evidence_hash": release_evidence["evidence_hash"],
                    "result": "EXPLICIT_RECOVERY_RELEASED",
                }
                _transition_quiescence_state(
                    self.store,
                    state,
                    QUIESCENCE_STATE_IDLE,
                    actor=operator_identity,
                    reason="explicit_recovery_release_verified",
                    acquisition_id=None,
                    now=released_now,
                    updates={
                        "acquisition_id": None,
                        "owner": None,
                        "host_identity": None,
                        "context": None,
                        "evidence_digest": None,
                        "evidence_path": None,
                        "last_verified_at": None,
                        "lease_expires_at": None,
                        "release": release_meta,
                        "recovery_reason": None,
                        "failure_reason": None,
                    },
                )
                return {
                    "state": QUIESCENCE_STATE_IDLE,
                    "released": True,
                    "recovery_result": "EXPLICIT_RECOVERY_RELEASED",
                    "acquisition_id": persisted_acq,
                    "project": persisted_project,
                    "release_evidence_hash": release_evidence["evidence_hash"],
                }
            except Exception as exc:
                try:
                    current = self.store.load_state()
                    if isinstance(current, dict) and current.get("state") == QUIESCENCE_STATE_RELEASING:
                        self._mark_recovery_from_state(
                            current,
                            f"explicit recovery release failed: {type(exc).__name__}: {exc}",
                            actor=operator_identity,
                        )
                except QuiescencePersistenceError:
                    raise
                except Exception:
                    pass
                if isinstance(exc, QuiescenceError):
                    raise
                raise QuiescenceRecoveryError(
                    f"explicit recovery failed closed: {type(exc).__name__}: {exc}"
                ) from exc


def build_restore_quiescence_context(
    project: str,
    manifest_path: Path,
    entry: dict[str, Any],
) -> dict[str, Any]:
    protected_images = {
        svc: {
            "ref": entry["services"][svc]["retained_ref"],
            "image_id": entry["services"][svc]["image_id"],
        }
        for svc in ROLLBACK_SERVICES
    }
    return make_quiescence_context(
        project=project,
        role=entry["role"],
        deployment_id=entry["deployment_id"],
        commit=entry["commit"],
        manifest_sha256=sha256_file(manifest_path),
        protected_images=protected_images,
        target_aware_contract_version=TARGET_DESCRIPTOR_CONTRACT_VERSION,
    )


def _restore_common_inputs(
    args: argparse.Namespace,
    project: str,
    manifest_path: Path,
    state_dir: Path,
) -> tuple[str, dict[str, Any], dict[str, Any], dict[str, Any], Path, Path]:
    """Read-only manifest/path validation shared by dry-run/apply restore."""
    compose_project = validate_project(args.compose_project or project)
    manifest = load_manifest(manifest_path, expected_project=project)
    if manifest.get("project") != project:
        raise ManifestInvalidError(f"manifest project {manifest.get('project')!r} != {project!r}")
    host_guard = assert_host_prune_safe(Path(args.host_prune_cron))
    entry = select_entry(manifest, args.role, args.deployment_id)
    compose_file = Path(args.compose_file) if args.compose_file else COMPOSE_DIR_DEFAULT / project / "docker-compose.yaml"
    compose_file = validate_state_file_path(compose_file, "compose")
    if not compose_file.exists():
        raise RollbackError(f"compose file not found: {compose_file}")
    override_file = (
        Path(args.override_file)
        if args.override_file
        else state_dir / f"restore-{entry['role']}.override.yml"
    )
    override_file = validate_state_file_path(override_file, "override")
    return compose_project, manifest, host_guard, entry, compose_file, override_file


def _cmd_restore_dry_run_readonly(
    args: argparse.Namespace,
    project: str,
    manifest_path: Path,
    state_dir: Path,
) -> int:
    """Gate 3E Phase 0 read-only dry-run: no override/Compose/Docker mutation."""
    (
        compose_project,
        manifest,
        host_guard,
        entry,
        compose_file,
        override_file,
    ) = _restore_common_inputs(args, project, manifest_path, state_dir)
    config = require_valid_coolify_config(project)
    require_valid_capacity(project, manifest["deployments"], config)
    evaluation = evaluate_manifest_entry(entry, project, verify_images=True)
    if not evaluation["verified"]:
        raise MissingImageError(
            "; ".join(evaluation["errors"]),
            details=evaluation["error_items"],
        )
    override_content = generate_override_yaml(entry)
    compose_hash_before = sha256_file(compose_file)
    override_hash = hashlib.sha256(override_content.encode("utf-8")).hexdigest()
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
        "compose_config_images": [
            entry["services"][svc]["retained_ref"]
            for svc in ("frontend", "backend")
        ],
        "compose_config_validation": "not_run_phase0_read_only_dry_run",
        "containers_before": {},
        "apply_requested": False,
    }
    print(
        json.dumps(
            {
                **plan,
                "apply": False,
                "note": (
                    "dry-run read-only; no override file, Compose modification, "
                    "or container operation performed; pass --apply is blocked unless "
                    "approved quiescence authorization is available"
                ),
            },
            indent=2,
            sort_keys=True,
        )
    )
    return 0


def cmd_restore(args: argparse.Namespace) -> int:
    project = validate_project(args.project)
    state_dir = Path(args.state_dir)
    manifest_path = validate_state_file_path(
        Path(args.manifest) if args.manifest else state_dir / "manifest.json",
        "manifest",
    )
    if not bool(getattr(args, "apply", False)):
        return _cmd_restore_dry_run_readonly(args, project, manifest_path, state_dir)
    try:
        return _cmd_restore_apply(args, project, manifest_path, state_dir)
    except LockTimeoutError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return EXIT_INVALID_OR_UNEXPECTED


RESTORE_EVIDENCE_INTEGRITY_FIELD = "evidence_integrity_hash"
RESTORE_EVIDENCE_MAX_BYTES = 8 * 1024 * 1024


def _seal_restore_evidence(payload: dict[str, Any]) -> dict[str, Any]:
    """Attach an unkeyed whole-file integrity digest to a restore evidence record.

    This is corruption/tamper *detection* for accidental truncation, partial
    writes and non-privileged modification. It is not a signature/HMAC and does
    not protect against a root/privileged actor who can rewrite the file.
    """
    if not isinstance(payload, dict):
        raise RollbackError("restore evidence payload must be an object")
    sealed = copy.deepcopy(payload)
    sealed.pop(RESTORE_EVIDENCE_INTEGRITY_FIELD, None)
    sealed[RESTORE_EVIDENCE_INTEGRITY_FIELD] = _payload_digest_without_field(
        sealed, RESTORE_EVIDENCE_INTEGRITY_FIELD
    )
    return sealed


def _ensure_restore_evidence_directory(evidence_dir: Path) -> Path:
    """Create/validate the restore evidence directory with safe ownership/modes."""
    evidence_dir = validate_state_file_path(evidence_dir, "evidence directory")
    if evidence_dir.is_symlink():
        raise RollbackError(f"refusing symlink restore evidence directory: {evidence_dir}")
    if not evidence_dir.exists():
        try:
            evidence_dir.mkdir(parents=True, mode=0o700)
        except OSError as exc:
            raise RollbackError(
                f"cannot create restore evidence directory {evidence_dir}: {exc}"
            ) from exc
    try:
        st = evidence_dir.lstat()
    except OSError as exc:
        raise RollbackError(
            f"cannot inspect restore evidence directory {evidence_dir}: {exc}"
        ) from exc
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
        raise RollbackError(
            f"restore evidence path is not a regular directory: {evidence_dir}"
        )
    if os.name == "posix":
        euid = os.geteuid()
        if st.st_uid != euid:
            raise RollbackError(
                f"restore evidence directory ownership mismatch: {evidence_dir}"
            )
        if st.st_mode & 0o022:
            raise RollbackError(
                f"restore evidence directory must not be group/world writable: {evidence_dir}"
            )
        try:
            os.chmod(evidence_dir, 0o700)
        except OSError as exc:
            raise RollbackError(
                f"cannot harden restore evidence directory permissions {evidence_dir}: {exc}"
            ) from exc
    return evidence_dir


def _read_restore_evidence_file_bytes(path: Path) -> bytes:
    """Safe open/identity-checked read of a restore evidence file."""
    path = validate_state_file_path(path, "restore evidence")
    try:
        lstat = path.lstat()
    except OSError as exc:
        raise RollbackError(f"restore evidence file missing: {path}") from exc
    if stat.S_ISLNK(lstat.st_mode) or not stat.S_ISREG(lstat.st_mode):
        raise RollbackError(f"restore evidence is not a regular non-symlink file: {path}")
    if getattr(lstat, "st_nlink", 1) != 1:
        raise RollbackError(f"restore evidence hardlink rejected: {path}")
    flags = (
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_CLOEXEC", 0)
        | getattr(os, "O_BINARY", 0)
    )
    try:
        fd = os.open(str(path), flags)
    except OSError as exc:
        raise RollbackError(f"cannot open restore evidence safely: {path}: {exc}") from exc
    try:
        fstat = os.fstat(fd)
        if stat.S_ISLNK(fstat.st_mode) or not stat.S_ISREG(fstat.st_mode):
            raise RollbackError(
                f"opened restore evidence is not a regular non-symlink file: {path}"
            )
        if getattr(fstat, "st_nlink", 1) != 1:
            raise RollbackError(f"opened restore evidence hardlink rejected: {path}")
        if (
            getattr(fstat, "st_dev", None) != getattr(lstat, "st_dev", None)
            or getattr(fstat, "st_ino", None) != getattr(lstat, "st_ino", None)
        ):
            raise RollbackError(
                f"restore evidence file identity changed after lstat: {path}"
            )
        chunks = []
        total = 0
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            total += len(chunk)
            if total > RESTORE_EVIDENCE_MAX_BYTES:
                raise RollbackError(
                    f"restore evidence file exceeds maximum size: {path}"
                )
            chunks.append(chunk)
        return b"".join(chunks)
    finally:
        try:
            os.close(fd)
        except OSError:
            pass


def load_restore_evidence_file(
    path: Path, *, expected_dir: Path | None = None
) -> dict[str, Any]:
    """Load and verify whole-file integrity of a restore evidence checkpoint."""
    path = validate_state_file_path(path, "restore evidence")
    if expected_dir is not None:
        expected_dir = _ensure_restore_evidence_directory(expected_dir)
        try:
            if path.parent.resolve() != expected_dir.resolve():
                raise RollbackError(
                    f"restore evidence path escapes evidence directory: {path}"
                )
        except OSError as exc:
            raise RollbackError(f"cannot validate restore evidence path: {exc}") from exc
    raw = _read_restore_evidence_file_bytes(path)
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise RollbackError(
            f"restore evidence file is corrupt/invalid JSON {path}: {exc}"
        ) from exc
    if not isinstance(parsed, dict):
        raise RollbackError("restore evidence root is not an object")
    recorded = parsed.get(RESTORE_EVIDENCE_INTEGRITY_FIELD)
    if not isinstance(recorded, str) or not QUIESCENCE_EVIDENCE_HASH_RE.match(recorded):
        raise RollbackError(
            f"restore evidence integrity hash missing/invalid: {path}"
        )
    try:
        expected = _payload_digest_without_field(parsed, RESTORE_EVIDENCE_INTEGRITY_FIELD)
    except (TypeError, ValueError) as exc:
        raise RollbackError(
            f"restore evidence integrity hash uncomputable: {exc}"
        ) from exc
    if recorded != expected:
        raise RollbackError(
            f"restore evidence integrity hash mismatch: {path}"
        )
    return parsed


def _write_restore_evidence_file(
    path: Path,
    payload: dict[str, Any],
    *,
    evidence_dir: Path,
    exclusive: bool = False,
) -> dict[str, Any]:
    """Seal, atomically write, and verify-back a restore evidence checkpoint."""
    sealed = _seal_restore_evidence(payload)
    write_json_atomic(
        path,
        sealed,
        mode=0o600,
        exclusive=exclusive,
        parent_mode=None,
    )
    verified = load_restore_evidence_file(path, expected_dir=evidence_dir)
    if verified != sealed:
        raise RollbackError(
            f"restore evidence verification failed after write: {path}"
        )
    return sealed


def _claim_restore_evidence_path(
    evidence_dir: Path,
    ts_started: str,
    role: str,
    deployment_id: int,
    evidence: dict[str, Any],
) -> Path:
    """Atomically publish the initial evidence record without overwriting prior records."""
    evidence_dir = _ensure_restore_evidence_directory(evidence_dir)
    base = f"restore-{ts_started}-{role}-{deployment_id}"
    for index in range(100):
        name = f"{base}.json" if index == 0 else f"{base}-{index}.json"
        candidate = evidence_dir / name
        try:
            _write_restore_evidence_file(
                candidate, evidence, evidence_dir=evidence_dir, exclusive=True
            )
            return candidate
        except FileExistsError:
            continue
    raise RollbackError(
        f"could not establish unique restore evidence filename in {evidence_dir} without overwriting prior evidence"
    )


def _cmd_restore_apply(
    args: argparse.Namespace,
    project: str,
    manifest_path: Path,
    state_dir: Path,
) -> int:
    compose_project, manifest, host_guard, entry, compose_file, override_file = (
        _restore_common_inputs(args, project, manifest_path, state_dir)
    )
    # Gate 3E Phase 0/1: authorization/quiescence acquisition MUST occur before
    # any Docker command, override/Compose write, evidence write, manifest
    # mutation, or container operation. Default adapters are unavailable/fail
    # closed here with no side effects; verified adapters bind host/owner/
    # acquisition/context and are revalidated before each destructive section.
    quiescence_state_dir = resolve_quiescence_state_dir(args, state_dir)
    quiescence_store = QuiescenceStateStore(quiescence_state_dir)
    quiescence_manager = QuiescenceManager(quiescence_store)
    _assert_verified_production_manifest_binding(quiescence_manager.control_adapter, manifest_path)
    quiescence_request_context = build_restore_quiescence_context(
        project, manifest_path, entry
    )
    quiescence_lease = quiescence_manager.acquire(quiescence_request_context)
    quiescence_acquired = True
    critical_section_started = False
    post_restore_verified = False
    current_phase = "pre_destructive_held"
    evidence: dict[str, Any] | None = None
    evidence_dir: Path | None = None
    out_file: Path | None = None
    try:
        # F-P2-01: one authoritative target-aware context for the entire restore
        # lifecycle is taken from the manager lease (descriptor-bearing). Never
        # reconstruct a descriptor-less local context after acquisition.
        quiescence_context = quiescence_manager.restore_quiescence_context_from_lease(
            quiescence_lease
        )
        with helper_lock(manifest_path.parent):
            # Revalidate HELD immediately after acquiring helper lock, before
            # read-only live inspection or any mutation.
            quiescence_manager.verify_held_for_rollback(
                quiescence_lease, expected_context=quiescence_context
            )
            if sha256_file(manifest_path) != quiescence_context["manifest_sha256"]:
                raise ManifestInvalidError(
                    "manifest file changed after quiescence authorization; refusing restore"
                )
            config = require_valid_coolify_config(project)
            require_valid_capacity(project, manifest["deployments"], config)
            evaluation = evaluate_manifest_entry(entry, project, verify_images=True)
            if not evaluation["verified"]:
                raise MissingImageError(
                    "; ".join(evaluation["errors"]),
                    details=evaluation["error_items"],
                )
            override_content = generate_override_yaml(entry)
            # Establish and persist a recoverable IN_PROGRESS evidence record
            # before any destructive filesystem/container mutation.
            evidence_dir = Path(args.evidence_dir) if args.evidence_dir else state_dir / "evidence"
            evidence_dir = _ensure_restore_evidence_directory(evidence_dir)
            started_at = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            ts_started = _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            evidence = {
                "schema_version": 1,
                "operation": "restore",
                "started_at": started_at,
                "host_prune_guard": host_guard,
                "project": project,
                "compose_project": compose_project,
                "role": entry["role"],
                "deployment_id": entry["deployment_id"],
                "deployment_uuid": entry["deployment_uuid"],
                "commit": entry["commit"],
                "compose_file": str(compose_file),
                "override_file": str(override_file),
                "target_images": {
                    svc: {
                        "ref": entry["services"][svc]["retained_ref"],
                        "image_id": entry["services"][svc]["image_id"],
                    }
                    for svc in ("frontend", "backend")
                },
                "apply_requested": True,
                "lifecycle_phase": "pre_destructive_held",
                "result": "IN_PROGRESS",
                "checks": {},
                "quiescence": {
                    "acquisition_id": quiescence_lease["acquisition_id"],
                    "state": QUIESCENCE_STATE_HELD,
                    "evidence_digest": quiescence_lease["evidence_digest"],
                    "evidence_path": quiescence_lease["evidence_path"],
                    "owner": quiescence_lease["owner"],
                    "host_identity": quiescence_lease["host_identity"],
                    "target_descriptor_sha256": quiescence_context["target_descriptor"]["evidence_hash"],
                    "critical_section_completed": False,
                },
            }
            out_file = _claim_restore_evidence_path(
                evidence_dir,
                ts_started,
                entry["role"],
                entry["deployment_id"],
                evidence,
            )
            # Revalidate HELD immediately before Compose override modification.
            quiescence_manager.verify_held_for_rollback(
                quiescence_lease, expected_context=quiescence_context
            )
            evidence["quiescence"]["verified_after_lock"] = True
            evidence["quiescence"]["verified_before_override"] = True
            current_phase = "held_revalidated_before_override"
            evidence["lifecycle_phase"] = current_phase
            write_text_atomic_safe(override_file, override_content)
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
                "apply_requested": True,
            }
            evidence.update(plan)
            # Final fail-closed revalidation immediately before container critical section.
            entry = revalidate_restore_target(
                project,
                manifest_path,
                entry,
                host_prune_cron=Path(args.host_prune_cron),
                config=config,
                compose_file=compose_file,
                override_file=override_file,
                compose_sha256=compose_hash_before,
                override_sha256=override_hash,
                execute_image_checks=False,
            )
            if sha256_file(manifest_path) != quiescence_context["manifest_sha256"]:
                raise ManifestInvalidError(
                    "manifest file changed during restore revalidation; refusing container replacement"
                )
            # Re-check exact verified HELD ownership/evidence immediately before
            # the destructive critical section (no stale/ambiguous state may proceed).
            quiescence_guard = quiescence_manager.verify_held_for_rollback(
                quiescence_lease, expected_context=quiescence_context
            )
            if quiescence_guard.get("state") != QUIESCENCE_STATE_HELD:
                raise QuiescenceNotHeldError("quiescence state is not verified HELD before compose up")
            evidence["quiescence"]["verified_before_critical_section"] = True
            evidence["revalidated_before_up"] = True
            current_phase = "critical_section_pre_up"
            evidence["lifecycle_phase"] = current_phase
            _write_restore_evidence_file(out_file, evidence, evidence_dir=evidence_dir)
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
            critical_section_started = True
            current_phase = "container_critical_section"
            evidence["lifecycle_phase"] = current_phase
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
                    version_body = json.loads((version_resp.get("body") or "{}"))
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
            # Revalidate HELD immediately after the container critical section,
            # before independent post-operation verification and release.
            quiescence_manager.verify_held_for_rollback(
                quiescence_lease, expected_context=quiescence_context
            )
            evidence["quiescence"]["verified_after_critical_section"] = True
            current_phase = "critical_section_completed"
            evidence["lifecycle_phase"] = current_phase
            # Independent post-rollback verification and owner-only release.
            protected_images: dict[str, dict[str, str]] = {}
            for svc in ROLLBACK_SERVICES:
                ref = entry["services"][svc]["retained_ref"]
                expected_id = entry["services"][svc]["image_id"]
                meta = inspect_image(ref)
                if meta is None or meta.get("id") != expected_id:
                    got = meta.get("id") if isinstance(meta, dict) else None
                    raise RollbackError(
                        f"protected image reference {ref} was not independently verified after restore: got={got!r} expected={expected_id!r}"
                    )
                protected_images[svc] = {
                    "ref": ref,
                    "image_id": expected_id,
                    "observed_image_id": meta.get("id"),
                }
            container_states: dict[str, dict[str, Any]] = {}
            for svc in ROLLBACK_SERVICES:
                st = target_containers[svc]
                container_states[svc] = {
                    "running": True,
                    "status": "running",
                    "healthy": st.get("health") == "healthy",
                    "image_id": st.get("image_id"),
                    "config_image": st.get("config_image"),
                }
            post_rollback_evidence = quiescence_manager.verify_post_rollback(
                quiescence_lease,
                protected_images=protected_images,
                container_states=container_states,
            )
            post_restore_verified = True
            evidence["post_rollback_evidence_hash"] = post_rollback_evidence["evidence_hash"]
            evidence["post_restore_verified"] = True
            current_phase = "post_rollback_verified_release_pending"
            evidence["lifecycle_phase"] = current_phase
            evidence["result"] = "POST_VERIFIED_RELEASE_PENDING"
            _write_restore_evidence_file(out_file, evidence, evidence_dir=evidence_dir)
            release_result = quiescence_manager.release(
                quiescence_lease,
                post_rollback_evidence=post_rollback_evidence,
                critical_section_completed=True,
            )
            evidence["quiescence"]["critical_section_completed"] = True
            evidence["quiescence"]["post_rollback_evidence_hash"] = post_rollback_evidence["evidence_hash"]
            evidence["quiescence"]["release"] = release_result
            evidence["elapsed_seconds"] = round(time.time() - started, 2)
            current_phase = "released_pass"
            evidence["lifecycle_phase"] = current_phase
            evidence["result"] = "PASS"
            evidence["finished_at"] = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            _write_restore_evidence_file(out_file, evidence, evidence_dir=evidence_dir)
            _write_restore_evidence_file(
                evidence_dir / "last-restore.json", evidence, evidence_dir=evidence_dir
            )
            print(json.dumps({"evidence_file": str(out_file), "result": "PASS", "summary": evidence}, indent=2, sort_keys=True))
            return 0
    except Exception as exc:
        failure_phase_label = current_phase
        if (
            quiescence_acquired
            and quiescence_manager is not None
            and quiescence_lease is not None
        ):
            try:
                current_state = quiescence_manager.store.load_state()
                if current_state is not None and current_state.get("state") != QUIESCENCE_STATE_IDLE:
                    quiescence_manager.mark_recovery_required(
                        quiescence_lease,
                        f"rollback failed during {failure_phase_label}: "
                        f"{type(exc).__name__}: {exc}",
                    )
            except Exception as recovery_exc:
                if evidence is not None:
                    evidence["quiescence_recovery_error"] = (
                        f"{type(recovery_exc).__name__}: {recovery_exc}"
                    )
        if evidence is None or out_file is None or evidence_dir is None:
            if isinstance(exc, LockTimeoutError):
                raise
            raise RollbackError(str(exc)) from exc
        evidence["finished_at"] = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        evidence["error"] = str(exc)
        evidence["failure_phase"] = failure_phase_label
        evidence["lifecycle_phase"] = "failed"
        evidence["post_restore_verified"] = bool(post_restore_verified)
        evidence["result"] = "FAIL"
        try:
            _write_restore_evidence_file(out_file, evidence, evidence_dir=evidence_dir)
        except Exception as evidence_exc:
            raise RollbackError(
                f"{exc}; failure evidence persistence failed: {type(evidence_exc).__name__}: {evidence_exc}"
            ) from exc
        raise RollbackError(str(exc)) from exc


def cmd_recover(args: argparse.Namespace) -> int:
    """Explicit quiescence-state recovery only; never applies a destructive restore."""
    validate_project(getattr(args, "project", PROJECT_DEFAULT))
    state_dir = Path(args.state_dir)
    acquisition_id = getattr(args, "acquisition_id", None)
    if not isinstance(acquisition_id, str) or not QUIESCENCE_ACQUISITION_ID_RE.match(acquisition_id):
        raise QuiescenceRecoveryError(
            "a valid acquisition ID is required for explicit quiescence recovery"
        )
    confirmation = getattr(args, "confirm", None)
    if confirmation != QUIESCENCE_RECOVERY_CONFIRMATION:
        raise QuiescenceRecoveryError(
            "explicit recovery confirmation mismatch; refusing automatic recovery"
        )
    quiescence_state_dir = resolve_quiescence_state_dir(args, state_dir)
    store = QuiescenceStateStore(quiescence_state_dir)
    manager = QuiescenceManager(store)
    result = manager.explicit_recovery(
        acquisition_id=acquisition_id,
        confirmation=confirmation,
        operator_identity=QUIESCENCE_RECOVERY_OPERATOR_IDENTITY,
        project=args.project,
        allow_idempotent_idle=True,
    )
    payload = {
        "command": "recover",
        "result": "PASS",
        "project": result.get("project"),
        "operator_identity": QUIESCENCE_RECOVERY_OPERATOR_IDENTITY,
        "acquisition_id": acquisition_id,
        "recovery": result,
        "state": result.get("state"),
    }
    print(json.dumps(payload, indent=2, sort_keys=True))
    return EXIT_HEALTHY


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="CourtZon OI-05 immutable rollback image helper")
    p.add_argument("--project", default=PROJECT_DEFAULT)
    p.add_argument("--state-dir", default=str(STATE_DIR_DEFAULT))
    p.add_argument("--manifest", default=None)
    p.add_argument("--status", default=None)
    p.add_argument("--host-prune-cron", default=str(HOST_PRUNE_CRON_DEFAULT))
    sub = p.add_subparsers(dest="command", required=True)

    s_sync = sub.add_parser("sync", help="Snapshot latest Coolify deployments and retain immutable dated tags")
    s_sync.add_argument("--quiet", action="store_true")
    s_sync.set_defaults(func=cmd_sync)

    s_status = sub.add_parser("status", help="Print machine-readable rollback status sidecar")
    s_status.add_argument("--json", action="store_true", help="Print status JSON (default output is JSON)")
    s_status.add_argument("--check", action="store_true", help="Exit non-zero unless status is HEALTHY/PASS")
    s_status.set_defaults(func=cmd_status)

    s_status_refresh = sub.add_parser(
        "status-refresh",
        help="Evaluate manifest/live metadata read-only and persist only status sidecar with status archive",
    )
    s_status_refresh.set_defaults(func=cmd_status_refresh)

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

    s_recover = sub.add_parser(
        "recover",
        help="Explicit operator-confirmed quiescence state recovery (never applies/retries restore)",
    )
    s_recover.add_argument("--acquisition-id", required=True)
    s_recover.add_argument("--confirm", required=True)
    s_recover.set_defaults(func=cmd_recover)
    return p


DEGRADED_RUNTIME_ERRORS = (
    ConfigMismatchError,
    MetadataUnavailableError,
    MissingImageError,
    HostPruneUnsafeError,
    ManifestInvalidError,
)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.func(args))
    except DEGRADED_RUNTIME_ERRORS as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    except LockTimeoutError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    except RollbackError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    except Exception as exc:  # standardized unexpected failure
        print(f"ERROR: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
