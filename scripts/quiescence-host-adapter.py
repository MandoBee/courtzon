#!/usr/bin/env python3
"""CourtZon Gate 3E canonical package quiescence host adapter.

Canonical architecture (single-file helper/library): the exact same Python
artifact is installed as the rollback CLI helper at
/usr/local/sbin/courtzon-rollback and as the read-only imported library at
/usr/local/lib/courtzon-quiescence/rollback-release.py. The adapter loads only
that exact package-manifest-verified library copy. The canonical package
manifest at /usr/local/lib/courtzon-quiescence/package-manifest.json is the
single authoritative source of expected artifact hashes, sizes, contract
versions, manifest schema compatibility, and supported Coolify runtime
profile IDs.

This module implements QuiescenceControlAdapter and
IndependentQuiescenceVerifier for the fixed deployment profile. It retains
the narrow fixed-command CLI for controlled verification and explicit
recovery. Unkeyed SHA-256 establishes integrity identity, not authenticity
against a root-level attacker; no signing or external attestation is claimed.
"""

from __future__ import annotations

import argparse
import copy
import datetime as _dt
import hashlib
import importlib.util
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import time
import types
from pathlib import Path
from typing import Any

# Canonical package identity (Gate 3E Phase 2 canonical architecture).
PACKAGE_FORMAT = "courtzon-quiescence-package"
PACKAGE_FORMAT_VERSION = 1
PACKAGE_VERSION = "3e-canonical-1"
ADAPTER_CONTRACT_VERSION = 2
TARGET_CONTRACT_VERSION = 2
MANIFEST_SCHEMA_READ = (1, 2)
MANIFEST_SCHEMA_WRITE = 2
QUIESCENCE_STATE_SCHEMA_VERSION = 1
QUIESCENCE_EVIDENCE_SCHEMA_VERSION = 1
COOLIFY_RUNTIME_PROFILE_ID = "4.7.12"
SUPPORTED_COOLIFY_RUNTIME_PROFILES = ("4.7.12",)
PACKAGE_ARTIFACT_MAX_BYTES = 16 * 1024 * 1024

# Fixed installer/library/manifest/state paths (no caller-controlled path inputs).
ROLLBACK_LIB_PATH = Path("/usr/local/lib/courtzon-quiescence/rollback-release.py")
PACKAGE_MANIFEST_PATH = Path("/usr/local/lib/courtzon-quiescence/package-manifest.json")
STATE_DIR = Path("/var/lib/courtzon/rollback/quiescence")
CONTROL_PATH = STATE_DIR / "control.json"
GATES_DIR = STATE_DIR / "gates"
EVIDENCE_DIR = STATE_DIR / "evidence"
MANIFEST_PATH = Path("/var/lib/courtzon/rollback/manifest.json")
HELPER_PATH = Path("/usr/local/sbin/courtzon-rollback")
ADAPTER_PATH = Path("/usr/local/sbin/courtzon-quiescence")

# Deployment-specific profile configuration, reviewed in source. Runtime
# profiles are explicit immutable package/deployment metadata, not an
# environment/CLI selector. Only 4.7.12 is supported by historical Gate 3C
# Stage 3/4 read-only evidence; 4.7.13 is deliberately absent and fails closed.
DEPLOYMENT_PROFILE = {
    "hostname": "srv1776860.hstgr.cloud",
    "machine_id": "29d43072adea49a4bc432d7a25484df1",
    "manifest_sha256": "26ffc9bb1797b7a88b94983f2987a1169c24e4ce31431964e46b9d2c1d656fae",
    "project": "k10fyzmeoemrg9agnrr90zfk",
    "coolify_runtime_profile_id": COOLIFY_RUNTIME_PROFILE_ID,
}
COOLIFY_RUNTIME_PROFILES = {
    "4.7.12": {
        "version": "4.7.12",
        "revision": "214ea5795b3b3069391d53863ff44b925b469def",
        "container_name": "coolify",
        "container_id": "153d09e96bf388a4a3f88ad178ee6c9b3ef09073fa78eeb991579b73cb4b5ce3",
        "image_ref": "docker.io/coollabsio/coolify:4.7.12",
        "image_id": "sha256:05694e662811a0dce6ffec5d8ddd2b3c48bcc53fe60af99ffa7d212edd83ed79",
        "cleanup_semantics_verified": True,
        "evidence_basis": "historical Gate 3C Stage 3/4 read-only evidence 2026-12-19; not valid for 4.7.13",
    },
}


def _configured_coolify_runtime_profile(
    runtime_profile_id: str | None = None,
) -> dict[str, Any]:
    profile_id = (
        DEPLOYMENT_PROFILE["coolify_runtime_profile_id"]
        if runtime_profile_id is None
        else runtime_profile_id
    )
    if not isinstance(profile_id, str) or profile_id not in COOLIFY_RUNTIME_PROFILES:
        raise AdapterError(
            f"unsupported Coolify runtime profile: {profile_id!r}; "
            f"supported profiles: {sorted(COOLIFY_RUNTIME_PROFILES)}"
        )
    profile = COOLIFY_RUNTIME_PROFILES[profile_id]
    if profile.get("cleanup_semantics_verified") is not True:
        raise AdapterError(f"Coolify runtime profile is not verified: {profile_id!r}")
    return copy.deepcopy(profile)


_ACTIVE_COOLIFY_RUNTIME_PROFILE = _configured_coolify_runtime_profile()
EXPECTED_HOSTNAME = DEPLOYMENT_PROFILE["hostname"]
EXPECTED_MACHINE_ID = DEPLOYMENT_PROFILE["machine_id"]
EXPECTED_MANIFEST_SHA256 = DEPLOYMENT_PROFILE["manifest_sha256"]
EXPECTED_COOLIFY_VERSION = _ACTIVE_COOLIFY_RUNTIME_PROFILE["version"]
EXPECTED_COOLIFY_REVISION = _ACTIVE_COOLIFY_RUNTIME_PROFILE["revision"]
EXPECTED_COOLIFY_CONTAINER_NAME = _ACTIVE_COOLIFY_RUNTIME_PROFILE["container_name"]
EXPECTED_COOLIFY_CONTAINER_ID = _ACTIVE_COOLIFY_RUNTIME_PROFILE["container_id"]
EXPECTED_COOLIFY_IMAGE_REF = _ACTIVE_COOLIFY_RUNTIME_PROFILE["image_ref"]
EXPECTED_COOLIFY_IMAGE_ID = _ACTIVE_COOLIFY_RUNTIME_PROFILE["image_id"]
ORIGINAL_COOLIFY_RESTART_POLICY = "always"
PROJECT = DEPLOYMENT_PROFILE["project"]
APP_SERVICES = ("frontend", "backend", "mysql", "redis")
SUPPORTING_CONTAINERS = ("coolify-proxy", "coolify-db", "coolify-redis", "coolify-sentinel")

# Original exact Production gate metadata captured by Stage 3.1 read-only preflight.
EXPECTED_GATES: dict[str, dict[str, Any]] = {
    "/etc/cron.d/courtzon-rollback-sync": {
        "sha256": "8b089eea090d7b6094e980a727490ff45fa8a06a4245be5a61f2535a280aaa99",
        "size": 181,
        "mode": 0o644,
        "uid": 0,
        "gid": 0,
        "mtime_ns": 1797440566930351326,
    },
    "/etc/cron.d/docker-image-prune": {
        "sha256": "09389c313f7bf0aac7e9374ad96efceaa091febfc991814243575d7fd1f29bfc",
        "size": 108,
        "mode": 0o644,
        "uid": 0,
        "gid": 0,
        "mtime_ns": 1797440566920351290,
    },
    "/etc/cron.d/docker-builder-prune": {
        "sha256": "b25069c3861e63a98bdba1d2843df54c204901a0801656bd9d5f2742ed445a6f",
        "size": 57,
        "mode": 0o644,
        "uid": 0,
        "gid": 0,
        "mtime_ns": 1787137049306613381,
    },
}
EXPECTED_GATE_PATHS = tuple(EXPECTED_GATES.keys())
ROLLBACK_TARGET_ROLES = ("current", "previous", "previous_2")
PROTECTED_SERVICE_NAMES = ("mysql", "redis")
EXPECTED_APP_SERVICES = ("frontend", "backend", "mysql", "redis")

ALLOWED_EXECUTABLES = {"/usr/bin/docker", "/usr/bin/systemctl", "/usr/bin/hostname"}
ALLOWED_DOCKER_SUBCOMMANDS = {
    "inspect",
    "ps",
    "images",
    "update",
    "stop",
    "start",
    "events",
    "image",
    "version",
    "info",
}
ALLOWED_SYSTEMCTL_SUBCOMMANDS = {"list-units", "list-timers", "show"}
FIXED_ENV = {
    "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    "HOME": "/root",
    "LANG": "C",
    "LC_ALL": "C",
}
SAFE_TIMESTAMP_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$")
SAFE_ACQ_RE = re.compile(r"^acq-[0-9a-f]{32}$")
SAFE_EVIDENCE_NAME_RE = re.compile(r"^stage3-[a-z0-9-]+-[0-9a-f-]+(?:\.[a-z0-9-]+)?\.json$")
CLEANUP_PROCESS_RE = re.compile(
    r"(?:^|/|\s)docker\s+(?:rmi|image\s+(?:rm|prune)|system\s+prune|builder\s+prune|"
    r"container\s+prune|volume\s+prune|network\s+prune)\b|"
    r"\bcourtzon-rollback\s+sync\b|"
    r"(?:^|/)upgrade\.sh\b|"
    r"docker\s+system\s+prune\s+-af\b",
    re.IGNORECASE,
)
UPGRADE_PROCESS_RE = re.compile(r"(?:^|/|\s)upgrade\.sh\b|docker\s+system\s+prune\s+-af\b", re.IGNORECASE)
CLEANUP_CRON_LINE_RE = re.compile(
    r"(?i)\bdocker\b[^\n]*\b(?:image|system|builder|container|volume|network)\s+prune\b|"
    r"\bdocker\s+(?:rmi|image\s+rm)\b|"
    r"courtzon-rollback\s+sync\b|"
    r"/data/coolify/source/upgrade\.sh\b"
)
SYSTEMD_CLEANUP_RE = re.compile(
    r"(?i)(courtzon|upgrade\.sh|docker[^\n]*(?:prune|cleanup)|coolify)",
)
CLEANUP_EVENT_ACTIONS = {"delete", "untag", "tag", "prune", "remove", "destroy"}

_ROLLBACK_MODULE = None
_VERIFIER_ROLLBACK_MODULE = None


class AdapterError(RuntimeError):
    code = "quiescence_host_adapter_error"


def _trusted_lstat(path: Path):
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


def _validate_fixed_root_ancestors(path: Path, label: str) -> None:
    """Validate the fixed root-owned, non-writable ancestor chain (no symlinks)."""
    if not isinstance(path, Path) or not (
        path.is_absolute() or path.anchor in ("/", "\\")
    ):
        raise AdapterError(f"{label} path is not absolute: {path!r}")
    parent = path.parent
    try:
        parent_st = _trusted_lstat(parent)
    except OSError as exc:
        raise AdapterError(f"{label} parent metadata unavailable: {parent}") from exc
    if stat.S_ISLNK(parent_st.st_mode) or not stat.S_ISDIR(parent_st.st_mode):
        raise AdapterError(f"{label} parent is not a regular non-symlink directory: {parent}")
    if (
        getattr(parent_st, "st_uid", None) != 0
        or getattr(parent_st, "st_gid", None) != 0
        or (getattr(parent_st, "st_mode", 0) & 0o022)
    ):
        raise AdapterError(f"{label} parent is not root-owned/non-writable: {parent}")
    current = Path(path.anchor or "/")
    for part in path.parent.parts[1:]:
        current = current / part
        try:
            anc = _trusted_lstat(current)
        except OSError as exc:
            raise AdapterError(f"{label} ancestor unavailable: {current}") from exc
        if stat.S_ISLNK(anc.st_mode) or not stat.S_ISDIR(anc.st_mode):
            raise AdapterError(
                f"{label} ancestor is not a regular non-symlink directory: {current}"
            )
        if (
            getattr(anc, "st_uid", None) != 0
            or getattr(anc, "st_gid", None) != 0
            or (getattr(anc, "st_mode", 0) & 0o022)
        ):
            raise AdapterError(f"{label} ancestor is not root-owned/non-writable: {current}")


def _read_verified_fixed_file_bytes(
    path: Path,
    *,
    label: str,
    max_bytes: int = 8 * 1024 * 1024,
    expected_size: int | None = None,
    validate_fixed_path: bool = True,
    require_ancestors: bool = True,
) -> tuple[bytes, str, Any]:
    """Descriptor-based read of a fixed trusted file.

    Validates path/ancestors, rejects symlinks/hardlinks/non-root/writable
    metadata, opens O_NOFOLLOW, verifies lstat/fstat device+inode identity,
    hashes/returns the exact bytes read from the descriptor. This removes the
    check-then-reopen(path) race for manifest/gate/library reads.
    """
    if not isinstance(path, Path):
        path = Path(path)
    if type(max_bytes) is not int or max_bytes <= 0:
        raise AdapterError(f"{label} read limit invalid: {path}")
    if expected_size is not None and (
        type(expected_size) is not int
        or expected_size < 0
        or expected_size >= max_bytes
    ):
        raise AdapterError(f"{label} expected size invalid for read limit: {path}")
    if validate_fixed_path:
        path = _validate_fixed_path(path)
    if require_ancestors:
        _validate_fixed_root_ancestors(path, label)
    try:
        lstat_identity = _trusted_lstat(path)
    except OSError as exc:
        raise AdapterError(f"{label} missing or metadata unavailable: {path}") from exc
    if stat.S_ISLNK(lstat_identity.st_mode) or not stat.S_ISREG(lstat_identity.st_mode):
        raise AdapterError(f"{label} is not a regular non-symlink file: {path}")
    if (
        getattr(lstat_identity, "st_uid", None) != 0
        or getattr(lstat_identity, "st_gid", None) != 0
    ):
        raise AdapterError(f"{label} must be root-owned: {path}")
    if getattr(lstat_identity, "st_mode", 0) & 0o022:
        raise AdapterError(f"{label} must not be group/world writable: {path}")
    if getattr(lstat_identity, "st_nlink", 1) != 1:
        raise AdapterError(f"{label} hardlink policy rejected (nlink != 1): {path}")
    try:
        fd = _safe_open_fd(path)
    except OSError as exc:
        raise AdapterError(f"{label} cannot be opened safely: {path}: {exc}") from exc
    raw = b""
    try:
        try:
            fd_stat = _safe_fstat(fd)
        except OSError as exc:
            raise AdapterError(f"{label} descriptor metadata unavailable: {path}") from exc
        if stat.S_ISLNK(fd_stat.st_mode) or not stat.S_ISREG(fd_stat.st_mode):
            raise AdapterError(f"{label} opened descriptor is not a regular non-symlink file: {path}")
        if (
            getattr(fd_stat, "st_uid", None) != 0
            or getattr(fd_stat, "st_gid", None) != 0
        ):
            raise AdapterError(f"{label} opened descriptor must be root-owned: {path}")
        if getattr(fd_stat, "st_mode", 0) & 0o022:
            raise AdapterError(f"{label} opened descriptor must not be group/world writable: {path}")
        if getattr(fd_stat, "st_nlink", 1) != 1:
            raise AdapterError(f"{label} opened descriptor hardlink policy rejected: {path}")
        if (
            getattr(fd_stat, "st_dev", None) != getattr(lstat_identity, "st_dev", None)
            or getattr(fd_stat, "st_ino", None) != getattr(lstat_identity, "st_ino", None)
        ):
            raise AdapterError(f"{label} file identity changed after lstat: {path}")
        stat_size = getattr(fd_stat, "st_size", None)
        if type(stat_size) is int and stat_size > max_bytes:
            raise AdapterError(
                f"{label} exceeds expected-size/maximum read limit ({max_bytes} bytes) "
                f"and maximum allowed size; SHA-256/hash mismatch or size mismatch: {path}"
            )
        chunks: list[bytes] = []
        total = 0
        while total < max_bytes:
            try:
                chunk = os.read(fd, min(65536, max_bytes - total))
            except OSError as exc:
                raise AdapterError(f"{label} cannot be read: {path}: {exc}") from exc
            if not chunk:
                break
            total += len(chunk)
            chunks.append(chunk)
        raw = b"".join(chunks)
    finally:
        try:
            os.close(fd)
        except OSError:
            pass
    if expected_size is not None and len(raw) != expected_size:
        raise AdapterError(
            f"{label} expected-size read mismatch (read {len(raw)}, expected {expected_size}; "
            f"expected-size-plus-one maximum read limit {max_bytes} bytes); "
            f"SHA-256/hash mismatch or size mismatch: {path}"
        )
    digest = hashlib.sha256(raw).hexdigest()
    return raw, digest, fd_stat


def _reject_duplicate_json_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key!r}")
        result[key] = value
    return result


def _require_exact_package_keys(value: Any, keys: tuple[str, ...], label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise AdapterError(f"invalid quiescence package manifest: {label} must be an object")
    missing = [key for key in keys if key not in value]
    extra = sorted(set(value.keys()) - set(keys))
    if missing or extra:
        raise AdapterError(
            f"invalid quiescence package manifest: {label} keys invalid "
            f"(missing={missing}, unexpected={extra})"
        )
    return value


def _validate_adapter_package_manifest(manifest: Any) -> dict[str, Any]:
    desc = _require_exact_package_keys(
        manifest,
        ("schema_version", "package_format", "package_version", "contracts", "artifacts"),
        "root",
    )
    if type(desc.get("schema_version")) is not int or desc.get("schema_version") != PACKAGE_FORMAT_VERSION:
        raise AdapterError("invalid quiescence package manifest: schema_version mismatch")
    if desc.get("package_format") != PACKAGE_FORMAT:
        raise AdapterError("invalid quiescence package manifest: package_format mismatch")
    if desc.get("package_version") != PACKAGE_VERSION:
        raise AdapterError("invalid quiescence package manifest: package_version mismatch")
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
    expected_contracts = {
        "adapter_contract_version": ADAPTER_CONTRACT_VERSION,
        "target_descriptor_contract_version": TARGET_CONTRACT_VERSION,
        "manifest_schema_read": list(MANIFEST_SCHEMA_READ),
        "manifest_schema_write": MANIFEST_SCHEMA_WRITE,
        "quiescence_state_schema": QUIESCENCE_STATE_SCHEMA_VERSION,
        "quiescence_evidence_schema": QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
        "supported_coolify_runtime_profiles": list(SUPPORTED_COOLIFY_RUNTIME_PROFILES),
    }
    integer_contract_keys = (
        "adapter_contract_version",
        "target_descriptor_contract_version",
        "manifest_schema_write",
        "quiescence_state_schema",
        "quiescence_evidence_schema",
    )
    for key, expected in expected_contracts.items():
        actual = contracts.get(key)
        if key == "manifest_schema_read":
            if (
                not isinstance(actual, list)
                or any(type(item) is not int for item in actual)
                or actual != expected
            ):
                raise AdapterError(
                    "invalid quiescence package manifest: contract mismatch for manifest_schema_read"
                )
        elif key in integer_contract_keys:
            if type(actual) is not int or actual != expected:
                raise AdapterError(
                    f"invalid quiescence package manifest: contract mismatch for {key}"
                )
        elif actual != expected:
            raise AdapterError(
                f"invalid quiescence package manifest: contract mismatch for {key}"
            )
    profiles = contracts["supported_coolify_runtime_profiles"]
    if not profiles or COOLIFY_RUNTIME_PROFILE_ID not in profiles:
        raise AdapterError(
            f"unsupported Coolify runtime profile in package manifest: {COOLIFY_RUNTIME_PROFILE_ID!r}"
        )
    artifacts = _require_exact_package_keys(
        desc.get("artifacts"), ("helper", "library", "adapter"), "artifacts"
    )
    expected_paths = {
        "helper": Path(HELPER_PATH).as_posix(),
        "library": Path(ROLLBACK_LIB_PATH).as_posix(),
        "adapter": Path(ADAPTER_PATH).as_posix(),
    }
    validated: dict[str, dict[str, Any]] = {}
    for role in ("helper", "library", "adapter"):
        entry = _require_exact_package_keys(
            artifacts.get(role), ("path", "size", "sha256"), f"artifacts.{role}"
        )
        if entry.get("path") != expected_paths[role]:
            raise AdapterError(
                f"invalid quiescence package manifest: artifact {role} path mismatch"
            )
        size_value = entry.get("size")
        if (
            type(size_value) is not int
            or size_value < 0
            or size_value > PACKAGE_ARTIFACT_MAX_BYTES
        ):
            raise AdapterError(
                f"invalid quiescence package manifest: artifact {role} size invalid"
            )
        sha_value = entry.get("sha256")
        if not isinstance(sha_value, str) or not re.fullmatch(r"[0-9a-f]{64}", sha_value):
            raise AdapterError(
                f"invalid quiescence package manifest: artifact {role} sha256 invalid"
            )
        validated[role] = {
            "path": entry["path"],
            "size": size_value,
            "sha256": sha_value,
        }
    if (
        validated["helper"]["sha256"] != validated["library"]["sha256"]
        or validated["helper"]["size"] != validated["library"]["size"]
    ):
        raise AdapterError(
            "invalid quiescence package manifest: helper and library canonical artifact identity differs"
        )
    return copy.deepcopy(desc)


def _load_package_manifest() -> dict[str, Any]:
    path = PACKAGE_MANIFEST_PATH
    try:
        raw, _digest, _fst = _read_verified_fixed_file_bytes(
            path,
            label="quiescence package manifest",
            max_bytes=2 * 1024 * 1024,
        )
    except AdapterError as exc:
        raise AdapterError(f"cannot load quiescence package manifest {path}: {exc}") from exc
    try:
        parsed = json.loads(raw.decode("utf-8"), object_pairs_hook=_reject_duplicate_json_keys)
    except (UnicodeError, json.JSONDecodeError, ValueError) as exc:
        raise AdapterError(f"invalid quiescence package manifest JSON {path}: {exc}") from exc
    return _validate_adapter_package_manifest(parsed)


def _assert_canonical_adapter_invocation_path() -> Path:
    raw = globals().get("__file__")
    if not isinstance(raw, str) or not raw:
        raise AdapterError("canonical quiescence adapter invocation path unavailable")
    actual = Path(raw)
    expected = Path(ADAPTER_PATH)
    if not actual.is_absolute() or not expected.is_absolute():
        raise AdapterError(
            f"canonical quiescence adapter invocation path must be absolute: {raw!r}"
        )
    if ".." in actual.parts or ".." in expected.parts:
        raise AdapterError(
            f"canonical quiescence adapter invocation path traversal rejected: {raw!r}"
        )
    if actual != expected:
        raise AdapterError(
            f"noncanonical quiescence adapter invocation path rejected: {raw!r} != {str(expected)!r}"
        )
    current = Path(actual.anchor or "/")
    for part in actual.parts[1:]:
        current = current / part
        try:
            st = _trusted_lstat(current)
        except OSError as exc:
            raise AdapterError(
                f"canonical quiescence adapter invocation path unavailable: {current}"
            ) from exc
        if stat.S_ISLNK(st.st_mode):
            raise AdapterError(
                f"symlink quiescence adapter invocation path rejected: {raw!r}"
            )
    return actual


def _validate_library_package_contract(rollback_module: Any, manifest: dict[str, Any]) -> None:
    contracts = manifest["contracts"]
    read_schemas = contracts["manifest_schema_read"]
    if (
        not isinstance(read_schemas, list)
        or any(type(item) is not int for item in read_schemas)
    ):
        raise AdapterError("package manifest manifest_schema_read invalid")
    write_schema = contracts["manifest_schema_write"]
    if type(write_schema) is not int:
        raise AdapterError("package manifest manifest_schema_write invalid")
    read_set = set(read_schemas)
    expected_attributes = {
        "QUIESCENCE_PACKAGE_FORMAT": (manifest["package_format"], str),
        "QUIESCENCE_PACKAGE_FORMAT_VERSION": (manifest["schema_version"], int),
        "QUIESCENCE_PACKAGE_VERSION": (manifest["package_version"], str),
        "QUIESCENCE_ADAPTER_CONTRACT_VERSION": (contracts["adapter_contract_version"], int),
        "TARGET_DESCRIPTOR_CONTRACT_VERSION": (
            contracts["target_descriptor_contract_version"],
            int,
        ),
        "QUIESCENCE_STATE_SCHEMA_VERSION": (contracts["quiescence_state_schema"], int),
        "QUIESCENCE_EVIDENCE_SCHEMA_VERSION": (contracts["quiescence_evidence_schema"], int),
        "SCHEMA_VERSION": (write_schema, int),
    }
    for attr, (expected, expected_type) in expected_attributes.items():
        actual = getattr(rollback_module, attr, None)
        if type(actual) is not expected_type or actual != expected:
            raise AdapterError(
                f"canonical rollback library package metadata mismatch for {attr}: "
                f"{actual!r} != {expected!r}"
            )
    expected_supported_schemas = read_set
    actual_supported = getattr(rollback_module, "SUPPORTED_SCHEMA_VERSIONS", None)
    if (
        not isinstance(actual_supported, (set, frozenset))
        or any(type(item) is not int for item in actual_supported)
        or actual_supported != expected_supported_schemas
    ):
        raise AdapterError(
            "canonical rollback library supported manifest schemas differ from package manifest"
        )
    actual_writable = getattr(rollback_module, "MANIFEST_WRITABLE_SCHEMAS", None)
    if (
        not isinstance(actual_writable, (set, frozenset))
        or any(type(item) is not int for item in actual_writable)
        or actual_writable != {write_schema}
    ):
        raise AdapterError(
            "canonical rollback library writable manifest schemas differ from package manifest"
        )
    actual_read_only = getattr(rollback_module, "MANIFEST_READ_ONLY_SCHEMAS", None)
    if (
        not isinstance(actual_read_only, (set, frozenset))
        or any(type(item) is not int for item in actual_read_only)
        or actual_read_only != read_set - {write_schema}
    ):
        raise AdapterError(
            "canonical rollback library read-only manifest schemas differ from package manifest"
        )
    expected_profiles = tuple(contracts["supported_coolify_runtime_profiles"])
    if (
        tuple(getattr(rollback_module, "QUIESCENCE_SUPPORTED_COOLIFY_RUNTIME_PROFILES", ()))
        != expected_profiles
    ):
        raise AdapterError(
            "canonical rollback library supported Coolify runtime profiles differ from package manifest"
        )


def _bounded_package_artifact_read_limit(role: str, entry: dict[str, Any]) -> int:
    expected_size = entry.get("size")
    if type(expected_size) is not int or expected_size < 0:
        raise AdapterError(
            f"canonical quiescence package artifact {role} expected size invalid"
        )
    if expected_size > PACKAGE_ARTIFACT_MAX_BYTES:
        raise AdapterError(
            f"canonical quiescence package artifact {role} expected size exceeds "
            f"maximum ({PACKAGE_ARTIFACT_MAX_BYTES} bytes): {expected_size}"
        )
    return expected_size + 1


def _verify_canonical_package_artifacts() -> dict[str, Any]:
    manifest = _load_package_manifest()
    artifacts = manifest["artifacts"]
    adapter_entry = artifacts["adapter"]
    adapter_max_bytes = _bounded_package_artifact_read_limit("adapter", adapter_entry)
    adapter_path = _assert_canonical_adapter_invocation_path()
    try:
        self_bytes, self_digest, _fst = _read_verified_fixed_file_bytes(
            adapter_path,
            label="canonical quiescence adapter",
            max_bytes=adapter_max_bytes,
            expected_size=adapter_entry["size"],
        )
    except AdapterError as exc:
        raise AdapterError(
            f"cannot load canonical quiescence adapter artifact (identity mismatch/unavailable) "
            f"{adapter_path}: {exc}"
        ) from exc
    if (
        len(self_bytes) != adapter_entry["size"]
        or self_digest != adapter_entry["sha256"]
    ):
        raise AdapterError(
            "canonical quiescence package artifact identity mismatch for adapter"
        )
    helper_entry = artifacts["helper"]
    helper_max_bytes = _bounded_package_artifact_read_limit("helper", helper_entry)
    try:
        helper_raw, helper_digest, _fst = _read_verified_fixed_file_bytes(
            Path(HELPER_PATH),
            label="canonical rollback helper",
            max_bytes=helper_max_bytes,
            expected_size=helper_entry["size"],
        )
    except AdapterError as exc:
        raise AdapterError(
            f"cannot load canonical rollback helper (identity mismatch/unavailable) {HELPER_PATH}: {exc}"
        ) from exc
    if (
        len(helper_raw) != helper_entry["size"]
        or helper_digest != helper_entry["sha256"]
    ):
        raise AdapterError("canonical quiescence helper artifact identity mismatch")
    library_entry = artifacts["library"]
    library_max_bytes = _bounded_package_artifact_read_limit("library", library_entry)
    try:
        library_raw, library_digest, _fst = _read_verified_fixed_file_bytes(
            ROLLBACK_LIB_PATH,
            label="canonical rollback library",
            max_bytes=library_max_bytes,
            expected_size=library_entry["size"],
        )
    except AdapterError as exc:
        raise AdapterError(
            f"cannot load verified canonical rollback library (identity mismatch/unavailable) "
            f"{ROLLBACK_LIB_PATH}: {exc}"
        ) from exc
    if (
        len(library_raw) != library_entry["size"]
        or library_digest != library_entry["sha256"]
    ):
        raise AdapterError("canonical rollback library SHA-256 differs from package manifest")
    if library_raw != helper_raw:
        raise AdapterError("canonical rollback library bytes differ from canonical helper artifact")
    return {
        "manifest": manifest,
        "raw": library_raw,
        "digest": library_digest,
    }


def _load_verified_rollback_module(module_name: str):
    verified = _verify_canonical_package_artifacts()
    raw = verified["raw"]
    digest = verified["digest"]
    path = ROLLBACK_LIB_PATH
    module = types.ModuleType(module_name)
    module.__file__ = str(path)
    module.__package__ = None
    try:
        exec(compile(raw, str(path), "exec"), module.__dict__)
    except Exception as exc:
        raise AdapterError(f"cannot load verified quiescence library: {type(exc).__name__}: {exc}") from exc
    _validate_library_package_contract(module, verified["manifest"])
    module.__verified_artifact_sha256__ = digest
    module.__verified_package_version__ = verified["manifest"]["package_version"]
    return module


def _rollback():
    global _ROLLBACK_MODULE
    if _ROLLBACK_MODULE is None:
        _ROLLBACK_MODULE = _load_verified_rollback_module(
            "courtzon_rollback_quiescence_lib"
        )
    return _ROLLBACK_MODULE


def _verifier_rollback():
    """Return a separate verified library module instance for the verifier.

    In Production both modules are independently compiled from exact verified
    library bytes (separate module globals; no shared mutable module state).
    Tests may inject an in-memory synthetic module via _ROLLBACK_MODULE.
    """
    global _VERIFIER_ROLLBACK_MODULE
    control_module = _ROLLBACK_MODULE
    if control_module is not None and not getattr(
        control_module, "__verified_artifact_sha256__", None
    ):
        return _rollback()
    if _VERIFIER_ROLLBACK_MODULE is None:
        _VERIFIER_ROLLBACK_MODULE = _load_verified_rollback_module(
            "courtzon_rollback_quiescence_lib_verifier"
        )
    return _VERIFIER_ROLLBACK_MODULE


def _now_dt() -> _dt.datetime:
    return _dt.datetime.now(_dt.timezone.utc)


def _fmt_seconds(value: _dt.datetime | None = None) -> str:
    return (value or _now_dt()).astimezone(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _fmt_events_time(value: _dt.datetime | None = None) -> str:
    return (value or _now_dt()).astimezone(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _docker_cli_available() -> bool:
    return Path("/usr/bin/docker").is_file() and os.access("/usr/bin/docker", os.X_OK)


def _require_root() -> None:
    if os.geteuid() != 0:
        raise AdapterError("quiescence host adapter requires root")


def _validate_fixed_path(path: Path, *, allow_symlink_components: bool = False) -> Path:
    if not isinstance(path, Path):
        path = Path(path)
    raw = str(path)
    if not raw.startswith("/") or ".." in path.parts or "\x00" in raw or "\n" in raw or "\r" in raw:
        raise AdapterError(f"invalid fixed path: {raw!r}")
    if not allow_symlink_components:
        cur = Path("/")
        for part in path.parts[1:]:
            cur = cur / part
            if cur.is_symlink():
                raise AdapterError(f"refusing symlink path component: {cur}")
    return path


def _run_fixed(
    argv: list[str],
    *,
    timeout: int = 30,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    if not isinstance(argv, list) or not argv or argv[0] not in ALLOWED_EXECUTABLES:
        raise AdapterError("command not in fixed executable allowlist")
    for item in argv:
        if not isinstance(item, str) or "\x00" in item or "\n" in item or "\r" in item or len(item) > 1024:
            raise AdapterError("invalid fixed command argument")
    try:
        proc = subprocess.run(
            argv,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=timeout,
            env=dict(FIXED_ENV),
        )
    except subprocess.TimeoutExpired as exc:
        raise AdapterError(f"fixed command timed out after {timeout}s: {argv[0]}") from exc
    if check and proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()[:300]
        raise AdapterError(
            f"fixed command failed (exit {proc.returncode}): {Path(argv[0]).name} {argv[1] if len(argv) > 1 else ''}: {detail}"
        )
    return proc


def _docker(argv: list[str], *, timeout: int = 30, check: bool = True) -> subprocess.CompletedProcess[str]:
    if not isinstance(argv, list) or not argv or argv[0] not in ALLOWED_DOCKER_SUBCOMMANDS:
        raise AdapterError("docker subcommand not in allowlist")
    return _run_fixed(["/usr/bin/docker", *argv], timeout=timeout, check=check)


def _systemctl(argv: list[str], *, timeout: int = 20, check: bool = True) -> subprocess.CompletedProcess[str]:
    if not isinstance(argv, list) or not argv or argv[0] not in ALLOWED_SYSTEMCTL_SUBCOMMANDS:
        raise AdapterError("systemctl subcommand not in allowlist")
    return _run_fixed(["/usr/bin/systemctl", *argv], timeout=timeout, check=check)


def _validate_backup_path(path: Path) -> Path:
    path = Path(path)
    if path.parent != GATES_DIR or not re.fullmatch(r"[A-Za-z0-9._-]+\.orig", path.name):
        raise AdapterError(f"invalid fixed backup path: {path}")
    return _validate_fixed_path(path)


def _backup_path_for(original: str) -> Path:
    original_path = Path(original)
    if isinstance(original, str) and original in EXPECTED_GATES:
        key = original
    elif str(original_path) in EXPECTED_GATES:
        key = str(original_path)
    else:
        raise AdapterError(f"gate path not in fixed allowlist: {original}")
    return _validate_backup_path(GATES_DIR / f"{Path(key).name}.orig")


def _ensure_secure_dir(path: Path, mode: int = 0o700) -> None:
    path = _validate_fixed_path(path)
    try:
        path.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise AdapterError(f"cannot create fixed directory {path}: {exc}") from exc
    if path.is_symlink() or not path.is_dir():
        raise AdapterError(f"fixed state path is not a directory: {path}")
    st = path.lstat()
    if st.st_uid != 0:
        raise AdapterError(f"fixed state directory not root-owned: {path}")
    try:
        os.chmod(path, mode)
    except OSError as exc:
        raise AdapterError(f"cannot set permissions on {path}: {exc}") from exc
    _fsync_dir(path)


def _fsync_dir(path: Path) -> None:
    try:
        fd = os.open(str(path), os.O_RDONLY)
    except OSError:
        return
    try:
        try:
            os.fsync(fd)
        except OSError:
            pass
    finally:
        os.close(fd)


def _atomic_write_json(path: Path, payload: dict[str, Any], mode: int = 0o600) -> str:
    path = _validate_fixed_path(path)
    parent = path.parent
    if parent.is_symlink():
        raise AdapterError(f"refusing symlink parent for {path}")
    data = (json.dumps(payload, indent=2, sort_keys=True) + "\n").encode("utf-8")
    fd, tmp_path = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.chown(tmp_path, 0, 0)
        os.chmod(tmp_path, mode)
        os.replace(tmp_path, path)
        tmp_path = None
        _fsync_dir(parent)
    except OSError as exc:
        raise AdapterError(f"failed to persist {path}: {exc}") from exc
    finally:
        if tmp_path is not None:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    return hashlib.sha256(data).hexdigest()


def _read_json_file(path: Path, *, label: str) -> dict[str, Any]:
    path = _validate_fixed_path(path)
    if not path.exists() or not path.is_file() or path.is_symlink():
        raise AdapterError(f"{label} missing or not regular file: {path}")
    try:
        parsed = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise AdapterError(f"cannot read/invalid {label} {path}: {exc}") from exc
    if not isinstance(parsed, dict):
        raise AdapterError(f"{label} root is not an object")
    return parsed


def _read_text_file(path: Path, *, max_bytes: int = 400_000) -> str:
    path = _validate_fixed_path(path)
    if not path.is_file() or path.is_symlink():
        return ""
    try:
        with path.open("rb") as fh:
            raw = fh.read(max_bytes + 1)
        if len(raw) > max_bytes:
            raw = raw[:max_bytes]
        return raw.decode("utf-8", errors="replace")
    except OSError:
        return ""


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _read_host_identity() -> dict[str, str]:
    hostname_proc = _run_fixed(["/usr/bin/hostname", "-f"], timeout=10)
    hostname = hostname_proc.stdout.strip()
    boot_id = Path("/proc/sys/kernel/random/boot_id").read_text(encoding="utf-8").strip()
    machine_id = Path("/etc/machine-id").read_text(encoding="utf-8").strip()
    if not hostname or not boot_id or not machine_id:
        raise AdapterError("host identity incomplete")
    return {
        "hostname": hostname,
        "boot_id": boot_id,
        "machine_id": machine_id,
    }


def _load_manifest_current_target(*, require_expected_hash: bool = True) -> dict[str, Any]:
    try:
        raw, sha, _fst = _read_verified_fixed_file_bytes(
            MANIFEST_PATH,
            label="fixed rollback manifest",
            max_bytes=4 * 1024 * 1024,
        )
    except AdapterError as exc:
        raise AdapterError(f"fixed manifest missing/symlink/untrusted: {exc}") from exc
    if require_expected_hash and sha != EXPECTED_MANIFEST_SHA256:
        raise AdapterError("manifest SHA-256 differs from expected Stage 3 preflight value")
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise AdapterError(f"manifest invalid JSON: {exc}") from exc
    if not isinstance(data, dict) or data.get("project") != PROJECT:
        raise AdapterError("manifest project mismatch")
    deployments = data.get("deployments")
    if not isinstance(deployments, list):
        raise AdapterError("manifest deployments missing")
    entry = next((item for item in deployments if isinstance(item, dict) and item.get("role") == "current"), None)
    if not isinstance(entry, dict):
        raise AdapterError("manifest current role missing")
    services = entry.get("services")
    if not isinstance(services, dict):
        raise AdapterError("manifest current services missing")
    protected: dict[str, dict[str, str]] = {}
    for svc in ("frontend", "backend"):
        item = services.get(svc)
        if not isinstance(item, dict):
            raise AdapterError(f"manifest current {svc} missing")
        source_ref = item.get("source_ref")
        image_id = item.get("image_id")
        if not isinstance(source_ref, str) or not isinstance(image_id, str):
            raise AdapterError(f"manifest current {svc} source_ref/image_id invalid")
        protected[svc] = {"ref": source_ref, "image_id": image_id}
    rollback = _rollback()
    context = rollback.make_quiescence_context(
        project=PROJECT,
        role="current",
        deployment_id=entry.get("deployment_id"),
        commit=entry.get("commit"),
        manifest_sha256=sha,
        protected_images=protected,
        expected_host_gates=list(EXPECTED_GATE_PATHS),
        target_aware_contract_version=None,
    )
    return {
        "manifest_sha256": sha,
        "entry": entry,
        "context": context,
        "target": rollback.quiescence_target_descriptor(context),
    }


def _load_target_manifest_trusted(*, expected_sha256: str | None = None) -> dict[str, Any]:
    """Read fixed trusted manifest via descriptor-based safe open/identity/hash checks."""
    try:
        raw, sha, _fst = _read_verified_fixed_file_bytes(
            MANIFEST_PATH,
            label="fixed rollback manifest",
            max_bytes=4 * 1024 * 1024,
        )
    except AdapterError as exc:
        raise AdapterError(f"fixed rollback manifest unavailable/untrusted: {exc}") from exc
    if expected_sha256 is not None and sha != expected_sha256:
        raise AdapterError("fixed rollback manifest SHA-256 differs from sealed target manifest hash")
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise AdapterError(f"fixed rollback manifest invalid JSON: {exc}") from exc
    rollback = _rollback()
    errors = rollback.validate_manifest_data(data, PROJECT)
    if errors:
        detail = "; ".join(str(item.get("detail")) for item in errors[:6])
        raise AdapterError(f"fixed rollback manifest structural validation failed: {detail}")
    return {"manifest": data, "manifest_sha256": sha, "schema_version": data.get("schema_version")}


def _manifest_role_entry(manifest: dict[str, Any], role: str) -> dict[str, Any]:
    deployments = manifest.get("deployments")
    if not isinstance(deployments, list):
        raise AdapterError("manifest deployments missing")
    matches = [
        item for item in deployments
        if isinstance(item, dict) and item.get("role") == role
    ]
    if len(matches) != 1:
        raise AdapterError(f"manifest role {role!r} missing or ambiguous: {len(matches)}")
    return matches[0]


def _validate_manifest_target_entry(entry: dict[str, Any], role: str, deployment_id: int, commit: str) -> dict[str, Any]:
    if entry.get("role") != role:
        raise AdapterError(f"manifest target role mismatch: {entry.get('role')!r} != {role!r}")
    if entry.get("deployment_id") != deployment_id:
        raise AdapterError("manifest target deployment_id mismatch")
    if entry.get("commit") != commit:
        raise AdapterError("manifest target commit mismatch")
    services = entry.get("services")
    if not isinstance(services, dict):
        raise AdapterError("manifest target services missing")
    result: dict[str, Any] = {}
    for svc in ("frontend", "backend"):
        item = services.get(svc)
        if not isinstance(item, dict):
            raise AdapterError(f"manifest target {svc} service missing")
        source_ref = item.get("source_ref")
        retained_ref = item.get("retained_ref")
        image_id = item.get("image_id")
        if source_ref != f"{PROJECT}_{svc}:{commit}":
            raise AdapterError(f"manifest target {svc} source_ref does not match project/commit")
        if not isinstance(retained_ref, str) or not re.match(
            rf"^{re.escape(PROJECT)}_{svc}:predeploy-[0-9]{{8}}T[0-9]{{6}}Z-[0-9a-f]{{12}}$",
            retained_ref,
        ):
            raise AdapterError(f"manifest target {svc} retained_ref invalid")
        if not isinstance(image_id, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
            raise AdapterError(f"manifest target {svc} image_id invalid")
        result[svc] = {
            "source_ref": source_ref,
            "retained_ref": retained_ref,
            "image_id": image_id,
        }
    return result


def _docker_image_inspect_id(ref: str) -> str:
    rollback = _rollback()
    try:
        rollback.validate_runtime_image_ref(ref)
    except Exception as exc:
        raise AdapterError(f"unsafe image reference rejected: {ref!r}: {exc}") from exc
    proc = _docker(["image", "inspect", "--format", "{{.Id}}", ref], timeout=20)
    image_id = proc.stdout.strip()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
        raise AdapterError(f"image {ref!r} did not resolve to a valid immutable image ID")
    return image_id


def _project_container_inventory_exact() -> dict[str, dict[str, str]]:
    proc = _docker(
        [
            "ps",
            "-a",
            "--no-trunc",
            "--filter",
            f"label=com.docker.compose.project={PROJECT}",
            "--format",
            "{{.ID}}|{{.Label \"com.docker.compose.service\"}}|{{.Names}}",
        ],
        timeout=20,
    )
    rows: dict[str, dict[str, str]] = {}
    for raw_line in proc.stdout.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split("|")
        if len(parts) != 3:
            raise AdapterError("invalid project container inventory row")
        cid, service, name = (item.strip() for item in parts)
        if not re.fullmatch(r"[0-9a-f]{12,64}", cid):
            raise AdapterError(f"invalid project container id: {cid!r}")
        if service not in EXPECTED_APP_SERVICES:
            raise AdapterError(f"unexpected additional project container/service: {service!r}")
        if service in rows:
            raise AdapterError(f"duplicate project container for service {service!r}")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,120}", name):
            raise AdapterError(f"invalid project container name: {name!r}")
        rows[service] = {"container_id": cid, "name": name}
    if set(rows.keys()) != set(EXPECTED_APP_SERVICES):
        raise AdapterError(
            f"project container inventory incomplete/unexpected: observed={sorted(rows.keys())}"
        )
    return rows


def _snapshot_fleet_raw() -> dict[str, Any]:
    inventory = _project_container_inventory_exact()
    fleet: dict[str, Any] = {}
    for service in EXPECTED_APP_SERVICES:
        expected_row = inventory[service]
        info = _inspect_container(expected_row["container_id"])
        if info["container_id"] != expected_row["container_id"]:
            raise AdapterError(f"container identity mismatch for project service {service}")
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["health"] != "healthy"
        ):
            raise AdapterError(f"CourtZon application/service {service} unhealthy/ambiguous")
        fleet[service] = {
            "container_id": info["container_id"],
            "name": info["name"],
            "config_image": info["config_image"],
            "image_id": info["image_id"],
            "status": info["status"],
            "running": info["running"],
            "paused": info["paused"],
            "restarting": info["restarting"],
            "health": info["health"],
            "restart_policy": info["restart_policy"],
            "restart_count": info["restart_count"],
            "started_at": info["started_at"],
        }
    return fleet


def _protected_network_volume_invariants(container_id: str) -> dict[str, str]:
    proc = _docker(
        [
            "inspect",
            "--format",
            "{{.HostConfig.NetworkMode}}|{{json .Mounts}}",
            container_id,
        ],
        timeout=20,
    )
    raw = proc.stdout.strip()
    if "|" not in raw:
        raise AdapterError("invalid protected container network/volume inspect output")
    network_mode, mounts_json = raw.split("|", 1)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:@-]{0,254}", network_mode):
        raise AdapterError("invalid protected container network mode")
    if not mounts_json.strip():
        raise AdapterError("protected container mounts output missing")
    return {
        "network_mode": network_mode,
        "mounts_sha256": hashlib.sha256(mounts_json.encode("utf-8")).hexdigest(),
    }


def _target_protected_invariants(
    fleet: dict[str, Any], supporting: dict[str, Any]
) -> dict[str, Any]:
    protected: dict[str, Any] = {}
    for service in PROTECTED_SERVICE_NAMES:
        item = copy.deepcopy(fleet[service])
        item["network_volume"] = _protected_network_volume_invariants(
            fleet[service]["container_id"]
        )
        protected[service] = item
    protected["supporting_controls"] = copy.deepcopy(supporting)
    protected["application_baseline"] = {
        "frontend": copy.deepcopy(fleet["frontend"]),
        "backend": copy.deepcopy(fleet["backend"]),
    }
    return protected


def _expected_gate_set_identity() -> dict[str, Any]:
    encoded = json.dumps(EXPECTED_GATES, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return {
        "paths": list(EXPECTED_GATE_PATHS),
        "gate_set_sha256": hashlib.sha256(encoded).hexdigest(),
    }


def _validate_expected_gate_set_constants(*, rollback_module=None) -> dict[str, Any]:
    """Fail-closed fixed gate-set identity validation (no filesystem/Docker writes)."""
    if not EXPECTED_GATE_PATHS:
        raise AdapterError("fixed cleanup gate set is empty")
    if len(set(EXPECTED_GATE_PATHS)) != len(EXPECTED_GATE_PATHS):
        raise AdapterError("fixed cleanup gate set contains duplicate paths")
    if tuple(EXPECTED_GATES.keys()) != tuple(EXPECTED_GATE_PATHS):
        raise AdapterError("fixed cleanup gate metadata keys differ from fixed path order")
    identity = _expected_gate_set_identity()
    rollback = rollback_module if rollback_module is not None else _rollback()
    expected_sha = getattr(rollback, "QUIESCENCE_EXPECTED_CLEANUP_GATE_SET_SHA256", None)
    if not isinstance(expected_sha, str) or identity["gate_set_sha256"] != expected_sha:
        raise AdapterError(
            "fixed cleanup gate set identity differs from helper fixed expected gate-set SHA-256"
        )
    expected_paths = getattr(rollback, "QUIESCENCE_DEFAULT_EXPECTED_HOST_GATES", None)
    if expected_paths is not None and identity["paths"] != list(expected_paths):
        raise AdapterError(
            "fixed cleanup gate paths differ from helper fixed expected gate paths"
        )
    return identity


def _build_target_descriptor(context: dict[str, Any], host_identity: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(context, dict):
        raise AdapterError("target preflight context must be an object")
    if context.get("target_descriptor") is not None:
        raise AdapterError("caller-supplied target descriptor rejected during preflight")
    if context.get("target_aware_contract_version") != TARGET_CONTRACT_VERSION:
        raise AdapterError("target-aware contract version missing/unsupported")
    quiescence_ctx = context.get("quiescence")
    acquisition_id = (
        quiescence_ctx.get("acquisition_id")
        if isinstance(quiescence_ctx, dict)
        else None
    )
    if not isinstance(acquisition_id, str) or not SAFE_ACQ_RE.match(acquisition_id):
        raise AdapterError(
            "target preflight requires a valid manager acquisition_id binding"
        )
    role = context.get("role")
    if role not in ROLLBACK_TARGET_ROLES:
        raise AdapterError(f"unsupported rollback target role: {role!r}")
    project = context.get("project")
    if project != PROJECT:
        raise AdapterError("target preflight project mismatch")
    deployment_id = context.get("deployment_id")
    if not isinstance(deployment_id, int) or isinstance(deployment_id, bool) or deployment_id <= 0:
        raise AdapterError("target preflight deployment_id invalid")
    rollback = _rollback()
    try:
        commit = rollback.validate_commit(context.get("commit"))
    except Exception as exc:
        raise AdapterError(f"target preflight commit invalid: {exc}") from exc
    manifest_sha = context.get("manifest_sha256")
    if not isinstance(manifest_sha, str) or not re.fullmatch(r"[0-9a-f]{64}", manifest_sha):
        raise AdapterError("target preflight manifest_sha256 invalid")
    requested_gates = context.get("expected_host_gates")
    if not isinstance(requested_gates, list) or requested_gates != list(EXPECTED_GATE_PATHS):
        raise AdapterError("target preflight cleanup gate set does not match fixed expected gates")
    # F-P2-02: validate fixed gate-set identity constants AND the actual fixed
    # cleanup gate files read-only BEFORE any Docker/Compose operation, owner
    # lock/durable ACQUIRING state, or evidence/state mutation. This does not
    # modify gate files; real gating remains in prevent_new_cleanup_admission.
    _validate_expected_gate_set_constants()
    _verify_all_gates_original()
    unexpected_cron_preflight = _scan_cron_cleanup_matches(allow_original_expected=True)
    if unexpected_cron_preflight:
        raise AdapterError(
            f"unexpected cleanup cron actor before acquisition preflight: {unexpected_cron_preflight[:4]}"
        )
    current_host = _read_host_identity()
    if host_identity is not None and host_identity != current_host:
        raise AdapterError("target preflight host_identity argument differs from current host identity")
    if current_host.get("hostname") != EXPECTED_HOSTNAME or current_host.get("machine_id") != EXPECTED_MACHINE_ID:
        raise AdapterError("target preflight host identity mismatch")
    if not current_host.get("boot_id"):
        raise AdapterError("target preflight boot_id missing")
    manifest_info = _load_target_manifest_trusted(expected_sha256=manifest_sha)
    manifest = manifest_info["manifest"]
    manifest_schema = manifest_info["schema_version"]
    if manifest_schema not in (1, 2):
        raise AdapterError("target preflight unsupported manifest schema version")
    target_entry = _manifest_role_entry(manifest, role)
    target_services = _validate_manifest_target_entry(target_entry, role, deployment_id, commit)
    current_entry = _manifest_role_entry(manifest, "current")
    current_services = _validate_manifest_target_entry(
        current_entry,
        "current",
        current_entry.get("deployment_id"),
        current_entry.get("commit"),
    )
    requested_protected = context.get("protected_images")
    expected_protected = {
        svc: {
            "ref": target_services[svc]["retained_ref"],
            "image_id": target_services[svc]["image_id"],
        }
        for svc in ("frontend", "backend")
    }
    if requested_protected != expected_protected:
        raise AdapterError(
            "target preflight protected image references/IDs differ from trusted manifest retained target"
        )
    for svc in ("frontend", "backend"):
        target_expected_id = target_services[svc]["image_id"]
        if _docker_image_inspect_id(target_services[svc]["source_ref"]) != target_expected_id:
            raise AdapterError(f"target {svc} source image ID mismatch")
        if _docker_image_inspect_id(target_services[svc]["retained_ref"]) != target_expected_id:
            raise AdapterError(f"target {svc} retained image ID mismatch")
        if _docker_image_inspect_id(current_services[svc]["source_ref"]) != current_services[svc]["image_id"]:
            raise AdapterError(f"current {svc} source image ID mismatch")
    coolify_initial = _inspect_coolify_exact()
    if (
        coolify_initial["status"] != "running"
        or coolify_initial["running"] is not True
        or coolify_initial["health"] != "healthy"
        or coolify_initial["paused"] is not False
        or coolify_initial["restarting"] is not False
        or coolify_initial["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
    ):
        raise AdapterError("Coolify control-plane not in expected healthy original state")
    fleet = _snapshot_fleet_raw()
    supporting = _snapshot_supporting_controls()
    for svc in ("frontend", "backend"):
        if (
            fleet[svc]["config_image"] != current_services[svc]["source_ref"]
            or fleet[svc]["image_id"] != current_services[svc]["image_id"]
        ):
            raise AdapterError(
                f"baseline {svc} container identity does not match trusted manifest current target"
            )
    protected_invariants = _target_protected_invariants(fleet, supporting)
    protected_invariants["coolify_control_plane"] = copy.deepcopy(coolify_initial)
    source_images = {
        svc: {
            "source_ref": target_services[svc]["source_ref"],
            "image_id": target_services[svc]["image_id"],
        }
        for svc in ("frontend", "backend")
    }
    transition: dict[str, Any] = {}
    for svc in ("frontend", "backend"):
        transition[svc] = {
            "role": role,
            "deployment_id": deployment_id,
            "commit": commit,
            "from_container_id": fleet[svc]["container_id"],
            "from_config_image": fleet[svc]["config_image"],
            "from_image_id": fleet[svc]["image_id"],
            "to_config_image": expected_protected[svc]["ref"],
            "to_image_id": expected_protected[svc]["image_id"],
        }
    payload = {
        "contract_version": TARGET_CONTRACT_VERSION,
        "acquisition_id": acquisition_id,
        "project": PROJECT,
        "host_identity": copy.deepcopy(current_host),
        "manifest_schema_version": manifest_schema,
        "manifest_sha256": manifest_info["manifest_sha256"],
        "selected_target": {
            "role": role,
            "deployment_id": deployment_id,
            "commit": commit,
            "source_images": source_images,
            "protected_images": expected_protected,
            "expected_transition": transition,
        },
        "protected_fleet_invariants": protected_invariants,
        "cleanup_gate_set": _validate_expected_gate_set_constants(),
    }
    sealed = rollback.seal_quiescence_evidence(payload)
    validator = getattr(rollback, "validate_sealed_target_descriptor", None)
    if not callable(validator):
        raise AdapterError("rollback library lacks target-aware descriptor validator")
    try:
        return validator(sealed)
    except Exception as exc:
        raise AdapterError(f"sealed target descriptor validation failed: {exc}") from exc


def _validate_target_descriptor_context(context: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(context, dict) or not isinstance(context.get("target_descriptor"), dict):
        raise AdapterError("sealed target descriptor required for target-aware context")
    if context.get("target_aware_contract_version") != TARGET_CONTRACT_VERSION:
        raise AdapterError("target-aware contract version marker mismatch")
    rollback = _rollback()
    validator = getattr(rollback, "validate_sealed_target_descriptor", None)
    if not callable(validator):
        raise AdapterError("rollback library lacks target-aware descriptor validator")
    try:
        descriptor = validator(context.get("target_descriptor"))
    except Exception as exc:
        raise AdapterError(f"sealed target descriptor invalid: {exc}") from exc
    identity = _validate_expected_gate_set_constants()
    if descriptor.get("cleanup_gate_set") != identity:
        raise AdapterError(
            "sealed target descriptor cleanup_gate_set differs from fixed expected gate-set identity"
        )
    expected_gate_paths = list(context.get("expected_host_gates") or [])
    if expected_gate_paths != identity["paths"]:
        raise AdapterError("sealed target descriptor gate-set paths do not match fixed expected gate set")
    selected = descriptor["selected_target"]
    if (
        descriptor.get("project") != context.get("project")
        or descriptor.get("manifest_sha256") != context.get("manifest_sha256")
        or selected.get("role") != context.get("role")
        or selected.get("deployment_id") != context.get("deployment_id")
        or selected.get("commit") != context.get("commit")
        or selected.get("protected_images") != context.get("protected_images")
        or descriptor["cleanup_gate_set"]["paths"] != expected_gate_paths
    ):
        raise AdapterError("sealed target descriptor does not match quiescence context fields")
    quiescence_ctx = context.get("quiescence")
    if not isinstance(quiescence_ctx, dict):
        raise AdapterError("target-aware context missing quiescence acquisition identity binding")
    acq = quiescence_ctx.get("acquisition_id")
    if not isinstance(acq, str) or not SAFE_ACQ_RE.match(acq):
        raise AdapterError("target-aware context invalid acquisition identity")
    if descriptor.get("acquisition_id") != acq:
        raise AdapterError(
            "sealed target descriptor acquisition_id differs from context acquisition identity"
        )
    context_host = quiescence_ctx.get("host_identity")
    if not isinstance(context_host, dict):
        raise AdapterError("target-aware context missing host identity binding")
    if context_host != descriptor.get("host_identity"):
        raise AdapterError("sealed target descriptor host identity differs from context host identity")
    current_host = _read_host_identity()
    if current_host != descriptor.get("host_identity"):
        raise AdapterError("current host identity differs from sealed target descriptor host identity")
    manifest_info = _load_target_manifest_trusted(
        expected_sha256=descriptor["manifest_sha256"]
    )
    manifest = manifest_info["manifest"]
    target_entry = _manifest_role_entry(manifest, selected["role"])
    target_services = _validate_manifest_target_entry(
        target_entry, selected["role"], selected["deployment_id"], selected["commit"]
    )
    expected_sources = {
        svc: {
            "source_ref": target_services[svc]["source_ref"],
            "image_id": target_services[svc]["image_id"],
        }
        for svc in ("frontend", "backend")
    }
    expected_protected = {
        svc: {
            "ref": target_services[svc]["retained_ref"],
            "image_id": target_services[svc]["image_id"],
        }
        for svc in ("frontend", "backend")
    }
    if (
        selected["source_images"] != expected_sources
        or selected["protected_images"] != expected_protected
    ):
        raise AdapterError("sealed target descriptor target images differ from fixed manifest target")
    current_entry = _manifest_role_entry(manifest, "current")
    current_services = _validate_manifest_target_entry(
        current_entry,
        "current",
        current_entry.get("deployment_id"),
        current_entry.get("commit"),
    )
    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
    for svc in ("frontend", "backend"):
        if (
            baseline[svc]["config_image"] != current_services[svc]["source_ref"]
            or baseline[svc]["image_id"] != current_services[svc]["image_id"]
        ):
            raise AdapterError("sealed target descriptor baseline differs from current manifest target")
    return descriptor


def _context_target(context: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(context, dict):
        raise AdapterError("context must be an object")
    return _validate_target_descriptor_context(context)


def _context_descriptor(context: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(context, dict):
        raise AdapterError("context must be an object")
    return _validate_target_descriptor_context(context)


def _target_protected_images(target: dict[str, Any]) -> dict[str, Any]:
    if isinstance(target.get("selected_target"), dict):
        return target["selected_target"]["protected_images"]
    return target["protected_images"]


def _context_identity(context: dict[str, Any]) -> tuple[str, dict[str, Any], dict[str, Any], dict[str, Any]]:
    if not isinstance(context, dict) or not isinstance(context.get("quiescence"), dict):
        raise AdapterError("missing augmented quiescence context")
    q = context["quiescence"]
    acq = q.get("acquisition_id")
    owner = q.get("owner")
    host = q.get("host_identity")
    if not isinstance(acq, str) or not SAFE_ACQ_RE.match(acq):
        raise AdapterError("invalid acquisition id in context")
    if not isinstance(owner, dict) or not isinstance(host, dict):
        raise AdapterError("missing owner/host identity in context")
    return acq, copy.deepcopy(owner), copy.deepcopy(host), copy.deepcopy(q)


def _manifest_failure_closed_check(*, expected_sha256: str | None = None) -> None:
    if expected_sha256 is not None:
        _load_target_manifest_trusted(expected_sha256=expected_sha256)
    else:
        _load_manifest_current_target(require_expected_hash=True)


def _gate_expected_metadata(path: str) -> dict[str, Any]:
    if path not in EXPECTED_GATES:
        raise AdapterError(f"unexpected gate path: {path}")
    return copy.deepcopy(EXPECTED_GATES[path])


def _verify_gate_original_file(path: str) -> dict[str, Any]:
    if not isinstance(path, str) or path not in EXPECTED_GATES:
        raise AdapterError(f"gate path not allowlisted: {path}")
    original = Path(path)
    _validate_fixed_path(original)
    spec = EXPECTED_GATES[path]
    try:
        _raw, sha, fst = _read_verified_fixed_file_bytes(
            original,
            label=f"original cleanup gate {path}",
            max_bytes=max(int(spec["size"]) + 1, 1),
        )
    except AdapterError as exc:
        raise AdapterError(f"original gate missing/unsafe/invalid: {exc}") from exc
    if getattr(fst, "st_uid", None) != spec["uid"] or getattr(fst, "st_gid", None) != spec["gid"]:
        raise AdapterError(f"original gate ownership mismatch: {path}")
    if (getattr(fst, "st_mode", 0) & 0o777) != spec["mode"]:
        raise AdapterError(f"original gate mode mismatch: {path}")
    if getattr(fst, "st_size", None) != spec["size"]:
        raise AdapterError(f"original gate size mismatch: {path}")
    if getattr(fst, "st_mtime_ns", None) != spec["mtime_ns"]:
        raise AdapterError(f"original gate mtime mismatch: {path}")
    if sha != spec["sha256"]:
        raise AdapterError(f"original gate SHA-256 mismatch: {path}")
    atime_ns = getattr(fst, "st_atime_ns", None)
    if not isinstance(atime_ns, int) or atime_ns <= 0:
        atime_ns = spec["mtime_ns"]
    return {
        "original_path": path,
        "sha256": sha,
        "size": getattr(fst, "st_size", spec["size"]),
        "mode": getattr(fst, "st_mode", 0) & 0o777,
        "uid": getattr(fst, "st_uid", 0),
        "gid": getattr(fst, "st_gid", 0),
        "atime_ns": atime_ns,
        "mtime_ns": getattr(fst, "st_mtime_ns", spec["mtime_ns"]),
        "backup_path": str(_backup_path_for(path)),
    }


def _verify_all_gates_original() -> None:
    _validate_expected_gate_set_constants()
    for path in EXPECTED_GATE_PATHS:
        _verify_gate_original_file(path)
        backup = _backup_path_for(path)
        if backup.exists() or backup.is_symlink():
            raise AdapterError(f"residual gate backup exists: {backup}")


def _verify_gates_gated(meta: dict[str, Any]) -> None:
    gate_entries = meta.get("gates")
    if not isinstance(gate_entries, list):
        raise AdapterError("control gates list missing")
    seen: set[str] = set()
    for entry in gate_entries:
        if not isinstance(entry, dict):
            raise AdapterError("control gate entry invalid")
        path = entry.get("original_path")
        if path not in EXPECTED_GATES or path in seen:
            raise AdapterError("control gate path not expected/unique")
        seen.add(path)
        original = Path(path)
        _validate_fixed_path(original)
        if os.path.lexists(original):
            raise AdapterError(f"gated source path still present: {path}")
        backup = _backup_path_for(str(path))
        spec = EXPECTED_GATES[path]
        try:
            _raw, sha, fst = _read_verified_fixed_file_bytes(
                backup,
                label=f"cleanup gate backup {path}",
                max_bytes=max(int(spec["size"]) + 1, 1),
            )
        except AdapterError as exc:
            raise AdapterError(f"gate backup missing/unsafe/invalid: {exc}") from exc
        if (
            getattr(fst, "st_uid", None) != 0
            or getattr(fst, "st_gid", None) != 0
            or (getattr(fst, "st_mode", 0) & 0o777) != 0o600
        ):
            raise AdapterError(f"gate backup permissions/ownership invalid: {backup}")
        if sha != spec["sha256"]:
            raise AdapterError(f"gate backup hash mismatch: {backup}")
    if seen != set(EXPECTED_GATE_PATHS):
        raise AdapterError("not all expected gates are gated")


def _scan_cron_cleanup_matches(*, allow_original_expected: bool = False) -> list[dict[str, str]]:
    matches: list[dict[str, str]] = []
    candidate_paths: list[Path] = []
    cron_d = Path("/etc/cron.d")
    if cron_d.is_dir():
        for child in sorted(cron_d.iterdir(), key=lambda p: p.name):
            candidate_paths.append(child)
    for base in (
        Path("/etc/cron.hourly"),
        Path("/etc/cron.daily"),
        Path("/etc/cron.weekly"),
        Path("/etc/cron.monthly"),
        Path("/var/spool/cron/crontabs"),
    ):
        if base.is_dir():
            try:
                for child in sorted(base.iterdir(), key=lambda p: p.name):
                    if child.is_file():
                        candidate_paths.append(child)
            except OSError:
                continue
    for fixed_file in (Path("/etc/crontab"), Path("/etc/anacrontab")):
        if fixed_file.exists():
            candidate_paths.append(fixed_file)
    for path in candidate_paths:
        if path in (Path(p) for p in EXPECTED_GATE_PATHS) and allow_original_expected:
            continue
        text = _read_text_file(path)
        if not text:
            continue
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            if CLEANUP_CRON_LINE_RE.search(stripped):
                matches.append({"path": str(path), "kind": "cleanup_cron_rule"})
                break
    return matches


def _scan_systemd_cleanup_units() -> list[dict[str, str]]:
    matches: list[dict[str, str]] = []
    proc = _systemctl(
        ["list-units", "--all", "--type=service", "--type=timer", "--no-pager", "--no-legend"],
        timeout=20,
        check=False,
    )
    for line in proc.stdout.splitlines():
        if SYSTEMD_CLEANUP_RE.search(line):
            unit = line.split()[0] if line.split() else ""
            if unit and unit not in ("docker.service", "cron.service"):
                matches.append({"unit": unit[:120], "kind": "systemd_unit"})
    unit_root = Path("/etc/systemd/system")
    if unit_root.is_dir():
        try:
            for child in sorted(unit_root.rglob("*"), key=lambda p: str(p)):
                if not child.is_file() or child.is_symlink():
                    continue
                if child.suffix not in (".service", ".timer"):
                    continue
                text = _read_text_file(child, max_bytes=200_000)
                if text and SYSTEMD_CLEANUP_RE.search(text):
                    matches.append({"unit": str(child), "kind": "systemd_unit_file"})
        except OSError:
            pass
    return matches


def _read_pid_starttime(pid: int) -> str:
    try:
        raw = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="replace")
        end = raw.rfind(")")
        if end != -1:
            fields = raw[end + 2 :].split()
            if len(fields) > 19:
                return fields[19]
    except OSError:
        pass
    return "0"


def _own_ancestor_pids() -> set[int]:
    result: set[int] = set()
    pid = os.getpid()
    for _ in range(32):
        if pid <= 1 or pid in result:
            break
        result.add(pid)
        try:
            raw = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="replace")
            end = raw.rfind(")")
            fields = raw[end + 2 :].split() if end != -1 else []
            if len(fields) < 2:
                break
            pid = int(fields[1])
        except (OSError, ValueError):
            break
    return result


def _scan_host_processes(regex: re.Pattern[str]) -> list[dict[str, Any]]:
    own = _own_ancestor_pids()
    found: list[dict[str, Any]] = []
    proc_root = Path("/proc")
    if not proc_root.is_dir():
        raise AdapterError("host /proc unavailable for process inventory")
    for child in proc_root.iterdir():
        if not child.name.isdigit():
            continue
        pid = int(child.name)
        if pid in own:
            continue
        try:
            raw = (child / "cmdline").read_bytes()
            if not raw:
                continue
            cmdline = raw.replace(b"\x00", b" ").decode("utf-8", errors="replace").strip()
            comm = (child / "comm").read_text(encoding="utf-8", errors="replace").strip()[:80]
        except OSError:
            continue
        if not cmdline or not regex.search(cmdline):
            continue
        start = _read_pid_starttime(pid)
        found.append(
            {
                "id": f"pid-{pid}-{start}",
                "pid": pid,
                "comm": comm or "unknown",
                "cmdline_sha256": hashlib.sha256(cmdline.encode("utf-8", errors="replace")).hexdigest(),
                "kind": "host_cleanup_or_upgrade_process",
            }
        )
    return found


def _host_cleanup_processes() -> list[dict[str, Any]]:
    return _scan_host_processes(CLEANUP_PROCESS_RE)


def _host_upgrade_processes() -> list[dict[str, Any]]:
    return _scan_host_processes(UPGRADE_PROCESS_RE)


def _inspect_container(container_id: str, *, fixed_ids: set[str] | None = None) -> dict[str, Any]:
    if fixed_ids is not None and container_id not in fixed_ids:
        raise AdapterError(f"container id not allowlisted: {container_id}")
    if not isinstance(container_id, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,120}", container_id):
        raise AdapterError("invalid container id")
    fmt = (
        "{{.Id}}|{{.Name}}|{{.Config.Image}}|{{.Image}}|{{.State.Status}}|"
        "{{.State.Running}}|{{.State.Paused}}|{{.State.Restarting}}|"
        "{{.HostConfig.RestartPolicy.Name}}|{{.RestartCount}}|{{.State.StartedAt}}|"
        "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"
    )
    proc = _docker(["inspect", "--format", fmt, container_id], timeout=20)
    parts = proc.stdout.strip().split("|")
    if len(parts) != 12:
        raise AdapterError(f"unexpected docker inspect output for {container_id}")
    (
        cid,
        name,
        config_image,
        image_id,
        status,
        running,
        paused,
        restarting,
        restart_policy,
        restart_count,
        started_at,
        health,
    ) = parts
    return {
        "container_id": cid,
        "name": name.lstrip("/"),
        "config_image": config_image,
        "image_id": image_id,
        "status": status,
        "running": running.strip().lower() == "true",
        "paused": paused.strip().lower() == "true",
        "restarting": restarting.strip().lower() == "true",
        "restart_policy": restart_policy,
        "restart_count": int(restart_count) if restart_count.strip().isdigit() else -1,
        "started_at": started_at,
        "health": health.strip(),
    }


def _inspect_coolify_exact() -> dict[str, Any]:
    info = _inspect_container(
        EXPECTED_COOLIFY_CONTAINER_ID,
        fixed_ids={EXPECTED_COOLIFY_CONTAINER_ID},
    )
    if info["name"] != EXPECTED_COOLIFY_CONTAINER_NAME:
        raise AdapterError("Coolify container name mismatch")
    if info["config_image"] != EXPECTED_COOLIFY_IMAGE_REF:
        raise AdapterError("Coolify container image ref mismatch")
    if info["image_id"] != EXPECTED_COOLIFY_IMAGE_ID:
        raise AdapterError("Coolify container image ID mismatch")
    return info


def _container_ids_for_project_service(service: str) -> list[str]:
    if service not in APP_SERVICES:
        raise AdapterError(f"application service not allowlisted: {service}")
    proc = _docker(
        [
            "ps",
            "-a",
            "--no-trunc",
            "--filter",
            f"label=com.docker.compose.project={PROJECT}",
            "--filter",
            f"label=com.docker.compose.service={service}",
            "--format",
            "{{.ID}}",
        ],
        timeout=20,
    )
    ids = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
    if not ids or any(not re.fullmatch(r"[0-9a-f]{12,64}", cid) for cid in ids):
        raise AdapterError(f"invalid/missing project container IDs for {service}")
    return ids


def _snapshot_fleet() -> dict[str, Any]:
    fleet: dict[str, Any] = {}
    for service in APP_SERVICES:
        ids = _container_ids_for_project_service(service)
        if len(ids) != 1:
            raise AdapterError(f"expected exactly one project container for {service}; found {len(ids)}")
        cid = ids[0]
        info = _inspect_container(cid)
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["health"] != "healthy"
        ):
            raise AdapterError(f"CourtZon application service {service} unhealthy/ambiguous")
        fleet[service] = {
            "container_id": info["container_id"],
            "name": info["name"],
            "config_image": info["config_image"],
            "image_id": info["image_id"],
            "status": info["status"],
            "running": info["running"],
            "paused": info["paused"],
            "restarting": info["restarting"],
            "health": info["health"],
            "restart_policy": info["restart_policy"],
            "restart_count": info["restart_count"],
            "started_at": info["started_at"],
        }
    target = _load_manifest_current_target(require_expected_hash=True)["target"]
    for svc in ("frontend", "backend"):
        expected = target["protected_images"][svc]
        if (
            fleet[svc]["config_image"] != expected["ref"]
            or fleet[svc]["image_id"] != expected["image_id"]
        ):
            raise AdapterError(f"CourtZon {svc} running identity differs from fixed manifest current target")
    return fleet


def _snapshot_supporting_controls() -> dict[str, Any]:
    result: dict[str, Any] = {}
    for name in SUPPORTING_CONTAINERS:
        info = _inspect_container(name)
        if info["name"] != name:
            raise AdapterError(f"supporting control-plane name mismatch: {name}")
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["health"] != "healthy"
        ):
            raise AdapterError(f"supporting control-plane container unhealthy: {name}")
        result[name] = {
            "container_id": info["container_id"],
            "name": name,
            "config_image": info["config_image"],
            "image_id": info["image_id"],
            "status": info["status"],
            "running": info["running"],
            "health": info["health"],
            "restart_policy": info["restart_policy"],
            "restart_count": info["restart_count"],
            "started_at": info["started_at"],
        }
    return result


def _protected_images_for_target(target: dict[str, Any]) -> dict[str, dict[str, str]]:
    target_protected = _target_protected_images(target)
    protected: dict[str, dict[str, str]] = {}
    for svc in ("frontend", "backend"):
        expected = target_protected[svc]
        ref = expected["ref"]
        expected_id = expected["image_id"]
        rollback = _rollback()
        rollback.validate_runtime_image_ref(ref)
        proc = _docker(["image", "inspect", "--format", "{{.Id}}", ref], timeout=20)
        actual_id = proc.stdout.strip()
        if actual_id != expected_id:
            raise AdapterError(
                f"protected image reference {ref} resolves to {actual_id}, expected {expected_id}"
            )
        protected[svc] = {
            "ref": ref,
            "image_id": expected_id,
            "observed_image_id": actual_id,
        }
    return protected


def _protected_images_actual(context: dict[str, Any]) -> dict[str, dict[str, str]]:
    return _protected_images_for_target(_context_target(context))


def _validate_target_protected_invariants(
    descriptor: dict[str, Any], fleet: dict[str, Any], supporting: dict[str, Any]
) -> dict[str, Any]:
    invariants = descriptor["protected_fleet_invariants"]
    actual: dict[str, Any] = {}
    for service in PROTECTED_SERVICE_NAMES:
        item = copy.deepcopy(fleet[service])
        item["network_volume"] = _protected_network_volume_invariants(
            fleet[service]["container_id"]
        )
        actual[service] = item
        if item != invariants[service]:
            raise AdapterError(
                f"protected service {service} container/network/volume invariant changed"
            )
    if supporting != invariants["supporting_controls"]:
        raise AdapterError("supporting control-plane container invariant changed")
    return {"mysql": copy.deepcopy(actual["mysql"]), "redis": copy.deepcopy(actual["redis"])}


def _validate_target_coolify_identity(
    descriptor: dict[str, Any], info: dict[str, Any]
) -> None:
    expected = descriptor["protected_fleet_invariants"]["coolify_control_plane"]
    for key in ("container_id", "name", "config_image", "image_id"):
        if info.get(key) != expected.get(key):
            raise AdapterError(
                f"Coolify control-plane identity mismatch for {key}: {info.get(key)!r} != {expected.get(key)!r}"
            )


def _validate_target_application_baseline(
    descriptor: dict[str, Any], fleet: dict[str, Any]
) -> None:
    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
    for svc in ("frontend", "backend"):
        if fleet[svc] != baseline[svc]:
            raise AdapterError(
                f"application baseline container invariant changed unexpectedly for {svc}"
            )


def _validate_target_expected_transition(
    descriptor: dict[str, Any], fleet: dict[str, Any], *, allow_baseline: bool = False
) -> str:
    transition = descriptor["selected_target"]["expected_transition"]
    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
    baseline_match = all(fleet[svc] == baseline[svc] for svc in ("frontend", "backend"))
    target_match = True
    for svc in ("frontend", "backend"):
        item = transition[svc]
        actual = fleet[svc]
        if (
            actual.get("running") is not True
            or actual.get("status") != "running"
            or actual.get("paused") is not False
            or actual.get("restarting") is not False
            or actual.get("health") != "healthy"
            or actual.get("image_id") != item["to_image_id"]
            or actual.get("config_image") != item["to_config_image"]
            or actual.get("container_id") == item["from_container_id"]
        ):
            target_match = False
            break
    if target_match:
        return "expected_transition"
    if allow_baseline and baseline_match:
        return "baseline"
    raise AdapterError(
        "frontend/backend container fleet matches neither sealed baseline nor sealed expected target transition"
    )


def _docker_inventory_snapshot() -> dict[str, Any]:
    images_proc = _docker(
        [
            "images",
            "--no-trunc",
            "--digests",
            "--format",
            "{{.Repository}}:{{.Tag}}|{{.ID}}|{{.Digest}}|{{.CreatedAt}}",
        ],
        timeout=30,
    )
    image_lines = sorted(line.strip() for line in images_proc.stdout.splitlines() if line.strip())
    containers_proc = _docker(
        ["ps", "-a", "--no-trunc", "--format", "{{.ID}}|{{.Names}}|{{.Image}}"],
        timeout=30,
    )
    container_lines = sorted(
        line.strip() for line in containers_proc.stdout.splitlines() if line.strip()
    )
    images_hash = hashlib.sha256("\n".join(image_lines).encode("utf-8")).hexdigest()
    containers_hash = hashlib.sha256("\n".join(container_lines).encode("utf-8")).hexdigest()
    combined = hashlib.sha256(
        json.dumps(
            {
                "images_hash": images_hash,
                "containers_hash": containers_hash,
                "image_rows": len(image_lines),
                "container_rows": len(container_lines),
            },
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()
    return {
        "inventory_hash": combined,
        "images_hash": images_hash,
        "containers_hash": containers_hash,
        "image_rows": len(image_lines),
        "container_rows": len(container_lines),
    }


def _docker_cleanup_events(since: str, until: str | None = None) -> list[dict[str, str]]:
    if not isinstance(since, str) or not SAFE_TIMESTAMP_RE.match(since):
        raise AdapterError("invalid docker events since timestamp")
    if until is not None and (not isinstance(until, str) or not SAFE_TIMESTAMP_RE.match(until)):
        raise AdapterError("invalid docker events until timestamp")
    args = ["events", "--since", since]
    if until is not None:
        args.extend(["--until", until])
    args.extend(["--filter", "type=image", "--filter", "type=container", "--format", "{{json .}}"])
    # Events returns after --until; cap timeout for an in-flight window.
    proc = _docker(args, timeout=20, check=False)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()[:300]
        raise AdapterError(f"docker events verification failed (exit {proc.returncode}): {detail}")
    events: list[dict[str, str]] = []
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError as exc:
            raise AdapterError(f"invalid docker events JSON output: {exc}") from exc
        if not isinstance(event, dict):
            continue
        typ = str(event.get("Type") or "unknown")
        action = str(event.get("Action") or "unknown")
        if typ in ("image", "container") and action in CLEANUP_EVENT_ACTIONS:
            actor = event.get("Actor") if isinstance(event.get("Actor"), dict) else {}
            actor_id = str(actor.get("ID") or "")[:64]
            events.append({"type": typ, "action": action, "actor_id": actor_id})
    return events


def _docker_stop_coolify() -> None:
    _docker(["stop", "--time", "30", EXPECTED_COOLIFY_CONTAINER_ID], timeout=60, check=True)


def _docker_start_coolify() -> None:
    _docker(["start", EXPECTED_COOLIFY_CONTAINER_ID], timeout=60, check=True)


def _docker_set_restart_policy(policy: str) -> None:
    if policy not in ("no", ORIGINAL_COOLIFY_RESTART_POLICY):
        raise AdapterError(f"restart policy not allowlisted: {policy!r}")
    _docker(["update", "--restart", policy, EXPECTED_COOLIFY_CONTAINER_ID], timeout=30, check=True)
    info = _inspect_coolify_exact()
    if info["restart_policy"] != policy:
        raise AdapterError(
            f"restart policy update verification failed: got {info['restart_policy']!r}, expected {policy!r}"
        )


def _wait_coolify_healthy(timeout_seconds: int = 90) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_seconds
    last: dict[str, Any] | None = None
    while True:
        try:
            info = _inspect_coolify_exact()
            last = info
            if (
                info["status"] == "running"
                and info["running"] is True
                and info["paused"] is False
                and info["restarting"] is False
                and info["health"] == "healthy"
            ):
                return info
        except Exception:
            pass
        if time.monotonic() >= deadline:
            raise AdapterError(f"Coolify container did not become healthy within {timeout_seconds}s: {last}")
        time.sleep(1)


def _write_evidence(name: str, payload: dict[str, Any]) -> dict[str, str]:
    if not SAFE_EVIDENCE_NAME_RE.match(name):
        raise AdapterError(f"invalid fixed evidence name: {name!r}")
    _ensure_secure_dir(STATE_DIR, 0o700)
    _ensure_secure_dir(EVIDENCE_DIR, 0o700)
    path = _validate_fixed_path(EVIDENCE_DIR / name)
    if path.exists() and not path.is_symlink():
        # Keep exact collision protection for stage3 evidence files.
        existing = path.read_text(encoding="utf-8") if path.is_file() else ""
        new_text = json.dumps(payload, indent=2, sort_keys=True) + "\n"
        if existing != new_text:
            raise AdapterError(f"stage3 evidence collision at {path}")
    digest = _atomic_write_json(path, payload, mode=0o600)
    return {"path": str(path), "sha256": digest}


def _control_meta_for(context: dict[str, Any]) -> dict[str, Any]:
    target = _context_target(context)
    acq, owner, host, _ = _context_identity(context)
    return {
        "schema_version": 1,
        "acquisition_id": acq,
        "owner": owner,
        "host_identity": host,
        "target": target,
        "started_at": _fmt_seconds(),
        "phase": "initialized",
        "gates": [],
        "container": {
            "name": EXPECTED_COOLIFY_CONTAINER_NAME,
            "id": EXPECTED_COOLIFY_CONTAINER_ID,
            "image_ref": EXPECTED_COOLIFY_IMAGE_REF,
            "image_id": EXPECTED_COOLIFY_IMAGE_ID,
            "original_restart_policy": ORIGINAL_COOLIFY_RESTART_POLICY,
            "restart_policy_suppressed": False,
            "stopped": False,
        },
        "baseline": None,
        "drain": None,
        "docker_ops": None,
        "last_inspection": None,
    }


def _validate_control_identity(meta: dict[str, Any], context: dict[str, Any]) -> None:
    acq, owner, host, _ = _context_identity(context)
    if meta.get("schema_version") != 1:
        raise AdapterError("control metadata schema version mismatch")
    if meta.get("acquisition_id") != acq or meta.get("owner") != owner:
        raise AdapterError("control metadata acquisition/owner mismatch")
    if meta.get("host_identity") != host:
        raise AdapterError("control metadata host identity mismatch")
    if meta.get("target") != _context_target(context):
        raise AdapterError("control metadata target mismatch")


def _parse_control_time(value: Any, label: str) -> str:
    if not isinstance(value, str) or not SAFE_TIMESTAMP_RE.match(value):
        raise AdapterError(f"control metadata invalid timestamp for {label}")
    return value


class ProductionHostControlAdapter:
    """Real host control adapter for fixed Production Coolify/gate identities."""

    def ensure_available(self) -> None:
        _require_root()
        ident = _read_host_identity()
        if ident["hostname"] != EXPECTED_HOSTNAME or ident["machine_id"] != EXPECTED_MACHINE_ID:
            raise AdapterError("Production host identity does not match authorized fixed identity")
        _load_target_manifest_trusted()
        if not _docker_cli_available():
            raise AdapterError("fixed Docker CLI missing")
        version = _docker(["version", "--format", "{{.Server.Version}}"], timeout=15).stdout.strip()
        if not version:
            raise AdapterError("Docker daemon version unavailable")
        _load_control_metadata_optional()

    def preflight_target(
        self, context: dict[str, Any], host_identity: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Read-only sealed target descriptor preflight before durable acquisition state."""
        _require_root()
        if not isinstance(context, dict):
            raise AdapterError("target preflight context invalid")
        if context.get("target_aware_contract_version") != TARGET_CONTRACT_VERSION:
            raise AdapterError(
                "descriptor-less legacy acquisition rejected: target-aware "
                "contract v2 and sealed target descriptor are required"
            )
        return _build_target_descriptor(context, host_identity)

    def host_identity(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        ident = _read_host_identity()
        if ident["hostname"] != EXPECTED_HOSTNAME or ident["machine_id"] != EXPECTED_MACHINE_ID:
            raise AdapterError("Production host identity mismatch")
        return ident

    def prevent_new_cleanup_admission(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        target = _context_target(context)
        acq, owner, host, _ = _context_identity(context)
        _ensure_secure_dir(STATE_DIR, 0o700)
        _ensure_secure_dir(GATES_DIR, 0o700)
        _ensure_secure_dir(EVIDENCE_DIR, 0o700)
        if CONTROL_PATH.exists() or CONTROL_PATH.is_symlink():
            raise AdapterError("active control metadata already exists; recovery required")
        existing_backups = [
            str(path)
            for path in GATES_DIR.iterdir()
            if path.name.endswith(".orig") or path.is_symlink()
        ] if GATES_DIR.is_dir() else []
        if existing_backups:
            raise AdapterError(f"residual gate backups conflict with fresh acquisition: {existing_backups}")
        _verify_all_gates_original()
        unexpected_cron = _scan_cron_cleanup_matches(allow_original_expected=True)
        if unexpected_cron:
            raise AdapterError(f"unexpected cleanup cron actor before acquisition: {unexpected_cron[:4]}")
        systemd_units = _scan_systemd_cleanup_units()
        if systemd_units:
            raise AdapterError(f"unexpected cleanup systemd unit before acquisition: {systemd_units[:4]}")
        upgrade_procs = _host_upgrade_processes()
        if upgrade_procs:
            raise AdapterError("active upgrade/prune process detected before acquisition")
        descriptor = _context_descriptor(context)
        if descriptor is not None:
            _manifest_failure_closed_check(expected_sha256=descriptor["manifest_sha256"])
        else:
            _manifest_failure_closed_check()
        coolify_initial = _inspect_coolify_exact()
        if (
            coolify_initial["status"] != "running"
            or coolify_initial["running"] is not True
            or coolify_initial["health"] != "healthy"
            or coolify_initial["paused"] is not False
            or coolify_initial["restarting"] is not False
            or coolify_initial["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
        ):
            raise AdapterError("Coolify control-plane container not in expected healthy original state")
        # Capture app/supporting baseline before any control-plane change.
        if descriptor is not None:
            fleet_before = _snapshot_fleet_raw()
            supporting_before = _snapshot_supporting_controls()
            _validate_target_protected_invariants(descriptor, fleet_before, supporting_before)
            _validate_target_application_baseline(descriptor, fleet_before)
            manifest_sha_before = descriptor["manifest_sha256"]
        else:
            fleet_before = _snapshot_fleet()
            supporting_before = _snapshot_supporting_controls()
            manifest_sha_before = _load_manifest_current_target()["manifest_sha256"]
        protected_before = _protected_images_actual(context)
        # Pre-read original gate metadata; verify exact expected config.
        gate_entries = [_verify_gate_original_file(path) for path in EXPECTED_GATE_PATHS]
        control = _control_meta_for(context)
        control["gates"] = gate_entries
        control["container"]["initial_state"] = coolify_initial
        control["fleet_before"] = fleet_before
        control["supporting_before"] = supporting_before
        control["protected_images_before"] = protected_before
        control["manifest_sha256_before"] = manifest_sha_before
        if descriptor is not None:
            control["protected_invariants_before"] = copy.deepcopy(
                descriptor["protected_fleet_invariants"]
            )
            control["target_contract_version"] = descriptor["contract_version"]
        control["phase"] = "gating_gates"
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)

        # Step 3: gate all host cleanup cron admission paths before stopping control plane.
        for entry in gate_entries:
            original = Path(entry["original_path"])
            backup = _backup_path_for(entry["original_path"])
            if backup.exists() or backup.is_symlink():
                raise AdapterError(f"gate backup already exists before gating: {backup}")
            try:
                os.rename(original, backup)
                os.chown(backup, 0, 0)
                os.chmod(backup, 0o600)
                _fsync_dir(GATES_DIR)
                _fsync_dir(Path("/etc/cron.d"))
            except OSError as exc:
                raise AdapterError(f"failed to gate cron path {original}: {exc}") from exc
            if os.path.lexists(original) or not backup.is_file() or _sha256_file(backup) != entry["sha256"]:
                raise AdapterError(f"gate verification failed for {original}")
            control["phase"] = f"gated:{original.name}"
            _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        _verify_gates_gated(control)
        unexpected_after_gate = _scan_cron_cleanup_matches(allow_original_expected=False)
        if unexpected_after_gate:
            raise AdapterError(f"unexpected cleanup cron actor remains after gating: {unexpected_after_gate[:4]}")
        # Baseline inventory after gating crons and before any control-plane stop.
        baseline = {
            "captured_at": _fmt_seconds(),
            "inventory": _docker_inventory_snapshot(),
            "fleet": fleet_before,
            "supporting": supporting_before,
            "protected_images": protected_before,
            "manifest_sha256": control["manifest_sha256_before"],
        }
        control["baseline"] = baseline
        control["events_since"] = _fmt_events_time()
        control["phase"] = "stopping_control_plane"
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        # Step 4: suppress automatic restart then stop exact Coolify application container only.
        _docker_set_restart_policy("no")
        control["container"]["restart_policy_suppressed"] = True
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        _docker_stop_coolify()
        stopped = _inspect_coolify_exact()
        if (
            stopped["status"] not in ("exited", "stopped")
            or stopped["running"] is not False
            or stopped["paused"] is not False
            or stopped["restarting"] is not False
            or stopped["restart_policy"] != "no"
        ):
            raise AdapterError("Coolify control-plane container did not reach verified stopped state")
        control["container"]["stopped"] = True
        control["container"]["stopped_at"] = _fmt_seconds()
        control["phase"] = "control_plane_stopped"
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        return {
            "action": "prevent_new_cleanup_admission",
            "acquisition_id": acq,
            "gates_gated": list(EXPECTED_GATE_PATHS),
            "coolify_container_id": EXPECTED_COOLIFY_CONTAINER_ID,
            "coolify_stopped": True,
            "restart_policy_suppressed": "no",
            "original_restart_policy": ORIGINAL_COOLIFY_RESTART_POLICY,
            "evidence": "cron gates moved to root-only backups; only exact Coolify application container stopped with restart suppressed",
        }

    def verify_control_plane_stopped(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        _context_target(context)
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during control-plane verification")
        _validate_control_identity(control, context)
        info = _inspect_coolify_exact()
        if (
            info["status"] not in ("exited", "stopped")
            or info["running"] is not False
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["restart_policy"] != "no"
        ):
            raise AdapterError("Coolify control-plane container is not verified stopped/restart-suppressed")
        # Ensure no Coolify control-plane processes remain and no second Coolify app container runs.
        procs = _scan_host_processes(
            re.compile(r"php artisan (?:horizon|schedule:work|queue:work|reverb:start)|/terminal/terminal-server\.js", re.I)
        )
        if procs:
            raise AdapterError(f"Coolify control-plane process still running: {procs[:4]}")
        other = _docker(
            ["ps", "--format", "{{.Names}}|{{.Image}}"],
            timeout=20,
        )
        for line in other.stdout.splitlines():
            name, _, image = line.partition("|")
            if name.strip() == EXPECTED_COOLIFY_CONTAINER_NAME:
                raise AdapterError("Coolify control-plane container unexpectedly running")
            if image.strip() == EXPECTED_COOLIFY_IMAGE_REF:
                raise AdapterError("unexpected additional Coolify control-plane container running")
        return {
            "source": "docker-inspect-exact-and-proc-scan",
            "container_id": info["container_id"],
            "name": info["name"],
            "image_ref": info["config_image"],
            "image_id": info["image_id"],
            "status": info["status"],
            "running": False,
            "paused": False,
            "restarting": False,
            "restart_policy": info["restart_policy"],
            "restart_suppressed": True,
            "control_plane_processes": [],
        }

    def verify_host_cleanup_gates(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        _context_target(context)
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during gate verification")
        _validate_control_identity(control, context)
        _verify_gates_gated(control)
        unexpected_cron = _scan_cron_cleanup_matches(allow_original_expected=False)
        if unexpected_cron:
            raise AdapterError(f"unexpected cleanup cron path active: {unexpected_cron[:4]}")
        systemd_units = _scan_systemd_cleanup_units()
        if systemd_units:
            raise AdapterError(f"unexpected cleanup systemd unit active: {systemd_units[:4]}")
        gates = [
            {
                "path": path,
                "gate_type": "moved_out_of_cron_d",
                "active": True,
                "sha256": EXPECTED_GATES[path]["sha256"],
            }
            for path in EXPECTED_GATE_PATHS
        ]
        return {
            "source": "gate-filesystem-and-cron-systemd-scan",
            "inventory_complete": True,
            "gates": gates,
            "old_schema1_rollback_sync": {
                "path": "/etc/cron.d/courtzon-rollback-sync",
                "present": True,
                "gated": True,
                "treatment": "gated_by_host_gate",
            },
            "unknown_actors": [],
        }

    def inspect_cleanup_processes(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        _context_target(context)
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during process inspection")
        _validate_control_identity(control, context)
        procs = _host_cleanup_processes()
        self._observed_cleanup_processes = copy.deepcopy(procs)
        control["last_process_inspection"] = {
            "at": _fmt_seconds(),
            "running": procs,
            "inventory_complete": True,
        }
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        return {
            "source": "proc-scan",
            "inventory_complete": True,
            "running": procs,
            "observed_cleanup_processes": procs,
        }

    def drain_admitted_cleanup(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        _context_target(context)
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during drain")
        _validate_control_identity(control, context)
        seen: dict[str, dict[str, Any]] = {}
        for proc in getattr(self, "_observed_cleanup_processes", []) or []:
            if isinstance(proc, dict) and isinstance(proc.get("id"), str):
                seen[proc["id"]] = {
                    "id": proc["id"],
                    "status": "running",
                    "drained": False,
                    "comm": proc.get("comm", "unknown"),
                }
        deadline = time.monotonic() + 60.0
        pending: list[dict[str, Any]] = []
        while True:
            current = _host_cleanup_processes()
            current_ids = {item["id"] for item in current}
            for cid, record in list(seen.items()):
                if record["status"] != "completed":
                    record["status"] = "running" if cid in current_ids else "completed"
                    record["drained"] = cid not in current_ids
            for item in current:
                if item["id"] not in seen:
                    seen[item["id"]] = {
                        "id": item["id"],
                        "status": "running",
                        "drained": False,
                        "comm": item.get("comm", "unknown"),
                    }
            if not current:
                # Quiet recheck before declaring process drain complete.
                time.sleep(2.0)
                again = _host_cleanup_processes()
                if again:
                    continue
                for record in seen.values():
                    record["status"] = "completed"
                    record["drained"] = True
                break
            if time.monotonic() >= deadline:
                pending = copy.deepcopy(current)
                raise AdapterError(
                    f"cleanup process drain timeout with {len(pending)} process(es) remaining"
                )
            time.sleep(1.0)
        drain_record = {
            "previously_admitted_cleanup": list(seen.values()),
            "drained": True,
            "pending": [],
            "timeout_occurred": False,
            "completed_at": _fmt_seconds(),
            "quiet_period_seconds": 2,
            "evidence": {
                "method": "proc-inventory-drain-and-quiet-recheck",
                "final_process_count": 0,
            },
        }
        control["drain"] = drain_record
        control["phase"] = "drain_complete"
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        return {
            "source": "proc-drain-wait",
            **drain_record,
        }

    def verify_docker_operations_complete(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        _context_target(context)
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during Docker operation verification")
        _validate_control_identity(control, context)
        baseline = control.get("baseline")
        if not isinstance(baseline, dict) or not isinstance(baseline.get("inventory"), dict):
            raise AdapterError("Docker baseline inventory missing")
        baseline_hash = baseline["inventory"].get("inventory_hash")
        if not isinstance(baseline_hash, str) or not re.fullmatch(r"[0-9a-f]{64}", baseline_hash):
            raise AdapterError("baseline inventory hash invalid")
        # Wait a quiet window while requiring unchanged inventory and no cleanup events/processes.
        quiet_start = time.monotonic()
        quiet_seconds = 3.0
        since = _parse_control_time(control.get("events_since"), "events_since")
        while True:
            procs = _host_cleanup_processes()
            if procs:
                raise AdapterError("cleanup process appeared during Docker operation verification")
            current = _docker_inventory_snapshot()
            if current["inventory_hash"] != baseline_hash:
                raise AdapterError(
                    "Docker image/container inventory changed unexpectedly during acquisition/drain"
                )
            now_str = _fmt_seconds()
            events = _docker_cleanup_events(since, now_str)
            if events:
                raise AdapterError(f"cleanup-related Docker daemon events observed: {events[:4]}")
            if time.monotonic() - quiet_start >= quiet_seconds:
                break
            time.sleep(1.0)
        # Recheck no processes after quiet window and inventory still identical.
        if _host_cleanup_processes():
            raise AdapterError("cleanup process remains after quiet window")
        current = _docker_inventory_snapshot()
        if current["inventory_hash"] != baseline_hash:
            raise AdapterError("Docker inventory unstable at end of quiet window")
        events = _docker_cleanup_events(since, _fmt_seconds())
        if events:
            raise AdapterError(f"cleanup-related Docker daemon events observed at end of quiet window: {events[:4]}")
        op_record = {
            "source": "docker-events-and-inventory-quiet-stability",
            "daemon_reachable": True,
            "cleanup_operations_complete": True,
            "in_flight": [],
            "inventory_hash": current["inventory_hash"],
            "baseline_inventory_hash": baseline_hash,
            "events_since": since,
            "quiet_period_seconds": int(round(time.monotonic() - quiet_start)),
            "cleanup_events": [],
            "evidence": {
                "method": "daemon-event-window-plus-image/container-inventory-stability-plus-proc-drain",
                "inventory_rows": {
                    "images": current["image_rows"],
                    "containers": current["container_rows"],
                },
            },
        }
        control["docker_ops"] = op_record
        control["phase"] = "docker_operations_verified"
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        return op_record

    def verify_no_unaccounted_cleanup_actors(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        _context_target(context)
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during unaccounted actor verification")
        _validate_control_identity(control, context)
        procs = _host_cleanup_processes()
        if procs:
            raise AdapterError(f"cleanup process remains before HELD: {procs[:4]}")
        unexpected_cron = _scan_cron_cleanup_matches(allow_original_expected=False)
        if unexpected_cron:
            raise AdapterError(f"unexpected cleanup cron actor remains: {unexpected_cron[:4]}")
        systemd_units = _scan_systemd_cleanup_units()
        if systemd_units:
            raise AdapterError(f"unexpected cleanup systemd actor remains: {systemd_units[:4]}")
        upgrade_procs = _host_upgrade_processes()
        if upgrade_procs:
            raise AdapterError("upgrade/system-prune process remains")
        result = {
            "source": "integrated-host-actor-inventory",
            "inventory_complete": True,
            "unaccounted": [],
            "cleanup_processes": 0,
            "unexpected_cron": [],
            "unexpected_systemd": [],
            "upgrade_processes": 0,
        }
        control["last_inspection"] = {"at": _fmt_seconds(), **result}
        control["phase"] = "unaccounted_actor_scan_clean"
        _atomic_write_json(CONTROL_PATH, control, mode=0o600)
        return result

    def compensate_partial_acquisition(
        self,
        context: dict[str, Any],
        failed_state: str,
        reason: str,
    ) -> dict[str, Any]:
        _require_root()
        try:
            result = self._restore_control_plane_and_gates(context, action="compensate")
        except Exception as exc:
            remaining = self._remaining_gate_paths()
            return {
                "compensated": False,
                "remaining_gates": remaining,
                "evidence": f"partial_compensation_failed:{type(exc).__name__}",
            }
        return {
            "compensated": True,
            "remaining_gates": [],
            "evidence": {
                "method": "restore-exact-coolify-and-cron-gates",
                "result": result,
                "failed_state": failed_state,
                "reason": str(reason)[:500],
            },
        }

    def release_cleanup_gates(self, context: dict[str, Any]) -> dict[str, Any]:
        _require_root()
        result = self._restore_control_plane_and_gates(context, action="release")
        return {
            "action": "release_cleanup_gates",
            "released_gates": list(EXPECTED_GATE_PATHS),
            "gates_remaining": [],
            "coolify_container_restarted": result.get("coolify_container_restarted", False),
            "restart_policy_restored": result.get("restart_policy_restored", ORIGINAL_COOLIFY_RESTART_POLICY),
            "control_archive": result.get("control_archive"),
            "transition_mode": result.get("transition_mode"),
            "evidence": "exact original Coolify running/restart policy and cron gate content/metadata restored",
        }

    def _remaining_gate_paths(self) -> list[str]:
        remaining: list[str] = []
        for path in EXPECTED_GATE_PATHS:
            original = Path(path)
            backup = _backup_path_for(path)
            if backup.exists() or not original.exists():
                remaining.append(path)
        return remaining

    def _archive_and_clear_control(self, meta: dict[str, Any]) -> dict[str, str]:
        acq = meta.get("acquisition_id")
        if not isinstance(acq, str) or not SAFE_ACQ_RE.match(acq):
            raise AdapterError("cannot archive control metadata with invalid acquisition id")
        _ensure_secure_dir(EVIDENCE_DIR, 0o700)
        archive_path = _validate_fixed_path(EVIDENCE_DIR / f"stage3-control-{acq}.json")
        if archive_path.exists():
            existing = _read_json_file(archive_path, label="existing control archive")
            if existing != meta:
                raise AdapterError(f"control archive collision at {archive_path}")
            archive_sha = _sha256_file(archive_path)
        else:
            archive_sha = _atomic_write_json(archive_path, meta, mode=0o600)
        try:
            CONTROL_PATH.unlink()
            _fsync_dir(STATE_DIR)
        except OSError as exc:
            raise AdapterError(f"failed to remove active control metadata: {exc}") from exc
        try:
            if GATES_DIR.is_dir() and not any(GATES_DIR.iterdir()):
                GATES_DIR.rmdir()
                _fsync_dir(STATE_DIR)
        except OSError:
            pass
        return {"path": str(archive_path), "sha256": archive_sha}

    def _restore_container_original(self, control: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        info = _inspect_coolify_exact()
        restarted = False
        if info["restart_policy"] not in ("no", ORIGINAL_COOLIFY_RESTART_POLICY):
            raise AdapterError(f"unexpected Coolify restart policy: {info['restart_policy']!r}")
        if info["status"] in ("exited", "stopped") or info["running"] is False:
            if info["paused"] is not False or info["restarting"] is not False:
                raise AdapterError("Coolify container in ambiguous paused/restarting state")
            if info["restart_policy"] != "no":
                raise AdapterError("Coolify stopped container restart policy is not suppressed; refusing ambiguous start")
            _docker_start_coolify()
            info = _wait_coolify_healthy(timeout_seconds=90)
            restarted = True
        elif info["status"] == "running" and info["running"] is True:
            if info["paused"] is not False or info["restarting"] is not False or info["health"] != "healthy":
                raise AdapterError("Coolify running container is not healthy/stable; refusing ambiguous restore")
        else:
            raise AdapterError(f"unexpected Coolify container state: {info['status']!r}")
        if info["running"] is not True or info["status"] != "running":
            raise AdapterError("Coolify container did not reach running state")
        if info["restart_policy"] == "no":
            _docker_set_restart_policy(ORIGINAL_COOLIFY_RESTART_POLICY)
        info = _inspect_coolify_exact()
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["health"] != "healthy"
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
        ):
            raise AdapterError("Coolify container failed post-restore health/restart-policy verification")
        return info, restarted

    def _restore_gate_entry(self, entry: dict[str, Any]) -> str:
        path = entry.get("original_path")
        if path not in EXPECTED_GATES:
            raise AdapterError("control gate path not pinned")
        original = Path(str(path))
        _validate_fixed_path(original)
        backup = _backup_path_for(str(path))
        spec = EXPECTED_GATES[str(path)]
        if os.path.lexists(original):
            if original.is_symlink() or not original.is_file():
                raise AdapterError(f"conflicting non-regular original gate path: {original}")
            try:
                _raw, sha, st = _read_verified_fixed_file_bytes(
                    original,
                    label=f"original gate during restore {path}",
                    max_bytes=max(int(spec["size"]) + 1, 1),
                )
            except AdapterError as exc:
                raise AdapterError(
                    f"original gate exists with unexpected content/metadata: {original}: {exc}"
                ) from exc
            if (
                sha != spec["sha256"]
                or getattr(st, "st_size", None) != spec["size"]
                or getattr(st, "st_uid", None) != spec["uid"]
                or getattr(st, "st_gid", None) != spec["gid"]
                or (getattr(st, "st_mode", 0) & 0o777) != spec["mode"]
                or getattr(st, "st_mtime_ns", None) != spec["mtime_ns"]
            ):
                raise AdapterError(f"original gate exists with unexpected content/metadata: {original}")
            if backup.exists() or backup.is_symlink():
                raise AdapterError(f"both original gate and backup exist (ambiguous): {original}")
            return "already_restored"
        if not backup.exists() or backup.is_symlink() or not backup.is_file():
            raise AdapterError(f"gate backup missing for restore: {backup}")
        try:
            _raw, backup_sha, _backup_st = _read_verified_fixed_file_bytes(
                backup,
                label=f"gate backup before restore {path}",
                max_bytes=max(int(spec["size"]) + 1, 1),
            )
        except AdapterError as exc:
            raise AdapterError(f"gate backup unsafe/invalid before restore: {backup}: {exc}") from exc
        if backup_sha != spec["sha256"]:
            raise AdapterError(f"gate backup hash mismatch before restore: {backup}")
        try:
            os.chown(backup, spec["uid"], spec["gid"])
            os.chmod(backup, spec["mode"])
            atime_ns = entry.get("atime_ns")
            if not isinstance(atime_ns, int) or atime_ns <= 0:
                atime_ns = spec["mtime_ns"]
            os.utime(backup, ns=(atime_ns, spec["mtime_ns"]))
            os.replace(backup, original)
            _fsync_dir(Path("/etc/cron.d"))
        except OSError as exc:
            raise AdapterError(f"failed to restore gate {original}: {exc}") from exc
        _verify_gate_original_file(str(path))
        return "restored"

    def _regate_gate_entry(self, path: str) -> None:
        entry = _verify_gate_original_file(path)
        backup = _backup_path_for(path)
        if backup.exists() or backup.is_symlink():
            return
        try:
            os.rename(Path(path), backup)
            os.chown(backup, 0, 0)
            os.chmod(backup, 0o600)
            _fsync_dir(GATES_DIR)
            _fsync_dir(Path("/etc/cron.d"))
        except OSError as exc:
            raise AdapterError(f"failed to re-gate {path} during failure handling: {exc}") from exc
        try:
            _raw, backup_sha, backup_st = _read_verified_fixed_file_bytes(
                backup,
                label=f"re-gated gate backup {path}",
                max_bytes=max(int(EXPECTED_GATES[path]["size"]) + 1, 1),
            )
        except AdapterError as exc:
            raise AdapterError(f"re-gate verification failed for {path}: {exc}") from exc
        if (
            os.path.lexists(path)
            or backup_sha != entry["sha256"]
            or (getattr(backup_st, "st_mode", 0) & 0o777) != 0o600
        ):
            raise AdapterError(f"re-gate verification failed for {path}")

    def _verify_original_released_state(
        self,
        *,
        context: dict[str, Any] | None = None,
        descriptor: dict[str, Any] | None = None,
    ) -> None:
        if descriptor is not None:
            _manifest_failure_closed_check(expected_sha256=descriptor["manifest_sha256"])
        else:
            _manifest_failure_closed_check()
        _verify_all_gates_original()
        info = _inspect_coolify_exact()
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["health"] != "healthy"
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
        ):
            raise AdapterError("Coolify not in original running/restart-policy state without control metadata")
        if descriptor is not None:
            fleet = _snapshot_fleet_raw()
            supporting = _snapshot_supporting_controls()
            _validate_target_protected_invariants(descriptor, fleet, supporting)
            _validate_target_expected_transition(descriptor, fleet, allow_baseline=True)
            _protected_images_actual(context or {})
        else:
            _snapshot_fleet()
            _snapshot_supporting_controls()

    def _restore_control_plane_and_gates(self, context: dict[str, Any], *, action: str) -> dict[str, Any]:
        _context_target(context)
        descriptor = _context_descriptor(context)
        control = _load_control_metadata_optional()
        if control is None:
            # Idempotent path after a crash before any control metadata was written:
            # only accept if original state is fully intact.
            self._verify_original_released_state(context=context, descriptor=descriptor)
            return {
                "already_released": True,
                "coolify_container_restarted": False,
                "restart_policy_restored": ORIGINAL_COOLIFY_RESTART_POLICY,
                "control_archive": None,
                "transition_mode": "no_active_control",
            }
        _validate_control_identity(control, context)
        restored_now: list[str] = []
        try:
            transition_mode = "legacy_unchanged"
            if descriptor is not None:
                # Verify protected invariants and expected frontend/backend transition
                # BEFORE restoring Coolify/gates. Baseline is allowed only for recovery
                # before any restore transition occurred; target match is required for
                # changed containers.
                fleet_pre = _snapshot_fleet_raw()
                supporting_pre = _snapshot_supporting_controls()
                protected_pre = _validate_target_protected_invariants(
                    descriptor, fleet_pre, supporting_pre
                )
                transition_mode = _validate_target_expected_transition(
                    descriptor, fleet_pre, allow_baseline=True
                )
                if (
                    control.get("protected_invariants_before") is not None
                    and protected_pre
                    != {
                        "mysql": copy.deepcopy(control["protected_invariants_before"]["mysql"]),
                        "redis": copy.deepcopy(control["protected_invariants_before"]["redis"]),
                    }
                ):
                    raise AdapterError("protected service baseline differs from control metadata baseline")
            # Restore exact Coolify control plane first while cron gates remain active.
            info, restarted = self._restore_container_original(control)
            # Restore supporting/app fleet expected baseline equality before re-enabling gates.
            if descriptor is not None:
                fleet_now = _snapshot_fleet_raw()
                supporting_now = _snapshot_supporting_controls()
                _validate_target_protected_invariants(descriptor, fleet_now, supporting_now)
                if control.get("supporting_before") is not None and supporting_now != control.get("supporting_before"):
                    raise AdapterError("supporting control-plane containers changed since acquisition baseline")
            else:
                fleet_now = _snapshot_fleet()
                supporting_now = _snapshot_supporting_controls()
                if control.get("fleet_before") is not None and fleet_now != control.get("fleet_before"):
                    raise AdapterError("CourtZon application fleet changed since acquisition baseline")
                if control.get("supporting_before") is not None and supporting_now != control.get("supporting_before"):
                    raise AdapterError("supporting control-plane containers changed since acquisition baseline")
            # Restore all three gates to exact original content/metadata.
            restored_paths: list[str] = []
            for entry in control.get("gates") or []:
                if not isinstance(entry, dict):
                    raise AdapterError("control gate entry invalid during restore")
                self._restore_gate_entry(entry)
                restored_paths.append(str(entry.get("original_path")))
                restored_now.append(str(entry.get("original_path")))
            if set(restored_paths) != set(EXPECTED_GATE_PATHS):
                raise AdapterError("not all expected gates were restored")
            _verify_all_gates_original()
            unexpected_cron = _scan_cron_cleanup_matches(allow_original_expected=True)
            if unexpected_cron:
                raise AdapterError(f"unexpected cleanup cron actor remains after restore: {unexpected_cron[:4]}")
            if _scan_systemd_cleanup_units():
                raise AdapterError("unexpected cleanup systemd unit remains after restore")
            final_meta = copy.deepcopy(control)
            final_meta["phase"] = "compensated" if action == "compensate" else "released"
            final_meta["restored_at"] = _fmt_seconds()
            final_meta["coolify_final"] = info
            final_meta["gates_final"] = [
                {
                    "path": path,
                    "restored": True,
                    "sha256": EXPECTED_GATES[path]["sha256"],
                }
                for path in EXPECTED_GATE_PATHS
            ]
            archive = self._archive_and_clear_control(final_meta)
            return {
                "already_released": False,
                "coolify_container_restarted": restarted,
                "restart_policy_restored": ORIGINAL_COOLIFY_RESTART_POLICY,
                "control_archive": archive,
                "container_state": info,
                "transition_mode": transition_mode,
            }
        except Exception:
            # If any gate was restored before a failure, re-gate it so cleanup admission
            # remains blocked in RECOVERY_REQUIRED state.
            for path in reversed(restored_now):
                try:
                    original = Path(path)
                    backup = _backup_path_for(path)
                    if original.exists() and not backup.exists():
                        self._regate_gate_entry(path)
                except Exception:
                    pass
            if CONTROL_PATH.exists():
                try:
                    failed_meta = _read_json_file(CONTROL_PATH, label="control metadata")
                    failed_meta["phase"] = "restore_failed_recovery_required"
                    failed_meta["last_restore_failure_at"] = _fmt_seconds()
                    failed_meta["action"] = action
                    _atomic_write_json(CONTROL_PATH, failed_meta, mode=0o600)
                except Exception:
                    pass
            raise


# ---------------------------------------------------------------------------
# Gate 3E Phase 2 remediation (F-P2-04): bounded verifier verification boundary.
#
# The verifier uses its own target-descriptor binding checks, own Docker
# snapshot parsers, own protected-invariant/transition validators and, in
# Production, a separately compiled verified rollback library module instance.
# This is repository-level logical separation / independent re-query code path.
# It is NOT process-level separation, NOT an independently implemented host
# agent, and NOT an independent trust root or external attestation: both
# classes still live in this module, share the same host/root/Docker daemon and
# the same helper library source bytes. Tests and reports must not overclaim.
# ---------------------------------------------------------------------------

_VERIFIER_INSPECT_FORMAT = (
    "{{.Id}}|{{.Name}}|{{.Config.Image}}|{{.Image}}|{{.State.Status}}|"
    "{{.State.Running}}|{{.State.Paused}}|{{.State.Restarting}}|"
    "{{.HostConfig.RestartPolicy.Name}}|{{.RestartCount}}|{{.State.StartedAt}}|"
    "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"
)


def _verifier_inspect_container(container_id: str, *, fixed_ids: set[str] | None = None) -> dict[str, Any]:
    if fixed_ids is not None and container_id not in fixed_ids:
        raise AdapterError(f"verifier container id not allowlisted: {container_id}")
    if not isinstance(container_id, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,120}", container_id):
        raise AdapterError("verifier invalid container id")
    proc = _docker(["inspect", "--format", _VERIFIER_INSPECT_FORMAT, container_id], timeout=20)
    parts = proc.stdout.strip().split("|")
    if len(parts) != 12:
        raise AdapterError(f"verifier unexpected docker inspect output for {container_id}")
    (cid, name, config_image, image_id, status, running, paused, restarting,
     restart_policy, restart_count, started_at, health) = parts
    return {
        "container_id": cid,
        "name": name.lstrip("/"),
        "config_image": config_image,
        "image_id": image_id,
        "status": status,
        "running": running.strip().lower() == "true",
        "paused": paused.strip().lower() == "true",
        "restarting": restarting.strip().lower() == "true",
        "restart_policy": restart_policy,
        "restart_count": int(restart_count) if restart_count.strip().isdigit() else -1,
        "started_at": started_at,
        "health": health.strip(),
    }


def _verifier_inspect_coolify_exact() -> dict[str, Any]:
    info = _verifier_inspect_container(
        EXPECTED_COOLIFY_CONTAINER_ID,
        fixed_ids={EXPECTED_COOLIFY_CONTAINER_ID},
    )
    if info["name"] != EXPECTED_COOLIFY_CONTAINER_NAME:
        raise AdapterError("verifier Coolify container name mismatch")
    if info["config_image"] != EXPECTED_COOLIFY_IMAGE_REF:
        raise AdapterError("verifier Coolify container image ref mismatch")
    if info["image_id"] != EXPECTED_COOLIFY_IMAGE_ID:
        raise AdapterError("verifier Coolify container image ID mismatch")
    return info


def _verifier_project_inventory_exact() -> dict[str, dict[str, str]]:
    proc = _docker(
        [
            "ps", "-a", "--no-trunc",
            "--filter", f"label=com.docker.compose.project={PROJECT}",
            "--format", "{{.ID}}|{{.Label \"com.docker.compose.service\"}}|{{.Names}}",
        ],
        timeout=20,
    )
    rows: dict[str, dict[str, str]] = {}
    for raw_line in proc.stdout.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split("|")
        if len(parts) != 3:
            raise AdapterError("verifier invalid project container inventory row")
        cid, service, name = (item.strip() for item in parts)
        if not re.fullmatch(r"[0-9a-f]{12,64}", cid):
            raise AdapterError(f"verifier invalid project container id: {cid!r}")
        if service not in EXPECTED_APP_SERVICES:
            raise AdapterError(f"verifier unexpected additional project container/service: {service!r}")
        if service in rows:
            raise AdapterError(f"verifier duplicate project container for service {service!r}")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,120}", name):
            raise AdapterError(f"verifier invalid project container name: {name!r}")
        rows[service] = {"container_id": cid, "name": name}
    if set(rows.keys()) != set(EXPECTED_APP_SERVICES):
        raise AdapterError(
            f"verifier project container inventory incomplete/unexpected: observed={sorted(rows.keys())}"
        )
    return rows


def _verifier_snapshot_fleet_raw() -> dict[str, Any]:
    inventory = _verifier_project_inventory_exact()
    fleet: dict[str, Any] = {}
    for service in EXPECTED_APP_SERVICES:
        expected_row = inventory[service]
        info = _verifier_inspect_container(expected_row["container_id"])
        if info["container_id"] != expected_row["container_id"]:
            raise AdapterError(f"verifier container identity mismatch for project service {service}")
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["health"] != "healthy"
        ):
            raise AdapterError(f"verifier CourtZon application/service {service} unhealthy/ambiguous")
        fleet[service] = {
            "container_id": info["container_id"],
            "name": info["name"],
            "config_image": info["config_image"],
            "image_id": info["image_id"],
            "status": info["status"],
            "running": info["running"],
            "paused": info["paused"],
            "restarting": info["restarting"],
            "health": info["health"],
            "restart_policy": info["restart_policy"],
            "restart_count": info["restart_count"],
            "started_at": info["started_at"],
        }
    return fleet


def _verifier_protected_network_volume(container_id: str) -> dict[str, str]:
    proc = _docker(
        ["inspect", "--format", "{{.HostConfig.NetworkMode}}|{{json .Mounts}}", container_id],
        timeout=20,
    )
    raw = proc.stdout.strip()
    if "|" not in raw:
        raise AdapterError("verifier invalid protected container network/volume inspect output")
    network_mode, mounts_json = raw.split("|", 1)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:@-]{0,254}", network_mode):
        raise AdapterError("verifier invalid protected container network mode")
    if not mounts_json.strip():
        raise AdapterError("verifier protected container mounts output missing")
    return {
        "network_mode": network_mode,
        "mounts_sha256": hashlib.sha256(mounts_json.encode("utf-8")).hexdigest(),
    }


def _verifier_snapshot_supporting() -> dict[str, Any]:
    result: dict[str, Any] = {}
    for name in SUPPORTING_CONTAINERS:
        info = _verifier_inspect_container(name)
        if info["name"] != name:
            raise AdapterError(f"verifier supporting control-plane name mismatch: {name}")
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["health"] != "healthy"
        ):
            raise AdapterError(f"verifier supporting control-plane container unhealthy: {name}")
        result[name] = {
            "container_id": info["container_id"],
            "name": name,
            "config_image": info["config_image"],
            "image_id": info["image_id"],
            "status": info["status"],
            "running": info["running"],
            "health": info["health"],
            "restart_policy": info["restart_policy"],
            "restart_count": info["restart_count"],
            "started_at": info["started_at"],
        }
    return result


def _verifier_validate_protected_invariants(
    descriptor: dict[str, Any], fleet: dict[str, Any], supporting: dict[str, Any]
) -> dict[str, Any]:
    invariants = descriptor["protected_fleet_invariants"]
    actual: dict[str, Any] = {}
    for service in PROTECTED_SERVICE_NAMES:
        item = copy.deepcopy(fleet[service])
        item["network_volume"] = _verifier_protected_network_volume(fleet[service]["container_id"])
        actual[service] = item
        if item != invariants[service]:
            raise AdapterError(
                f"verifier protected service {service} container/network/volume invariant changed"
            )
    if supporting != invariants["supporting_controls"]:
        raise AdapterError("verifier supporting control-plane container invariant changed")
    return {"mysql": copy.deepcopy(actual["mysql"]), "redis": copy.deepcopy(actual["redis"])}


def _verifier_validate_application_baseline(
    descriptor: dict[str, Any], fleet: dict[str, Any]
) -> None:
    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
    for svc in ("frontend", "backend"):
        if fleet[svc] != baseline[svc]:
            raise AdapterError(
                f"verifier application baseline container invariant changed unexpectedly for {svc}"
            )


def _verifier_validate_expected_transition(
    descriptor: dict[str, Any], fleet: dict[str, Any], *, allow_baseline: bool = False
) -> str:
    transition = descriptor["selected_target"]["expected_transition"]
    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
    baseline_match = all(fleet[svc] == baseline[svc] for svc in ("frontend", "backend"))
    target_match = True
    for svc in ("frontend", "backend"):
        item = transition[svc]
        actual = fleet[svc]
        if (
            actual.get("running") is not True
            or actual.get("status") != "running"
            or actual.get("paused") is not False
            or actual.get("restarting") is not False
            or actual.get("health") != "healthy"
            or actual.get("image_id") != item["to_image_id"]
            or actual.get("config_image") != item["to_config_image"]
            or actual.get("container_id") == item["from_container_id"]
        ):
            target_match = False
            break
    if target_match:
        return "expected_transition"
    if allow_baseline and baseline_match:
        return "baseline"
    raise AdapterError(
        "verifier frontend/backend container fleet matches neither sealed baseline nor sealed expected target transition"
    )


def _verifier_validate_coolify_identity(descriptor: dict[str, Any], info: dict[str, Any]) -> None:
    expected = descriptor["protected_fleet_invariants"]["coolify_control_plane"]
    for key in ("container_id", "name", "config_image", "image_id"):
        if info.get(key) != expected.get(key):
            raise AdapterError(
                f"verifier Coolify control-plane identity mismatch for {key}: {info.get(key)!r} != {expected.get(key)!r}"
            )


def _verifier_validate_control_identity(
    meta: dict[str, Any], context: dict[str, Any], target: dict[str, Any]
) -> None:
    acq, owner, host, _ = _context_identity(context)
    if meta.get("schema_version") != 1:
        raise AdapterError("verifier control metadata schema version mismatch")
    if meta.get("acquisition_id") != acq or meta.get("owner") != owner:
        raise AdapterError("verifier control metadata acquisition/owner mismatch")
    if meta.get("host_identity") != host:
        raise AdapterError("verifier control metadata host identity mismatch")
    if meta.get("target") != target:
        raise AdapterError("verifier control metadata target mismatch")


def _verifier_descriptor_context(context: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(context, dict) or not isinstance(context.get("target_descriptor"), dict):
        raise AdapterError("verifier sealed target descriptor required for target-aware context")
    if context.get("target_aware_contract_version") != TARGET_CONTRACT_VERSION:
        raise AdapterError("verifier target-aware contract version marker mismatch")
    rollback = _verifier_rollback()
    validator = getattr(rollback, "validate_sealed_target_descriptor", None)
    if not callable(validator):
        raise AdapterError("verifier rollback library lacks target-aware descriptor validator")
    try:
        descriptor = validator(context.get("target_descriptor"))
    except Exception as exc:
        raise AdapterError(f"verifier sealed target descriptor invalid: {exc}") from exc
    identity = _validate_expected_gate_set_constants(rollback_module=rollback)
    if descriptor.get("cleanup_gate_set") != identity:
        raise AdapterError("verifier descriptor cleanup_gate_set differs from fixed expected gate-set identity")
    selected = descriptor["selected_target"]
    if (
        descriptor.get("project") != context.get("project")
        or descriptor.get("manifest_sha256") != context.get("manifest_sha256")
        or selected.get("role") != context.get("role")
        or selected.get("deployment_id") != context.get("deployment_id")
        or selected.get("commit") != context.get("commit")
        or selected.get("protected_images") != context.get("protected_images")
        or list(context.get("expected_host_gates") or []) != identity["paths"]
    ):
        raise AdapterError("verifier sealed target descriptor does not match quiescence context fields")
    quiescence_ctx = context.get("quiescence")
    if not isinstance(quiescence_ctx, dict):
        raise AdapterError("verifier target-aware context missing quiescence acquisition/host binding")
    acq = quiescence_ctx.get("acquisition_id")
    if not isinstance(acq, str) or not SAFE_ACQ_RE.match(acq):
        raise AdapterError("verifier target-aware context invalid acquisition identity")
    if descriptor.get("acquisition_id") != acq:
        raise AdapterError("verifier descriptor acquisition_id differs from context acquisition identity")
    context_host = quiescence_ctx.get("host_identity")
    if not isinstance(context_host, dict) or context_host != descriptor.get("host_identity"):
        raise AdapterError("verifier descriptor host identity differs from context host identity")
    current_host = _read_host_identity()
    if current_host != descriptor.get("host_identity"):
        raise AdapterError("verifier current host identity differs from sealed target descriptor host identity")
    manifest_info = _load_target_manifest_trusted(expected_sha256=descriptor["manifest_sha256"])
    manifest = manifest_info["manifest"]
    target_entry = _manifest_role_entry(manifest, selected["role"])
    target_services = _validate_manifest_target_entry(
        target_entry, selected["role"], selected["deployment_id"], selected["commit"]
    )
    expected_sources = {
        svc: {"source_ref": target_services[svc]["source_ref"], "image_id": target_services[svc]["image_id"]}
        for svc in ("frontend", "backend")
    }
    expected_protected = {
        svc: {"ref": target_services[svc]["retained_ref"], "image_id": target_services[svc]["image_id"]}
        for svc in ("frontend", "backend")
    }
    if selected["source_images"] != expected_sources or selected["protected_images"] != expected_protected:
        raise AdapterError("verifier sealed target descriptor target images differ from fixed manifest target")
    current_entry = _manifest_role_entry(manifest, "current")
    current_services = _validate_manifest_target_entry(
        current_entry, "current", current_entry.get("deployment_id"), current_entry.get("commit")
    )
    baseline = descriptor["protected_fleet_invariants"]["application_baseline"]
    for svc in ("frontend", "backend"):
        if (
            baseline[svc]["config_image"] != current_services[svc]["source_ref"]
            or baseline[svc]["image_id"] != current_services[svc]["image_id"]
        ):
            raise AdapterError("verifier sealed target descriptor baseline differs from current manifest target")
    return descriptor


def _verifier_context_target(context: dict[str, Any]) -> dict[str, Any]:
    return _verifier_descriptor_context(context)


def _verifier_context_descriptor(context: dict[str, Any]) -> dict[str, Any]:
    return _verifier_descriptor_context(context)


def _verifier_manifest_failure_closed_check(expected_sha256: str | None = None) -> None:
    if expected_sha256 is not None:
        _load_target_manifest_trusted(expected_sha256=expected_sha256)
    else:
        _load_manifest_current_target(require_expected_hash=True)


def _verifier_protected_images_actual(
    context: dict[str, Any], target: dict[str, Any]
) -> dict[str, dict[str, str]]:
    target_protected = _target_protected_images(target)
    protected: dict[str, dict[str, str]] = {}
    rollback = _verifier_rollback()
    for svc in ("frontend", "backend"):
        expected = target_protected[svc]
        ref = expected["ref"]
        expected_id = expected["image_id"]
        try:
            rollback.validate_runtime_image_ref(ref)
        except Exception as exc:
            raise AdapterError(f"verifier unsafe protected image reference: {exc}") from exc
        proc = _docker(["image", "inspect", "--format", "{{.Id}}", ref], timeout=20)
        actual_id = proc.stdout.strip()
        if actual_id != expected_id:
            raise AdapterError(
                f"verifier protected image reference {ref} resolves to {actual_id}, expected {expected_id}"
            )
        protected[svc] = {
            "ref": ref,
            "image_id": expected_id,
            "observed_image_id": actual_id,
        }
    return protected


class ProductionIndependentQuiescenceVerifier:
    """Bounded verifier with separate code paths and verifier identity.

    Re-queries Docker/host/filesystem/events directly and validates structured
    evidence; does not trust control-plane booleans or supplied success flags.
    Independence is repository-level logical separation only (same module,
    process, host and helper byte source); see F-P2-04 trust statement.
    """

    def ensure_available(self) -> None:
        _require_root()
        _verifier_rollback()
        ident = _read_host_identity()
        if ident["hostname"] != EXPECTED_HOSTNAME or ident["machine_id"] != EXPECTED_MACHINE_ID:
            raise AdapterError("verifier host identity mismatch")
        if not _docker_cli_available():
            raise AdapterError("verifier Docker CLI missing")

    def _verify_context_host(self, context: dict[str, Any]) -> tuple[str, dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
        target = _verifier_context_target(context)
        acq, owner, expected_host, q = _context_identity(context)
        current_host = _read_host_identity()
        if current_host != expected_host:
            raise AdapterError("current host identity differs from acquisition host identity; fail closed")
        return acq, owner, expected_host, q, target

    def _independent_quiescence_checks(self, context: dict[str, Any]) -> dict[str, Any]:
        acq, owner, host, _q, target = self._verify_context_host(context)
        descriptor = _verifier_context_descriptor(context)
        if descriptor is not None:
            _verifier_manifest_failure_closed_check(expected_sha256=descriptor["manifest_sha256"])
        else:
            _verifier_manifest_failure_closed_check()
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing for independent verification")
        _verifier_validate_control_identity(control, context, target)
        info = _verifier_inspect_coolify_exact()
        if (
            info["status"] not in ("exited", "stopped")
            or info["running"] is not False
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["restart_policy"] != "no"
        ):
            raise AdapterError("independent container verification failed: Coolify not stopped/restart-suppressed")
        if descriptor is not None:
            _verifier_validate_coolify_identity(descriptor, info)
        other = _docker(["ps", "--format", "{{.Names}}|{{.Image}}"], timeout=20)
        for line in other.stdout.splitlines():
            name, _, image = line.partition("|")
            if name.strip() == EXPECTED_COOLIFY_CONTAINER_NAME or image.strip() == EXPECTED_COOLIFY_IMAGE_REF:
                raise AdapterError("unexpected Coolify control-plane container running")
        if _scan_host_processes(
            re.compile(r"php artisan (?:horizon|schedule:work|queue:work|reverb:start)|/terminal/terminal-server\.js", re.I)
        ):
            raise AdapterError("Coolify control-plane processes still running")
        _verify_gates_gated(control)
        if _scan_cron_cleanup_matches(allow_original_expected=False):
            raise AdapterError("unexpected cleanup cron actor active during independent verification")
        if _scan_systemd_cleanup_units():
            raise AdapterError("unexpected cleanup systemd unit active during independent verification")
        baseline = control.get("baseline") or {}
        base_inv = baseline.get("inventory") or {}
        baseline_hash = base_inv.get("inventory_hash")
        if not isinstance(baseline_hash, str) or not re.fullmatch(r"[0-9a-f]{64}", baseline_hash):
            raise AdapterError("baseline inventory hash missing")
        if _host_cleanup_processes():
            raise AdapterError("cleanup process running during independent verification")
        if _host_upgrade_processes():
            raise AdapterError("upgrade/system prune process running during independent verification")
        current_inv = _docker_inventory_snapshot()
        if current_inv["inventory_hash"] != baseline_hash:
            raise AdapterError("Docker inventory changed during independent verification")
        since = _parse_control_time(control.get("events_since"), "events_since")
        events = _docker_cleanup_events(since, _fmt_seconds())
        if events:
            raise AdapterError(f"cleanup Docker daemon events observed during independent verification: {events[:4]}")
        # Independent short quiet recheck.
        time.sleep(1.0)
        if _host_cleanup_processes():
            raise AdapterError("cleanup process appeared during independent quiet check")
        current_after = _docker_inventory_snapshot()
        if current_after["inventory_hash"] != baseline_hash:
            raise AdapterError("Docker inventory unstable during independent verification")
        if _docker_cleanup_events(since, _fmt_seconds()):
            raise AdapterError("cleanup Docker daemon event appeared during independent verification")
        if descriptor is not None:
            fleet_now = _verifier_snapshot_fleet_raw()
            supporting_now = _verifier_snapshot_supporting()
            protected_invariants_now = _verifier_validate_protected_invariants(
                descriptor, fleet_now, supporting_now
            )
            _verifier_validate_application_baseline(descriptor, fleet_now)
        else:
            fleet_now = _snapshot_fleet()
            supporting_now = _verifier_snapshot_supporting()
            protected_invariants_now = None
        if baseline.get("fleet") is not None and fleet_now != baseline.get("fleet"):
            raise AdapterError("CourtZon application fleet changed during independent verification")
        if baseline.get("supporting") is not None and supporting_now != baseline.get("supporting"):
            raise AdapterError("supporting control containers changed during independent verification")
        protected_now = _verifier_protected_images_actual(context, target)
        if baseline.get("protected_images") is not None and protected_now != baseline.get("protected_images"):
            raise AdapterError("protected image references changed during independent verification")
        if descriptor is not None and control.get("protected_invariants_before") is not None:
            if protected_invariants_now != {
                "mysql": control["protected_invariants_before"]["mysql"],
                "redis": control["protected_invariants_before"]["redis"],
            }:
                raise AdapterError("protected service invariants differ from control baseline")
        drain = control.get("drain")
        if not isinstance(drain, dict) or drain.get("drained") is not True or drain.get("pending") != [] or drain.get("timeout_occurred") is not False:
            raise AdapterError("drain evidence missing/incomplete during independent verification")
        return {
            "acquisition_id": acq,
            "owner": owner,
            "host": host,
            "target": target,
            "descriptor": descriptor,
            "control": control,
            "container": info,
            "inventory": current_after,
            "fleet": fleet_now,
            "supporting": supporting_now,
            "protected_images": protected_now,
            "protected_invariants": protected_invariants_now,
            "drain": drain,
        }

    def verify_quiescence(self, context: dict[str, Any], observations: dict[str, Any]) -> dict[str, Any]:
        checks = self._independent_quiescence_checks(context)
        rollback = _verifier_rollback()
        control = checks["control"]
        info = checks["container"]
        baseline = control["baseline"]
        now = _fmt_seconds()
        gates = [
            {
                "path": path,
                "gate_type": "moved_out_of_cron_d",
                "active": True,
                "sha256": EXPECTED_GATES[path]["sha256"],
            }
            for path in EXPECTED_GATE_PATHS
        ]
        drain = checks["drain"]
        docker_ops = control.get("docker_ops")
        if not isinstance(docker_ops, dict):
            raise AdapterError("Docker operations completion record missing")
        payload = {
            "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
            "evidence_type": "court_quiescence_verification",
            "acquisition_id": checks["acquisition_id"],
            "target": checks["target"],
            "host_identity": copy.deepcopy(checks["host"]),
            "owner": copy.deepcopy(checks["owner"]),
            "verifier": {
                "identity": "independent-verifier:courtzon-host-quiescence-verifier",
                "independent": True,
                "method": "independent-docker-process-gate-event-inventory-reverification",
                "source": "separate_verifier",
            },
            "verified_at": now,
            "result": "VERIFIED",
            "coolify_containers": {
                "inventory_complete": True,
                "all_stopped": True,
                "any_restarting": False,
                "missing": [],
                "unexpected": [],
                "expected": [
                    {
                        "id": EXPECTED_COOLIFY_CONTAINER_ID,
                        "name": EXPECTED_COOLIFY_CONTAINER_NAME,
                        "image_ref": EXPECTED_COOLIFY_IMAGE_REF,
                        "image_id": EXPECTED_COOLIFY_IMAGE_ID,
                    }
                ],
                "observed": [
                    {
                        "id": info["container_id"],
                        "name": info["name"],
                        "image_ref": info["config_image"],
                        "image_id": info["image_id"],
                        "status": info["status"],
                        "running": False,
                        "paused": False,
                        "restarting": False,
                        "restart_policy": "no",
                        "restart_suppressed": True,
                        "restart_suppression_evidence": "restart-policy-set-no-and-systemd-cron-watchdog-inventory-clean",
                    }
                ],
            },
            "restart_suppression": {
                "verified": True,
                "automatic_restart_blocked": True,
                "external_watchdog_absent": True,
                "evidence": "restart-policy-no-and-no-custom-systemd-cron-restarter",
                "policies": {EXPECTED_COOLIFY_CONTAINER_ID: "no"},
            },
            "cleanup_processes": {
                "inventory_complete": True,
                "running": [],
                "unaccounted": [],
                "expected_absent": True,
                "inspected_sources": ["proc", "docker-events", "cron-inventory", "systemd-inventory"],
            },
            "drain": {
                "previously_admitted_cleanup": copy.deepcopy(drain.get("previously_admitted_cleanup") or []),
                "drained": True,
                "pending": [],
                "timeout_occurred": False,
                "completed_at": drain.get("completed_at"),
                "quiet_period_seconds": int(drain.get("quiet_period_seconds") or 0),
                "evidence": copy.deepcopy(drain.get("evidence") or "proc-drain-complete"),
            },
            "host_gates": {
                "inventory_complete": True,
                "gates": gates,
                "unknown_actors": [],
                "old_schema1_rollback_sync": {
                    "path": "/etc/cron.d/courtzon-rollback-sync",
                    "present": True,
                    "gated": True,
                    "treatment": "gated_by_host_gate",
                },
            },
            "docker_operations": {
                "daemon_reachable": True,
                "cleanup_operations_complete": True,
                "in_flight": [],
                "inventory_hash": checks["inventory"]["inventory_hash"],
                "evidence": {
                    "baseline_inventory_hash": baseline["inventory"]["inventory_hash"],
                    "events_since": control.get("events_since"),
                    "quiet_period_seconds": int(docker_ops.get("quiet_period_seconds") or 0),
                    "cleanup_events": [],
                    "method": "independent-docker-events-and-inventory-stability",
                },
            },
            "unaccounted_cleanup_actors": [],
        }
        sealed = rollback._seal_quiescence_evidence(payload)
        rollback.validate_quiescence_evidence(
            sealed,
            expected_host_identity=checks["host"],
            expected_owner=checks["owner"],
            expected_acquisition_id=checks["acquisition_id"],
            expected_context=context,
            now=_now_dt(),
            max_age_seconds=rollback.QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
            future_skew_seconds=rollback.QUIESCENCE_FUTURE_SKEW_SECONDS,
        )
        return sealed

    def verify_post_rollback(
        self,
        context: dict[str, Any],
        *,
        protected_images: dict[str, Any],
        container_states: dict[str, Any],
    ) -> dict[str, Any]:
        acq, owner, host, _q, target = self._verify_context_host(context)
        descriptor = _verifier_context_descriptor(context)
        if descriptor is not None:
            _verifier_manifest_failure_closed_check(expected_sha256=descriptor["manifest_sha256"])
            control = _load_control_metadata_optional()
            if control is None:
                raise AdapterError("control metadata missing during post-operation verification")
            _verifier_validate_control_identity(control, context, target)
            protected_actual = _verifier_protected_images_actual(context, target)
            fleet_now = _verifier_snapshot_fleet_raw()
            supporting_now = _verifier_snapshot_supporting()
            protected_invariants_now = _verifier_validate_protected_invariants(
                descriptor, fleet_now, supporting_now
            )
            if control.get("protected_invariants_before") is not None:
                if (
                    protected_invariants_now["mysql"]
                    != control["protected_invariants_before"]["mysql"]
                    or protected_invariants_now["redis"]
                    != control["protected_invariants_before"]["redis"]
                ):
                    raise AdapterError(
                        "protected service invariants differ from control baseline during post-rollback verification"
                    )
            transition_mode = _verifier_validate_expected_transition(
                descriptor, fleet_now, allow_baseline=False
            )
            if not isinstance(protected_images, dict) or not isinstance(container_states, dict):
                raise AdapterError("post-operation verification inputs missing")
            target_protected = _target_protected_images(target)
            for svc in ("frontend", "backend"):
                expected = target_protected[svc]
                supplied = protected_images.get(svc)
                if not isinstance(supplied, dict):
                    raise AdapterError(f"supplied protected image snapshot missing for {svc}")
                if (
                    supplied.get("ref") != expected["ref"]
                    or supplied.get("image_id") != expected["image_id"]
                    or supplied.get("observed_image_id") != expected["image_id"]
                ):
                    raise AdapterError(f"supplied protected image snapshot mismatch for {svc}")
                supplied_container = container_states.get(svc)
                if not isinstance(supplied_container, dict):
                    raise AdapterError(f"supplied container state missing for {svc}")
                actual_container = fleet_now[svc]
                if (
                    supplied_container.get("running") is not True
                    or supplied_container.get("status") != "running"
                    or supplied_container.get("healthy") is not True
                    or supplied_container.get("image_id") != actual_container["image_id"]
                    or supplied_container.get("config_image") != actual_container["config_image"]
                    or actual_container["image_id"] != expected["image_id"]
                    or actual_container["config_image"] != expected["ref"]
                ):
                    raise AdapterError(f"supplied/actual container state mismatch for {svc}")
            info = _verifier_inspect_coolify_exact()
            if (
                info["status"] != "exited"
                or info["running"] is not False
                or info["restart_policy"] != "no"
            ):
                raise AdapterError("Coolify control-plane no longer in verified HELD stopped state")
            _verifier_validate_coolify_identity(descriptor, info)
            rollback = _verifier_rollback()
            payload = {
                "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
                "evidence_type": "court_post_rollback_verification",
                "acquisition_id": acq,
                "target": descriptor,
                "host_identity": copy.deepcopy(host),
                "owner": copy.deepcopy(owner),
                "verifier": {
                    "identity": "independent-verifier:courtzon-host-quiescence-verifier",
                    "independent": True,
                    "independence_scope": "repository_logical_code_path_same_process_shared_module_and_trust_root",
                    "external_attestation": False,
                    "method": "independent-protected-image-and-expected-fleet-transition-reverification",
                    "source": "separate_verifier",
                },
                "verified_at": _fmt_seconds(),
                "result": "VERIFIED",
                "critical_section_completed": True,
                "protected_images": protected_actual,
                "container_verification": {
                    svc: {
                        "running": True,
                        "status": "running",
                        "healthy": True,
                        "image_id": fleet_now[svc]["image_id"],
                        "config_image": fleet_now[svc]["config_image"],
                    }
                    for svc in ("frontend", "backend")
                },
                "expected_transition_verification": {
                    "contract_version": descriptor["contract_version"],
                    "role": descriptor["selected_target"]["role"],
                    "deployment_id": descriptor["selected_target"]["deployment_id"],
                    "commit": descriptor["selected_target"]["commit"],
                    "transition_mode": transition_mode,
                    "frontend": {
                        "from_container_id": descriptor["selected_target"]["expected_transition"]["frontend"]["from_container_id"],
                        "to_container_id": fleet_now["frontend"]["container_id"],
                        "to_config_image": fleet_now["frontend"]["config_image"],
                        "to_image_id": fleet_now["frontend"]["image_id"],
                    },
                    "backend": {
                        "from_container_id": descriptor["selected_target"]["expected_transition"]["backend"]["from_container_id"],
                        "to_container_id": fleet_now["backend"]["container_id"],
                        "to_config_image": fleet_now["backend"]["config_image"],
                        "to_image_id": fleet_now["backend"]["image_id"],
                    },
                    "protected_service_invariants_verified": True,
                    "supporting_containers_verified": True,
                    "unexpected_containers_absent": True,
                    "manifest_sha256_unchanged": True,
                },
                "stage3_verification": {
                    "manifest_sha256_unchanged": True,
                    "expected_application_fleet_transition": True,
                    "protected_fleet_invariants_unchanged": True,
                    "supporting_control_plane_unchanged": True,
                    "control_plane_still_stopped": True,
                },
            }
            sealed = rollback._seal_quiescence_evidence(payload)
            rollback.validate_post_rollback_evidence(
                sealed,
                expected_host_identity=host,
                expected_owner=owner,
                expected_acquisition_id=acq,
                expected_context=context,
                now=_now_dt(),
                max_age_seconds=rollback.QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
                future_skew_seconds=rollback.QUIESCENCE_FUTURE_SKEW_SECONDS,
            )
            return sealed
        _verifier_manifest_failure_closed_check()
        control = _load_control_metadata_optional()
        if control is None:
            raise AdapterError("control metadata missing during post-operation verification")
        _verifier_validate_control_identity(control, context, target)
        protected_actual = _verifier_protected_images_actual(context, target)
        fleet_now = _snapshot_fleet()
        supporting_now = _verifier_snapshot_supporting()
        if control.get("fleet_before") is not None and fleet_now != control.get("fleet_before"):
            raise AdapterError("application fleet changed before post-operation verification")
        if control.get("supporting_before") is not None and supporting_now != control.get("supporting_before"):
            raise AdapterError("supporting control containers changed before post-operation verification")
        if not isinstance(protected_images, dict) or not isinstance(container_states, dict):
            raise AdapterError("post-operation verification inputs missing")
        target_protected = _target_protected_images(target)
        for svc in ("frontend", "backend"):
            expected = target_protected[svc]
            supplied = protected_images.get(svc)
            if not isinstance(supplied, dict):
                raise AdapterError(f"supplied protected image snapshot missing for {svc}")
            if (
                supplied.get("ref") != expected["ref"]
                or supplied.get("image_id") != expected["image_id"]
                or supplied.get("observed_image_id") != expected["image_id"]
            ):
                raise AdapterError(f"supplied protected image snapshot mismatch for {svc}")
            supplied_container = container_states.get(svc)
            if not isinstance(supplied_container, dict):
                raise AdapterError(f"supplied container state missing for {svc}")
            actual_container = fleet_now[svc]
            if (
                supplied_container.get("running") is not True
                or supplied_container.get("status") != "running"
                or supplied_container.get("healthy") is not True
                or supplied_container.get("image_id") != actual_container["image_id"]
                or supplied_container.get("config_image") != actual_container["config_image"]
                or actual_container["image_id"] != expected["image_id"]
                or actual_container["config_image"] != expected["ref"]
            ):
                raise AdapterError(f"supplied/actual container state mismatch for {svc}")
        info = _verifier_inspect_coolify_exact()
        if (
            info["status"] != "exited"
            or info["running"] is not False
            or info["restart_policy"] != "no"
        ):
            raise AdapterError("Coolify control-plane no longer in verified HELD stopped state")
        rollback = _verifier_rollback()
        payload = {
            "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
            "evidence_type": "court_post_rollback_verification",
            "acquisition_id": acq,
            "target": target,
            "host_identity": copy.deepcopy(host),
            "owner": copy.deepcopy(owner),
            "verifier": {
                "identity": "independent-verifier:courtzon-host-quiescence-verifier",
                "independent": True,
                "independence_scope": "repository_logical_code_path_same_process_shared_module_and_trust_root",
                "external_attestation": False,
                "method": "independent-protected-image-and-application-fleet-reverification",
                "source": "separate_verifier",
            },
            "verified_at": _fmt_seconds(),
            "result": "VERIFIED",
            "critical_section_completed": True,
            "protected_images": protected_actual,
            "container_verification": {
                svc: {
                    "running": True,
                    "status": "running",
                    "healthy": True,
                    "image_id": fleet_now[svc]["image_id"],
                    "config_image": fleet_now[svc]["config_image"],
                }
                for svc in ("frontend", "backend")
            },
            "stage3_verification": {
                "manifest_sha256_unchanged": True,
                "application_fleet_unchanged": True,
                "supporting_control_plane_unchanged": True,
                "control_plane_still_stopped": True,
            },
        }
        sealed = rollback._seal_quiescence_evidence(payload)
        rollback.validate_post_rollback_evidence(
            sealed,
            expected_host_identity=host,
            expected_owner=owner,
            expected_acquisition_id=acq,
            expected_context=context,
            now=_now_dt(),
            max_age_seconds=rollback.QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
            future_skew_seconds=rollback.QUIESCENCE_FUTURE_SKEW_SECONDS,
        )
        return sealed

    def verify_release_complete(
        self, context: dict[str, Any], release_observations: dict[str, Any]
    ) -> dict[str, Any]:
        acq, owner, host, _q, target = self._verify_context_host(context)
        descriptor = _verifier_context_descriptor(context)
        if descriptor is not None:
            _verifier_manifest_failure_closed_check(expected_sha256=descriptor["manifest_sha256"])
        else:
            _verifier_manifest_failure_closed_check()
        if CONTROL_PATH.exists() or CONTROL_PATH.is_symlink():
            raise AdapterError("active control metadata remains after release")
        if GATES_DIR.exists():
            residual = [p.name for p in GATES_DIR.iterdir()]
            if residual:
                raise AdapterError(f"residual gate control entries remain after release: {residual}")
        _verify_all_gates_original()
        unexpected_cron = _scan_cron_cleanup_matches(allow_original_expected=True)
        if unexpected_cron:
            raise AdapterError(f"unexpected cleanup cron actor remains after release: {unexpected_cron[:4]}")
        if _scan_systemd_cleanup_units():
            raise AdapterError("unexpected cleanup systemd unit remains after release")
        info = _verifier_inspect_coolify_exact()
        if (
            info["status"] != "running"
            or info["running"] is not True
            or info["paused"] is not False
            or info["restarting"] is not False
            or info["health"] != "healthy"
            or info["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
        ):
            raise AdapterError("Coolify release verification failed: not running healthy with original restart policy")
        if descriptor is not None:
            _verifier_validate_coolify_identity(descriptor, info)
        archive_path = _validate_fixed_path(EVIDENCE_DIR / f"stage3-control-{acq}.json")
        archive = _read_json_file(archive_path, label="control archive")
        if archive.get("acquisition_id") != acq or archive.get("phase") not in ("released", "compensated"):
            raise AdapterError("control archive identity/phase invalid during release verification")
        if descriptor is not None:
            fleet_now = _verifier_snapshot_fleet_raw()
            supporting_now = _verifier_snapshot_supporting()
            protected_invariants_now = _verifier_validate_protected_invariants(
                descriptor, fleet_now, supporting_now
            )
            observed_mode = (
                release_observations.get("transition_mode")
                if isinstance(release_observations, dict)
                else None
            )
            if observed_mode not in ("expected_transition", "baseline"):
                raise AdapterError("release verification transition_mode missing/ambiguous")
            transition_mode = _verifier_validate_expected_transition(
                descriptor, fleet_now, allow_baseline=(observed_mode == "baseline")
            )
            if transition_mode != observed_mode:
                raise AdapterError(
                    f"release verification transition mode mismatch: observed={observed_mode!r} actual={transition_mode!r}"
                )
            if archive.get("protected_invariants_before") is not None:
                if (
                    protected_invariants_now["mysql"]
                    != archive["protected_invariants_before"]["mysql"]
                    or protected_invariants_now["redis"]
                    != archive["protected_invariants_before"]["redis"]
                ):
                    raise AdapterError("protected service invariants differ from archived baseline after release")
            protected_now = _verifier_protected_images_actual(context, target)
            rollback = _verifier_rollback()
            payload = {
                "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
                "evidence_type": "court_quiescence_release_verification",
                "acquisition_id": acq,
                "target": descriptor,
                "host_identity": copy.deepcopy(host),
                "owner": copy.deepcopy(owner),
                "verifier": {
                    "identity": "independent-verifier:courtzon-host-quiescence-verifier",
                    "independent": True,
                    "independence_scope": "repository_logical_code_path_same_process_shared_module_and_trust_root",
                    "external_attestation": False,
                    "method": "independent-container-gate-cron-systemd-and-expected-fleet-transition-reverification",
                    "source": "separate_verifier",
                },
                "verified_at": _fmt_seconds(),
                "result": "VERIFIED",
                "release_action_completed": True,
                "gates_released": list(EXPECTED_GATE_PATHS),
                "gates_remaining": [],
                "no_cleanup_admission_control_left": True,
                "expected_fleet_transition_verification": {
                    "contract_version": descriptor["contract_version"],
                    "role": descriptor["selected_target"]["role"],
                    "deployment_id": descriptor["selected_target"]["deployment_id"],
                    "commit": descriptor["selected_target"]["commit"],
                    "transition_mode": transition_mode,
                    "frontend_image_id": fleet_now["frontend"]["image_id"],
                    "frontend_config_image": fleet_now["frontend"]["config_image"],
                    "backend_image_id": fleet_now["backend"]["image_id"],
                    "backend_config_image": fleet_now["backend"]["config_image"],
                    "protected_fleet_invariants_unchanged": True,
                    "supporting_containers_unchanged": True,
                    "unexpected_containers_absent": True,
                    "protected_images_available": sorted(protected_now.keys()),
                },
                "stage3_release_checks": {
                    "control_metadata_absent": True,
                    "gate_backups_absent": True,
                    "gates_exact_original": True,
                    "coolify_running_healthy": True,
                    "restart_policy_original": True,
                    "application_fleet_expected_transition": transition_mode == "expected_transition",
                    "application_fleet_baseline_unchanged": transition_mode == "baseline",
                    "protected_fleet_invariants_unchanged": True,
                },
            }
            sealed = rollback._seal_quiescence_evidence(payload)
            rollback.validate_release_evidence(
                sealed,
                expected_host_identity=host,
                expected_owner=owner,
                expected_acquisition_id=acq,
                expected_context=context,
                now=_now_dt(),
                max_age_seconds=rollback.QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
                future_skew_seconds=rollback.QUIESCENCE_FUTURE_SKEW_SECONDS,
            )
            return sealed
        fleet_now = _snapshot_fleet()
        supporting_now = _verifier_snapshot_supporting()
        if archive.get("baseline"):
            if fleet_now != archive["baseline"].get("fleet"):
                raise AdapterError("application fleet differs from acquisition baseline after release")
            if supporting_now != archive["baseline"].get("supporting"):
                raise AdapterError("supporting control-plane fleet differs from baseline after release")
        protected_now = _verifier_protected_images_actual(context, target)
        if archive.get("baseline") and protected_now != archive["baseline"].get("protected_images"):
            raise AdapterError("protected image references differ from acquisition baseline after release")
        rollback = _verifier_rollback()
        payload = {
            "schema_version": rollback.QUIESCENCE_EVIDENCE_SCHEMA_VERSION,
            "evidence_type": "court_quiescence_release_verification",
            "acquisition_id": acq,
            "target": target,
            "host_identity": copy.deepcopy(host),
            "owner": copy.deepcopy(owner),
            "verifier": {
                "identity": "independent-verifier:courtzon-host-quiescence-verifier",
                "independent": True,
                "independence_scope": "repository_logical_code_path_same_process_shared_module_and_trust_root",
                "external_attestation": False,
                "method": "independent-container-gate-cron-systemd-and-fleet-reverification",
                "source": "separate_verifier",
            },
            "verified_at": _fmt_seconds(),
            "result": "VERIFIED",
            "release_action_completed": True,
            "gates_released": list(EXPECTED_GATE_PATHS),
            "gates_remaining": [],
            "no_cleanup_admission_control_left": True,
            "stage3_release_checks": {
                "control_metadata_absent": True,
                "gate_backups_absent": True,
                "gates_exact_original": True,
                "coolify_running_healthy": True,
                "restart_policy_original": True,
                "application_fleet_unchanged": True,
            },
        }
        sealed = rollback._seal_quiescence_evidence(payload)
        rollback.validate_release_evidence(
            sealed,
            expected_host_identity=host,
            expected_owner=owner,
            expected_acquisition_id=acq,
            expected_context=context,
            now=_now_dt(),
            max_age_seconds=rollback.QUIESCENCE_EVIDENCE_MAX_AGE_SECONDS,
            future_skew_seconds=rollback.QUIESCENCE_FUTURE_SKEW_SECONDS,
        )
        return sealed

def _load_control_metadata_optional() -> dict[str, Any] | None:
    if not CONTROL_PATH.exists() and not CONTROL_PATH.is_symlink():
        return None
    path = _validate_fixed_path(CONTROL_PATH)
    try:
        raw, _digest, fst = _read_verified_fixed_file_bytes(
            path,
            label="active control metadata",
            max_bytes=4 * 1024 * 1024,
        )
    except AdapterError as exc:
        raise AdapterError(f"active control metadata unavailable/invalid: {exc}") from exc
    if (getattr(fst, "st_mode", 0) & 0o777) != 0o600:
        raise AdapterError("active control metadata ownership/mode invalid")
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise AdapterError(f"active control metadata invalid JSON: {exc}") from exc
    if not isinstance(parsed, dict):
        raise AdapterError("active control metadata root is not an object")
    return parsed


def _build_expected_context() -> dict[str, Any]:
    loaded = _load_manifest_current_target(require_expected_hash=True)
    current = loaded["context"]
    return _rollback().make_quiescence_context(
        project=current["project"],
        role=current["role"],
        deployment_id=current["deployment_id"],
        commit=current["commit"],
        manifest_sha256=current["manifest_sha256"],
        protected_images=current["protected_images"],
        expected_host_gates=current["expected_host_gates"],
        target_aware_contract_version=TARGET_CONTRACT_VERSION,
    )


def _context_for_action(context: dict[str, Any], *, owner: dict[str, Any], host: dict[str, Any], acquisition_id: str, action: str) -> dict[str, Any]:
    augmented = copy.deepcopy(context)
    augmented["quiescence"] = {
        "owner": copy.deepcopy(owner),
        "host_identity": copy.deepcopy(host),
        "acquisition_id": acquisition_id,
        "action": action,
    }
    return augmented


def _render_context_for_lease(lease: dict[str, Any], *, action: str) -> dict[str, Any]:
    return _context_for_action(
        lease["context"],
        owner=lease["owner"],
        host=lease["host_identity"],
        acquisition_id=lease["acquisition_id"],
        action=action,
    )


def _stage3_preflight_summary() -> dict[str, Any]:
    _require_root()
    ProductionHostControlAdapter().ensure_available()
    ProductionIndependentQuiescenceVerifier().ensure_available()
    ident = _read_host_identity()
    if ident["hostname"] != EXPECTED_HOSTNAME or ident["machine_id"] != EXPECTED_MACHINE_ID:
        raise AdapterError("host identity mismatch")
    _manifest_failure_closed_check()
    canonical_package = _verify_canonical_package_artifacts()
    package_manifest = canonical_package["manifest"]
    if not STATE_DIR.exists() and not GATES_DIR.exists():
        state_absent = True
    else:
        state_absent = False
    if CONTROL_PATH.exists() or CONTROL_PATH.is_symlink():
        raise AdapterError("active control metadata present; expected clean state")
    if GATES_DIR.exists() and any(GATES_DIR.iterdir()):
        raise AdapterError("gate control directory not empty")
    _verify_all_gates_original()
    unexpected_cron = _scan_cron_cleanup_matches(allow_original_expected=True)
    if unexpected_cron:
        raise AdapterError(f"unexpected cron cleanup actor: {unexpected_cron[:4]}")
    if _scan_systemd_cleanup_units():
        raise AdapterError("unexpected systemd cleanup actor")
    if _host_cleanup_processes() or _host_upgrade_processes():
        raise AdapterError("cleanup/upgrade process active")
    info = _inspect_coolify_exact()
    if (
        info["status"] != "running"
        or info["running"] is not True
        or info["health"] != "healthy"
        or info["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
    ):
        raise AdapterError("Coolify container not in expected healthy original state")
    fleet = _snapshot_fleet()
    supporting = _snapshot_supporting_controls()
    current_target = _load_manifest_current_target(require_expected_hash=True)["target"]
    protected = _protected_images_for_target(current_target)
    inventory = _docker_inventory_snapshot()
    events_ok = True
    past = _fmt_events_time(_now_dt() - _dt.timedelta(seconds=5))
    now = _fmt_seconds()
    _docker_cleanup_events(past, now)
    return {
        "result": "PASS",
        "mode": "read-only-preflight",
        "utc": _fmt_seconds(),
        "host_identity": ident,
        "manifest_sha256": EXPECTED_MANIFEST_SHA256,
        "helper_sha256": package_manifest["artifacts"]["helper"]["sha256"],
        "package_version": package_manifest["package_version"],
        "coolify": info,
        "expected_gates": list(EXPECTED_GATE_PATHS),
        "gates_exact_original": True,
        "application_fleet": fleet,
        "supporting_control_plane": supporting,
        "protected_images": protected,
        "inventory": inventory,
        "state_absent": state_absent,
        "cleanup_processes": [],
        "upgrade_processes": [],
        "events_window_supported": events_ok,
    }


def _stage3_status_summary(rollback) -> dict[str, Any]:
    store = rollback.QuiescenceStateStore(STATE_DIR, lock_timeout=2.0, poll=0.1)
    state = None
    state_error = None
    try:
        state = store.load_state()
    except Exception as exc:
        state_error = f"{type(exc).__name__}: {exc}"
    control = None
    control_error = None
    try:
        control = _load_control_metadata_optional()
    except Exception as exc:
        control_error = f"{type(exc).__name__}: {exc}"
    backups: list[str] = []
    if GATES_DIR.exists():
        try:
            backups = sorted(p.name for p in GATES_DIR.iterdir())
        except OSError:
            pass
    return {
        "command": "status",
        "utc": _fmt_seconds(),
        "state_file": str(store.state_path),
        "state_exists": store.state_path.exists(),
        "state": None
        if state is None
        else {
            "schema_version": state.get("schema_version"),
            "state": state.get("state"),
            "acquisition_id": state.get("acquisition_id"),
            "owner": state.get("owner"),
            "last_verified_at": state.get("last_verified_at"),
            "lease_expires_at": state.get("lease_expires_at"),
            "evidence_digest": state.get("evidence_digest"),
            "evidence_path": state.get("evidence_path"),
            "recovery_reason": state.get("recovery_reason"),
            "failure_reason": state.get("failure_reason"),
            "release": state.get("release"),
            "transition_count": len(state.get("transition_history") or []),
        },
        "state_error": state_error,
        "control_exists": CONTROL_PATH.exists(),
        "control_phase": None if control is None else control.get("phase"),
        "control_acquisition_id": None if control is None else control.get("acquisition_id"),
        "control_error": control_error,
        "gate_backups": backups,
        "gates_original": None,
    }


def _post_release_checks(rollback, *, acquisition_id: str, expected_manifest: str) -> dict[str, Any]:
    state = rollback.QuiescenceStateStore(STATE_DIR, lock_timeout=2.0, poll=0.1).load_state()
    if not isinstance(state, dict) or state.get("state") != rollback.QUIESCENCE_STATE_IDLE:
        raise AdapterError("post-release state is not IDLE")
    if CONTROL_PATH.exists() or CONTROL_PATH.is_symlink():
        raise AdapterError("control metadata still present after release")
    if GATES_DIR.exists() and any(GATES_DIR.iterdir()):
        raise AdapterError("residual gate backup entries remain after release")
    _verify_all_gates_original()
    info = _inspect_coolify_exact()
    if (
        info["status"] != "running"
        or info["running"] is not True
        or info["health"] != "healthy"
        or info["paused"] is not False
        or info["restarting"] is not False
        or info["restart_policy"] != ORIGINAL_COOLIFY_RESTART_POLICY
    ):
        raise AdapterError("Coolify post-release state not running healthy with original restart policy")
    fleet = _snapshot_fleet()
    supporting = _snapshot_supporting_controls()
    current_manifest = _load_manifest_current_target(require_expected_hash=True)["manifest_sha256"]
    if current_manifest != expected_manifest:
        raise AdapterError("manifest changed during controlled operation")
    lock_free = False
    store = rollback.QuiescenceStateStore(STATE_DIR, lock_timeout=3.0, poll=0.1)
    try:
        with store.owner_lock(timeout=2.0, poll=0.1):
            lock_free = True
    except Exception as exc:
        raise AdapterError("residual quiescence owner lock remains held after release") from exc
    evidence_dir = EVIDENCE_DIR
    evidence_files = sorted(
        path.name for path in evidence_dir.iterdir() if path.is_file() and path.name.endswith(".json")
    ) if evidence_dir.is_dir() else []
    return {
        "state": rollback.QUIESCENCE_STATE_IDLE,
        "state_acquisition_id": state.get("release", {}).get("acquisition_id"),
        "control_metadata_absent": True,
        "gate_backups_absent": True,
        "gates_exact_original": True,
        "coolify": info,
        "application_fleet": fleet,
        "supporting_control_plane": supporting,
        "manifest_sha256": current_manifest,
        "owner_lock_free": lock_free,
        "evidence_files": evidence_files,
        "selected_acquisition_id": acquisition_id,
    }


def _during_held_checks(context: dict[str, Any], *, lease_context: dict[str, Any]) -> dict[str, Any]:
    target = _context_target(context)
    descriptor = _context_descriptor(context)
    control = _load_control_metadata_optional()
    if control is None:
        raise AdapterError("control metadata missing during HELD checks")
    _validate_control_identity(control, context)
    info = _inspect_coolify_exact()
    if (
        info["status"] not in ("exited", "stopped")
        or info["running"] is not False
        or info["paused"] is not False
        or info["restarting"] is not False
        or info["restart_policy"] != "no"
    ):
        raise AdapterError("Coolify not stopped/restart-suppressed during HELD")
    _verify_gates_gated(control)
    if _scan_cron_cleanup_matches(allow_original_expected=False):
        raise AdapterError("unexpected cron cleanup actor during HELD")
    if _scan_systemd_cleanup_units():
        raise AdapterError("unexpected systemd cleanup actor during HELD")
    if _host_cleanup_processes():
        raise AdapterError("cleanup process running during HELD")
    if _host_upgrade_processes():
        raise AdapterError("upgrade/prune process running during HELD")
    baseline = control.get("baseline") or {}
    base_inv = baseline.get("inventory") or {}
    current_inv = _docker_inventory_snapshot()
    if current_inv["inventory_hash"] != base_inv.get("inventory_hash"):
        raise AdapterError("Docker inventory changed during HELD")
    since = _parse_control_time(control.get("events_since"), "events_since")
    events = _docker_cleanup_events(since, _fmt_seconds())
    if events:
        raise AdapterError(f"cleanup Docker daemon events observed during HELD: {events[:4]}")
    if descriptor is not None:
        fleet_now = _snapshot_fleet_raw()
        supporting_now = _snapshot_supporting_controls()
        _validate_target_protected_invariants(descriptor, fleet_now, supporting_now)
        _validate_target_application_baseline(descriptor, fleet_now)
    else:
        fleet_now = _snapshot_fleet()
        supporting_now = _snapshot_supporting_controls()
    if fleet_now != baseline.get("fleet") or supporting_now != baseline.get("supporting"):
        raise AdapterError("application/supporting containers changed during HELD")
    protected_now = _protected_images_actual(context)
    if protected_now != baseline.get("protected_images"):
        raise AdapterError("protected image references changed during HELD")
    if descriptor is not None:
        _manifest_failure_closed_check(expected_sha256=descriptor["manifest_sha256"])
    else:
        _manifest_failure_closed_check()
    return {
        "utc": _fmt_seconds(),
        "coolify": info,
        "gates_gated": list(EXPECTED_GATE_PATHS),
        "application_fleet": fleet_now,
        "supporting_control_plane": supporting_now,
        "protected_images": protected_now,
        "inventory": current_inv,
        "cleanup_processes": [],
        "upgrade_processes": [],
        "cleanup_events": [],
        "manifest_sha256_unchanged": True,
    }


def cmd_preflight(rollback) -> int:
    summary = _stage3_preflight_summary()
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


def cmd_status(rollback) -> int:
    summary = _stage3_status_summary(rollback)
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


def cmd_run(rollback, *, hold_seconds: int) -> int:
    if not isinstance(hold_seconds, int) or hold_seconds < 0 or hold_seconds > 60:
        raise AdapterError("hold-seconds must be an integer 0..60")
    context = _build_expected_context()
    store = rollback.QuiescenceStateStore(STATE_DIR, lock_timeout=10.0, poll=0.1)
    adapter = ProductionHostControlAdapter()
    verifier = ProductionIndependentQuiescenceVerifier()
    manager = rollback.QuiescenceManager(store, adapter, verifier)
    lease: dict[str, Any] | None = None
    acquisition_id: str | None = None
    attempt_acquired = False
    held_evidence_info: dict[str, str] | None = None
    try:
        lease = manager.acquire(context)
        acquisition_id = lease["acquisition_id"]
        attempt_acquired = True
        manager.verify_held_for_rollback(lease, expected_context=context)
        augmented = _render_context_for_lease(lease, action="stage3_during_held_checks")
        held_checks = _during_held_checks(augmented, lease_context=context)
        held_evidence_info = _write_evidence(
            f"stage3-held-{acquisition_id}.json",
            {
                "schema_version": 1,
                "stage": "3.3-held",
                "utc": _fmt_seconds(),
                "acquisition_id": acquisition_id,
                "lease": {
                    "owner": lease["owner"],
                    "host_identity": lease["host_identity"],
                    "evidence_digest": lease["evidence_digest"],
                    "evidence_path": lease["evidence_path"],
                },
                "held_checks": held_checks,
                "control_metadata": _read_json_file(CONTROL_PATH, label="control metadata"),
            },
        )
        if hold_seconds:
            time.sleep(hold_seconds)
        # Post-hold independent re-verification of state, host, protection and applications.
        manager.verify_held_for_rollback(lease, expected_context=context)
        held_after = _during_held_checks(
            _render_context_for_lease(lease, action="stage3_post_hold_checks"),
            lease_context=context,
        )
        protected = {
            svc: {
                "ref": context["protected_images"][svc]["ref"],
                "image_id": context["protected_images"][svc]["image_id"],
                "observed_image_id": held_after["protected_images"][svc]["observed_image_id"],
            }
            for svc in ("frontend", "backend")
        }
        container_states = {
            svc: {
                "running": True,
                "status": "running",
                "healthy": True,
                "image_id": held_after["application_fleet"][svc]["image_id"],
                "config_image": held_after["application_fleet"][svc]["config_image"],
            }
            for svc in ("frontend", "backend")
        }
        post_evidence = manager.verify_post_rollback(
            lease,
            protected_images=protected,
            container_states=container_states,
        )
        release_result = manager.release(
            lease,
            post_rollback_evidence=post_evidence,
            critical_section_completed=True,
        )
        attempt_acquired = False
        post_checks = _post_release_checks(
            rollback,
            acquisition_id=acquisition_id,
            expected_manifest=context["manifest_sha256"],
        )
        summary = {
            "result": "PASS",
            "command": "run-controlled-verification",
            "utc": _fmt_seconds(),
            "acquisition_id": acquisition_id,
            "hold_seconds": hold_seconds,
            "held_evidence": held_evidence_info,
            "held_after_checks": {
                "utc": held_after["utc"],
                "application_fleet": held_after["application_fleet"],
                "protected_images": held_after["protected_images"],
                "inventory_hash": held_after["inventory"]["inventory_hash"],
                "cleanup_processes": held_after["cleanup_processes"],
                "cleanup_events": held_after["cleanup_events"],
            },
            "post_rollback_evidence_hash": post_evidence["evidence_hash"],
            "release": release_result,
            "post_release_checks": post_checks,
            "state": rollback.QUIESCENCE_STATE_IDLE,
        }
        final_evidence = _write_evidence(f"stage3-run-{acquisition_id}.json", summary)
        summary["run_evidence"] = final_evidence
        print(json.dumps(summary, indent=2, sort_keys=True))
        return 0
    except Exception as exc:
        # If a verified HELD lease was acquired, any operational failure must move
        # durable state to RECOVERY_REQUIRED and never auto-release.
        if attempt_acquired and lease is not None and isinstance(exc, Exception):
            try:
                manager.mark_recovery_required(
                    lease,
                    f"controlled Stage 3 operation failed: {type(exc).__name__}: {exc}",
                )
            except Exception as mark_exc:
                print(
                    json.dumps(
                        {
                            "result": "FAIL",
                            "command": "run-controlled-verification",
                            "utc": _fmt_seconds(),
                            "acquisition_id": acquisition_id,
                            "error": str(exc)[:500],
                            "recovery_mark_error": f"{type(mark_exc).__name__}: {str(mark_exc)[:300]}",
                            "state": "RECOVERY_REQUIRED_UNCERTAIN",
                        },
                        indent=2,
                        sort_keys=True,
                    ),
                    file=sys.stderr,
                )
                return 1
        if acquisition_id:
            try:
                _write_evidence(
                    f"stage3-fail-{acquisition_id}.json",
                    {
                        "schema_version": 1,
                        "stage": "3.3-failure",
                        "utc": _fmt_seconds(),
                        "acquisition_id": acquisition_id,
                        "error_type": type(exc).__name__,
                        "error": str(exc)[:1000],
                    },
                )
            except Exception:
                pass
        print(
            json.dumps(
                {
                    "result": "FAIL",
                    "command": "run-controlled-verification",
                    "utc": _fmt_seconds(),
                    "acquisition_id": acquisition_id,
                    "error_type": type(exc).__name__,
                    "error": str(exc)[:1000],
                },
                indent=2,
                sort_keys=True,
            ),
            file=sys.stderr,
        )
        return 1


def cmd_recover(rollback, *, acquisition_id: str, confirmation: str) -> int:
    if not isinstance(acquisition_id, str) or not SAFE_ACQ_RE.match(acquisition_id):
        raise AdapterError("invalid acquisition-id")
    if confirmation != rollback.QUIESCENCE_RECOVERY_CONFIRMATION:
        raise AdapterError("explicit recovery confirmation token mismatch")
    context = _build_expected_context()
    store = rollback.QuiescenceStateStore(STATE_DIR, lock_timeout=10.0, poll=0.1)
    adapter = ProductionHostControlAdapter()
    verifier = ProductionIndependentQuiescenceVerifier()
    manager = rollback.QuiescenceManager(store, adapter, verifier)
    result = manager.explicit_recovery(
        acquisition_id=acquisition_id,
        confirmation=confirmation,
        operator_identity="operator:gate3c-stage3-owner-authorized",
    )
    post_checks = _post_release_checks(
        rollback,
        acquisition_id=acquisition_id,
        expected_manifest=context["manifest_sha256"],
    )
    summary = {
        "result": "PASS",
        "command": "recover",
        "utc": _fmt_seconds(),
        "acquisition_id": acquisition_id,
        "recovery": result,
        "post_recovery_checks": post_checks,
        "state": rollback.QUIESCENCE_STATE_IDLE,
    }
    evidence = _write_evidence(f"stage3-recover-{acquisition_id}.json", summary)
    summary["recover_evidence"] = evidence
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="CourtZon narrowly scoped Production quiescence host adapter"
    )
    sub = parser.add_subparsers(dest="command", required=True)
    p_pre = sub.add_parser("preflight", help="Read-only host adapter/state preflight")
    p_pre.set_defaults(func=lambda args: cmd_preflight(_rollback()))
    p_status = sub.add_parser("status", help="Read-only quiescence state/control summary")
    p_status.set_defaults(func=lambda args: cmd_status(_rollback()))
    p_run = sub.add_parser(
        "run-controlled-verification",
        help="Acquire verified HELD, hold, independently verify and release",
    )
    p_run.add_argument("--hold-seconds", type=int, default=10)
    p_run.set_defaults(
        func=lambda args: cmd_run(_rollback(), hold_seconds=args.hold_seconds)
    )
    p_rec = sub.add_parser(
        "recover",
        help="Explicit owner-confirmed recovery from HELD/RECOVERY_REQUIRED/FAILED/RELEASING",
    )
    p_rec.add_argument("--acquisition-id", required=True)
    p_rec.add_argument("--confirm", required=True)
    p_rec.set_defaults(
        func=lambda args: cmd_recover(
            _rollback(),
            acquisition_id=args.acquisition_id,
            confirmation=args.confirm,
        )
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    os.umask(0o077)
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.func(args))
    except AdapterError as exc:
        print(
            json.dumps(
                {
                    "result": "FAIL",
                    "error_type": type(exc).__name__,
                    "error": str(exc)[:1000],
                },
                indent=2,
                sort_keys=True,
            ),
            file=sys.stderr,
        )
        return 1
    except Exception as exc:
        print(
            json.dumps(
                {
                    "result": "FAIL",
                    "error_type": type(exc).__name__,
                    "error": str(exc)[:1000],
                },
                indent=2,
                sort_keys=True,
            ),
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
